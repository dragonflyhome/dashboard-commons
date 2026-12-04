//! Postfach lesen (JMAP, RFC 8620/8621, nur lesen), auf Knopfdruck des Inhabers.
//!
//! Welche Server und welche Tresor-Einträge gelten, liest der Bote selbst aus
//! `data/postfach.toml` der Inhaltsquelle, bei jeder Anfrage neu. Der Dienst gibt
//! keine Adresse vor: Ein übernommener Dienst könnte sonst das Passwort an einen
//! fremden Host lenken. Das Passwort liest nur der Bote aus dem Tresor, und erst
//! nachdem die Adresse geprüft ist ([`url_pruefen`]).
//!
//! Fehlt die Datei oder ist sie unlesbar, antwortet der Bote mit `Antwort::Fehler`
//! (ein fester Satz, den der Dienst als `satz` zeigt); geht nur ein Konto nicht,
//! trägt dieses Konto einen festen Satz in `fehler`, die anderen bleiben.
//! Fehlersätze sind feste Texte (`&'static str`): nie Adresse, Kopfzeile,
//! Benutzer oder Text des Servers. Das Protokoll nennt nur Konto, Anzahl und Dauer.

use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use serde::Deserialize;
use serde_json::{Value, json};
use zeroize::Zeroizing;

use crate::schluessel;
use crate::vertrag::bote::{Antwort, PostfachKonto, PostfachZeile};

#[cfg(windows)]
mod winhttp;
#[cfg(windows)]
pub use winhttp::WinHttp;

#[cfg(test)]
mod tests;

/// Name der Datei im Daten-Ordner des Inhalts.
pub const DATEI: &str = "postfach.toml";
/// Eigene Frist des Boten für die ganze Anfrage (eine Quelle: der Katalog im Vertrag).
pub const HOECHSTENS: Duration = crate::vertrag::bote::POSTFACH_HOECHSTENS;
/// Innerhalb dieser Zeit sind alle Konten abgerufen; der Rest von `HOECHSTENS`
/// bleibt für das Antworten.
const GESAMT: Duration = Duration::from_secs(25);
/// Höchstens so lange dauert ein HTTP-Aufruf.
pub const HTTP_HOECHSTENS: Duration = Duration::from_secs(15);
/// Mehr liest der Bote von einer Antwort des Servers nicht.
pub const ANTWORT_HOECHSTENS: usize = 2 * 1024 * 1024;
/// So viele Konten nimmt die Datei; mit `ZEILEN` und den Kürzungen bleibt die
/// Antwort unter `MAX_ZEILE` der Pipe (Test `antwort_passt_in_die_pipe`).
pub const KONTEN_HOECHSTENS: usize = 5;
/// So viele JMAP-Konten liest ein Zugang höchstens (je zwei Aufrufe).
const JMAP_KONTEN_HOECHSTENS: usize = 3;
/// Mails je Konto, neueste zuerst.
pub const ZEILEN: usize = 50;
pub const NAME_ZEICHEN: usize = 64;
pub const VON_ZEICHEN: usize = 200;
pub const BETREFF_ZEICHEN: usize = 200;
pub const VORSCHAU_ZEICHEN: usize = 256;
pub const DATUM_ZEICHEN: usize = 40;

/// Nur diese JMAP-Methoden schickt der Bote (nur lesen).
pub const METHODEN: [&str; 3] = ["Mailbox/query", "Email/query", "Email/get"];
const MAIL: &str = "urn:ietf:params:jmap:mail";
/// `using` jeder Anfrage, fest.
pub const USING: [&str; 2] = ["urn:ietf:params:jmap:core", MAIL];
/// Die Felder je Mail, fest: kein Körper, kein HTML, keine Anhänge.
pub const EIGENSCHAFTEN: [&str; 5] = ["from", "subject", "receivedAt", "preview", "keywords"];

