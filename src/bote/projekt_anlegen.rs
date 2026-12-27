//! „Projekt anlegen“ im Boten (`Anfrage::ProjektAnlegen`). Der Dienst darf
//! das Inhalts-Repo nur lesen; der Bote läuft als Inhaber und schreibt:
//! `projects/<slug>/projekt.toml` in der ersten Inhaltsquelle und den Slug am
//! Ende der Liste des Schwerpunkts in `data/schwerpunkte.toml`, beides in genau
//! einem Commit.
//!
//! Wohin, bestimmt der Bote allein aus seinen Einstellungen: die erste Quelle
//! (nur ein Ordner mit Projekten), `inhalt.daten/schwerpunkte.toml`, und beide
//! müssen im selben Git-Repo liegen, das nicht das Code-Repo ist. Er prüft die
//! Eingabe mit derselben Funktion wie der Dienst (`projekte::anlegen::pruefen`),
//! aber mit dem, was er selbst von der Platte liest.
//!
//! Andere Chats arbeiten gleichzeitig im selben Repo und Index. Darum: eine
//! feste Sperre über Prüfung bis Commit; vorher müssen beide Pfade in
//! `git status` sauber sein (sonst nähme der Commit fremde Zeilen mit); der
//! Commit nimmt mit `--only` genau diese zwei Pfade, fremd Vorgemerktes bleibt
//! vorgemerkt; Hooks laufen; `index.lock` wird nie gelöscht, nur kurz
//! abgewartet. Scheitert etwas nach dem ersten Schreiben, räumt der Bote nur
//! auf, was noch genau sein eigener Stand ist, und sagt sonst in einem Satz,
//! was liegen blieb.
//!
//! Jeder git-Aufruf hat eine Zeitgrenze klar unter der Frist der Anfrage, und
//! die Sperre wird nur kurz abgewartet: Sonst liefe ein hängender Hook über die
//! Frist hinaus weiter, und wartende Anfragen legten ihr Projekt später an,
//! obwohl der Dienst längst einen Fehler gemeldet hat.

use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Output, Stdio};
use std::sync::{Mutex, MutexGuard, TryLockError};
use std::time::{Duration, Instant};

use crate::dienst::programme::{self, Werkzeug};
use crate::projekte::anlegen::{self, Eingabe};
use crate::quellen::{Art, Quellen};
use crate::vertrag::bote::Antwort;

use super::aufgaben::Kontext;

/// Hält Prüfung, Schreiben und Commit hintereinander (der Bote bedient jede Verbindung in einem eigenen Faden).
static SPERRE: Mutex<()> = Mutex::new(());

/// So oft versucht der Bote einen git-Schritt, solange `index.lock` belegt ist.
const VERSUCHE: u32 = 5;
const PAUSE: Duration = Duration::from_millis(300);
/// So oft (je [`PAUSE`], zusammen 60 s, klar unter `FRIST_LANG`) wartet eine Anfrage auf die [`SPERRE`], dann `SATZ_BELEGT`.
const SPERRE_VERSUCHE: u32 = 200;
/// Zeitgrenzen je git-Aufruf: der Commit samt Hooks, alles andere; beide klar unter `FRIST_LANG`.
/// Im Test kurz, damit der Test mit dem hängenden Hook nicht zwei Minuten dauert.
const GRENZE_COMMIT: Duration = Duration::from_secs(if cfg!(test) { 6 } else { 120 });
const GRENZE: Duration = Duration::from_secs(30);

pub const SATZ_NICHT_VOM_DIENST: &str = "Projekte legt der Bote nur auf Anfrage des Dashboards an.";
pub const SATZ_BELEGT: &str = "Das Inhalts-Repo ist gerade durch einen anderen Vorgang belegt; bitte gleich noch einmal.";
pub const SATZ_OFFEN: &str = "data/schwerpunkte.toml (oder der neue Projektordner) hat offene Änderungen eines anderen Chats; bitte erst dort committen.";
pub const SATZ_COMMIT: &str = "Der Commit im Inhalts-Repo ging nicht durch (Einzelheiten im Protokoll des Boten); es ist nichts angelegt.";
pub const SATZ_VORGEMERKT: &str = "Das Anlegen brach vor dem Commit ab, und der Index des Inhalts-Repos ließ sich nicht zurücksetzen: Der neue Projektordner und der Eintrag in data/schwerpunkte.toml liegen vorgemerkt, aber nicht committet da. Ein Chat muss sie committen oder mit git reset lösen und entfernen; bitte nicht noch einmal anlegen.";
pub const SATZ_ZEITGRENZE: &str = "git brauchte im Inhalts-Repo zu lange und wurde beendet. Der Bote räumt darum nichts auf: Ob der neue Projektordner, der Eintrag in data/schwerpunkte.toml oder eine Sperrdatei .git/index.lock liegen blieben, muss ein Chat nachsehen; bitte nicht noch einmal anlegen.";
/// Kennzeichen eines git-Aufrufs, der an seiner Zeitgrenze beendet wurde (danach wird nicht aufgeräumt).
const MARKE_ZEITGRENZE: &str = "[zeitgrenze] ";
pub const SATZ_FREMD: &str =
    "Der neue Projektordner oder data/schwerpunkte.toml wurde während des Anlegens von anderer Seite geändert; es ist nichts angelegt.";

