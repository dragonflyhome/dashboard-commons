//! Ein neues Projekt vom Dashboard aus anlegen: die gemeinsame Prüfung für
//! Dienst (`api::projekt_anlegen`) und Bote (`bote::projekt_anlegen`), ohne
//! Plattform und ohne Zustand des Dienstes. Dazu die zwei Texte, die der Bote
//! schreibt: `projekt.toml` (über den Vertragstyp, nie zusammengesetzt) und die
//! um den Slug ergänzte `data/schwerpunkte.toml` (genau eine Zeile geändert).
//!
//! Beide Seiten prüfen mit derselben Funktion [`pruefen`]: Der Dienst vorab
//! mit seinem Lesestand, der Bote noch einmal mit dem, was er selbst von der
//! Platte liest. Erst die Prüfung des Boten zählt.

use serde::{Deserialize, Serialize};

use crate::inhalt::{assets, seite};
use crate::quellen::Quellen;
use crate::vertrag::lesen::toml_lesen;
use crate::vertrag::projekt::{Projekt, SCHEMA, Status};
use crate::vertrag::schwerpunkte::{SONSTIGES, Schwerpunkte};

/// Höchstlänge des Titels in Zeichen.
pub const TITEL_HOECHSTENS: usize = 200;
/// Höchstlänge der Kurzbeschreibung in Zeichen.
pub const SUMMARY_HOECHSTENS: usize = 400;
/// `order` eines neuen Projekts: hinten auf der Startseite, bis jemand umsortiert.
pub const ORDER_NEU: i32 = 900;
/// Slugs, die nie ein neues Projekt bekommen ([`Schwerpunkte::hauptsitzung`] kommt dazu).
pub const RESERVIERT: [&str; 1] = ["dashboard"];

/// Was der Inhaber im Formular angibt (Körper von `POST /api/projects` und
/// Inhalt der Bote-Anfrage `projekt_anlegen`). Kein Pfad: Wohin geschrieben
/// wird, bestimmt allein der Bote.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Eingabe {
    pub slug: String,
    pub titel: String,
    pub summary: String,
    pub schwerpunkt: String,
}

/// Sätze, die der Aufrufer auch selbst braucht.
pub const SATZ_QUELLEN_UNLESBAR: &str =
    "Die Inhaltsquellen lassen sich gerade nicht ganz lesen; ob die Kennung frei ist, ist darum unklar. Bitte gleich noch einmal.";

fn text_pruefen(wort: &str, wert: &str, max: usize) -> Result<(), String> {
    if wert.is_empty() {
        return Err(format!("{wort} fehlt."));
    }
    if wert.chars().count() > max {
        return Err(format!("{wort} ist zu lang: höchstens {max} Zeichen."));
    }
    if wert.chars().any(char::is_control) {
        return Err(format!("{wort} enthält unsichtbare Steuerzeichen; bitte nur normalen Text in einer Zeile schreiben."));
    }
    // U+2028/U+2029 sind keine Steuerzeichen (Kategorie Zl/Zp), brechen aber Zeilen um.
    if wert.chars().any(|c| crate::api::aufgaben::ist_formatzeichen(c) || c == '\u{2028}' || c == '\u{2029}') {
        return Err(format!("{wort} {}", crate::api::aufgaben::SATZ_FORMATZEICHEN));
    }
    Ok(())
}

/// Nur die Form der Eingabe (ohne Blick auf Platte oder Schwerpunkte):
/// Slug, Titel und Kurzbeschreibung. Gibt die Eingabe mit getrimmten Texten zurück; den Schwerpunkt
/// nicht, er muss genau einem Namen der Datei gleichen.
pub fn form_pruefen(e: &Eingabe) -> Result<Eingabe, String> {
    let slug = e.slug.trim();
    if !seite::is_valid_slug(slug) || assets::ist_geraetename(slug) {
        return Err(format!(
            "Die Kennung „{}“ geht nicht: nur Kleinbuchstaben, Ziffern und Bindestriche, höchstens 64 Zeichen, nicht mit einem Bindestrich vorn, kein Gerätename wie con oder nul.",
            e.slug.chars().take(64).collect::<String>()
        ));
    }
    let titel = e.titel.trim();
    let summary = e.summary.trim();
    text_pruefen("Der Titel", titel, TITEL_HOECHSTENS)?;
    text_pruefen("Die Kurzbeschreibung", summary, SUMMARY_HOECHSTENS)?;
    Ok(Eingabe { slug: slug.to_string(), titel: titel.to_string(), summary: summary.to_string(), schwerpunkt: e.schwerpunkt.clone() })
}