pub const QUELLE_FEHLT: &str = "Die Quelle fehlt: data/postfach.toml ist nicht eingerichtet.";
pub const QUELLE_UNGUELTIG: &str = "Die Quelle ist ungültig: data/postfach.toml lässt sich nicht lesen.";
pub const ADRESSE_UNGUELTIG: &str = "Die Adresse des Servers ist nicht erlaubt (nur https, ohne Zugangsdaten in der Adresse).";
pub const API_FREMD: &str = "Der Server nennt für den Abruf einen anderen Host oder Port; abgelehnt.";
pub const KEIN_MAIL: &str = "Der Server bietet kein Postfach an (JMAP Mail fehlt).";
pub const KEIN_KONTO: &str = "Der Zugang hat kein Konto mit Postfach.";
pub const KEIN_POSTEINGANG: &str = "Der Server nennt keinen Posteingang.";
pub const SCHLUESSEL_FEHLT: &str = "Das Passwort fehlt im Tresor; bitte auf der Seite Schlüssel eintragen.";
pub const ZUGANG_ABGELEHNT: &str = "Der Server hat den Zugang abgelehnt.";
pub const WEITERLEITUNG: &str = "Der Server wollte weiterleiten; abgelehnt. Bitte in data/postfach.toml die endgültige Sitzungsadresse eintragen (etwa die, auf die /.well-known/jmap weiterleitet).";
pub const SCHLUESSEL_FREMD: &str = "Der Tresor-Eintrag eines Kontos muss mit „postfach-“ beginnen.";
pub const LAEUFT: &str = "Das Postfach wird schon gelesen; bitte warten, bis dieser Abruf fertig ist.";
/// Nur diese Tresor-Einträge darf `data/postfach.toml` nennen: Wer die Datei
/// schreibt, soll nicht jeden anderen Eintrag an einen Server lenken können.
pub const SCHLUESSEL_VORSILBE: &str = "postfach-";
pub const SERVER_FEHLER: &str = "Der Server hat mit einem Fehler geantwortet.";
pub const UNLESBAR: &str = "Die Antwort des Servers war nicht lesbar.";
pub const ZU_GROSS: &str = "Die Antwort des Servers war zu groß.";
pub const ZEIT: &str = "Der Server hat nicht rechtzeitig geantwortet.";
pub const NICHT_ERREICHBAR: &str = "Der Server war nicht erreichbar.";
pub const NUR_WINDOWS: &str = "Das Postfach liest der Bote nur unter Windows.";

/// `data/postfach.toml`: `[[konto]]` je Zugang.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Datei {
    #[serde(default)]
    konto: Vec<Konto>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Konto {
    /// Anzeigename im Baustein.
    name: String,
    /// Die endgültige JMAP-Sitzungsadresse (RFC 8620, 2), etwa
    /// `https://example.org/jmap/session`. Der Bote folgt keiner Weiterleitung;
    /// `/.well-known/jmap` leitet bei vielen Anbietern nur weiter, dann gehört
    /// das Ziel dieser Weiterleitung hierher.
    session_url: String,
    /// Benutzername für Basic Auth.
    benutzer: String,
    /// Name des Tresor-Eintrags (Ziel `ranke/<schluessel>`), Passwort für Apps;
    /// beginnt mit [`SCHLUESSEL_VORSILBE`].
    schluessel: String,
}

/// Eine geprüfte Adresse: nur `url_pruefen` legt sie an, nur sie nimmt der Transport.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Ziel {
    /// Kleingeschrieben, IPv6 ohne Klammern.
    pub host: String,
    pub port: u16,
    /// Pfad mit Abfrage, beginnt mit `/`.
    pub pfad: String,
}