/// Prüft und legt an. Nur `Ok` oder ein Satz, nie ein Pfad.
pub fn anlegen(e: &Eingabe, k: &Kontext, client_sid: Option<&str>) -> Antwort {
    if !super::oeffnen::vom_dienst(client_sid, k.dienst_sid.as_deref()) {
        tracing::warn!("Projekt anlegen abgelehnt: die Anfrage kam nicht vom Dienstkonto.");
        return Antwort::fehler(SATZ_NICHT_VOM_DIENST);
    }
    let Some(_sperre) = sperre_nehmen() else {
        tracing::warn!("Projekt anlegen: die Sperre blieb belegt (ein anderes Anlegen läuft noch).");
        return Antwort::fehler(SATZ_BELEGT);
    };
    match gesperrt(e, k) {
        Ok(slug) => {
            tracing::info!("Projekt {slug} angelegt und committet.");
            Antwort::Ok
        }
        Err(satz) => {
            tracing::warn!("Projekt anlegen: {satz}");
            Antwort::fehler(satz)
        }
    }
}

/// Die Sperre, kurz abgewartet; `None`, wenn sie belegt bleibt.
fn sperre_nehmen() -> Option<MutexGuard<'static, ()>> {
    for _ in 0..SPERRE_VERSUCHE {
        match SPERRE.try_lock() {
            Ok(g) => return Some(g),
            Err(TryLockError::Poisoned(g)) => return Some(g.into_inner()),
            Err(TryLockError::WouldBlock) => std::thread::sleep(PAUSE),
        }
    }
    None
}

/// Liest ein Rohr des Kindes in einem eigenen Faden (ein volles Rohr hielte das Kind sonst an).
fn einlesen<R: Read + Send + 'static>(r: Option<R>) -> std::thread::JoinHandle<Vec<u8>> {
    std::thread::spawn(move || {
        let mut v = Vec::new();
        if let Some(mut r) = r {
            let _ = r.read_to_end(&mut v);
        }
        v
    })
}

/// git mit festem Pfad, ohne Fenster, ohne geerbte GIT_*-Variablen (sonst lenkten
/// GIT_DIR oder GIT_INDEX_FILE an einen anderen Ort), Pfadangaben wörtlich.
/// Nach `grenze` wird git beendet und der Aufruf ist ein Fehler.
fn git(wo: &Path, args: &[&str], eingabe: Option<&[u8]>, grenze: Duration) -> Result<Output, String> {
    let mut c = programme::befehl(Werkzeug::Git)?;
    for (k, _) in std::env::vars_os() {
        if k.to_string_lossy().to_ascii_uppercase().starts_with("GIT_") {
            c.env_remove(&k);
        }
    }
    c.arg("--literal-pathspecs").arg("-C").arg(wo).args(args);
    c.stdin(if eingabe.is_some() { Stdio::piped() } else { Stdio::null() }).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut kind = c.spawn().map_err(|f| format!("git lässt sich nicht starten ({f})."))?;
    // git.exe ist ein Starter: Das eigentliche git und die Hooks laufen als Kinder; an der Grenze endet der ganze Baum.
    #[cfg(windows)]
    let baum = super::bau::baum::anhaengen(std::os::windows::io::AsRawHandle::as_raw_handle(&kind), "Projekt anlegen: git");
    let (aus, fehler) = (einlesen(kind.stdout.take()), einlesen(kind.stderr.take()));
    // Das Rohr schließt am Ende des Blocks, erst dann sieht git das Ende der Eingabe.
    if let (Some(text), Some(mut ein)) = (eingabe, kind.stdin.take())
        && let Err(f) = ein.write_all(text)
    {
        let _ = kind.kill();
        let _ = kind.wait();
        return Err(format!("git: Eingabe nicht geschrieben ({f})."));
    }
    let ende = Instant::now() + grenze;
    let status = loop {
        match kind.try_wait() {
            Ok(Some(s)) => break s,
            Ok(None) if Instant::now() < ende => std::thread::sleep(Duration::from_millis(20)),
            Ok(None) => {
                #[cfg(windows)]
                drop(baum);
                let _ = kind.kill();
                let _ = kind.wait();
                return Err(format!("{MARKE_ZEITGRENZE}git {} brauchte länger als {} s und wurde beendet.", args.first().unwrap_or(&""), grenze.as_secs()));
            }
            Err(f) => return Err(format!("git: {f}")),
        }
    };
    Ok(Output { status, stdout: aus.join().unwrap_or_default(), stderr: fehler.join().unwrap_or_default() })
}

/// Ein git-Schritt, der schreibt: bei belegtem `index.lock` kurz warten und neu
/// versuchen (die Datei nie löschen). `Err(true)`: am Ende immer noch belegt.
fn git_schreibend(wo: &Path, args: &[&str], eingabe: Option<&[u8]>, grenze: Duration) -> Result<(), (bool, String)> {
    for versuch in 1..=VERSUCHE {
        let a = git(wo, args, eingabe, grenze).map_err(|f| (false, f))?;
        if a.status.success() {
            return Ok(());
        }
        let fehler = String::from_utf8_lossy(&a.stderr).trim().to_string();
        if !fehler.contains("index.lock") {
            return Err((false, fehler));
        }
        if versuch < VERSUCHE {
            std::thread::sleep(PAUSE);
        }
    }
    Err((true, "index.lock".to_string()))
}

