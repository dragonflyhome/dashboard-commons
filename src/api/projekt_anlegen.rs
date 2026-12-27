//! `POST /api/projects`: ein neues Projekt vom Dashboard aus anlegen. Körper
//! `{"slug": "…", "titel": "…", "summary": "…", "schwerpunkt": "…"}`, sonst nichts.
//!
//! Der Dienst darf das Inhalts-Repo nur lesen. Er prüft vorab (Anmeldung als
//! Inhaber, nur aus dem Browser, nur JSON, Form, Slug frei mit
//! `projekte::anlegen::pruefen`, noch keine Vorgänge zum Slug, dann höchstens
//! [`JE_MINUTE`] je Minute) und schickt dann `Anfrage::ProjektAnlegen` an den Boten. Der schreibt
//! und committet (`bote::projekt_anlegen`). Danach gleicht der Dienst den
//! Bestand sofort ab, damit die Weiterleitung auf die neue Seite nicht ins Leere
//! geht, und schreibt der Hauptsitzung (`hauptsitzung` in data/schwerpunkte.toml)
//! einen Vorgang mit Titel und Kurzbeschreibung.
//!
//! Grenze: „nur aus dem Browser“ prüft nur Kopfzeilen, ist also keine
//! Vertrauensgrenze; ein Chat auf diesem Rechner kann das Anlegen technisch
//! auslösen. Der Schutz liegt darin, dass jedes Anlegen ein Commit im
//! Inhalts-Repo und ein Vorgang im Journal ist, und in der Grenze je Minute.

use axum::body::Bytes;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::{Extension, Json};

use crate::anmeldung::Inhaber;
use crate::api::vorgaenge::{aus_browser, json_kopf_pruefen, melden};
use crate::app::AppState;
use crate::fehler::AppError;
use crate::projekte::anlegen::{self, Eingabe};
use crate::speicher::Speicher;
use crate::vertrag::api::{ProjektAngelegt, VorgangsArt};
use crate::vertrag::bote::{Anfrage, Antwort, SATZ_UNLESBAR};

/// Höchstens so viele neue Projekte je Minute.
pub const JE_MINUTE: usize = 5;

pub const SATZ_NUR_BROWSER: &str = "Neue Projekte entstehen nur über den Knopf im Dashboard.";
pub const SATZ_KOERPER: &str = "Erwartet wird genau {\"slug\": \"…\", \"titel\": \"…\", \"summary\": \"…\", \"schwerpunkt\": \"…\"}.";
pub const SATZ_GRENZE: &str = "Höchstens 5 neue Projekte je Minute. Bitte kurz warten.";
pub const SATZ_BOTE_FEHLT: &str = "Anlegen geht gerade nicht: Der Bote (das Hilfsprogramm in deiner Windows-Sitzung) antwortet nicht.";
pub const SATZ_BOTE_ZU_ALT: &str = "Der Bote (das Hilfsprogramm in deiner Windows-Sitzung) kennt das Anlegen noch nicht; bitte das Dashboard neu starten.";

fn fehler(status: StatusCode, art: &'static str, satz: impl Into<String>) -> AppError {
    AppError { status, art, fehler: satz.into() }
}

/// Die Anfrage an den Boten (in Tests an den Ersatz aus `state.oeffnen`).
async fn an_bote(state: &AppState, a: Anfrage) -> Result<Antwort, AppError> {
    #[cfg(test)]
    {
        let ersatz = state.oeffnen.ersatz.lock().unwrap_or_else(|e| e.into_inner()).clone();
        if let Some(f) = ersatz {
            return Ok(f(a).await);
        }
    }
    let Some(bote) = state.bote.clone() else {
        return Err(fehler(StatusCode::SERVICE_UNAVAILABLE, "bote-fehlt", SATZ_BOTE_FEHLT));
    };
    bote.anfragen(&a).await.map_err(|s| {
        tracing::warn!("Projekt anlegen: Bote nicht erreicht ({s})");
        fehler(StatusCode::SERVICE_UNAVAILABLE, "bote-fehlt", SATZ_BOTE_FEHLT)
    })
}