/// Prüft eine Adresse: nur `https`, kein Benutzerteil, kein Fragment, nur ASCII
/// ohne Leer- und Steuerzeichen. Mit `basis` (der Sitzungsadresse) muss die
/// Adresse genau denselben Host und Port haben (für `apiUrl`).
pub fn url_pruefen(url: &str, basis: Option<&Ziel>) -> Result<Ziel, &'static str> {
    if url.is_empty() || !url.chars().all(|c| c.is_ascii_graphic()) || url.contains(['#', '\\']) {
        return Err(ADRESSE_UNGUELTIG);
    }
    let rest = match url.get(..8) {
        Some(s) if s.eq_ignore_ascii_case("https://") => &url[8..],
        _ => return Err(ADRESSE_UNGUELTIG),
    };
    let ende = rest.find(['/', '?']).unwrap_or(rest.len());
    let (autoritaet, pfad) = rest.split_at(ende);
    if autoritaet.contains('@') {
        return Err(ADRESSE_UNGUELTIG);
    }
    let (host, port) = match autoritaet.strip_prefix('[') {
        Some(v6) => {
            let (h, nach) = v6.split_once(']').ok_or(ADRESSE_UNGUELTIG)?;
            if h.is_empty() || !h.chars().all(|c| c.is_ascii_hexdigit() || c == ':' || c == '.') {
                return Err(ADRESSE_UNGUELTIG);
            }
            (h, if nach.is_empty() { None } else { Some(nach.strip_prefix(':').ok_or(ADRESSE_UNGUELTIG)?) })
        }
        None => {
            let (h, p) = match autoritaet.split_once(':') {
                Some((h, p)) => (h, Some(p)),
                None => (autoritaet, None),
            };
            if h.is_empty() || !h.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '.') {
                return Err(ADRESSE_UNGUELTIG);
            }
            (h, p)
        }
    };
    let port = match port {
        None => 443,
        Some(p) => match p.parse::<u16>() {
            Ok(n) if n != 0 && p.chars().all(|c| c.is_ascii_digit()) => n,
            _ => return Err(ADRESSE_UNGUELTIG),
        },
    };
    let pfad = if pfad.starts_with('/') { pfad.to_string() } else { format!("/{pfad}") };
    let ziel = Ziel { host: host.to_ascii_lowercase(), port, pfad };
    match basis {
        Some(b) if b.host != ziel.host || b.port != ziel.port => Err(API_FREMD),
        _ => Ok(ziel),
    }
}

/// Was die Sitzung (RFC 8620, 2) für den Abruf hergibt.
#[derive(Debug, PartialEq, Eq)]
pub struct Sitzung {
    pub api: Ziel,
    /// Die Konten aus `accounts` mit Mail in `accountCapabilities`.
    pub konten: Vec<String>,
}

/// Prüft die Sitzung: Mail angeboten, `apiUrl` auf demselben Host und Port, Konten mit Mail.
/// Das Hauptkonto für Mail (`primaryAccounts`) kommt zuerst, damit es bei mehr
/// als `JMAP_KONTEN_HOECHSTENS` Konten nicht wegfällt.
pub fn sitzung_pruefen(sitzung: &Value, basis: &Ziel) -> Result<Sitzung, &'static str> {
    if sitzung.get("capabilities").and_then(|c| c.get(MAIL)).is_none() {
        return Err(KEIN_MAIL);
    }
    let api = url_pruefen(sitzung.get("apiUrl").and_then(Value::as_str).ok_or(UNLESBAR)?, Some(basis))?;
    let mit_mail: Vec<&String> = sitzung
        .get("accounts")
        .and_then(Value::as_object)
        .ok_or(UNLESBAR)?
        .iter()
        .filter(|(_, k)| k.get("accountCapabilities").and_then(|c| c.get(MAIL)).is_some())
        .map(|(id, _)| id)
        .collect();
    let haupt = sitzung.get("primaryAccounts").and_then(|p| p.get(MAIL)).and_then(Value::as_str).filter(|h| mit_mail.iter().any(|id| id.as_str() == *h));
    let konten: Vec<String> = haupt
        .into_iter()
        .chain(mit_mail.iter().map(|id| id.as_str()).filter(|id| Some(*id) != haupt))
        .map(str::to_string)
        .take(JMAP_KONTEN_HOECHSTENS)
        .collect();
    if konten.is_empty() {
        return Err(KEIN_KONTO);
    }
    Ok(Sitzung { api, konten })
}

/// Erster Aufruf je JMAP-Konto: die Kennung des Posteingangs. Ein Rückverweis in
/// den Filter des nächsten Aufrufs ist nach RFC 8620, 3.7 nicht erlaubt (nur oberste
/// Argumente), darum zwei Aufrufe statt einem.
pub fn anfrage_posteingang(konto: &str) -> Value {
    json!({
        "using": USING,
        "methodCalls": [["Mailbox/query", {"accountId": konto, "filter": {"role": "inbox"}}, "m"]],
    })
}

