//! Postfach (Katalog-Baustein `Postfach.svelte`): der letzte Abruf nur im
//! Arbeitsspeicher des Dienstes.
//!
//! - `GET /api/postfach`: der Stand aus dem Arbeitsspeicher; fragt nie den Boten
//!   und damit nie den Mailserver (Abschnitt 13: kein Kontakt ohne Klick).
//! - `POST /api/postfach/abruf`: fragt den Boten genau einmal (`Anfrage::Postfach`,
//!   Frist `bote::client::FRIST_POSTFACH`), legt die Antwort ab und gibt sie zurück.
//!   Nur der Knopf im Baustein ruft diesen Weg; kein Zeitplan, kein Wiederholen.
//!
//! Beide Wege sind geschützt wie jeder Weg unter `/api` (Herkunft, CSRF,
//! Anmeldung), stehen weder in `sicherheit::oeffentlich` noch unter den Wegen
//! der Chats. Nichts geht auf die Platte, in die Glocke, den Verlauf, die Suche,
//! den Export oder die Sicherung; ins Protokoll kommen nur Anzahlen und Dauer
//! oder die Art des Fehlers, nie Absender, Betreff oder Kontoname. Der Stand
//! verfällt beim Abmelden, beim Beenden aller Sitzungen, bei jeder Entscheidung
//! über einen Passkey (Widerruf), auch wenn ein Abruf gerade läuft, am Ende der
//! Passkey-Sitzung, die ihn abgerufen hat, und wenn Windows den Inhaber
//! abgemeldet sieht (`verwerfen`, `ablaufen`).

use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};

use axum::extract::State;
use axum::{Extension, Json};
use tracing::{info, warn};

use crate::anmeldung::Inhaber;
use crate::app::AppState;
use crate::vertrag::api::PostfachAntwort;
use crate::vertrag::bote::{Anfrage, Antwort};

/// Solange in dieser Sitzung nichts abgerufen wurde.
pub const SATZ_NOCH_NICHTS: &str = "Noch nicht abgerufen. Der Knopf „Postfach jetzt abrufen“ holt den Posteingang einmal.";
/// Ein zweiter Abruf, während einer läuft.
pub const SATZ_LAEUFT: &str = "Ein Abruf läuft schon; bitte warten, bis er fertig ist.";
/// Der Bote antwortet mit etwas anderem als dem Postfach.
pub const SATZ_UNERWARTET: &str = "Der Bote hat unerwartet geantwortet; nichts abgerufen.";
/// Ohne Boten (der Satz der Schlüssel spricht vom Speichern).
pub const SATZ_OHNE_BOTEN: &str = "Der Bote läuft gerade nicht; ohne ihn lässt sich das Postfach nicht abrufen.";

/// Der letzte Abruf und ob gerade einer läuft. Nur im Arbeitsspeicher.
#[derive(Debug, Default)]
pub struct PostfachStand {
    letzter: Mutex<Option<Abruf>>,
    laeuft: AtomicBool,
    /// Zählt jedes Verwerfen, damit ein Abruf, der davor begann, danach nichts mehr ablegt.
    generation: AtomicU64,
}

#[derive(Debug)]
struct Abruf {
    antwort: PostfachAntwort,
    /// Ende der Passkey-Sitzung, die abgerufen hat (Sekunden seit 1970);
    /// `None` beim Hauptkonto, dessen Ende Windows meldet.
    ende: Option<i64>,
}

impl PostfachStand {
    fn sperre(&self) -> std::sync::MutexGuard<'_, Option<Abruf>> {
        // Ein Absturz unter der Sperre lässt keinen halben Stand zurück: nur ganze Werte werden ersetzt.
        self.letzter.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Abmelden, alle Sitzungen beendet, Inhaber bei Windows abgemeldet.
    pub fn verwerfen(&self) {
        let mut l = self.sperre();
        // Unter der Sperre erhöht: `ablegen` vergleicht unter derselben Sperre.
        self.generation.fetch_add(1, Ordering::AcqRel);
        *l = None;
    }

    // Nur der Widerrufs-Test in passkey.rs liest ihn, und der läuft nur unter Windows.
    #[cfg(all(test, windows))]
    pub(crate) fn generation(&self) -> u64 {
        self.generation.load(Ordering::Acquire)
    }

    /// Verwirft den Stand, wenn die Passkey-Sitzung, die ihn abgerufen hat, vorbei ist.
    pub fn ablaufen(&self, jetzt: i64) {
        let mut l = self.sperre();
        if l.as_ref().is_some_and(|a| a.ende.is_some_and(|e| jetzt >= e)) {
            *l = None;
        }
    }

    /// Der Stand für die Oberfläche; ohne Abruf leer mit `satz`.
    fn lesen(&self, jetzt: i64) -> PostfachAntwort {
        self.ablaufen(jetzt);
        self.sperre().as_ref().map(|a| a.antwort.clone()).unwrap_or_else(|| leer(SATZ_NOCH_NICHTS))
    }