/// Eine Zeile Ausgabe eines lesenden git-Aufrufs, sonst `None`.
fn git_zeile(wo: &Path, args: &[&str]) -> Option<String> {
    let a = git(wo, args, None, GRENZE).ok().filter(|a| a.status.success())?;
    Some(String::from_utf8_lossy(&a.stdout).trim_end_matches(['\r', '\n']).to_string())
}

/// Ist der Blob `spec` (`:<pfad>` im Index, `HEAD:<pfad>`) genau `inhalt`, wie git ihn für `pfad` ablegt (mit dessen Filtern)?
fn blob_gleich(wurzel: &Path, spec: &str, pfad: &str, inhalt: &[u8]) -> bool {
    let soll = git(wurzel, &["hash-object", "--stdin", &format!("--path={pfad}")], Some(inhalt), GRENZE)
        .ok()
        .filter(|a| a.status.success())
        .map(|a| String::from_utf8_lossy(&a.stdout).trim().to_string());
    soll.is_some() && soll == git_zeile(wurzel, &["rev-parse", "-q", "--verify", spec])
}

/// Steht der Commit trotz Fehlercode? HEAD hat sich seit `vorher` bewegt und enthält `a`
/// (git schreibt erst die Referenz, dann den Index; scheitert nur das, endet es mit Fehler).
fn commit_steht(wurzel: &Path, vorher: Option<&str>, a: &str) -> bool {
    let nachher = git_zeile(wurzel, &["rev-parse", "-q", "--verify", "HEAD"]);
    nachher.is_some() && nachher.as_deref() != vorher && git_zeile(wurzel, &["rev-parse", "-q", "--verify", &format!("HEAD:{a}")]).is_some()
}

/// Wurzel und Präfix (Weg von der Wurzel bis `ordner`, mit `/` am Ende oder leer) des Repos.
fn repo_von(ordner: &Path) -> Option<(PathBuf, String)> {
    let wurzel = git_zeile(ordner, &["rev-parse", "--show-toplevel"])?;
    let praefix = git_zeile(ordner, &["rev-parse", "--show-prefix"])?;
    Some((PathBuf::from(wurzel), praefix))
}

/// Ersetzt eine Datei atomar (Zwischendatei im selben Ordner, dann umbenennen),
/// nur wenn sie bis eben genau `erwartet` enthält.
fn ersetzen(datei: &Path, erwartet: &[u8], neu: &[u8]) -> Result<(), String> {
    let geaendert = || "data/schwerpunkte.toml hat sich eben geändert; bitte gleich noch einmal.".to_string();
    if std::fs::read(datei).map_err(|f| format!("data/schwerpunkte.toml ist nicht lesbar ({f})."))? != erwartet {
        return Err(geaendert());
    }
    let name = datei.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    let zwischen = datei.with_file_name(format!(".{name}.{}.neu", std::process::id()));
    let geschrieben = std::fs::write(&zwischen, neu).map_err(|f| format!("data/schwerpunkte.toml nicht geschrieben ({f})."));
    let ergebnis = geschrieben.and_then(|()| {
        if std::fs::read(datei).ok().as_deref() != Some(erwartet) {
            return Err(geaendert());
        }
        std::fs::rename(&zwischen, datei).map_err(|f| format!("data/schwerpunkte.toml nicht ersetzt ({f})."))
    });
    if ergebnis.is_err() {
        let _ = std::fs::remove_file(&zwischen);
    }
    ergebnis
}

/// Was schon geschrieben ist, damit beim Scheitern genau das zurückgeht.
struct Stand<'a> {
    wurzel: PathBuf,
    pfade: [&'a str; 2],
    ordner: PathBuf,
    projekt_toml: &'a str,
    schwerpunkte: &'a Path,
    alt: &'a [u8],
    neu: Option<&'a [u8]>,
    vorgemerkt: bool,
}

impl Stand<'_> {
    /// Räumt auf, was noch genau der eigene Stand ist; gibt Sätze für das, was liegen blieb.
    /// `Err`: der Index ließ sich nicht zurücksetzen; dann bleiben auch die Dateien
    /// liegen, damit Index und Arbeitskopie zusammenpassen (sonst committete der
    /// nächste Chat ein Projekt, das es auf der Platte nicht gibt).
    fn aufraeumen(&self) -> Result<Vec<String>, String> {
        let mut saetze = Vec::new();
        if self.vorgemerkt {
            let [a, b] = self.pfade;
            if let Err((_, f)) = git_schreibend(&self.wurzel, &["reset", "-q", "--", a, b], None, GRENZE) {
                tracing::warn!("Projekt anlegen: git reset ging nicht ({f}); Ordner und schwerpunkte.toml bleiben, wie sie vorgemerkt sind.");
                return Err(SATZ_VORGEMERKT.to_string());
            }
        }
        let nur_eigene = std::fs::read_dir(&self.ordner).map(|rd| rd.filter_map(Result::ok).map(|d| d.file_name()).collect::<Vec<_>>()).ok();
        let datei = self.ordner.join("projekt.toml");
        match nur_eigene {
            None => {}
            Some(namen) if namen == ["projekt.toml"] && std::fs::read_to_string(&datei).ok().as_deref() == Some(self.projekt_toml) => {
                let _ = std::fs::remove_file(&datei);
                if std::fs::remove_dir(&self.ordner).is_err() {
                    saetze.push("Der neue, leere Projektordner ließ sich nicht entfernen.".to_string());
                }
            }
            Some(namen) if namen.is_empty() => {
                let _ = std::fs::remove_dir(&self.ordner);
            }
            Some(_) => saetze.push("Der neue Projektordner blieb liegen, weil inzwischen anderes darin liegt.".to_string()),
        }
        if let Some(neu) = self.neu {
            if std::fs::read(self.schwerpunkte).ok().as_deref() == Some(neu) {
                if let Err(f) = ersetzen(self.schwerpunkte, neu, self.alt) {
                    saetze.push(format!("data/schwerpunkte.toml ließ sich nicht zurücksetzen ({f})."));
                }
            } else {
                saetze.push(
                    "data/schwerpunkte.toml wurde inzwischen weiter geändert und blieb darum so; ein Chat muss den neuen Eintrag dort entfernen.".to_string(),
                );
            }
        }
        Ok(saetze)
    }
}