/// Zweiter Aufruf: die neuesten Mails des Posteingangs, `Email/get` per Rückverweis auf die Kennungen.
pub fn anfrage_mails(konto: &str, posteingang: &str) -> Value {
    json!({
        "using": USING,
        "methodCalls": [
            ["Email/query", {
                "accountId": konto,
                "filter": {"inMailbox": posteingang},
                "sort": [{"property": "receivedAt", "isAscending": false}],
                "limit": ZEILEN,
            }, "q"],
            ["Email/get", {
                "accountId": konto,
                "#ids": {"resultOf": "q", "name": "Email/query", "path": "/ids"},
                "properties": EIGENSCHAFTEN,
            }, "g"],
        ],
    })
}

/// Schickt die Anfrage nur `using` wie fest und nur Methoden der Positivliste?
pub fn nur_erlaubte_methoden(anfrage: &Value) -> bool {
    let using_fest = anfrage.get("using") == Some(&json!(USING));
    let aufrufe = anfrage.get("methodCalls").and_then(Value::as_array);
    using_fest && aufrufe.is_some_and(|a| !a.is_empty() && a.iter().all(|m| m.get(0).and_then(Value::as_str).is_some_and(|n| METHODEN.contains(&n))))
}

/// Antwort eines HTTP-Aufrufs, ungedeutet.
#[derive(Debug, Clone)]
pub struct Rohantwort {
    pub status: u16,
    pub koerper: Vec<u8>,
}

/// Ein HTTP-Aufruf: ohne Körper GET, mit Körper POST (JSON).
pub struct Abruf<'a> {
    pub ziel: &'a Ziel,
    /// Wert der Kopfzeile `Authorization`.
    pub zugang: &'a str,
    pub koerper: Option<&'a [u8]>,
    pub frist: Duration,
}

/// Der Weg ins Netz (im Betrieb [`WinHttp`], in Tests ein falscher). Fehler sind feste Sätze.
pub trait Transport {
    fn senden(&self, abruf: &Abruf<'_>) -> Result<Rohantwort, &'static str>;
}

/// Außerhalb von Windows gibt es keinen Transport.
pub struct OhneNetz;

impl Transport for OhneNetz {
    fn senden(&self, _: &Abruf<'_>) -> Result<Rohantwort, &'static str> {
        Err(NUR_WINDOWS)
    }
}

/// Der Transport im Betrieb.
pub fn standard_transport() -> Box<dyn Transport> {
    #[cfg(windows)]
    return Box::new(WinHttp);
    #[cfg(not(windows))]
    Box::new(OhneNetz)
}

/// Liest `data/postfach.toml` und ruft jedes Konto ab. `tresor` liefert den Wert
/// zu einem Ziel `ranke/<name>`.
pub fn abrufen(datei: Option<&Path>, tresor: &dyn Fn(&str) -> Option<Zeroizing<String>>, netz: &dyn Transport) -> Antwort {
    let konten = match einstellungen_lesen(datei) {
        Ok(k) => k,
        Err(satz) => {
            tracing::info!("Postfach: {satz}");
            return Antwort::fehler(satz);
        }
    };
    let ende = Instant::now() + GESAMT;
    let mut aus = Vec::with_capacity(konten.len());
    for k in konten {
        let start = Instant::now();
        let name: String = kuerzen(&k.name, NAME_ZEICHEN);
        let ergebnis = konto_abrufen(&k, tresor, netz, ende);
        let ms = start.elapsed().as_millis();
        match ergebnis {
            Ok(zeilen) => {
                tracing::info!("Postfach: Konto {name}: {} Mails in {ms} ms.", zeilen.len());
                aus.push(PostfachKonto { name, zeilen, fehler: None });
            }
            Err(satz) => {
                tracing::warn!("Postfach: Konto {name}: 0 Mails in {ms} ms; {satz}");
                aus.push(PostfachKonto { name, zeilen: Vec::new(), fehler: Some(satz.to_string()) });
            }
        }
    }
    Antwort::Postfach(aus)
}

fn einstellungen_lesen(datei: Option<&Path>) -> Result<Vec<Konto>, &'static str> {
    let Some(datei) = datei else { return Err(QUELLE_FEHLT) };
    let text = match std::fs::read_to_string(datei) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Err(QUELLE_FEHLT),
        Err(_) => return Err(QUELLE_UNGUELTIG),
    };
    // Der Fehlertext von toml zitiert die Zeile (Adresse, Benutzer): verworfen.
    let d: Datei = toml::from_str(&text).map_err(|_| QUELLE_UNGUELTIG)?;
    if d.konto.is_empty() {
        return Err(QUELLE_FEHLT);
    }
    let gueltig = |k: &Konto| !k.name.trim().is_empty() && !k.benutzer.is_empty() && !k.benutzer.contains(':') && schluessel::is_valid_name(&k.schluessel);
    if d.konto.len() > KONTEN_HOECHSTENS || !d.konto.iter().all(gueltig) {
        return Err(QUELLE_UNGUELTIG);
    }
    Ok(d.konto)
}

