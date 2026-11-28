//! Tests zu Kalender 7c-2: „heute“ gilt am Blickort. Der Heimatort liegt in
//! Pago Pago (UTC−11), Blickorte in Kiritimati (UTC+14), Sydney (UTC+10/+11)
//! und Auckland. Erwartete Tage werden vor und nach dem Aufruf
//! gerechnet; fällt Mitternacht dazwischen, prüft der Test nichts.
//!
//! Alle Orte sind öffentliche Stadtlagen, Titel und Fristen erfunden.

use std::path::PathBuf;

use axum::body::Body;
use axum::http::{Method, Request, StatusCode};
use chrono::{Local, NaiveDate, Utc};
use http_body_util::BodyExt;
use serde_json::Value;
use tower::ServiceExt;

use crate::app::{AppState, router, router_angemeldet};
use crate::kalender::orte::Orte;
use crate::sicherheit::{FREIER_KANAL, oeffentlich};

const STANDORTE: &str = "[[standort]]\nkennung = \"heimat\"\ntitel = \"Heimat\"\nbreite = -14.3\nlaenge = -170.7\nherkunft = \"stadt\"\nzeitzone = \"Pacific/Pago_Pago\"\nheimat = true\n\n\
                         [[standort]]\nkennung = \"sydney\"\ntitel = \"Sydney\"\nbreite = -33.9\nlaenge = 151.2\nherkunft = \"stadt\"\nzeitzone = \"Australia/Sydney\"\n\n\
                         [[standort]]\nkennung = \"kiritimati\"\ntitel = \"Kiritimati\"\nbreite = 1.9\nlaenge = -157.5\nherkunft = \"stadt\"\nzeitzone = \"Pacific/Kiritimati\"\n\n\
                         [[standort]]\nkennung = \"auckland\"\ntitel = \"Auckland\"\nbreite = -36.8\nlaenge = 174.8\nherkunft = \"stadt\"\nzeitzone = \"Pacific/Auckland\"\n\n\
                         [[standort]]\nkennung = \"fern\"\ntitel = \"Fern\"\nbreite = -23.5\nlaenge = -46.6\nherkunft = \"stadt\"\nversatz = \"-03:00\"\n";

/// Zwei Einträge von Hand, am 14. und am 15. Oktober (Genauigkeit Tag).
const PC: &str = "[[history]]\nkennung = \"vortag\"\ndate = \"2026-10-14\"\ntitle = \"Vortag\"\nnote = \"a\"\n\n\
                  [[history]]\nkennung = \"tag\"\ndate = \"2026-10-15\"\ntitle = \"Tag\"\nnote = \"b\"\n";

/// Ein eigener Inhaltsordner mit den Orten und einem Projekt `probe`; verschwindet mit dem Wächter.
struct Probe {
    wurzel: PathBuf,
}

impl Drop for Probe {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.wurzel);
    }
}