/// Die Prüfung mit dem Lesestand des Dienstes (liest die Platte, blockiert).
fn vorpruefen(state: &AppState, e: &Eingabe) -> Result<(Eingabe, crate::vertrag::schwerpunkte::Schwerpunkte), String> {
    let text = match std::fs::read(state.schwerpunkte_datei()) {
        Ok(b) => String::from_utf8(b).map_err(|_| "data/schwerpunkte.toml ist kein UTF-8.".to_string())?,
        Err(f) if f.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(f) => return Err(format!("data/schwerpunkte.toml ist nicht lesbar ({f}).")),
    };
    anlegen::pruefen(e, &state.alle_quellen(), &text)
}

/// Die Nachricht an die Hauptsitzung (als Antwort des Inhabers, Bezug `nachricht`,
/// damit der Chat die Notiz beim Abschluss nicht überschreibt).
fn notiz(e: &Eingabe) -> String {
    format!(
        "Der Inhaber hat im Dashboard das Projekt „{}“ (Kennung {}, Schwerpunkt {}) angelegt.\nKurzbeschreibung: {}\nBitte einen Chat für das Projekt starten und die Seite ausbauen.",
        e.titel, e.slug, e.schwerpunkt, e.summary
    )
}

/// `POST /api/projects`.
pub async fn anlegen(
    State(state): State<AppState>,
    inhaber: Option<Extension<Inhaber>>,
    kopf: HeaderMap,
    koerper: Bytes,
) -> Result<(StatusCode, Json<ProjektAngelegt>), AppError> {
    if inhaber.is_none() {
        return Err(AppError::anmeldung_noetig());
    }
    if !aus_browser(&kopf) {
        return Err(AppError::abgelehnt(SATZ_NUR_BROWSER));
    }
    json_kopf_pruefen(&kopf)?;
    let e: Eingabe = serde_json::from_slice(&koerper).map_err(|_| AppError::unlesbar(SATZ_KOERPER))?;
    let e = anlegen::form_pruefen(&e).map_err(AppError::unlesbar)?;
    let speicher = state.speicher()?;
    let s = state.clone();
    let (e, schwerpunkte) = tokio::task::spawn_blocking(move || vorpruefen(&s, &e))
        .await
        .map_err(|_| AppError::intern("Die Prüfung wurde abgebrochen."))?
        .map_err(AppError::unlesbar)?;
    let slug = e.slug.clone();
    let vorgaenge = Speicher::im_hintergrund(speicher.clone(), move |sp| sp.vorgaenge_fuer(&slug, false)).await.map_err(|f| {
        tracing::error!("Projekt anlegen: Journal nicht lesbar ({f}).");
        AppError::nicht_verfuegbar(state.speicher_satz())
    })?;
    if !vorgaenge.is_empty() {
        return Err(AppError::konflikt(format!("Zur Kennung „{}“ gibt es schon Vorgänge im Journal; bitte eine andere wählen.", e.slug)));
    }
    // Erst nach den Prüfungen zählen: Abgewiesene Versuche verbrauchen keinen Platz, nur Anfragen an den Boten.
    if !state.projekt_anlegen.nehmen_bis(std::time::Instant::now(), JE_MINUTE) {
        tracing::warn!("Projekt anlegen: mehr als {JE_MINUTE} je Minute, abgelehnt.");
        return Err(AppError::zu_viele(SATZ_GRENZE));
    }
    // Eigene Aufgabe: Bricht das Zeitlimit der Anfrage ab, laufen Bote, Abgleich und
    // Nachricht trotzdem zu Ende (sonst stünde ein Commit ohne Vorgang da).
    tokio::spawn(fertigstellen(state, speicher, e, schwerpunkte)).await.map_err(|_| AppError::intern("Das Anlegen wurde abgebrochen."))?
}