    /// Belegt den einzigen Platz für einen Abruf; `None`, wenn schon einer läuft.
    /// shortcut: Ein Abmelden zwischen der Anmeldeprüfung des Wegs und diesem Aufruf bleibt unbemerkt (Fenster von Mikrosekunden), aufrüsten mit der Generation schon in der Anmeldeprüfung, falls es je zählt
    fn beginnen(&self) -> Option<Laeuft<'_>> {
        self.laeuft
            .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .ok()
            .map(|_| Laeuft { platz: &self.laeuft, generation: self.generation.load(Ordering::Acquire) })
    }

    /// Legt den Abruf nur ab, wenn seit `beginnen` niemand verworfen hat
    /// (Abmelden während der bis zu 35 s Wartezeit); sonst `false`.
    fn ablegen(&self, platz: &Laeuft<'_>, abruf: Abruf) -> bool {
        let mut l = self.sperre();
        if self.generation.load(Ordering::Acquire) != platz.generation {
            return false;
        }
        *l = Some(abruf);
        true
    }
}

/// Gibt den Platz wieder frei, auch wenn der Abruf abbricht (Zeitlimit, Verbindung weg).
struct Laeuft<'a> {
    platz: &'a AtomicBool,
    generation: u64,
}

impl Drop for Laeuft<'_> {
    fn drop(&mut self) {
        self.platz.store(false, Ordering::Release);
    }
}

fn leer(satz: &str) -> PostfachAntwort {
    PostfachAntwort { abgerufen: None, konten: vec![], satz: Some(satz.to_string()) }
}

fn sitzung_ende(inhaber: Option<Extension<Inhaber>>) -> Option<i64> {
    match inhaber {
        Some(Extension(Inhaber::Passkey(s))) => Some(s.ausweis.sitzung_ende()),
        _ => None,
    }
}

/// `GET /api/postfach`: nur der Stand im Arbeitsspeicher.
pub async fn lesen(State(state): State<AppState>) -> Json<PostfachAntwort> {
    Json(state.postfach.lesen(chrono::Utc::now().timestamp()))
}

/// `POST /api/postfach/abruf`: einmal den Boten fragen. Scheitert der Abruf,
/// bleibt der frühere Stand stehen, und der Satz sagt, warum nichts Neues kam.
pub async fn abrufen(State(state): State<AppState>, inhaber: Option<Extension<Inhaber>>) -> Json<PostfachAntwort> {
    let jetzt = chrono::Utc::now().timestamp();
    let Some(platz) = state.postfach.beginnen() else {
        return Json(mit_satz(state.postfach.lesen(jetzt), SATZ_LAEUFT));
    };
    let Some(bote) = &state.bote else {
        warn!("Postfach: ohne Boten");
        return Json(mit_satz(state.postfach.lesen(jetzt), SATZ_OHNE_BOTEN));
    };
    let start = std::time::Instant::now();
    let satz = match bote.anfragen(&Anfrage::Postfach).await {
        Ok(Antwort::Postfach(konten)) => {
            let zeilen: usize = konten.iter().map(|k| k.zeilen.len()).sum();
            info!("Postfach: {} Konten, {zeilen} Zeilen, {} ms", konten.len(), start.elapsed().as_millis());
            let antwort = PostfachAntwort { abgerufen: Some(chrono::Local::now()), konten, satz: None };
            if !state.postfach.ablegen(&platz, Abruf { antwort: antwort.clone(), ende: sitzung_ende(inhaber) }) {
                info!("Postfach: während des Abrufs verworfen, nichts abgelegt");
                return Json(leer(SATZ_NOCH_NICHTS));
            }
            return Json(antwort);
        }
        // Die Sätze des Boten sind fest (ohne Adresse, Zugang oder Antwort des Servers).
        Ok(Antwort::Fehler { satz }) => {
            warn!("Postfach: Fehler vom Boten");
            satz
        }
        Ok(_) => {
            warn!("Postfach: unerwartete Antwort");
            SATZ_UNERWARTET.to_string()
        }
        Err(_) => {
            let stand = bote.stand();
            if stand.lage == crate::bote::client::Lage::Ueberlastet {
                warn!("Postfach: Bote ausgelastet oder Frist abgelaufen");
                crate::bote::client::satz_ausgelastet(stand.zuletzt_gesehen.as_deref())
            } else {
                warn!("Postfach: Bote nicht erreichbar");
                SATZ_OHNE_BOTEN.to_string()
            }
        }
    };
    Json(mit_satz(state.postfach.lesen(jetzt), &satz))
}

fn mit_satz(mut a: PostfachAntwort, satz: &str) -> PostfachAntwort {
    a.satz = Some(satz.to_string());
    a
}

#[cfg(test)]
mod tests {
    use axum::body::Body;
    use axum::http::{Request, StatusCode};
    use http_body_util::BodyExt;
    use serde_json::Value;
    use tower::ServiceExt;

