//! Tests von `POST /api/projects`: der ganze Weg durch die Schleusen, mit dem
//! echten Code des Boten (`bote::projekt_anlegen`) in einem Inhalts-Repo im
//! Temp-Ordner, oder mit einem zählenden Ersatz, wo der Bote nicht gefragt
//! werden darf.

use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};

use axum::Router;
use axum::body::Body;
use axum::extract::ConnectInfo;
use axum::http::{Method, Request, header};
use http_body_util::BodyExt;
use tower::ServiceExt;

use super::*;
use crate::anmeldung::verbindung::Verbindung;
use crate::app::{router, router_angemeldet};
use crate::bote::oeffnen::tests::DIENST;
use crate::bote::projekt_anlegen::tests::{REIHE, Repo, SP, g};

const HERKUNFT: &str = "http://localhost:8787";

/// Zustand über dem Repo (projects/ und data/ darin), Bote mit dem echten Code.
fn aufbau(r: &Repo) -> AppState {
    let state = AppState::fuer_tests(&r.0);
    let k = r.kontext();
    let ersatz: crate::oeffnen::Ersatz = Arc::new(move |a| {
        let k = k.clone();
        Box::pin(async move { crate::bote::aufgaben::ausfuehren_von(a, &k, Some(DIENST.into())).await })
    });
    *state.oeffnen.ersatz.lock().unwrap() = Some(ersatz);
    state
}

/// Ein Ersatz, der nur zählt und immer `antwort` gibt.
fn zaehlend(state: &AppState, antwort: Antwort) -> Arc<AtomicUsize> {
    let zahl = Arc::new(AtomicUsize::new(0));
    let z = zahl.clone();
    let ersatz: crate::oeffnen::Ersatz = Arc::new(move |_| {
        z.fetch_add(1, Ordering::SeqCst);
        let a = antwort.clone();
        Box::pin(async move { a })
    });
    *state.oeffnen.ersatz.lock().unwrap() = Some(ersatz);
    zahl
}

fn post_mit(koerper: &str, kopf: &[(&str, &str)]) -> Request<Body> {
    let mut b = Request::post("/api/projects").header(header::HOST, "localhost:8787");
    for (k, v) in kopf {
        b = b.header(*k, *v);
    }
    b.body(Body::from(koerper.to_string())).unwrap()
}

fn post(koerper: &str) -> Request<Body> {
    post_mit(koerper, &[("origin", HERKUNFT), ("sec-fetch-site", "same-origin"), ("content-type", "application/json")])
}

fn koerper(slug: &str, titel: &str, summary: &str, schwerpunkt: &str) -> String {
    serde_json::json!({ "slug": slug, "titel": titel, "summary": summary, "schwerpunkt": schwerpunkt }).to_string()
}

fn neu(slug: &str) -> Request<Body> {
    post(&koerper(slug, "Ein \"neues\" Projekt", "Für den Test.", "Garten"))
}

async fn schicke(app: Router, req: Request<Body>) -> (StatusCode, serde_json::Value) {
    let res = app.oneshot(req).await.unwrap();
    let status = res.status();
    let bytes = res.into_body().collect().await.unwrap().to_bytes();
    (status, serde_json::from_slice(&bytes).unwrap_or(serde_json::Value::Null))
}