fn konto_abrufen(
    k: &Konto,
    tresor: &dyn Fn(&str) -> Option<Zeroizing<String>>,
    netz: &dyn Transport,
    ende: Instant,
) -> Result<Vec<PostfachZeile>, &'static str> {
    // Erst Eintrag und Adresse prüfen, dann das Passwort lesen (M3).
    if !k.schluessel.starts_with(SCHLUESSEL_VORSILBE) {
        return Err(SCHLUESSEL_FREMD);
    }
    let sitzung_ziel = url_pruefen(&k.session_url, None)?;
    let geheimnis = tresor(&schluessel::target_for(&k.schluessel)).filter(|g| !g.is_empty()).ok_or(SCHLUESSEL_FEHLT)?;
    let zugang = basic(&k.benutzer, &geheimnis);
    drop(geheimnis);

    let sitzung: Value = json_lesen(&aufrufen(netz, &sitzung_ziel, &zugang, None, ende)?)?;
    let s = sitzung_pruefen(&sitzung, &sitzung_ziel)?;
    let mut zeilen = Vec::new();
    for konto in &s.konten {
        let a = anfrage_posteingang(konto);
        let antwort = json_lesen(&aufrufen(netz, &s.api, &zugang, Some(&a), ende)?)?;
        let ids = methode(&antwort, "m", "Mailbox/query")?.get("ids").and_then(Value::as_array).ok_or(UNLESBAR)?;
        let posteingang = ids.first().and_then(Value::as_str).ok_or(KEIN_POSTEINGANG)?;
        let a = anfrage_mails(konto, posteingang);
        let antwort = json_lesen(&aufrufen(netz, &s.api, &zugang, Some(&a), ende)?)?;
        let liste = methode(&antwort, "g", "Email/get")?.get("list").and_then(Value::as_array).ok_or(UNLESBAR)?;
        zeilen.extend(liste.iter().map(zeile));
    }
    // Mehrere JMAP-Konten: zusammen, neueste zuerst (receivedAt ist UTC mit `Z`, der Text sortiert).
    zeilen.sort_by(|a, b| b.datum.cmp(&a.datum));
    zeilen.truncate(ZEILEN);
    Ok(zeilen)
}

/// `Basic <base64(benutzer:passwort)>`, nur in überschriebenem Speicher; die
/// Puffer sind vorab groß genug, damit kein Umzug eine Kopie zurücklässt.
fn basic(benutzer: &str, geheimnis: &str) -> Zeroizing<String> {
    let mut klar = Zeroizing::new(String::with_capacity(benutzer.len() + 1 + geheimnis.len()));
    klar.push_str(benutzer);
    klar.push(':');
    klar.push_str(geheimnis);
    // encode legt den Puffer gleich in voller Länge an.
    let kodiert = Zeroizing::new(base64::Engine::encode(&base64::engine::general_purpose::STANDARD, klar.as_bytes()));
    let mut wert = Zeroizing::new(String::with_capacity(6 + kodiert.len()));
    wert.push_str("Basic ");
    wert.push_str(&kodiert);
    wert
}

/// Ein Aufruf mit dem Rest der Zeit (höchstens `HTTP_HOECHSTENS`); nur Status 200 zählt.
fn aufrufen(netz: &dyn Transport, ziel: &Ziel, zugang: &str, anfrage: Option<&Value>, ende: Instant) -> Result<Vec<u8>, &'static str> {
    let rest = ende.saturating_duration_since(Instant::now());
    if rest.is_zero() {
        return Err(ZEIT);
    }
    if anfrage.is_some_and(|a| !nur_erlaubte_methoden(a)) {
        return Err(UNLESBAR);
    }
    let koerper = anfrage.map(|a| serde_json::to_vec(a).unwrap_or_default());
    let r = netz.senden(&Abruf { ziel, zugang, koerper: koerper.as_deref(), frist: rest.min(HTTP_HOECHSTENS) })?;
    match r.status {
        200 if r.koerper.len() <= ANTWORT_HOECHSTENS => Ok(r.koerper),
        200 => Err(ZU_GROSS),
        300..=399 => Err(WEITERLEITUNG),
        401 | 403 => Err(ZUGANG_ABGELEHNT),
        _ => Err(SERVER_FEHLER),
    }
}