    use super::*;
    use crate::app::{beispiel_fuer_tests, router, router_angemeldet};
    use crate::vertrag::bote::{PostfachKonto, PostfachZeile};

    fn zustand() -> AppState {
        AppState::fuer_tests(&beispiel_fuer_tests())
    }

    fn get(pfad: &str) -> Request<Body> {
        Request::get(pfad).header("host", "localhost:8787").body(Body::empty()).unwrap()
    }

    fn post(pfad: &str, origin: bool) -> Request<Body> {
        let r = Request::post(pfad).header("host", "localhost:8787");
        let r = if origin { r.header("origin", "http://localhost:8787").header("sec-fetch-site", "same-origin") } else { r };
        r.body(Body::empty()).unwrap()
    }

    async fn json(res: axum::response::Response) -> Value {
        serde_json::from_slice(&res.into_body().collect().await.unwrap().to_bytes()).unwrap()
    }

    fn abruf(ende: Option<i64>) -> Abruf {
        let zeile = PostfachZeile {
            von: "jemand@example.org".into(),
            betreff: "Hallo".into(),
            datum: "2026-11-30T08:00:00Z".into(),
            vorschau: "Text".into(),
            ungelesen: true,
        };
        let konto = PostfachKonto { name: "postfach".into(), zeilen: vec![zeile], fehler: None };
        Abruf { antwort: PostfachAntwort { abgerufen: Some(chrono::Local::now()), konten: vec![konto], satz: None }, ende }
    }

    /// M7: Herkunft, Anmeldung und Methode wie bei jedem geschützten Weg.
    #[tokio::test]
    async fn wege_geschuetzt() {
        let state = zustand();
        let res = router_angemeldet(state.clone()).oneshot(post("/api/postfach/abruf", false)).await.unwrap();
        assert_eq!(res.status(), StatusCode::FORBIDDEN, "POST ohne Herkunft");
        for req in [post("/api/postfach/abruf", true), get("/api/postfach")] {
            let res = router(state.clone()).oneshot(req).await.unwrap();
            assert_eq!(res.status(), StatusCode::UNAUTHORIZED, "ohne Anmeldung");
        }
        let res = router_angemeldet(state.clone()).oneshot(get("/api/postfach/abruf")).await.unwrap();
        assert_eq!(res.status(), StatusCode::METHOD_NOT_ALLOWED);
    }

    /// GET ohne Abruf: leer mit Satz. POST ohne Boten (S3): der Satz, der Rest bleibt leer.
    #[tokio::test]
    async fn ohne_abruf_leer_und_ohne_boten_ein_satz() {
        let state = zustand();
        let v = json(router_angemeldet(state.clone()).oneshot(get("/api/postfach")).await.unwrap()).await;
        assert_eq!((v["konten"].as_array().map(Vec::len), v["satz"].as_str(), &v["abgerufen"]), (Some(0), Some(SATZ_NOCH_NICHTS), &Value::Null));
        let res = router_angemeldet(state.clone()).oneshot(post("/api/postfach/abruf", true)).await.unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let v = json(res).await;
        assert_eq!((v["konten"].as_array().map(Vec::len), v["satz"].as_str()), (Some(0), Some(SATZ_OHNE_BOTEN)));
    }

    /// M8: Verwerfen und Ablauf der Passkey-Sitzung leeren den Stand; ein zweiter Abruf wartet nicht, er bekommt einen Satz.
    #[test]
    fn verwerfen_ablaufen_und_nur_ein_abruf() {
        let s = PostfachStand::default();
        *s.sperre() = Some(abruf(None));
        assert_eq!(s.lesen(i64::MAX).konten.len(), 1, "Hauptkonto: kein Ablauf über die Uhr");
        s.verwerfen();
        assert_eq!(s.lesen(0).satz.as_deref(), Some(SATZ_NOCH_NICHTS));
        *s.sperre() = Some(abruf(Some(100)));
        assert_eq!(s.lesen(99).konten.len(), 1);
        assert!(s.lesen(100).konten.is_empty(), "Passkey-Sitzung vorbei");
        let erster = s.beginnen().expect("frei");
        assert!(s.beginnen().is_none(), "läuft schon");
        drop(erster);
        assert!(s.beginnen().is_some(), "nach dem Ende wieder frei");
    }

    /// A1: Ein Abmelden während des Abrufs gewinnt; die späte Antwort wird nicht abgelegt.
    #[test]
    fn verwerfen_waehrend_des_abrufs_legt_nichts_ab() {
        let s = PostfachStand::default();
        let platz = s.beginnen().expect("frei");
        s.verwerfen();
        assert!(!s.ablegen(&platz, abruf(None)));
        assert_eq!(s.lesen(0).satz.as_deref(), Some(SATZ_NOCH_NICHTS));
        drop(platz);
        let platz = s.beginnen().expect("frei");
        assert!(s.ablegen(&platz, abruf(None)), "ohne Verwerfen wird abgelegt");
    }
}
