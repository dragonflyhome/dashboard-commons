//! Vertrag „ein Helfer je System“, Fassung 1: der Katalog der Arten. Je System gibt es eine
//! geschlossene Liste der Arten, die sein Helfer erledigt (unter Windows die Anfragen an den
//! Boten, `Anfrage::eintrag`); jede Art mit Eintrag beschreibt sich mit denselben sechs Angaben.
//! Plattformfrei und öffentlich, damit ein Projekt, das den Kern als Bibliothek einbindet, seine
//! eigene Liste in derselben Form führt und mit [`katalog_pruefen`] prüft. Geht nicht an die
//! Oberfläche (kein TypeScript). Am Drahtformat ändert der Katalog nichts.

use std::collections::BTreeSet;
use std::time::Duration;

/// Wer eine Art erteilen darf.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Ausloeser {
    /// Eine Person, etwa mit einem Klick im Dashboard.
    Mensch,
    /// Das Dashboard selbst, ohne Zutun einer Person (Takt, Wache, Bau).
    Dashboard,
}

/// Höchstlänge eines Namens im Katalog.
pub const NAME_HOECHSTENS: usize = 60;

/// Die Angaben zu einer Art.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Katalogeintrag {
    /// Name der Art im Drahtformat: `^[a-z0-9_]+(\.[a-z0-9_]+){0,2}$`, höchstens
    /// [`NAME_HOECHSTENS`] Zeichen.
    pub name: &'static str,
    /// Wer die Art erteilen darf; nie leer.
    pub ausloeser: &'static [Ausloeser],
    /// Darf derselbe Auftrag ein zweites Mal laufen, ohne Schaden? Nein heißt: nach der
    /// Übernahme keine Neuvergabe.
    pub wiederholbar: bool,
    /// So lange darf der Helfer arbeiten; der Kern wartet etwas länger. Größer als null.
    pub zeitlimit: Duration,
    /// Spricht der Helfer für diese Art selbst mit etwas außerhalb des Rechners? Gemeint ist,
    /// mit wem der Helfer spricht, nicht wohin das System Daten später trägt.
    pub aussen: bool,
    /// Wird ein Auftrag dieser Art als Vorgang sichtbar?
    pub vorgang: bool,
}

/// Passt der Name zum Muster `^[a-z0-9_]+(\.[a-z0-9_]+){0,2}$` und ist er höchstens
/// [`NAME_HOECHSTENS`] Zeichen lang?
pub fn name_gueltig(name: &str) -> bool {
    let teile: Vec<&str> = name.split('.').collect();
    name.len() <= NAME_HOECHSTENS
        && teile.len() <= 3
        && teile.iter().all(|t| !t.is_empty() && t.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_'))
}

/// Prüft eine Liste von Einträgen: Muster und Länge des Namens, keine doppelten Namen,
/// mindestens ein Auslöser, Zeitlimit größer als null. Gibt alle Verstöße zurück, je einen Satz.
pub fn katalog_pruefen(eintraege: &[Katalogeintrag]) -> Result<(), Vec<String>> {
    let mut fehler = Vec::new();
    let mut gesehen = BTreeSet::new();
    for e in eintraege {
        let name = if e.name.is_empty() { "(ohne Namen)".to_string() } else { format!("„{}“", e.name) };
        if !name_gueltig(e.name) {
            fehler.push(format!("{name}: Der Name passt nicht zum Muster oder ist länger als {NAME_HOECHSTENS} Zeichen."));
        }
        if !gesehen.insert(e.name) {
            fehler.push(format!("{name}: Der Name steht doppelt im Katalog."));
        }
        if e.ausloeser.is_empty() {
            fehler.push(format!("{name}: Es fehlt ein Auslöser."));
        }
        if e.zeitlimit.is_zero() {
            fehler.push(format!("{name}: Das Zeitlimit ist null."));
        }
    }
    if fehler.is_empty() { Ok(()) } else { Err(fehler) }
}

#[cfg(test)]
mod tests {
    use super::*;

    const RICHTIG: Katalogeintrag = Katalogeintrag {
        name: "kalender.eintragen",
        ausloeser: &[Ausloeser::Mensch],
        wiederholbar: false,
        zeitlimit: Duration::from_secs(30),
        aussen: false,
        vorgang: true,
    };

    #[test]
    fn namen_an_den_raendern() {
        for gut in ["hallo", "bau", "tresor_info", "kalender.eintragen", "a.b.c", "x2_y.z9", &"a".repeat(NAME_HOECHSTENS)] {
            assert!(name_gueltig(gut), "{gut}");
        }
        let zu_lang = "a".repeat(NAME_HOECHSTENS + 1);
        for falsch in ["", "Hallo", "a..b", ".a", "a.", "a.b.c.d", "a-b", "ä", "a b", zu_lang.as_str()] {
            assert!(!name_gueltig(falsch), "{falsch}");
        }
    }

    #[test]
    fn pruefung_findet_jeden_verstoss() {
        assert_eq!(katalog_pruefen(&[RICHTIG]), Ok(()));
        assert_eq!(katalog_pruefen(&[]), Ok(()));
        let falsch = [
            Katalogeintrag { name: "Kalender", ..RICHTIG },
            Katalogeintrag { name: "leer", ausloeser: &[], ..RICHTIG },
            Katalogeintrag { name: "null", zeitlimit: Duration::ZERO, ..RICHTIG },
            RICHTIG,
            RICHTIG,
        ];
        let f = katalog_pruefen(&falsch).unwrap_err();
        assert_eq!(f.len(), 4, "{f:?}");
        for teil in [
            "„Kalender“: Der Name passt nicht",
            "„leer“: Es fehlt ein Auslöser",
            "„null“: Das Zeitlimit ist null",
            "„kalender.eintragen“: Der Name steht doppelt",
        ] {
            assert!(f.iter().any(|s| s.starts_with(teil)), "{teil}: {f:?}");
        }
        // Mehrere Verstöße in einem Eintrag: jeder einzeln; ein leerer Name heißt „(ohne Namen)“.
        let alles_falsch = Katalogeintrag { name: "", ausloeser: &[], zeitlimit: Duration::ZERO, ..RICHTIG };
        let f = katalog_pruefen(&[alles_falsch]).unwrap_err();
        assert_eq!(f.len(), 3, "{f:?}");
        assert!(f.iter().all(|s| s.starts_with("(ohne Namen): ")), "{f:?}");
    }
}