/// Angelegt: 201 mit Slug, gleich danach unter /api/projects/<slug> sichtbar,
/// committet; die Hauptsitzung hat einen Vorgang mit Titel und Kurzbeschreibung.
#[tokio::test]
async fn legt_an_201_sichtbar_und_benachrichtigt() {
    let _reihe = REIHE.lock().await;
    let r = Repo::neu("api-gut");
    let state = aufbau(&r);
    let (s, v) = schicke(router_angemeldet(state.clone()), neu("neu-api")).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!((v["slug"].as_str(), v["hauptsitzung_benachrichtigt"].as_bool()), (Some("neu-api"), Some(true)), "{v}");
    assert!(v["satz"].as_str().unwrap().contains("Hauptsitzung hat eine Nachricht"), "{v}");
    assert_eq!(v["sichtbar"], true, "{v}");
    let eine = Request::get("/api/projects/neu-api").header(header::HOST, "localhost:8787").body(Body::empty()).unwrap();
    let (s, p) = schicke(router_angemeldet(state.clone()), eine).await;
    assert_eq!(s, StatusCode::OK, "sofort sichtbar: {p}");
    assert_eq!(g(&r.0, &["log", "-1", "--format=%s"]), "feat(projekte): neu-api angelegt");
    let sp = state.speicher.clone().unwrap();
    let v = sp.vorgaenge_fuer("zentrale", false).unwrap();
    assert_eq!(v.len(), 1, "{v:?}");
    assert_eq!(
        (v[0].art, v[0].titel.as_str(), v[0].bezug.as_deref(), v[0].von.as_str()),
        (VorgangsArt::Antwort, "Neues Projekt neu-api", Some("nachricht"), "browser")
    );
    let json = serde_json::to_string(&v[0]).unwrap();
    assert!(json.contains("neues") && json.contains("Für den Test.") && json.contains("Chat"), "{json}");
    // Nochmal derselbe Slug: schon da, 422 vom Dienst, der Bote wird nicht gefragt.
    let zahl = zaehlend(&state, Antwort::Ok);
    let (s, v) = schicke(router_angemeldet(state.clone()), neu("neu-api")).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    assert_eq!(zahl.load(Ordering::SeqCst), 0);
}

/// Ohne `hauptsitzung`: angelegt, niemand benachrichtigt, und der Satz sagt das.
#[tokio::test]
async fn ohne_hauptsitzung_nicht_benachrichtigt() {
    let _reihe = REIHE.lock().await;
    let r = Repo::neu_mit("api-ohne", &SP.replace("hauptsitzung = \"zentrale\"\r\n", ""));
    let state = aufbau(&r);
    let (s, v) = schicke(router_angemeldet(state.clone()), neu("neu-ohne")).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["hauptsitzung_benachrichtigt"], false);
    assert!(v["satz"].as_str().unwrap().contains("nicht benachrichtigt"), "{v}");
    assert!(state.speicher.clone().unwrap().vorgaenge_fuer("zentrale", false).unwrap().is_empty());
}

/// `hauptsitzung` steht da, ist aber keine gültige Kennung: angelegt, und der Satz sagt genau das.
#[tokio::test]
async fn hauptsitzung_ungueltig_eigener_satz() {
    let _reihe = REIHE.lock().await;
    let r = Repo::neu_mit("api-ungueltig", &SP.replace("hauptsitzung = \"zentrale\"", "hauptsitzung = \"Zentrale\""));
    let state = aufbau(&r);
    let (s, v) = schicke(router_angemeldet(state.clone()), neu("neu-ungueltig")).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["hauptsitzung_benachrichtigt"], false);
    assert!(v["satz"].as_str().unwrap().contains("keine gültige Kennung"), "{v}");
}