/// Die eigentliche Arbeit unter der Sperre; `Ok(slug)` oder ein Satz.
fn gesperrt(e: &Eingabe, k: &Kontext) -> Result<String, String> {
    let Some(sp_datei) = k.schwerpunkte.as_deref() else {
        return Err("Der Bote kennt data/schwerpunkte.toml nicht (ohne Einstellungen legt er nichts an).".to_string());
    };
    let Some(code_repo) = k.repo.as_deref() else {
        return Err("Der Bote kennt das Code-Repo nicht (ohne Einstellungen legt er nichts an).".to_string());
    };
    let quellen = Quellen::aus_liste(k.quellen.clone());
    let Some(erste) = quellen.eintraege.first().filter(|q| q.art == Art::Ordner) else {
        return Err("Die erste Inhaltsquelle ist kein Ordner mit Projekten; dorthin legt der Bote kein Projekt.".to_string());
    };
    let alt = std::fs::read(sp_datei).map_err(|f| format!("data/schwerpunkte.toml ist nicht lesbar ({f})."))?;
    let alt_text = std::str::from_utf8(&alt).map_err(|_| "data/schwerpunkte.toml ist kein UTF-8.".to_string())?;
    let (e, _) = anlegen::pruefen(e, &quellen, alt_text)?;

    // Beide Ziele im selben Repo, und nie im Code-Repo (ohne [inhalt] läge alles darin).
    let kein_repo = "Projektordner und data/schwerpunkte.toml liegen nicht beide im selben Git-Repo; der Bote legt nichts an.".to_string();
    let daten_ordner = sp_datei.parent().unwrap_or(Path::new("."));
    let ((wurzel, praefix_q), (wurzel_d, praefix_d)) = match (repo_von(&erste.pfad), repo_von(daten_ordner)) {
        (Some(q), Some(d)) => (q, d),
        _ => return Err(kein_repo),
    };
    if !super::gleicher_pfad(&wurzel, &wurzel_d) {
        return Err(kein_repo);
    }
    let code_wurzel = git_zeile(code_repo, &["rev-parse", "--show-toplevel"]).map_or_else(|| code_repo.to_path_buf(), PathBuf::from);
    if super::gleicher_pfad(&wurzel, &code_wurzel) {
        return Err("Die Inhaltsquelle liegt im Code-Repo; dort legt der Bote keine Projekte an (in den Einstellungen fehlt [inhalt]).".to_string());
    }
    let name = sp_datei.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    let a = format!("{praefix_q}{}/projekt.toml", e.slug);
    let b = format!("{praefix_d}{name}");
    let ordner_rel = format!("{praefix_q}{}", e.slug);

    // Vor jedem Schreiben: beide Pfade sauber, sonst nähme der Commit Fremdes mit.
    let status = git(&wurzel, &["status", "--porcelain=v1", "-z", "--untracked-files=all", "--", &b, &ordner_rel], None, GRENZE)?;
    if !status.status.success() {
        tracing::warn!("Projekt anlegen: git status ging nicht ({}).", String::from_utf8_lossy(&status.stderr).trim());
        return Err(SATZ_COMMIT.to_string());
    }
    if !status.stdout.is_empty() {
        return Err(SATZ_OFFEN.to_string());
    }
    let neu_text = anlegen::schwerpunkt_anhaengen(alt_text, &e.schwerpunkt, &e.slug)?;
    let toml_text = anlegen::projekt_toml(&e)?;

    let ordner = erste.pfad.join(&e.slug);
    match std::fs::create_dir(&ordner) {
        Ok(()) => {}
        Err(f) if f.kind() == std::io::ErrorKind::AlreadyExists => {
            return Err(format!("Einen Ordner „{}“ gibt es schon; bitte eine andere Kennung wählen.", e.slug));
        }
        Err(f) => return Err(format!("Der Projektordner ließ sich nicht anlegen ({f}).")),
    }
    let mut stand = Stand {
        wurzel: wurzel.clone(),
        pfade: [&a, &b],
        ordner: ordner.clone(),
        projekt_toml: &toml_text,
        schwerpunkte: sp_datei,
        alt: &alt,
        neu: None,
        vorgemerkt: false,
    };
    let ergebnis = schreiben_und_committen(&mut stand, &e.slug, neu_text.as_bytes());
    match ergebnis {
        Ok(()) => {
            if git(&wurzel, &["status", "--porcelain=v1", "-z", "--", &a, &b], None, GRENZE).is_ok_and(|s| !s.stdout.is_empty()) {
                tracing::warn!("Projekt anlegen: nach dem Commit sind die zwei Pfade nicht sauber.");
            }
            // --only liest beide Pfade beim Commit noch einmal aus der Arbeitskopie; ein Chat könnte dazwischen geschrieben haben.
            if !blob_gleich(&wurzel, &format!("HEAD:{a}"), &a, toml_text.as_bytes()) || !blob_gleich(&wurzel, &format!("HEAD:{b}"), &b, neu_text.as_bytes()) {
                tracing::warn!("Projekt anlegen {}: der Commit enthält nicht genau die geschriebenen Dateien (fremde Änderung dazwischen?).", e.slug);
            }
            Ok(e.slug)
        }
        // Nach einem beendeten git ist der Stand unklar (halber Commit, liegengebliebenes index.lock): nichts anfassen.
        Err(satz) if satz == SATZ_ZEITGRENZE => Err(satz),
        Err(satz) => match stand.aufraeumen() {
            Ok(liegen) => Err(std::iter::once(satz).chain(liegen).collect::<Vec<_>>().join(" ")),
            Err(vorgemerkt) => {
                tracing::warn!("Projekt anlegen: {satz}");
                Err(vorgemerkt)
            }
        },
    }
}