/// Die ganze Prüfung: Form, reservierte Namen, Slug frei in jeder Quelle, im
/// Archiv und in jeder Liste der Schwerpunkte, Schwerpunkt vorhanden und
/// eindeutig. `schwerpunkte_text` ohne oder mit BOM. Gibt die getrimmte
/// Eingabe und die gelesenen Schwerpunkte zurück.
pub fn pruefen(e: &Eingabe, quellen: &Quellen, schwerpunkte_text: &str) -> Result<(Eingabe, Schwerpunkte), String> {
    let e = form_pruefen(e)?;
    let s =
        Schwerpunkte::lesen(schwerpunkte_text).map_err(|f| format!("data/schwerpunkte.toml lässt sich nicht lesen ({f}); ein Chat muss das erst richten."))?;
    if RESERVIERT.contains(&e.slug.as_str()) || s.hauptsitzung.as_deref() == Some(e.slug.as_str()) {
        return Err(format!("Die Kennung „{}“ ist reserviert; bitte eine andere wählen.", e.slug));
    }
    if !quellen.unlesbar.is_empty() || !quellen.archiv_unlesbar.is_empty() {
        return Err(SATZ_QUELLEN_UNLESBAR.to_string());
    }
    if quellen.alle_projekte().contains_key(&e.slug) || s.schwerpunkt.iter().any(|p| p.projekte.contains(&e.slug)) {
        return Err(format!(
            "Ein Projekt „{}“ gibt es schon (auch im Archiv oder in einer Liste der Schwerpunkte zählt es); bitte eine andere Kennung wählen.",
            e.slug
        ));
    }
    match s.schwerpunkt.iter().filter(|p| p.name == e.schwerpunkt).count() {
        1 => {}
        0 if e.schwerpunkt == SONSTIGES => return Err(format!("„{SONSTIGES}“ ist kein eigener Schwerpunkt; bitte einen aus der Liste wählen.")),
        0 => {
            return Err(format!("Einen Schwerpunkt „{}“ gibt es nicht; bitte einen aus der Liste wählen.", e.schwerpunkt.chars().take(80).collect::<String>()));
        }
        _ => return Err(format!("Den Schwerpunkt „{}“ gibt es in data/schwerpunkte.toml doppelt; ein Chat muss das erst richten.", e.schwerpunkt)),
    }
    Ok((e, s))
}

/// Der Ziel-Slug der Hauptsitzung, wenn er gesetzt und ein gültiger Slug ist.
pub fn hauptsitzung(s: &Schwerpunkte) -> Option<&str> {
    s.hauptsitzung.as_deref().filter(|h| seite::is_valid_slug(h))
}

/// `projekt.toml` für eine geprüfte Eingabe: aus [`Projekt`] über den
/// Serialisierer, nur `schema`, `title`, `status = "geplant"`, `summary`,
/// `order`. Danach mit dem Vertrag wieder gelesen und verglichen.
pub fn projekt_toml(e: &Eingabe) -> Result<String, String> {
    let p = Projekt {
        schema: SCHEMA,
        title: e.titel.clone(),
        status: Status::Geplant,
        archiviert_seit: None,
        summary: e.summary.clone(),
        order: ORDER_NEU,
        chat: None,
        backup: None,
        backup_note: String::new(),
        vorschau: None,
        open: Vec::new(),
        seiten: Vec::new(),
        links: Vec::new(),
        repos: Vec::new(),
        checks: Vec::new(),
        processes: Vec::new(),
    };
    let fehler = |w: &str| format!("projekt.toml ließ sich nicht bilden ({w}).");
    let mut tabelle = toml::Table::try_from(&p).map_err(|e| fehler(&e.to_string()))?;
    tabelle.retain(|k, _| matches!(k, "schema" | "title" | "status" | "summary" | "order"));
    let text = toml::to_string(&tabelle).map_err(|e| fehler(&e.to_string()))?;
    let zurueck: Projekt = toml_lesen("projekt.toml", &text).map_err(|e| fehler(&e.to_string()))?;
    zurueck.pruefen().map_err(|m| fehler(&m.text))?;
    if zurueck != p {
        return Err(fehler("wieder gelesen nicht gleich"));
    }
    Ok(text)
}