/// Ohne Anmeldung 401, ohne Herkunft (curl) und von fremder Seite 403, ohne JSON
/// 415, GET bleibt die Liste; der Bote wird nie gefragt.
#[tokio::test]
async fn schleusen_401_403_415() {
    let r = Repo::neu("api-schleusen");
    let state = aufbau(&r);
    let zahl = zaehlend(&state, Antwort::Ok);
    let ohne = router(state.clone()).layer(Extension(ConnectInfo(Verbindung::neu())));
    assert_eq!(schicke(ohne, neu("x1")).await.0, StatusCode::UNAUTHORIZED);
    let k = koerper("x1", "T", "S", "Garten");
    for (kopf, erwartet) in [
        (vec![("content-type", "application/json")], StatusCode::FORBIDDEN),
        (vec![("origin", "http://evil.example"), ("content-type", "application/json")], StatusCode::FORBIDDEN),
        (vec![("origin", HERKUNFT), ("sec-fetch-site", "cross-site"), ("content-type", "application/json")], StatusCode::FORBIDDEN),
        (vec![("origin", HERKUNFT), ("content-type", "text/plain")], StatusCode::UNSUPPORTED_MEDIA_TYPE),
        (vec![("origin", HERKUNFT)], StatusCode::UNSUPPORTED_MEDIA_TYPE),
    ] {
        let (s, v) = schicke(router_angemeldet(state.clone()), post_mit(&k, &kopf)).await;
        assert_eq!(s, erwartet, "{kopf:?}: {v}");
    }
    let get = Request::get("/api/projects").header(header::HOST, "localhost:8787").body(Body::empty()).unwrap();
    let (s, v) = schicke(router_angemeldet(state.clone()), get).await;
    assert_eq!(s, StatusCode::OK);
    assert!(v["projects"].is_array(), "{v}");
    assert_eq!(zahl.load(Ordering::SeqCst), 0);
    assert!(!r.0.join("projects/x1").exists());
}

/// Gegenproben, die der Dienst selbst abweist (422): Slug `_x`, `-x`, Gerätename,
/// Titel mit 201 Zeichen, Steuer- und Formatzeichen, unbekannter oder virtueller
/// Schwerpunkt, Slug schon vergeben (Ordner, Archiv, Liste, reserviert), ein Feld
/// zu viel oder zu wenig. Der Bote wird nie gefragt, nichts entsteht.
#[tokio::test]
async fn gegenproben_422() {
    let r = Repo::neu("api-gegen");
    let state = aufbau(&r);
    let zahl = zaehlend(&state, Antwort::Ok);
    let lang = "x".repeat(201);
    let faelle = [
        koerper("_x", "T", "S", "Garten"),
        koerper("-x", "T", "S", "Garten"),
        koerper("con", "T", "S", "Garten"),
        koerper("Gross", "T", "S", "Garten"),
        koerper("x1", &lang, "S", "Garten"),
        koerper("x1", "T", &"s".repeat(401), "Garten"),
        koerper("x1", "", "S", "Garten"),
        koerper("x1", "T", "a\u{1}b", "Garten"),
        koerper("x1", "T", "a\nb", "Garten"),
        koerper("x1", "T\u{202E}", "S", "Garten"),
        koerper("x1", "T", "a\u{2028}b", "Garten"),
        koerper("x1", "T", "S", "Gibt es nicht"),
        koerper("x1", "T", "S", "Sonstiges"),
        koerper("da", "T", "S", "Garten"),
        koerper("ruht", "T", "S", "Garten"),
        koerper("dashboard", "T", "S", "Garten"),
        koerper("zentrale", "T", "S", "Garten"),
        r#"{"slug":"x1","titel":"T","summary":"S","schwerpunkt":"Garten","pfad":"C:/x"}"#.to_string(),
        r#"{"slug":"x1","titel":"T","summary":"S"}"#.to_string(),
        "kein json".to_string(),
    ];
    for k in &faelle {
        let (s, v) = schicke(router_angemeldet(state.clone()), post(k)).await;
        assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{k}: {v}");
        assert!(v["fehler"].as_str().is_some_and(|f| !f.is_empty()), "ein Satz: {v}");
    }
    // Schon in einer Liste der Schwerpunkte, ohne Ordner.
    let mit_liste = Repo::neu_mit("api-gegen-liste", &SP.replace("[\"da\"]", "[\"da\", \"nur-liste\"]"));
    let st = aufbau(&mit_liste);
    let z2 = zaehlend(&st, Antwort::Ok);
    let (s, v) = schicke(router_angemeldet(st.clone()), neu("nur-liste")).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    assert!(v["fehler"].as_str().unwrap().contains("gibt es schon"), "{v}");
    assert_eq!(zahl.load(Ordering::SeqCst) + z2.load(Ordering::SeqCst), 0);
    assert_eq!(g(&r.0, &["status", "--porcelain", "--untracked-files=all", "--", ".", ":!haken"]), "");
}