/// Bote, Abgleich und Nachricht an die Hauptsitzung, nach der Vorprüfung.
async fn fertigstellen(
    state: AppState,
    speicher: std::sync::Arc<Speicher>,
    e: Eingabe,
    schwerpunkte: crate::vertrag::schwerpunkte::Schwerpunkte,
) -> Result<(StatusCode, Json<ProjektAngelegt>), AppError> {
    let anfrage = Anfrage::ProjektAnlegen { slug: e.slug.clone(), titel: e.titel.clone(), summary: e.summary.clone(), schwerpunkt: e.schwerpunkt.clone() };
    match an_bote(&state, anfrage).await? {
        Antwort::Ok => {}
        Antwort::Fehler { satz } if satz.starts_with(SATZ_UNLESBAR.trim_end_matches('.')) => {
            tracing::warn!("Projekt anlegen: der Bote kennt die Anfrage nicht (älterer Bote).");
            return Err(fehler(StatusCode::SERVICE_UNAVAILABLE, "bote-zu-alt", SATZ_BOTE_ZU_ALT));
        }
        Antwort::Fehler { satz } => {
            tracing::warn!("Projekt anlegen {}: vom Boten abgelehnt.", e.slug);
            return Err(fehler(StatusCode::UNPROCESSABLE_ENTITY, "anlegen-abgelehnt", satz));
        }
        andere => {
            tracing::warn!("Projekt anlegen: unerwartete Antwort des Boten ({}).", andere.art());
            return Err(fehler(StatusCode::SERVICE_UNAVAILABLE, "bote-fehlt", SATZ_BOTE_FEHLT));
        }
    }
    // Sofort abgleichen: Der Beobachter sähe den neuen Ordner erst in bis zu 2 s.
    let inhalt = state.inhalt.clone();
    let slug = e.slug.clone();
    let (aenderungen, sichtbar) = tokio::task::spawn_blocking(move || {
        let a = inhalt.abgleichen();
        (Some(a), inhalt.bestand().ordner_da(&slug))
    })
    .await
    .unwrap_or((None, false));
    // Auch in den Ereigniskanal: Der Beobachter sieht danach keinen Unterschied mehr, offene Seiten erführen sonst nichts.
    if let Some(a) = aenderungen {
        super::events::abgeglichen_melden(&state, &a);
    }
    if !sichtbar {
        tracing::warn!("Projekt anlegen {}: committet, aber im Bestand noch nicht sichtbar.", e.slug);
    }
    let benachrichtigt = match anlegen::hauptsitzung(&schwerpunkte) {
        Some(ziel) => {
            let (ziel, titel, text) = (ziel.to_string(), format!("Neues Projekt {}", e.slug), notiz(&e));
            let schreiben = move |sp: &Speicher| sp.vorgang_anlegen_mit_notiz(VorgangsArt::Antwort, &ziel, &titel, Some("nachricht"), "browser", Some(&text));
            match Speicher::im_hintergrund(speicher, schreiben).await {
                Ok((_, ereignis)) => {
                    melden(&state, &ereignis);
                    true
                }
                Err(f) => {
                    tracing::error!("Projekt anlegen {}: Nachricht an die Hauptsitzung nicht im Journal ({f}).", e.slug);
                    false
                }
            }
        }
        None => false,
    };
    let mut satz = format!("Projekt „{}“ angelegt.", e.titel);
    satz += match (benachrichtigt, anlegen::hauptsitzung(&schwerpunkte).is_some(), schwerpunkte.hauptsitzung.is_some()) {
        (true, _, _) => " Die Hauptsitzung hat eine Nachricht bekommen.",
        (false, true, _) => " Die Nachricht an die Hauptsitzung ging nicht ins Journal; bitte ihr selbst Bescheid geben.",
        (false, false, true) => " Die Hauptsitzung wurde nicht benachrichtigt: `hauptsitzung` in data/schwerpunkte.toml ist keine gültige Kennung.",
        (false, false, false) => " Die Hauptsitzung wurde nicht benachrichtigt: In data/schwerpunkte.toml ist keine `hauptsitzung` eingetragen.",
    };
    if !sichtbar {
        satz += " Die Seite erscheint gleich; sonst bitte neu laden.";
    }
    tracing::info!("Projekt anlegen {}: angelegt.", e.slug);
    Ok((StatusCode::CREATED, Json(ProjektAngelegt { slug: e.slug, hauptsitzung_benachrichtigt: benachrichtigt, sichtbar, satz })))
}

#[cfg(test)]
mod tests;