fn json_lesen(koerper: &[u8]) -> Result<Value, &'static str> {
    serde_json::from_slice(koerper).map_err(|_| UNLESBAR)
}

/// Die Argumente der Antwort mit `id`; ein JMAP-Fehler oder eine andere Methode ist ein Fehler.
fn methode<'a>(antwort: &'a Value, id: &str, name: &str) -> Result<&'a Value, &'static str> {
    let eintrag = antwort
        .get("methodResponses")
        .and_then(Value::as_array)
        .and_then(|l| l.iter().find(|m| m.get(2).and_then(Value::as_str) == Some(id)))
        .ok_or(UNLESBAR)?;
    match eintrag.get(0).and_then(Value::as_str) {
        Some(n) if n == name => eintrag.get(1).ok_or(UNLESBAR),
        _ => Err(SERVER_FEHLER),
    }
}

/// Eine Mail aus `Email/get` als Zeile, gekürzt.
fn zeile(mail: &Value) -> PostfachZeile {
    let text = |feld: &str| mail.get(feld).and_then(Value::as_str).unwrap_or_default();
    let von = mail.get("from").and_then(Value::as_array).and_then(|l| l.first()).map_or(String::new(), |a| {
        let name = a.get("name").and_then(Value::as_str).map(str::trim).unwrap_or_default();
        let adresse = a.get("email").and_then(Value::as_str).unwrap_or_default();
        if name.is_empty() { adresse.to_string() } else { format!("{name} <{adresse}>") }
    });
    PostfachZeile {
        von: kuerzen(&von, VON_ZEICHEN),
        betreff: kuerzen(text("subject"), BETREFF_ZEICHEN),
        datum: kuerzen(text("receivedAt"), DATUM_ZEICHEN),
        vorschau: kuerzen(text("preview"), VORSCHAU_ZEICHEN),
        ungelesen: mail.get("keywords").and_then(|k| k.get("$seen")).and_then(Value::as_bool) != Some(true),
    }
}

/// Richtungs- und Nullbreite-Zeichen: U+202E etwa zeigt eine Absenderadresse
/// verdreht, und am Absender beurteilt der Inhaber die Mail.
fn unsichtbar(c: char) -> bool {
    matches!(
        c,
        '\u{061C}' | '\u{180E}' | '\u{200B}'..='\u{200F}' | '\u{202A}'..='\u{202E}' | '\u{2060}'..='\u{206F}' | '\u{FEFF}'
    )
}

/// Leerraum zu einem Leerzeichen, ohne Steuer-, Richtungs- und Nullbreite-Zeichen,
/// höchstens `hoechstens` Zeichen.
pub fn kuerzen(text: &str, hoechstens: usize) -> String {
    let mut aus = String::new();
    for (i, wort) in text.split_whitespace().enumerate() {
        if i > 0 {
            aus.push(' ');
        }
        aus.extend(wort.chars().filter(|c| !c.is_control() && !unsichtbar(*c)));
    }
    aus.chars().take(hoechstens).collect()
}

/// Läuft gerade ein Abruf? Der blockierende Abruf läuft nach der Frist des
/// Boten weiter; ein zweiter Klick soll dann keinen zweiten starten.
pub static LAEUFT_MERKER: AtomicBool = AtomicBool::new(false);

/// Hält den Merker, bis der Abruf endet (auch bei einer Panik).
pub struct Belegt(&'static AtomicBool);

impl Drop for Belegt {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

/// Setzt den Merker, wenn er frei ist; sonst `None`.
pub fn belegen(merker: &'static AtomicBool) -> Option<Belegt> {
    merker.compare_exchange(false, true, Ordering::Acquire, Ordering::Relaxed).ok().map(|_| Belegt(merker))
}