/// Gibt es zum Slug schon Vorgänge: 409, der Bote wird nicht gefragt.
#[tokio::test]
async fn vorgaenge_zum_slug_409() {
    let r = Repo::neu("api-vorgang");
    let state = aufbau(&r);
    let zahl = zaehlend(&state, Antwort::Ok);
    state.speicher.clone().unwrap().vorgang_anlegen(VorgangsArt::Abnahme, "schon-da", "Alt", None, "chat").unwrap();
    let (s, v) = schicke(router_angemeldet(state.clone()), neu("schon-da")).await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert_eq!(zahl.load(Ordering::SeqCst), 0);
}

/// Mehr als 5 je Minute: 429 mit Satz, die sechste geht nicht an den Boten.
/// Abgewiesene Versuche (Kennung vergeben) zählen nicht mit.
#[tokio::test]
async fn mehr_als_fuenf_je_minute_429() {
    let r = Repo::neu("api-grenze");
    let state = aufbau(&r);
    let zahl = zaehlend(&state, Antwort::Ok);
    for _ in 0..=JE_MINUTE {
        let (s, v) = schicke(router_angemeldet(state.clone()), neu("da")).await;
        assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    }
    for i in 0..JE_MINUTE {
        let (s, v) = schicke(router_angemeldet(state.clone()), neu(&format!("g{i}"))).await;
        assert_eq!(s, StatusCode::CREATED, "{i}: {v}");
    }
    let (s, v) = schicke(router_angemeldet(state.clone()), neu("g9")).await;
    assert_eq!(s, StatusCode::TOO_MANY_REQUESTS, "{v}");
    assert_eq!(v["fehler"], SATZ_GRENZE);
    assert_eq!(zahl.load(Ordering::SeqCst), JE_MINUTE);
}

/// Ein älterer Bote (kennt die Art nicht) wird zu einem verständlichen Satz (503),
/// ein abgelehntes Anlegen zum Satz des Boten (422), kein Bote zu 503.
#[tokio::test]
async fn alter_bote_abgelehnt_und_ohne_boten() {
    let r = Repo::neu("api-bote");
    let state = aufbau(&r);
    zaehlend(&state, Antwort::fehler(SATZ_UNLESBAR));
    let (s, v) = schicke(router_angemeldet(state.clone()), neu("b1")).await;
    assert_eq!((s, v["art"].as_str(), v["fehler"].as_str()), (StatusCode::SERVICE_UNAVAILABLE, Some("bote-zu-alt"), Some(SATZ_BOTE_ZU_ALT)), "{v}");
    zaehlend(&state, Antwort::fehler(crate::bote::projekt_anlegen::SATZ_BELEGT));
    let (s, v) = schicke(router_angemeldet(state.clone()), neu("b2")).await;
    assert_eq!((s, v["fehler"].as_str()), (StatusCode::UNPROCESSABLE_ENTITY, Some(crate::bote::projekt_anlegen::SATZ_BELEGT)), "{v}");
    *state.oeffnen.ersatz.lock().unwrap() = None;
    let (s, v) = schicke(router_angemeldet(state.clone()), neu("b3")).await;
    assert_eq!((s, v["art"].as_str()), (StatusCode::SERVICE_UNAVAILABLE, Some("bote-fehlt")), "{v}");
    assert!(state.speicher.clone().unwrap().vorgaenge_fuer("zentrale", false).unwrap().is_empty(), "keine Nachricht ohne Projekt");
}

/// POST auf den Weg ist geschützt (Anmeldung als Inhaber).
#[test]
fn weg_ist_geschuetzt() {
    for p in ["/api/projects", "/API/projects"] {
        assert!(!crate::sicherheit::oeffentlich(&Method::POST, p, &|_| true), "{p}");
    }
}