/// Ist die Zeile ein Tabellenkopf `[[schwerpunkt]]` (Leerzeichen und Kommentar egal)?
fn ist_schwerpunkt_kopf(zeile: &str) -> bool {
    let ohne_kommentar = zeile.split('#').next().unwrap_or("");
    ohne_kommentar.chars().filter(|c| !c.is_whitespace()).collect::<String>() == "[[schwerpunkt]]"
}

/// Beginnt mit dieser Zeile irgendein Tabellenkopf?
fn ist_kopf(zeile: &str) -> bool {
    zeile.trim_start().starts_with('[')
}

/// Ist die Zeile `projekte = …`?
fn ist_projekte_zeile(zeile: &str) -> bool {
    zeile.trim_start().strip_prefix("projekte").is_some_and(|r| r.trim_start().starts_with('='))
}

/// Stelle des ersten `]` hinter `start` außerhalb von Zeichenketten; `None`: nicht in dieser Zeile.
fn schliessende_klammer(zeile: &str, start: usize) -> Option<usize> {
    let mut in_text: Option<char> = None;
    let mut maskiert = false;
    for (i, c) in zeile[start..].char_indices() {
        match in_text {
            Some('"') if maskiert => maskiert = false,
            Some('"') if c == '\\' => maskiert = true,
            Some(q) if c == q => in_text = None,
            Some(_) => {}
            None if c == '"' || c == '\'' => in_text = Some(c),
            None if c == '#' => return None,
            None if c == ']' => return Some(start + i),
            None => {}
        }
    }
    None
}