impl Probe {
    fn neu(name: &str) -> Self {
        let wurzel = std::env::temp_dir().join(format!("dashboard-test-{}-blickort-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&wurzel);
        let kalender = wurzel.join("projects").join("kalender");
        std::fs::create_dir_all(kalender.join("daten")).unwrap();
        std::fs::write(kalender.join("projekt.toml"), "schema = 3\ntitle = \"Kalender\"\nstatus = \"aktiv\"\nsummary = \"S\"\n").unwrap();
        std::fs::write(kalender.join("daten").join("standorte.toml"), STANDORTE).unwrap();
        let probe = wurzel.join("projects").join("probe");
        std::fs::create_dir_all(&probe).unwrap();
        std::fs::write(probe.join("projekt.toml"), "schema = 3\ntitle = \"Probe\"\nstatus = \"aktiv\"\nsummary = \"S\"\n").unwrap();
        std::fs::create_dir_all(wurzel.join("data")).unwrap();
        std::fs::write(wurzel.join("data").join("pc.toml"), PC).unwrap();
        Self { wurzel }
    }

    /// Der Zustand mit dem Blickort `kennung`.
    fn zustand(&self, kennung: Option<&str>) -> AppState {
        let state = AppState::fuer_tests(&self.wurzel);
        state.speicher().unwrap().blickort_setzen(kennung).unwrap();
        state
    }
}

fn get(pfad: &str) -> Request<Body> {
    Request::get(pfad).header("host", "127.0.0.1:8787").body(Body::empty()).unwrap()
}

fn post(pfad: &str, koerper: &str) -> Request<Body> {
    Request::post(pfad).header("host", "127.0.0.1:8787").header("content-type", "application/json").body(Body::from(koerper.to_string())).unwrap()
}

async fn roh(app: axum::Router, req: Request<Body>) -> (StatusCode, String) {
    let res = app.oneshot(req).await.unwrap();
    let status = res.status();
    let bytes = res.into_body().collect().await.unwrap().to_bytes();
    (status, String::from_utf8_lossy(&bytes).into_owned())
}

async fn lies(state: &AppState, pfad: &str) -> Value {
    let (status, text) = roh(router_angemeldet(state.clone()), get(pfad)).await;
    assert_eq!(status, StatusCode::OK, "{pfad}: {text}");
    serde_json::from_str(&text).unwrap()
}

async fn angelegt(state: &AppState, pfad: &str, koerper: &str) {
    let (status, text) = roh(router_angemeldet(state.clone()), post(pfad, koerper)).await;
    assert_eq!(status, StatusCode::CREATED, "{pfad}: {text}");
}

fn text(d: NaiveDate) -> String {
    d.format("%Y-%m-%d").to_string()
}

/// Legt eine Arbeit und eine Aufgabe mit Frist `frist` an und liest Anstehend,
/// die Aufgaben, die Frist-Meldungen und den Tageszähler der Vorgänge.
async fn alles_mit_frist(state: &AppState, frist: &str) -> (Value, Value, Vec<String>, Value) {
    angelegt(
        state,
        "/api/arbeiten",
        &format!(r#"{{"projekt": "probe", "von": "chat:probe", "titel": "Arbeit mit Frist", "stand": "laeuft", "frist": "{frist}"}}"#),
    )
    .await;
    angelegt(state, "/api/aufgaben", &format!(r#"{{"projekt": "probe", "titel": "Aufgabe mit Frist", "frist": "{frist}"}}"#)).await;
    let s = state.speicher().unwrap();
    let (v, _) = s.vorgang_anlegen(crate::vertrag::api::VorgangsArt::Abnahme, "probe", "Abnahme", None, "chat:probe").unwrap();
    s.vorgang_weiter(&v.id, crate::vertrag::api::Zustand::Uebernommen, "chat:probe", None).unwrap();
    let anstehend = lies(state, "/api/anstehend").await;
    let aufgaben = lies(state, "/api/aufgaben").await;
    let inhalt = crate::api::anstehend::inhalt_sammeln(state).await.unwrap();
    crate::meldungen::fristen_lauf_mit(state, &inhalt, crate::speicher::aufgaben::jetzt()).await;
    let meldungen = s.meldungen_lesen(Some("probe")).unwrap().into_iter().map(|m| m.titel).collect();
    let vorgaenge = lies(state, "/api/vorgaenge/uebersicht").await;
    (anstehend, aufgaben, meldungen, vorgaenge)
}

fn stufe_von(liste: &Value, feld: &str, titel: &str) -> Value {
    liste[feld].as_array().unwrap().iter().find(|e| e["titel"] == titel || e["aufgabe"]["titel"] == titel).map(|e| e["frist_stufe"].clone()).unwrap_or_default()
}

/// Fristenstufe, „heute“ im JSON, Frist-Meldung, Tageszähler und der Kalender
/// ohne Datum (/tag, /feste, /jahr) folgen dem Tag am Blickort. Kiritimati (UTC+14) und Pago Pago (UTC−11) liegen 25 Stunden
/// auseinander; einer von beiden hat immer einen anderen Tag als der Rechner,
/// und den nimmt der Test: Mit dem Rechnertag bestünde er nicht.
#[tokio::test]
async fn heute_folgt_dem_blickort() {
    let p = Probe::neu("blickort");
    let state = p.zustand(None);
    let orte = Orte::aus_bestand(&state.inhalt.bestand());
    let rechnertag = Local::now().date_naive();
    let kennung = ["kiritimati", "heimat"].into_iter().find(|k| orte.heute_am(Some(k), Utc::now()) != rechnertag).unwrap();
    state.speicher().unwrap().blickort_setzen(Some(kennung)).unwrap();
    let vorher = orte.heute_am(Some(kennung), Utc::now());
    let heute = text(vorher);
    let (anstehend, aufgaben, meldungen, vorgaenge) = alles_mit_frist(&state, &heute).await;
    // Ein Ereignis zwischen Mitternacht am Rechner und Mitternacht am Blickort:
    // Nur einer der beiden Tagesbeginne zählt es zu „heute“.
    let beginn = orte.tagesbeginn(Some(kennung), vorher).unwrap();
    let mitternacht = rechnertag.and_hms_opt(0, 0, 0).unwrap().and_local_timezone(Local).earliest().unwrap().fixed_offset();
    let minute = chrono::Duration::minutes(1);
    let zeit = if beginn > mitternacht { beginn - minute } else { mitternacht - minute };
    state.speicher().unwrap().ereignisse_zeit_setzen(&zeit.with_timezone(&Local).to_rfc3339_opts(chrono::SecondsFormat::Secs, false));
    let spaeter = lies(&state, "/api/vorgaenge/uebersicht").await;
    // Der Kalender ohne `datum` (und /feste ohne `von`) rechnet ab demselben Tag.
    let tag = lies(&state, "/api/kalender/tag").await;
    let feste = lies(&state, "/api/kalender/feste").await;
    let jahr = lies(&state, "/api/kalender/jahr").await;
    let jahr_am_tag = lies(&state, &format!("/api/kalender/jahr?datum={heute}")).await;
    if orte.heute_am(Some(kennung), Utc::now()) != vorher || Local::now().date_naive() != rechnertag {
        return;
    }
    assert_ne!(vorher, rechnertag);
    assert_eq!(tag["datum"], heute.as_str(), "{tag}");
    assert_eq!(feste["von"], heute.as_str(), "{feste}");
    assert_eq!(jahr["datum"], heute.as_str(), "{jahr}");
    assert_eq!(jahr, jahr_am_tag, "/jahr ohne datum wie mit datum={heute}");
    assert_eq!(anstehend["heute"], heute.as_str(), "{anstehend}");
    assert_eq!(stufe_von(&anstehend, "eintraege", "Arbeit mit Frist"), "heute", "{anstehend}");
    assert_eq!(stufe_von(&aufgaben, "aufgaben", "Aufgabe mit Frist"), "heute", "feste Frist neu gerechnet: {aufgaben}");
    assert!(meldungen.iter().any(|m| m == "Frist heute: Arbeit mit Frist"), "{meldungen:?}");
    assert_eq!(vorgaenge["zaehler"]["uebernommen_heute"], 1, "{vorgaenge}");
    // Liegt der Blickort vor dem Rechner, fällt das Ereignis vor seinen Tag; sonst in ihn.
    let erwartet = u64::from(beginn < mitternacht);
    assert_eq!(spaeter["zaehler"]["uebernommen_heute"], erwartet, "{kennung} um {zeit}: {spaeter}");
}

/// Fester Versatz am Blickort: Alles bleibt beim Rechnertag.
#[tokio::test]
async fn fester_versatz_bleibt_beim_rechnertag() {
    let p = Probe::neu("fest");
    let state = p.zustand(Some("fern"));
    let vorher = Local::now().date_naive();
    let heute = text(vorher);
    let (anstehend, aufgaben, meldungen, vorgaenge) = alles_mit_frist(&state, &heute).await;
    if Local::now().date_naive() != vorher {
        return;
    }
    assert_eq!(anstehend["heute"], heute.as_str(), "{anstehend}");
    assert_eq!(stufe_von(&anstehend, "eintraege", "Arbeit mit Frist"), "heute", "{anstehend}");
    assert_eq!(stufe_von(&aufgaben, "aufgaben", "Aufgabe mit Frist"), "heute", "{aufgaben}");
    assert!(meldungen.iter().any(|m| m == "Frist heute: Arbeit mit Frist"), "{meldungen:?}");
    assert_eq!(vorgaenge["zaehler"]["uebernommen_heute"], 1, "{vorgaenge}");
}

/// Verlauf am Blickort Sydney: `seit=JJJJ-MM-TT` beginnt um Mitternacht dort,
/// und das Tagesereignis vom Vortag fehlt (es steht als Mitternacht in Rechnerzeit da).
#[tokio::test]
async fn verlauf_seit_am_blickort_ohne_vortag() {
    let p = Probe::neu("verlauf");
    let state = p.zustand(Some("sydney"));
    let v = lies(&state, "/api/pc/verlauf?seit=2026-10-15&bis=2026-10-15").await;
    assert_eq!(v["seit"], "2026-10-15T00:00:00+11:00", "{v}");
    assert_eq!(v["bis"], "2026-10-15T23:59:59+11:00", "{v}");
    let kennungen: Vec<&str> = v["ereignisse"].as_array().unwrap().iter().filter_map(|e| e["kennung"].as_str()).collect();
    assert!(kennungen.contains(&"hand:tag"), "{v}");
    assert!(!kennungen.contains(&"hand:vortag"), "{v}");
}

/// Freie Wege (ohne Anmeldung) verraten den Blickort nicht: Mit Blickort Auckland
/// antworten sie wie am Heimatort, auch über die Datumsgrenze. Keiner von ihnen
/// liest „heute“ oder den Tag des Inhalts (`Bestand.tag`). Die Wege kommen aus
/// dem Router (alle freien GET-Wege unter `/api` außer dem endlosen freien Kanal),
/// so fällt ein neuer freier Weg ohne Zutun hier mit auf.
#[tokio::test]
async fn freie_wege_rechnen_mit_dem_heimattag() {
    let p = Probe::neu("frei");
    let state = p.zustand(None);
    let wege: Vec<String> = crate::frei_test::alle_wege()
        .into_iter()
        .filter(|(m, w)| *m == Method::GET && w.starts_with("/api/") && w != FREIER_KANAL && oeffentlich(m, w, &|_| false))
        .map(|(_, w)| w)
        .collect();
    for erwartet in ["/api/betrieb", "/api/stand", "/api/fassungen", "/api/anmeldung/probe", "/api/anmeldung/wer", "/api/passkey/stand"] {
        assert!(wege.iter().any(|w| w == erwartet), "{erwartet} fehlt: {wege:?}");
    }
    let mut heimat = Vec::new();
    for w in &wege {
        heimat.push(roh(router(state.clone()), get(w)).await);
    }
    state.speicher().unwrap().blickort_setzen(Some("auckland")).unwrap();
    for (w, vorher) in wege.iter().zip(heimat) {
        let nachher = roh(router(state.clone()), get(w)).await;
        assert_eq!(nachher, vorher, "{w}");
    }
    // Angemeldet gilt dagegen der Tag in Auckland.
    let orte = Orte::aus_bestand(&state.inhalt.bestand());
    let vorher = orte.heute_am(Some("auckland"), Utc::now());
    let v = lies(&state, "/api/anstehend").await;
    if orte.heute_am(Some("auckland"), Utc::now()) == vorher {
        assert_eq!(v["heute"], text(vorher).as_str(), "{v}");
    }
}