fn schreiben_und_committen<'a>(stand: &mut Stand<'a>, slug: &str, neu: &'a [u8]) -> Result<(), String> {
    if !crate::inhalt::seite::ist_echter_ordner(&stand.ordner) {
        return Err("Der Projektordner ist kein echter Ordner geworden.".to_string());
    }
    let mut datei = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(stand.ordner.join("projekt.toml"))
        .map_err(|f| format!("projekt.toml nicht angelegt ({f})."))?;
    datei.write_all(stand.projekt_toml.as_bytes()).and_then(|()| datei.sync_all()).map_err(|f| format!("projekt.toml nicht geschrieben ({f})."))?;
    drop(datei);
    ersetzen(stand.schwerpunkte, stand.alt, neu)?;
    stand.neu = Some(neu);
    let [a, b] = stand.pfade;
    let satz = |(belegt, f): (bool, String)| {
        if f.starts_with(MARKE_ZEITGRENZE) {
            tracing::warn!("Projekt anlegen: {f}");
            SATZ_ZEITGRENZE.to_string()
        } else if belegt {
            SATZ_BELEGT.to_string()
        } else {
            tracing::warn!("Projekt anlegen: git ging nicht ({f}).");
            SATZ_COMMIT.to_string()
        }
    };
    // git add schreibt den Index als Ganzes oder gar nicht; erst danach ist etwas vorgemerkt.
    git_schreibend(&stand.wurzel, &["add", "--", a, b], None, GRENZE).map_err(satz)?;
    stand.vorgemerkt = true;
    // Vorgemerkt muss genau das Eigene sein; ein Chat könnte zwischen Schreiben und add geschrieben haben.
    if !blob_gleich(&stand.wurzel, &format!(":{a}"), a, stand.projekt_toml.as_bytes()) || !blob_gleich(&stand.wurzel, &format!(":{b}"), b, neu) {
        return Err(SATZ_FREMD.to_string());
    }
    // Nur der geprüfte Slug in der Nachricht, nie Titel oder Kurzbeschreibung.
    let nachricht = format!("feat(projekte): {slug} angelegt\n");
    let commit = ["-c", "user.name=Ranke", "-c", "user.email=ranke2@proton.me", "commit", "-q", "--only", "-F", "-", "--", a, b];
    let head_vorher = git_zeile(&stand.wurzel, &["rev-parse", "-q", "--verify", "HEAD"]);
    match git_schreibend(&stand.wurzel, &commit, Some(nachricht.as_bytes()), GRENZE_COMMIT) {
        Ok(()) => Ok(()),
        Err((_, f)) if commit_steht(&stand.wurzel, head_vorher.as_deref(), a) => {
            tracing::warn!("Projekt anlegen: git commit meldete einen Fehler ({f}), der Commit steht aber; nichts wird zurückgenommen.");
            Ok(())
        }
        Err(f) => Err(satz(f)),
    }
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use crate::bote::oeffnen::tests::DIENST;

    pub const SP: &str = "\u{feff}hauptsitzung = \"zentrale\"\r\n\r\n[[schwerpunkt]]\r\nname = \"Arbeit\"\r\nreihenfolge = 1\r\nprojekte = [\"da\"] # erste\r\n\r\n\
                      [[schwerpunkt]]\r\nname = \"Garten\"\r\nreihenfolge = 2\r\nprojekte = []\r\n";

    /// Tests mit dem echten Anlegen nacheinander: Sie teilen die eine SPERRE, und eine wartende
    /// Anfrage im Dienst liefe sonst in dessen Zeitgrenze von 10 s.
    pub static REIHE: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

    /// Ein Inhalts-Repo im Temp-Ordner: projects/da, projects/_archiv/ruht, data/schwerpunkte.toml.
    pub struct Repo(pub PathBuf);

    impl Drop for Repo {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    pub fn g(wo: &Path, args: &[&str]) -> String {
        let a = programme::befehl(Werkzeug::Git).unwrap().arg("-C").arg(wo).args(args).output().unwrap();
        assert!(a.status.success(), "git {args:?}: {}", String::from_utf8_lossy(&a.stderr));
        String::from_utf8_lossy(&a.stdout).trim().to_string()
    }

    impl Repo {
        pub fn neu(name: &str) -> Repo {
            Self::neu_mit(name, SP)
        }

        /// Wie [`Self::neu`] mit eigenem Text für data/schwerpunkte.toml.
        pub fn neu_mit(name: &str, sp: &str) -> Repo {
            let w = std::env::temp_dir().join(format!("dashboard-bote-anlegen-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&w);
            for (pfad, inhalt) in [
                ("projects/da/projekt.toml", "schema = 3\ntitle = \"Da\"\nstatus = \"aktiv\"\n"),
                ("projects/_archiv/ruht/projekt.toml", "schema = 3\ntitle = \"Ruht\"\nstatus = \"archiviert\"\n"),
                ("data/schwerpunkte.toml", sp),
                ("andere.txt", "a\n"),
            ] {
                std::fs::create_dir_all(w.join(pfad).parent().unwrap()).unwrap();
                std::fs::write(w.join(pfad), inhalt).unwrap();
            }
            g(&w, &["init", "-q"]);
            // Eigene, leere Hooks: Einstellungen des Rechners laufen im Test nicht mit.
            std::fs::create_dir_all(w.join("haken")).unwrap();
            g(&w, &["config", "core.hooksPath", "haken"]);
            g(&w, &["add", "-A"]);
            g(&w, &["-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-q", "-m", "start"]);
            Repo(w)
        }

        pub fn kontext(&self) -> Kontext {
            Kontext {
                quellen: vec![self.0.join("projects")],
                schwerpunkte: Some(self.0.join("data").join("schwerpunkte.toml")),
                repo: Some(PathBuf::from(env!("CARGO_MANIFEST_DIR"))),
                dienst_sid: Some(DIENST.into()),
                ..Kontext::jetzt()
            }
        }

        pub fn sp(&self) -> Vec<u8> {
            std::fs::read(self.0.join("data/schwerpunkte.toml")).unwrap()
        }
    }

    fn eingabe(slug: &str) -> Eingabe {
        Eingabe {
            slug: slug.into(),
            titel: r#"Titel mit "Zitat" und \ "#.into(),
            summary: "Kurz '''und''' \"\"\"gut\"\"\".".into(),
            schwerpunkt: "Garten".into(),
        }
    }

    fn fehler(a: &Antwort) -> &str {
        match a {
            Antwort::Fehler { satz } => satz,
            a => panic!("{a:?}"),
        }
    }

    /// Legt an: ein Commit mit genau den zwei Dateien, Autor und Committer Ranke,
    /// Nachricht nur mit Slug; BOM und CRLF bleiben; fremd Vorgemerktes bleibt
    /// vorgemerkt, fremd Geändertes bleibt ungesichert.
    #[test]
    fn legt_an_und_committet_genau_zwei_dateien() {
        let _reihe = REIHE.blocking_lock();
        let r = Repo::neu("gut");
        std::fs::write(r.0.join("fremd.txt"), "f\n").unwrap();
        g(&r.0, &["add", "fremd.txt"]);
        std::fs::write(r.0.join("andere.txt"), "geändert\n").unwrap();
        let a = anlegen(&eingabe("neu-1"), &r.kontext(), Some(DIENST));
        assert!(matches!(a, Antwort::Ok), "{a:?}");
        assert_eq!(
            g(&r.0, &["log", "-1", "--format=%s|%an <%ae>|%cn <%ce>"]),
            "feat(projekte): neu-1 angelegt|Ranke <ranke2@proton.me>|Ranke <ranke2@proton.me>"
        );
        assert_eq!(g(&r.0, &["log", "-1", "--format=%B"]), "feat(projekte): neu-1 angelegt", "keine Anhänge, kein Titel");
        assert_eq!(g(&r.0, &["show", "--name-only", "--format=", "HEAD"]), "data/schwerpunkte.toml\nprojects/neu-1/projekt.toml");
        assert_eq!(g(&r.0, &["diff", "--cached", "--name-only"]), "fremd.txt", "Fremdes bleibt vorgemerkt");
        assert_eq!(g(&r.0, &["status", "--porcelain", "--", "andere.txt"]), "M andere.txt");
        let erwartet = SP.replace("projekte = []", "projekte = [\"neu-1\"]");
        assert_eq!(String::from_utf8(r.sp()).unwrap(), erwartet, "BOM, CRLF und Kommentar bleiben");
        let p: crate::vertrag::projekt::Projekt =
            crate::vertrag::lesen::toml_lesen("projekt.toml", &std::fs::read_to_string(r.0.join("projects/neu-1/projekt.toml")).unwrap()).unwrap();
        assert_eq!((p.title.as_str(), p.status), (r#"Titel mit "Zitat" und \"#, crate::vertrag::projekt::Status::Geplant));
        // Zweimal: gibt es schon, nichts doppelt.
        let a = anlegen(&eingabe("neu-1"), &r.kontext(), Some(DIENST));
        assert!(fehler(&a).contains("gibt es schon"), "{a:?}");
        assert_eq!(g(&r.0, &["log", "--format=%s"]).lines().count(), 2);
    }

    /// `index.lock` belegt: nach den Versuchen Abbruch mit Satz; Ordner weg,
    /// schwerpunkte.toml byte-gleich, nichts vorgemerkt; die Sperrdatei bleibt.
    #[test]
    fn index_lock_belegt_raeumt_auf() {
        let _reihe = REIHE.blocking_lock();
        let r = Repo::neu("lock");
        let vorher = r.sp();
        let lock = r.0.join(".git").join("index.lock");
        std::fs::write(&lock, "").unwrap();
        let a = anlegen(&eingabe("neu-2"), &r.kontext(), Some(DIENST));
        assert_eq!(fehler(&a), SATZ_BELEGT);
        assert!(lock.exists(), "die Sperrdatei wird nie gelöscht");
        std::fs::remove_file(&lock).unwrap();
        assert!(!r.0.join("projects/neu-2").exists());
        assert_eq!(r.sp(), vorher);
        assert_eq!(g(&r.0, &["status", "--porcelain"]), "");
    }

    /// Lässt sich der Index nicht zurücksetzen (`index.lock` nach dem add belegt),
    /// bleiben Ordner und schwerpunkte.toml so, wie sie vorgemerkt sind, und der
    /// Satz rät nicht zu einem neuen Versuch.
    #[test]
    fn reset_scheitert_dateien_bleiben_zum_index_passend() {
        let r = Repo::neu("reset");
        let alt = r.sp();
        let neu = SP.replace("projekte = []", "projekte = [\"neu-7\"]");
        let ordner = r.0.join("projects/neu-7");
        std::fs::create_dir(&ordner).unwrap();
        std::fs::write(ordner.join("projekt.toml"), "x\n").unwrap();
        std::fs::write(r.0.join("data/schwerpunkte.toml"), &neu).unwrap();
        g(&r.0, &["add", "--", "projects/neu-7/projekt.toml", "data/schwerpunkte.toml"]);
        let lock = r.0.join(".git").join("index.lock");
        std::fs::write(&lock, "").unwrap();
        let stand = Stand {
            wurzel: r.0.clone(),
            pfade: ["projects/neu-7/projekt.toml", "data/schwerpunkte.toml"],
            ordner: ordner.clone(),
            projekt_toml: "x\n",
            schwerpunkte: &r.0.join("data/schwerpunkte.toml"),
            alt: &alt,
            neu: Some(neu.as_bytes()),
            vorgemerkt: true,
        };
        let satz = stand.aufraeumen().unwrap_err();
        assert_eq!(satz, SATZ_VORGEMERKT);
        assert!(!satz.contains("gleich noch einmal"));
        std::fs::remove_file(&lock).unwrap();
        assert!(ordner.join("projekt.toml").exists(), "der Ordner bleibt");
        assert_eq!(r.sp(), neu.as_bytes(), "schwerpunkte.toml bleibt");
        assert_eq!(g(&r.0, &["diff", "--name-only"]), "", "Index und Arbeitskopie passen zusammen");
    }

    /// Steht der Commit trotz Fehlercode? Nur wenn HEAD sich bewegt hat und die neue
    /// Datei enthält; vorgemerkt muss genau das Eigene sein.
    #[test]
    fn commit_steht_und_blob_gleich() {
        let r = Repo::neu("steht");
        let vorher = git_zeile(&r.0, &["rev-parse", "HEAD"]);
        let a = "projects/neu-8/projekt.toml";
        assert!(!commit_steht(&r.0, vorher.as_deref(), a), "HEAD unverändert");
        std::fs::create_dir_all(r.0.join("projects/neu-8")).unwrap();
        std::fs::write(r.0.join(a), "schema = 3\r\n").unwrap();
        g(&r.0, &["add", "--", a]);
        assert!(blob_gleich(&r.0, &format!(":{a}"), a, b"schema = 3\r\n"));
        assert!(!blob_gleich(&r.0, &format!(":{a}"), a, b"schema = 4\r\n"), "fremd geändert");
        g(&r.0, &["-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-q", "-m", "x"]);
        assert!(commit_steht(&r.0, vorher.as_deref(), a));
        assert!(!commit_steht(&r.0, vorher.as_deref(), "projects/gibt-es-nicht/projekt.toml"));
        assert!(blob_gleich(&r.0, &format!("HEAD:{a}"), a, b"schema = 3\r\n"));
    }

    /// Ein Hook hängt: An der Zeitgrenze endet der ganze Baum (Starter, git, Hook), und der
    /// Bote räumt nicht auf, denn der Stand ist unklar; der Satz sagt das.
    #[test]
    fn hook_haengt_baum_endet_nichts_wird_aufgeraeumt() {
        let _reihe = REIHE.blocking_lock();
        let r = Repo::neu("haengt");
        std::fs::write(
            r.0.join("haken").join("pre-commit"),
            "#!/bin/sh
sleep 12
echo x > spaet.txt
",
        )
        .unwrap();
        let start = Instant::now();
        let a = anlegen(&eingabe("neu-9"), &r.kontext(), Some(DIENST));
        assert_eq!(fehler(&a), SATZ_ZEITGRENZE);
        assert!(start.elapsed() < Duration::from_secs(11), "beendet an der Grenze, nicht nach dem Hook: {:?}", start.elapsed());
        assert!(r.0.join("projects/neu-9/projekt.toml").exists(), "nach der Zeitgrenze wird nichts aufgeräumt");
        std::thread::sleep(Duration::from_secs(14).saturating_sub(start.elapsed()));
        assert!(!r.0.join("spaet.txt").exists(), "der Hook lief nach der Grenze nicht weiter");
    }

    /// Ein Hook weist den Commit ab: aufgeräumt, auch der Index.
    #[test]
    fn hook_weist_ab_raeumt_auf() {
        let _reihe = REIHE.blocking_lock();
        let r = Repo::neu("hook");
        let vorher = r.sp();
        std::fs::write(r.0.join("haken").join("pre-commit"), "#!/bin/sh\nexit 1\n").unwrap();
        let a = anlegen(&eingabe("neu-3"), &r.kontext(), Some(DIENST));
        assert_eq!(fehler(&a), SATZ_COMMIT);
        assert!(!r.0.join("projects/neu-3").exists());
        assert_eq!(r.sp(), vorher);
        assert_eq!(g(&r.0, &["status", "--porcelain", "--untracked-files=all", "--", ".", ":!haken"]), "");
        assert_eq!(g(&r.0, &["log", "--format=%s"]).lines().count(), 1);
    }

    /// Offene fremde Änderung an schwerpunkte.toml: Abbruch vor jedem Schreiben.
    #[test]
    fn offene_aenderung_bricht_vor_dem_schreiben_ab() {
        let _reihe = REIHE.blocking_lock();
        let r = Repo::neu("offen");
        let fremd = [r.sp(), b"# fremd\r\n".to_vec()].concat();
        std::fs::write(r.0.join("data/schwerpunkte.toml"), &fremd).unwrap();
        let a = anlegen(&eingabe("neu-4"), &r.kontext(), Some(DIENST));
        assert_eq!(fehler(&a), SATZ_OFFEN);
        assert!(!r.0.join("projects/neu-4").exists());
        assert_eq!(r.sp(), fremd);
    }

    /// Ohne SID des Dienstes, ohne Einstellungen, im Code-Repo, mit einem einzelnen
    /// Projekt als erster Quelle, mit belegtem Slug: nichts geschrieben.
    #[test]
    fn weist_ab_ohne_zu_schreiben() {
        let _reihe = REIHE.blocking_lock();
        let r = Repo::neu("ab");
        let vorher = r.sp();
        let k = r.kontext();
        assert_eq!(fehler(&anlegen(&eingabe("x1"), &k, None)), SATZ_NICHT_VOM_DIENST);
        assert_eq!(fehler(&anlegen(&eingabe("x1"), &k, Some("S-1-5-21-1-2-3-1001"))), SATZ_NICHT_VOM_DIENST);
        assert_eq!(fehler(&anlegen(&eingabe("x1"), &Kontext { dienst_sid: None, ..r.kontext() }, Some(DIENST))), SATZ_NICHT_VOM_DIENST);
        assert!(fehler(&anlegen(&eingabe("x1"), &Kontext { schwerpunkte: None, ..r.kontext() }, Some(DIENST))).contains("schwerpunkte.toml"));
        assert!(fehler(&anlegen(&eingabe("x1"), &Kontext { repo: None, ..r.kontext() }, Some(DIENST))).contains("Code-Repo"));
        let im_code = Kontext { repo: Some(r.0.join("projects")), ..r.kontext() };
        assert!(fehler(&anlegen(&eingabe("x1"), &im_code, Some(DIENST))).contains("Code-Repo"));
        let einzeln = Kontext { quellen: vec![r.0.join("projects/da")], ..r.kontext() };
        assert!(fehler(&anlegen(&eingabe("x1"), &einzeln, Some(DIENST))).contains("kein Ordner mit Projekten"));
        let anderes = std::env::temp_dir().join(format!("dashboard-bote-anlegen-ohne-git-{}", std::process::id()));
        std::fs::create_dir_all(&anderes).unwrap();
        std::fs::write(anderes.join("schwerpunkte.toml"), SP).unwrap();
        let getrennt = Kontext { schwerpunkte: Some(anderes.join("schwerpunkte.toml")), ..r.kontext() };
        assert!(fehler(&anlegen(&eingabe("x1"), &getrennt, Some(DIENST))).contains("selben Git-Repo"));
        let _ = std::fs::remove_dir_all(&anderes);
        for slug in ["da", "ruht", "zentrale", "dashboard", "con", "_x"] {
            assert!(matches!(anlegen(&eingabe(slug), &k, Some(DIENST)), Antwort::Fehler { .. }), "{slug}");
        }
        assert_eq!(r.sp(), vorher);
        assert_eq!(g(&r.0, &["status", "--porcelain", "--untracked-files=all", "--", ".", ":!haken"]), "");
    }

    /// Gleichzeitig: derselbe Slug kommt genau einmal durch, zwei verschiedene beide.
    #[test]
    fn gleichzeitig_genau_einer_je_slug() {
        let _reihe = REIHE.blocking_lock();
        let r = Repo::neu("gleich");
        let k = &r.kontext();
        let ergebnisse: Vec<bool> = std::thread::scope(|s| {
            let faeden: Vec<_> =
                ["neu-5", "neu-5", "neu-6"].map(|slug| s.spawn(move || matches!(anlegen(&eingabe(slug), k, Some(DIENST)), Antwort::Ok))).into();
            faeden.into_iter().map(|f| f.join().unwrap()).collect()
        });
        assert_eq!(ergebnisse.iter().filter(|o| **o).count(), 2, "{ergebnisse:?}");
        assert!(ergebnisse[2], "der andere Slug kommt durch");
        let text = String::from_utf8(r.sp()).unwrap();
        assert!(text.contains("projekte = [\"neu-5\", \"neu-6\"]") || text.contains("projekte = [\"neu-6\", \"neu-5\"]"), "{text}");
        assert_eq!(g(&r.0, &["status", "--porcelain", "--untracked-files=all", "--", ".", ":!haken"]), "");
    }
}
