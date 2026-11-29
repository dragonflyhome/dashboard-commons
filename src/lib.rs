//! Lokales Dashboard: PC-Status und Projektübersicht im Browser.
//!
//! Die Bibliothek hinter beiden Programmen: `dashboard.exe` (Server, Start in
//! `main.rs`) und `dashboard-bote.exe` (der Bote unter dem Konto des Inhabers, Start in
//! `bin/dashboard-bote.rs`). Beide teilen die Module hier.
//!
//! Zusammenbau in `app.rs`, Fehlertyp in `fehler.rs`, Inhalt (Projektseiten,
//! Bausteine) in `inhalt/`, JSON-API in `api/`, PC-Messung in `pc/`,
//! Oberfläche (web/build) in `oberflaeche.rs`, Befehle ohne Server
//! (`dashboard pruefe …`) in `werkzeug/`, Aufrufe, Einstellungsdatei,
//! Protokoll und Windows-Dienst in `dienst/`, Pipe, Aufgaben und Client des
//! Boten in `bote/`, die Rechnung für „Anstehend“ (Etappe A1) in `anstehend.rs`,
//! das Register der Backend-Module der Projekte (Etappe 4b) in `projekte/`,
//! die einzige Anmeldestelle der Module ([`starten`], Umzug des Inhalts) in `start.rs`,
//! Passkey und JWT für andere Windows-Konten (Etappe 7c) in `passkey/`,
//! mehrere Inhaltsquellen (`DASHBOARD_PROJECTS_DIR` als Liste, Etappe 4b) in `quellen.rs`,
//! Ereignisse mit Bereich (Datenspeicher, PC-Benutzerdaten, docs/; Live-Lücken) in `aenderungen.rs`,
//! das Verbergen von Profilpfad und Benutzername in allem, was hinausgeht, in `datenschutz.rs`,
//! der Stop-Hook der Chats (`dashboard herzschlag`) in `herzschlag/`,
//! die Fassungen aus dem beim Bau eingebetteten Changelog in `fassungen.rs`.
//!
//! Für eine Zusammenbau-Kiste genügen [`starten`] und [`eintrag`]:
//! `std::process::exit(dashboard::starten(vec![dashboard::eintrag(projekt_x::X)]))`.

pub mod aenderungen;
pub mod anmeldung;
pub mod anstehend;
pub mod api;
pub mod app;
#[cfg(test)]
mod archiv_test;
pub mod backlog;
pub mod baumeister;
pub mod baustand;
#[cfg(test)]
mod blickort_test;
pub mod bote;
pub mod datenschutz;
pub mod dienst;
pub mod fassungen;
pub mod fehler;
#[cfg(test)]
mod frei_test;
pub mod fristen;
pub mod git;
pub mod git_zwischenspeicher;
#[cfg(test)]
mod gruppen_test;
#[cfg(any(unix, test))]
pub mod helfer;
pub mod herzschlag;
pub mod inhalt;
pub mod kalender;
#[cfg(any(unix, test))]
pub mod kanal;
pub mod meldungen;
pub mod oberflaeche;
pub mod oeffnen;
pub mod passkey;
pub mod pc;
pub mod plan;
pub mod projekte;
pub mod projektverlauf;
pub mod quellen;
#[cfg(test)]
mod schleusen_test;
pub mod schluessel;
pub mod sicherheit;
pub mod speicher;
pub mod start;
#[cfg(all(test, unix))]
mod test_allein;
#[cfg(unix)]
pub mod unix;
#[cfg(any(unix, test))]
pub mod verblendung;
pub mod vertrag;
pub mod werkzeug;

pub use projekte::{ModulEintrag, eintrag};
pub use start::starten;

/// Umgebungsvariable: gesetzt (etwa `1`), schlägt ein Test fehl, statt sich zu
/// überspringen, wenn ein Werkzeug fehlt (Node, npm, Module, Bau der Oberfläche).
pub const TESTS_VOLL: &str = "DASHBOARD_TESTS_VOLL";

/// Für Tests, die ein Werkzeug brauchen: meldet „ÜBERSPRUNGEN“ (sichtbar mit
/// `--nocapture`) und gibt `true` zurück. Mit [`TESTS_VOLL`] schlägt der
/// Test stattdessen fehl, damit ein übersprungener Test nie als bestanden
/// zählt (Abnahme 4c, Auflage). `true` heißt: jetzt `return`.
#[doc(hidden)]
pub fn ueberspringen(grund: &str) -> bool {
    if std::env::var_os(TESTS_VOLL).is_some() {
        panic!("{grund} ({TESTS_VOLL} ist gesetzt: kein Test wird übersprungen)");
    }
    eprintln!("ÜBERSPRUNGEN: {grund}");
    true
}

/// Zeitgrenze für Tests, die „schnell“ prüfen: `streng` im normalen Lauf,
/// `voll` mit [`TESTS_VOLL`]. Dort laufen alle Tests (auch Bauten mit npm und
/// PowerShell) gleichzeitig; einzelne Messungen streuen dann, ohne dass der
/// Code langsamer ist (Entscheidung, kleinkram_4).
#[doc(hidden)]
pub fn zeitgrenze(streng: std::time::Duration, voll: std::time::Duration) -> std::time::Duration {
    if std::env::var_os(TESTS_VOLL).is_some() { voll } else { streng }
}

/// Für Tests: der Paketordner des laufenden `cargo test`, aus
/// CARGO_MANIFEST_DIR zur Laufzeit. `env!` hielte den Ordner beim Bauen fest:
/// Teilen sich Arbeitskopien einen Bauordner, nimmt cargo ein Testprogramm aus
/// einer anderen, vielleicht gelöschten Kopie, und es schriebe dorthin.
#[doc(hidden)]
pub fn paket_ordner() -> std::path::PathBuf {
    std::env::var_os("CARGO_MANIFEST_DIR").map(std::path::PathBuf::from).unwrap_or_else(|| panic!("CARGO_MANIFEST_DIR fehlt: den Test mit cargo test starten."))
}

#[cfg(test)]
#[test]
fn paket_ordner_folgt_der_variablen() {
    let gesetzt = std::path::PathBuf::from(std::env::var_os("CARGO_MANIFEST_DIR").unwrap());
    assert_eq!(paket_ordner(), gesetzt);
    assert!(std::fs::read_to_string(gesetzt.join("Cargo.toml")).unwrap().contains("name = \"dashboard\""));
}