/// Hängt `slug` an die Liste `projekte` des Schwerpunkts `name` an und ändert
/// sonst nichts (Zeilenenden bleiben, ein BOM vorn auch). Die Liste muss in
/// einer Zeile stehen. Probe: neu gelesen ist es genau der alte Stand plus der
/// Slug am Ende dieses einen Schwerpunkts.
pub fn schwerpunkt_anhaengen(text: &str, name: &str, slug: &str) -> Result<String, String> {
    let (bom, rumpf) = match text.strip_prefix('\u{feff}') {
        Some(r) => ("\u{feff}", r),
        None => ("", text),
    };
    let alt = Schwerpunkte::lesen(rumpf).map_err(|f| format!("data/schwerpunkte.toml lässt sich nicht lesen ({f})."))?;
    let treffer: Vec<usize> = alt.schwerpunkt.iter().enumerate().filter(|(_, s)| s.name == name).map(|(i, _)| i).collect();
    let i = match treffer[..] {
        [i] => i,
        [] => return Err(format!("Einen Schwerpunkt „{name}“ gibt es nicht.")),
        _ => return Err(format!("Den Schwerpunkt „{name}“ gibt es in data/schwerpunkte.toml doppelt; ein Chat muss das erst richten.")),
    };
    let zeilen: Vec<&str> = rumpf.split_inclusive('\n').collect();
    let koepfe: Vec<usize> = zeilen.iter().enumerate().filter(|(_, z)| ist_schwerpunkt_kopf(z)).map(|(n, _)| n).collect();
    if koepfe.len() != alt.schwerpunkt.len() {
        return Err("data/schwerpunkte.toml hat eine Form, die das Dashboard nicht sicher ergänzen kann (Köpfe `[[schwerpunkt]]` nicht eindeutig); ein Chat muss den Eintrag ergänzen.".to_string());
    }
    let von = koepfe[i] + 1;
    let bis = zeilen.iter().enumerate().skip(von).find(|(_, z)| ist_kopf(z)).map_or(zeilen.len(), |(n, _)| n);
    let kandidaten: Vec<usize> = (von..bis).filter(|&n| ist_projekte_zeile(zeilen[n])).collect();
    let n = match kandidaten[..] {
        [n] => n,
        [] => return Err(format!("Beim Schwerpunkt „{name}“ fehlt die Zeile `projekte = [ … ]`; ein Chat muss sie erst ergänzen.")),
        _ => return Err(format!("Beim Schwerpunkt „{name}“ steht `projekte` mehrmals; ein Chat muss das erst richten.")),
    };
    let zeile = zeilen[n];
    let auf =
        zeile.find('=').map(|g| g + 1).filter(|&g| zeile[g..].trim_start().starts_with('[')).map(|g| g + zeile[g..].len() - zeile[g..].trim_start().len());
    let Some(auf) = auf else {
        return Err(format!("Beim Schwerpunkt „{name}“ ist `projekte` keine Liste in einer Zeile; ein Chat muss den Eintrag ergänzen."));
    };
    let Some(zu) = schliessende_klammer(zeile, auf + 1) else {
        return Err(format!("Beim Schwerpunkt „{name}“ steht die Liste `projekte` über mehrere Zeilen; ein Chat muss den Eintrag ergänzen."));
    };
    let innen = &zeile[auf + 1..zu];
    let kern = innen.trim_end();
    let rest = &innen[kern.len()..];
    let wert = toml::Value::String(slug.to_string()).to_string();
    let neu_innen = if kern.trim().is_empty() {
        format!("{wert}{rest}")
    } else if kern.ends_with(',') {
        format!("{kern} {wert}{rest}")
    } else {
        format!("{kern}, {wert}{rest}")
    };
    let neue_zeile = format!("{}{}{}", &zeile[..=auf], neu_innen, &zeile[zu..]);
    let mut neu = String::with_capacity(text.len() + wert.len() + 2);
    neu.push_str(bom);
    for (m, z) in zeilen.iter().enumerate() {
        neu.push_str(if m == n { &neue_zeile } else { z });
    }
    let mut erwartet = alt;
    erwartet.schwerpunkt[i].projekte.push(slug.to_string());
    match Schwerpunkte::lesen(&neu[bom.len()..]) {
        Ok(gelesen) if gelesen == erwartet => Ok(neu),
        _ => {
            Err(format!("Die ergänzte data/schwerpunkte.toml wäre nicht genau die alte plus „{slug}“; nichts geschrieben. Ein Chat muss den Eintrag ergänzen."))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SP: &str = "hauptsitzung = \"zentrale\"\n\n[[schwerpunkt]]\nname = \"Arbeit\"\nreihenfolge = 1\nprojekte = [\"alt-a\"]\n\n\
                      [[schwerpunkt]]\nname = \"Garten\"\nreihenfolge = 2\nprojekte = []\n";

    fn eingabe(slug: &str) -> Eingabe {
        Eingabe { slug: slug.into(), titel: " Ein Titel ".into(), summary: "Kurz.".into(), schwerpunkt: "Garten".into() }
    }

    /// Ein Ordner mit Projekten, einem Archiv und einer zweiten Quelle.
    fn quellen(name: &str) -> (std::path::PathBuf, Quellen) {
        let w = std::env::temp_dir().join(format!("dashboard-anlegen-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&w);
        for d in ["eins/da", "eins/_archiv/ruht", "zwei/drueben"] {
            std::fs::create_dir_all(w.join(d)).unwrap();
        }
        let q = Quellen::aus_liste(vec![w.join("eins"), w.join("zwei")]);
        (w, q)
    }

    #[test]
    fn form_weist_ab_was_kein_slug_oder_text_ist() {
        for slug in ["_x", "-x", "", "A", "a b", "con", "com1", "lpt9", "nul", "x/y", &"a".repeat(65)] {
            assert!(form_pruefen(&eingabe(slug)).is_err(), "{slug}");
        }
        let gut = form_pruefen(&eingabe(" neu-1 ")).unwrap();
        assert_eq!((gut.slug.as_str(), gut.titel.as_str()), ("neu-1", "Ein Titel"));
        for (titel, summary) in [
            ("x".repeat(201), "s".to_string()),
            ("t".into(), "s".repeat(401)),
            ("".into(), "s".into()),
            ("t".into(), "   ".into()),
            ("a\nb".into(), "s".into()),
            ("t".into(), "a\u{7}b".into()),
            ("a\u{202E}b".into(), "s".into()),
            ("a\u{200B}b".into(), "s".into()),
            ("t".into(), "a\u{2028}b".into()),
            ("t".into(), "a\u{2029}b".into()),
        ] {
            let e = Eingabe { titel, summary, ..eingabe("neu") };
            assert!(form_pruefen(&e).is_err(), "{e:?}");
        }
        assert!(form_pruefen(&Eingabe { titel: "x".repeat(200), summary: "ä".repeat(400), ..eingabe("neu") }).is_ok(), "Grenzen zählen Zeichen");
    }

    #[test]
    fn belegt_reserviert_und_schwerpunkt() {
        let (w, q) = quellen("belegt");
        assert!(pruefen(&eingabe("frei"), &q, SP).is_ok());
        for slug in ["da", "ruht", "drueben", "alt-a", "dashboard", "zentrale"] {
            let f = pruefen(&eingabe(slug), &q, SP).unwrap_err();
            assert!(f.contains(slug), "{slug}: {f}");
        }
        for name in ["Gibt es nicht", SONSTIGES] {
            assert!(pruefen(&Eingabe { schwerpunkt: name.into(), ..eingabe("frei") }, &q, SP).is_err(), "{name}");
        }
        let doppelt = format!("{SP}\n[[schwerpunkt]]\nname = \"Garten\"\nreihenfolge = 3\n");
        assert!(pruefen(&eingabe("frei"), &q, &doppelt).unwrap_err().contains("doppelt"));
        assert!(pruefen(&eingabe("frei"), &q, "kaputt = [").is_err());
        assert!(pruefen(&eingabe("frei"), &q, &format!("\u{feff}{SP}")).is_ok(), "BOM");
        let (_, s) = pruefen(&eingabe("frei"), &q, SP).unwrap();
        assert_eq!(hauptsitzung(&s), Some("zentrale"));
        assert_eq!(hauptsitzung(&Schwerpunkte { hauptsitzung: Some("Nicht gültig".into()), ..s }), None);
        let _ = std::fs::remove_dir_all(&w);
    }

    #[test]
    fn projekt_toml_ueber_den_vertrag() {
        for titel in [r#"a"b\c"#, "x'''y", r#"x"""y"#, "Ümläut – „Zitat“"] {
            let e = Eingabe { titel: titel.into(), summary: format!("{titel} summary"), ..eingabe("neu") };
            let text = projekt_toml(&e).unwrap();
            let p: Projekt = toml_lesen("projekt.toml", &text).unwrap();
            assert_eq!((p.title.as_str(), p.summary.clone(), p.status, p.order, p.schema), (titel, format!("{titel} summary"), Status::Geplant, 900, 3));
            assert!(p.chat.is_none() && p.backup.is_none());
            let schluessel: Vec<String> = toml::from_str::<toml::Table>(&text).unwrap().keys().cloned().collect();
            assert_eq!(schluessel, ["schema", "title", "status", "summary", "order"], "{text}");
        }
    }

    #[test]
    fn anhaengen_genau_eine_zeile() {
        let neu = schwerpunkt_anhaengen(SP, "Garten", "neu").unwrap();
        assert_eq!(neu, SP.replace("projekte = []", "projekte = [\"neu\"]"));
        let neu = schwerpunkt_anhaengen(SP, "Arbeit", "neu").unwrap();
        assert_eq!(neu, SP.replace("[\"alt-a\"]", "[\"alt-a\", \"neu\"]"));
        // Komma am Ende, Kommentar hinter `]`, `]` in einer Zeichenkette, Leerzeichen innen.
        for (vorher, nachher) in [
            ("projekte = [\"a\",]", "projekte = [\"a\", \"neu\"]"),
            ("projekte = [ \"a\", ]", "projekte = [ \"a\", \"neu\" ]"),
            ("projekte = [] # leer]", "projekte = [\"neu\"] # leer]"),
            ("projekte = [\"a]b\"] # x", "projekte = [\"a]b\", \"neu\"] # x"),
            ("projekte=[ ]", "projekte=[\"neu\" ]"),
        ] {
            let t = format!("[[schwerpunkt]]\nname = \"A\"\nreihenfolge = 1\n{vorher}\n");
            assert_eq!(schwerpunkt_anhaengen(&t, "A", "neu").unwrap(), t.replace(vorher, nachher), "{vorher}");
        }
        // Zeilenenden CRLF und BOM bleiben.
        let crlf = format!("\u{feff}{}", SP.replace('\n', "\r\n"));
        let neu = schwerpunkt_anhaengen(&crlf, "Garten", "neu").unwrap();
        assert_eq!(neu, crlf.replace("projekte = []", "projekte = [\"neu\"]"));
    }

    #[test]
    fn anhaengen_bricht_ab() {
        let fall = |rumpf: &str| schwerpunkt_anhaengen(&format!("[[schwerpunkt]]\nname = \"A\"\nreihenfolge = 1\n{rumpf}"), "A", "neu");
        assert!(fall("projekte = [\n  \"a\",\n]\n").unwrap_err().contains("mehrere Zeilen"));
        assert!(fall("").unwrap_err().contains("fehlt die Zeile"));
        assert!(fall("projekte = [] \n").is_ok());
        let doppelt = "[[schwerpunkt]]\nname = \"A\"\nreihenfolge = 1\nprojekte = []\n[[schwerpunkt]]\nname = \"A\"\nreihenfolge = 2\nprojekte = []\n";
        assert!(schwerpunkt_anhaengen(doppelt, "A", "neu").unwrap_err().contains("doppelt"));
        assert!(schwerpunkt_anhaengen(SP, "Fehlt", "neu").is_err());
    }
}
