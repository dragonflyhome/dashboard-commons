//! `/api/pc`: Messwerte, Systemanwendungen (Rechner-Teil), `data/pc.toml`
//! und Backup je Projekt. Seit Schritt E2 geschützt (`sicherheit::oeffentlich`
//! nennt ihn nicht), im Klartext.
//!
//! `/api/pc/benutzer`: die Benutzer-Daten, die sonst der Bote unter dem Konto des
//! Konto liest (Ordnergrößen, winget, Autostart, Werkzeuge), und die
//! Schlüssel-Zähler. Der Weg ist geschützt (`sicherheit::oeffentlich`): Ohne
//! Windows-Anmeldung antwortet die Schleuse 401 mit `WWW-Authenticate:
//! Negotiate`, erst darauf schickt der Browser seinen Nachweis. Auf einem
//! freien Weg täte er das nie (Etappe 7b).
//!
//! `/api/pc/verlauf` (Etappe 2e) und `/api/pc/verlauf/voll` (Hotfix 3a-1):
//! der Verlauf des PCs als Ereignisse (`vertrag::verlauf`), mit Starts,
//! Systemmeldungen und den Vorgängen des Dashboards; seit Schritt E2 beide
//! geschützt und gleich. Die Oberfläche liest `/voll`; der kurze Weg bleibt
//! für Werkzeuge (curl, mit Anmeldung).

use axum::Json;
use axum::extract::State;
use axum::http::Uri;
use chrono::{DateTime, FixedOffset, Local, NaiveDate};

use super::vertrag::{PcBenutzer, PcReport, ProjectBackup, SchluesselGrund, SchluesselStand, SysAppsBenutzer, SysAppsRechner};
use super::vorgaenge::{abfrage, angegeben};
use crate::app::AppState;
use crate::fehler::AppError;
use crate::kalender::orte::Orte;
use crate::pc::pcdata::{self, PcData};
use crate::speicher::aufgaben::Zeit;
use crate::speicher::{Speicher, pc_ereignisse, sicherung};
use crate::vertrag::anstehend::{Meldung, MeldungsArt};
use crate::vertrag::api::{Vorgang, Zustand as VorgangsZustand};
use crate::vertrag::bedeutung::Bedeutung;
use crate::vertrag::verlauf::{self, Art, Ereignis, Genauigkeit, Quelle, Verlauf, VerlaufHinweis, VerlaufHinweisArt as HinweisArt};

/// `GET /api/pc` (geschützt): im Klartext, auch Rechnername und Datenträger.
pub async fn bericht(State(state): State<AppState>) -> Json<PcReport> {
    Json(bericht_bauen(&state).await)
}

/// Der Bericht für `/api/pc`, noch mit allen Texten.
pub async fn bericht_bauen(state: &AppState) -> PcReport {
    let snapshot = state.snapshot.read().await.clone();
    // data/pc.toml und die Projekte aus dem ContentStore (Etappe 2d).
    let bestand = state.inhalt.bestand();
    let (data, data_error) = match &bestand.pc {
        Ok(d) => (d.clone(), None),
        Err(e) => (Default::default(), Some(e.clone())),
    };
    let sysapps = {
        let s = state.sysapps.read().await;
        SysAppsRechner {
            refreshed_at: s.refreshed_at,
            windows: s.windows.clone(),
            services_running: s.services_running.clone(),
            services_total: s.services_total,
            errors: s.lokal_fehler.clone(),
        }
    };
    // Entscheidung archiv-status: archivierte Projekte fehlen im Cockpit.
    let (projects, _) = bestand.liste_sichtbar();
    let project_backups = projects
        .iter()
        .filter_map(|p| {
            p.meta.backup.as_ref().map(|b| ProjectBackup {
                slug: p.slug.clone(),
                title: p.meta.title.clone(),
                chat: p.meta.chat.clone(),
                backup: b.clone(),
                bedeutung: Bedeutung::aus_wort_oder_neutral(b),
                backup_note: p.meta.backup_note.clone(),
            })
        })
        .collect();
    let backup_stand = data_error.is_none().then(|| data.backup.lage());
    PcReport { snapshot, sysapps, data, data_error, backup_stand, project_backups }
}

/// `GET /api/pc/benutzer` (geschützt): im Klartext, auch der Name des Rechners
/// und die Namen der Datenträger (auf `/api/pc` stehen dort Platzhalter).
pub async fn benutzer(State(state): State<AppState>) -> Json<PcBenutzer> {
    Json(benutzer_bauen(&state).await)
}

/// Die Benutzer-Daten für `/api/pc/benutzer`, mit allen Texten.
pub async fn benutzer_bauen(state: &AppState) -> PcBenutzer {
    let (rechner, platten) = {
        let s = state.snapshot.read().await;
        (s.host.clone(), s.disks.clone())
    };
    let inventory = state.inventory.read().await.clone();
    let schluessel = schluessel_stand(state).await;
    let s = state.sysapps.read().await;
    let (bote, stand) = if state.bote.is_some() {
        let fehlt = s.benutzer_fehler.is_some() || s.benutzer_stand.is_none() || schluessel.grund == Some(SchluesselGrund::BoteFehlt);
        (if fehlt { "bote-fehlt" } else { "da" }, s.benutzer_stand)
    } else {
        // Ohne Boten liest der Dienst selbst, zusammen mit dem Rechner-Teil.
        ("da", s.refreshed_at)
    };
    let sysapps = SysAppsBenutzer { autostart: s.autostart.clone(), tools: s.tools.clone(), winget: s.winget.clone(), winget_error: s.winget_error.clone() };
    PcBenutzer { rechner, platten, inventory, sysapps, schluessel, bote, stand }
}

/// Stand der Schlüssel. Mit Boten über ihn; antwortet er nicht (getrennt
/// oder ausgelastet), ist der Stand `unbekannt` mit `bote-fehlt`. Lässt sich
/// die Liste nicht lesen, `unbekannt` mit `liste-unlesbar`.
async fn schluessel_stand(state: &AppState) -> SchluesselStand {
    match super::schluessel::ansichten(state).await {
        Ok((v, hinweis)) => schluessel_stand_aus(&v, hinweis.is_some()),
        Err(e) => {
            tracing::warn!("Schlüssel-Liste nicht lesbar: {e}");
            SchluesselStand::unbekannt(SchluesselGrund::ListeUnlesbar)
        }
    }
}

/// Der Stand aus den Ansichten: antwortet der Bote nicht, `bote-fehlt`;
/// meldet er für einen Schlüssel einen Fehler, `tresor-fehler` (Etappe 3a+:
/// unbekannt, nie als „fehlt“ gezählt); sonst die Zahlen.
pub(crate) fn schluessel_stand_aus(v: &[crate::schluessel::KeyView], bote_fehlt: bool) -> SchluesselStand {
    use crate::vertrag::api::TresorStand;
    if bote_fehlt {
        return SchluesselStand::unbekannt(SchluesselGrund::BoteFehlt);
    }
    if v.iter().any(|k| k.stand() == TresorStand::Unbekannt) {
        return SchluesselStand::unbekannt(SchluesselGrund::TresorFehler);
    }
    let gespeichert = v.iter().filter(|k| k.stand() == TresorStand::Gespeichert).count();
    SchluesselStand::aus_zahlen(gespeichert, v.len() - gespeichert)
}

// ----- Verlauf (Etappe 2e) -----

/// `GET /api/pc/verlauf?seit=…&bis=…`: der Verlauf des PCs aus allen
/// Quellen, ohne zugesagte Reihenfolge. `seit` und `bis` als JJJJ-MM-TT
/// (`seit` ab Tagesanfang, `bis` bis Tagesende) oder RFC 3339; ohne Angabe
/// die letzten 90 Tage bis jetzt. Falsche Angabe oder mehr als 400 Tage: 422 mit Satz.
///
/// Geschützt wie `/api/pc`: Einträge von Hand, Updates, Installation,
/// Sicherungen, die Starts, Systemmeldungen und die Vorgänge des Dashboards
/// (Slug `dashboard`). Das Archiv der Windows-Ereignisse wird gelesen, wenn
/// `seit` vor der Grenze von 90 Tagen liegt. Beim Standard ist das immer so:
/// `seit` fällt dann auf den Tagesanfang vor 90 Tagen, die Grenze auf jetzt
/// minus 90 Tage; das Archiv trägt also die Stunden dazwischen bei.
/// Auch `GET /api/pc/verlauf/voll` (derselbe Verlauf, Schritt E2).
pub async fn verlauf(State(state): State<AppState>, uri: Uri) -> Result<Json<Verlauf>, AppError> {
    verlauf_bauen(&state, &uri, Umfang::Pc).await.map(Json)
}

/// Wessen Verlauf [`verlauf_bauen`] baut.
#[derive(Debug, Clone, Copy)]
pub enum Umfang<'a> {
    /// Der PC (`/api/pc/verlauf`).
    Pc,
    /// Ein Projekt (`/api/projekte/<slug>/verlauf`, Etappe B8, immer angemeldet).
    Projekt(&'a str),
}

/// Der Verlauf für alle Wege: Zeitraum, Quellen und Hinweise. Ohne `bis`
/// endet er beim PC jetzt, bei einem Projekt [`VERLAUF_TAGE`] Tage nach heute
/// (Fristen und Geplantes von Hand stehen in der Zukunft).
pub async fn verlauf_bauen(state: &AppState, uri: &Uri, umfang: Umfang<'_>) -> Result<Verlauf, AppError> {
    let jetzt = Local::now().fixed_offset();
    let vorschau = match umfang {
        Umfang::Pc => 0,
        Umfang::Projekt(_) => VERLAUF_TAGE,
    };
    // „heute“, Tagesbeginn und die Tage von `seit`/`bis` am Blickort; ohne IANA-Zone Rechnertag und Windows-Mitternacht.
    let orte = Orte::aus_bestand(&state.inhalt.bestand());
    let kennung = state.blickort();
    let heute = orte.heute_am(kennung.as_deref(), jetzt.to_utc());
    let beginn = |d: NaiveDate| orte.tagesbeginn(kennung.as_deref(), d).unwrap_or_else(|| verlauf::tagesanfang(d).fixed_offset());
    let (seit, bis) = zeitraum(uri, &jetzt, vorschau, heute, &beginn)?;
    let tag = |t: &DateTime<FixedOffset>| orte.tag_von_zeitpunkt(kennung.as_deref(), &verlauf::zeit_text(t)).unwrap_or(t.date_naive());
    let tage = (tag(&seit), tag(&bis));
    let mut ereignisse = Vec::new();
    let mut hinweise = Vec::new();
    match umfang {
        Umfang::Pc => pc_quellen(state, (&seit, &jetzt, heute), &tag, &mut ereignisse, &mut hinweise).await?,
        Umfang::Projekt(slug) => projekt_quellen(state, slug, heute, &mut ereignisse, &mut hinweise).await?,
    }
    ereignisse.retain(|e| verlauf::im_zeitraum(e, &seit, &bis, tage));
    Ok(Verlauf { ereignisse, seit: verlauf::zeit_text(&seit), bis: verlauf::zeit_text(&bis), hinweise })
}

/// Die Quellen des PCs (siehe [`verlauf`]); `zeit` ist `seit`, jetzt und heute, `tag` der Tag eines Zeitpunkts am Blickort.
async fn pc_quellen(
    state: &AppState,
    zeit: (&DateTime<FixedOffset>, &DateTime<FixedOffset>, NaiveDate),
    tag: &(dyn Fn(&DateTime<FixedOffset>) -> NaiveDate + Sync),
    ereignisse: &mut Vec<Ereignis>,
    hinweise: &mut Vec<VerlaufHinweis>,
) -> Result<(), AppError> {
    let (seit, jetzt, heute) = (*zeit.0, zeit.1, zeit.2);
    match &state.inhalt.bestand().pc {
        Ok(d) => ereignisse.extend(aus_pc_toml(d, heute, hinweise)),
        Err(satz) => hinweise.push(VerlaufHinweis::neu(HinweisArt::HandFehlt, format!("Einträge von Hand fehlen: {satz}"))),
    }
    for f in &state.sysapps.read().await.lokal_fehler {
        hinweise.push(VerlaufHinweis::neu(HinweisArt::SammlerUnvollstaendig, format!("Windows-Ereignisse, letzter Lauf des Sammlers unvollständig: {f}")));
    }
    let mit_archiv = seit < pc_ereignisse::archiv_grenze(jetzt);
    match state.speicher.clone() {
        None => hinweise.push(VerlaufHinweis::neu(HinweisArt::OhneSpeicher, SATZ_OHNE_SPEICHER)),
        Some(s) => {
            let (pc, meldungen, vorgaenge) = Speicher::im_hintergrund(s, move |s| {
                let pc = s.pc_ereignisse_lesen(mit_archiv)?;
                let meldungen = s.meldungen_mit_archiv()?;
                let vorgaenge = s.vorgaenge_alle()?;
                Ok((pc, meldungen, vorgaenge))
            })
            .await
            .map_err(|e| {
                tracing::error!("Verlauf: Datenspeicher: {e} ({})", e.einzelheiten());
                AppError::intern(format!("{e} Einzelheiten stehen im Protokoll."))
            })?;
            if mit_archiv && let Some(ab) = windows_ereignisse_ab(&pc).filter(|ab| seit < *ab) {
                hinweise.push(VerlaufHinweis::neu(
                    HinweisArt::BeginntAb,
                    format!(
                        "Starts und Update-Ereignisse gibt es erst ab {} (90 Tage vor dem ersten Lauf des Sammlers); Hotfixes sind vollständig.",
                        tag(&ab).format("%Y-%m-%d")
                    ),
                ));
            }
            ereignisse.extend(pc.into_iter().map(|a| a.ereignis));
            ereignisse.extend(meldungen.iter().filter(|m| m.system).map(aus_meldung));
            // Entscheidung archiv-status: kein Merge-Antrag für ein archiviertes Projekt.
            // Der Weckruf zum Aufräumen geht nur den Chat an, nicht den Verlauf des Inhabers;
            // eine Nachricht des Inhabers steht im Verlauf ihres Projekts, nicht hier.
            let ohne = state.archivierte();
            let sichtbar = |v: &&crate::api::vertrag::Vorgang| {
                v.slug == VORGAENGE_SLUG
                    && v.art != crate::api::vertrag::VorgangsArt::Aufraeumen
                    && !crate::speicher::vorgaenge::ist_nachricht(v)
                    && !crate::speicher::vorgaenge::ist_still(v, &ohne)
            };
            ereignisse.extend(vorgaenge.iter().filter(sichtbar).map(aus_vorgang));
        }
    }
    // Wo der offene Speicher sichert (im Dienst `pfade.sicherung`), sonst der Ordner aus den Einstellungen.
    let ordner = match &state.speicher {
        Some(s) => s.sicherungs_ordner().to_path_buf(),
        None => state.sicherungs_ordner(),
    };
    match tokio::task::spawn_blocking(move || sicherung::sicherungen_im_ordner(&ordner)).await {
        Ok(Ok(liste)) => ereignisse.extend(liste.iter().map(aus_sicherung)),
        andere => {
            // Der Grund (mit Pfad) nur ins Protokoll; der Satz bleibt kurz.
            let grund = match andere {
                Ok(Err(e)) => e.to_string(),
                Err(e) => e.to_string(),
                Ok(Ok(_)) => String::new(),
            };
            tracing::warn!("Verlauf: Sicherungsordner nicht lesbar: {grund}");
            hinweise.push(VerlaufHinweis::neu(HinweisArt::SicherungenFehlen, "Die Sicherungen fehlen: Der Sicherungsordner lässt sich nicht lesen."));
        }
    }
    Ok(())
}

/// Die Quellen eines Projekts (Etappe B8, Übersetzung in `projektverlauf`):
/// `daten/zeitstrahl.toml` als `hand`, Arbeiten, Schritte und fertige
/// Etappen, die Vorgänge des Slugs (Bauten, Antworten auf Fragen, andere),
/// seine Meldungen, die offenen Fristen und die Entscheidungen mit dem Slug
/// in `projekte`. Ohne Datenspeicher fehlt sein Teil, mit Hinweis.
async fn projekt_quellen(
    state: &AppState,
    slug: &str,
    heute: NaiveDate,
    ereignisse: &mut Vec<Ereignis>,
    hinweise: &mut Vec<VerlaufHinweis>,
) -> Result<(), AppError> {
    use crate::projektverlauf as pv;
    use crate::vertrag::daten::DatenInhalt;
    let bestand = state.inhalt.bestand();
    match bestand.daten(slug, "zeitstrahl") {
        Ok(Some((DatenInhalt::Zeitstrahl(z), _))) => ereignisse.extend(verlauf::aus_zeitstrahl(&z, heute)),
        Ok(_) => {}
        Err(e) => hinweise.push(VerlaufHinweis::neu(HinweisArt::HandFehlt, format!("{e} Bis das behoben ist, fehlen die Einträge von Hand."))),
    }
    // Eine unlesbare plan.toml meldet /plan; hier fehlen dann nur die fertigen Etappen.
    let plan = match bestand.daten(slug, "plan") {
        Ok(Some((DatenInhalt::Plan(p), _))) => Some(p),
        _ => None,
    };
    match state.speicher.clone() {
        None => hinweise.push(VerlaufHinweis::neu(HinweisArt::OhneSpeicher, SATZ_PROJEKT_OHNE_SPEICHER)),
        Some(s) => {
            // shortcut: voller Durchlauf durch Arbeiten, Vorgänge und Meldungen samt Archiv je Abruf;
            // Index nach Projekt, sobald das Archiv einige tausend Einträge hat.
            let (arbeiten, vorgaenge, meldungen) =
                Speicher::im_hintergrund(s, |s| Ok((s.arbeiten_mit_archiv()?, s.vorgaenge_alle()?, s.meldungen_mit_archiv()?))).await.map_err(|e| {
                    tracing::error!("Verlauf: Datenspeicher: {e} ({})", e.einzelheiten());
                    AppError::intern(format!("{e} Einzelheiten stehen im Protokoll."))
                })?;
            ereignisse.extend(pv::aus_arbeiten(slug, plan.as_ref(), &arbeiten));
            ereignisse.extend(pv::aus_vorgaengen(slug, &vorgaenge));
            let ohne_doppelte = pv::aus_meldungen(slug, &meldungen, ereignisse);
            ereignisse.extend(ohne_doppelte);
        }
    }
    let inhalt = super::anstehend::inhalt_sammeln(state).await?;
    ereignisse.extend(pv::aus_fristen(&crate::fristen::fristenliste(&inhalt, Some(slug))));
    let ordner = state.entscheidungen_dir.to_path_buf();
    let liste = tokio::task::spawn_blocking(move || super::system_seiten::entscheidungen_lesen(&ordner))
        .await
        .map_err(|e| AppError::intern(format!("Die Entscheidungen ließen sich nicht lesen ({e}).")))?;
    if let Some(w) = &liste.warnung {
        hinweise.push(VerlaufHinweis::neu(HinweisArt::EntscheidungenFehlen, format!("Die Entscheidungen fehlen: {w}")));
    }
    ereignisse.extend(pv::aus_entscheidungen(slug, &liste));
    Ok(())
}

/// Hinweis im Verlauf eines Projekts ohne Datenspeicher.
pub const SATZ_PROJEKT_OHNE_SPEICHER: &str =
    "Der Datenspeicher ist nicht offen: Arbeiten, Schritte, Antworten, Bauten, Vorgänge und Meldungen fehlen, ebenso Fristen aus Aufgaben und Arbeiten.";

/// Nur die Vorgänge dieses Chats gehören in den Verlauf des PCs.
pub const VORGAENGE_SLUG: &str = "dashboard";
/// Hinweis ohne Datenspeicher.
pub const SATZ_OHNE_SPEICHER: &str =
    "Der Datenspeicher ist nicht offen: Updates, Starts und die Installation von Windows fehlen, ebenso Meldungen und Vorgänge.";

/// Standard für `seit`: so viele Tage vor heute (Tagesanfang).
pub const VERLAUF_TAGE: i64 = 90;
/// Etappe 3a-1: höchstens so viele Tage auf einmal (länger: 422 mit Satz).
/// Eine Abfrage bleibt so klein, auch wenn das Archiv über Jahre wächst.
pub const VERLAUF_HOECHSTENS_TAGE: i64 = 400;

/// Wann ein Tag beginnt (am Blickort, sonst Windows-Mitternacht).
type Beginn<'a> = &'a dyn Fn(NaiveDate) -> DateTime<FixedOffset>;

/// `seit` und `bis` aus der Abfrage (siehe [`verlauf`]); ohne `bis` jetzt
/// plus `vorschau` Tage. Ein Datum JJJJ-MM-TT und der Standard für `seit`
/// ([`VERLAUF_TAGE`] vor `heute`) beginnen nach `beginn`.
fn zeitraum(
    uri: &Uri,
    jetzt: &DateTime<FixedOffset>,
    vorschau: i64,
    heute: NaiveDate,
    beginn: Beginn,
) -> Result<(DateTime<FixedOffset>, DateTime<FixedOffset>), AppError> {
    let seit = match angegeben(abfrage(uri, "seit")) {
        Some(t) => zeit_aus_abfrage("seit", &t, false, beginn)?,
        None => beginn(heute - chrono::Duration::days(VERLAUF_TAGE)),
    };
    // Ohne `bis` zählt die Vorschau nicht gegen die Länge (sonst ginge „seit“ allein weniger weit zurück).
    let (bis, vorschau) = match angegeben(abfrage(uri, "bis")) {
        Some(t) => (zeit_aus_abfrage("bis", &t, true, beginn)?, 0),
        None => (*jetzt + chrono::Duration::days(vorschau), vorschau),
    };
    if seit > bis {
        return Err(AppError::unlesbar("„seit“ liegt nach „bis“. Bitte einen Zeitraum angeben, der vorwärts läuft."));
    }
    if bis - seit > chrono::Duration::days(VERLAUF_HOECHSTENS_TAGE + vorschau) {
        return Err(AppError::unlesbar(format!(
            "Der Zeitraum ist zu lang: höchstens {VERLAUF_HOECHSTENS_TAGE} Tage auf einmal. Bitte „seit“ und „bis“ enger wählen, etwa seit=2026-01-01&bis=2026-12-31."
        )));
    }
    Ok((seit, bis))
}

/// Ein Datum JJJJ-MM-TT (Tagesanfang nach `beginn`, bei `ende` Tagesende) oder RFC 3339.
fn zeit_aus_abfrage(name: &str, text: &str, ende: bool, beginn: Beginn) -> Result<DateTime<FixedOffset>, AppError> {
    if let Ok(t) = DateTime::parse_from_rfc3339(text) {
        return Ok(t);
    }
    let tag = NaiveDate::parse_from_str(text, "%Y-%m-%d").ok().filter(|_| text.len() == 10);
    match tag {
        Some(t) if !ende => Ok(beginn(t)),
        Some(t) => match t.succ_opt() {
            Some(n) => Ok(beginn(n) - chrono::Duration::seconds(1)),
            None => Ok(beginn(t)),
        },
        None => Err(AppError::unlesbar(format!(
            "Bei „{name}“ steht „{text}“. Erlaubt ist ein Datum JJJJ-MM-TT oder eine Zeit nach RFC 3339, etwa {name}=2026-10-01 oder {name}=2026-10-01T08:00:00+02:00."
        ))),
    }
}

/// Ab wann es Starts und Update-Ereignisse gibt: 90 Tage vor dem ersten Lauf
/// des Sammlers (so weit liest er die Ereignisanzeige). `None` ohne Einträge.
fn windows_ereignisse_ab(pc: &[pc_ereignisse::PcEreignisEintrag]) -> Option<DateTime<FixedOffset>> {
    pc.iter().filter_map(|a| DateTime::parse_from_rfc3339(&a.zuerst_gesehen).ok()).min().map(|t| t - chrono::Duration::days(pc_ereignisse::ARCHIV_NACH_TAGEN))
}

/// `data/pc.toml` `[[history]]` als Ereignisse (Quelle `hand`). Einträge ohne
/// `kennung` (alte Form, bis Schritt 6) bekommen eine aus Datum und Titel;
/// dazu ein Hinweis, ebenso für Einträge ohne lesbares Datum und doppelte Kennungen.
pub fn aus_pc_toml(d: &PcData, heute: NaiveDate, hinweise: &mut Vec<VerlaufHinweis>) -> Vec<Ereignis> {
    let mut liste = Vec::new();
    let mut ohne_kennung = 0;
    for h in &d.history {
        if h.kennung.as_deref().is_none_or(|k| k.trim().is_empty()) {
            ohne_kennung += 1;
        }
        let hand = verlauf::Hand { kennung: h.kennung.as_deref(), datum: &h.date, titel: &h.title, text: Some(&h.note), art: None, farbe: None };
        match hand.ereignis(heute) {
            Some(e) => liste.push(e),
            None => hinweise.push(VerlaufHinweis::neu(
                HinweisArt::DatumUnlesbar,
                format!("{}: Der Eintrag „{}“ hat kein lesbares Datum („{}“) und fehlt im Verlauf.", pcdata::DATEI, h.title, h.date),
            )),
        }
    }
    if ohne_kennung > 0 {
        hinweise.push(VerlaufHinweis::neu(
            HinweisArt::OhneKennung,
            format!(
                "{}: {ohne_kennung} von {} Einträgen in [[history]] ohne `kennung` (bis Schritt 6 erlaubt); ihre Kennung ist aus Datum und Titel gebildet und ändert sich mit ihnen.",
                pcdata::DATEI,
                d.history.len()
            ),
        ));
    }
    if verlauf::eindeutig_machen(&mut liste) > 0 {
        hinweise.push(VerlaufHinweis::neu(
            HinweisArt::KennungDoppelt,
            format!(
                "{}: Eine `kennung` in [[history]] steht doppelt da; der Verlauf gibt jeder Wiederholung die nächste freie Endung (-2, -3, …).",
                pcdata::DATEI
            ),
        ));
    }
    liste
}

/// Eine Systemmeldung als Ereignis: `zeit` ist `erstellt`, die Art kommt aus
/// dem Zustand. Fehler und Fristen: offen `problem`, behoben `erledigt`;
/// Hinweis und fertig: `routine` (so bestätigt).
pub fn aus_meldung(m: &Meldung) -> Ereignis {
    let art = match m.art {
        MeldungsArt::Fehler | MeldungsArt::Frist if m.behoben.is_none() => Art::Problem,
        MeldungsArt::Fehler | MeldungsArt::Frist => Art::Erledigt,
        MeldungsArt::Info | MeldungsArt::Fertig => Art::Routine,
    };
    Ereignis {
        kennung: format!("meldung:{}", m.id),
        zeit: m.erstellt.clone(),
        genauigkeit: Genauigkeit::Minute,
        bis: None,
        titel: m.titel.clone(),
        text: m.text.clone(),
        quelle: Quelle::Meldung,
        art,
        verweis: Some("/anstehend".to_string()),
    }
}

/// Ein Vorgang als Ereignis: `zeit` ist `erstellt`; erledigt `erledigt`,
/// sonst (offen, zugestellt, übernommen) `begonnen`. Einen Zustand
/// „zurückgezogen“ (dann `abgebrochen`) haben Vorgänge heute nicht.
pub fn aus_vorgang(v: &Vorgang) -> Ereignis {
    Ereignis {
        kennung: format!("vorgang:{}", v.id),
        zeit: v.erstellt.clone(),
        genauigkeit: Genauigkeit::Minute,
        bis: None,
        titel: v.titel.clone(),
        text: v.notiz.clone(),
        quelle: Quelle::Vorgang,
        art: if v.zustand == VorgangsZustand::Erledigt { Art::Erledigt } else { Art::Begonnen },
        verweis: Some("/vorgaenge".to_string()),
    }
}

/// Eine Sicherung als Ereignis: tägliche `routine`, vor einem Umbau `erledigt`.
pub fn aus_sicherung(s: &sicherung::SicherungsDatei) -> Ereignis {
    let (titel, art) = match &s.vor {
        None => ("Tägliche Sicherung des Datenspeichers".to_string(), Art::Routine),
        Some(z) => (format!("Sicherung des Datenspeichers vor {z}"), Art::Erledigt),
    };
    Ereignis {
        kennung: format!("sicherung:{}", s.name),
        zeit: verlauf::zeit_text(&s.zeit),
        genauigkeit: Genauigkeit::Minute,
        bis: None,
        titel,
        text: Some(s.name.clone()),
        quelle: Quelle::Sicherung,
        art,
        verweis: Some("/daten".to_string()),
    }
}

/// Ein Lauf des Archivs der Windows-Ereignisse (aus dem Minutentakt in
/// `api::aufgaben::spawn_ablauf`): älter als 90 Tage ins Archiv.
pub async fn archiv_lauf(state: &AppState, jetzt: Zeit) -> usize {
    let Some(speicher) = state.speicher.clone() else { return 0 };
    match Speicher::im_hintergrund(speicher, move |s| s.pc_ereignisse_archivieren(&jetzt)).await {
        Ok(n) => {
            if n > 0 {
                tracing::info!("{n} Windows-Ereignis(se) ins Archiv verschoben (älter als {} Tage)", pc_ereignisse::ARCHIV_NACH_TAGEN);
            }
            n
        }
        Err(e) => {
            tracing::warn!("Archiv der Windows-Ereignisse: {e} ({})", e.einzelheiten());
            0
        }
    }
}

#[cfg(test)]
mod tests {
    use axum::Router;
    use axum::body::Body;
    use axum::http::{Request, StatusCode};
    use chrono::{Duration, Timelike};
    use http_body_util::BodyExt;
    use serde_json::Value;
    use tower::ServiceExt;

    use super::*;
    use crate::app::{beispiel_fuer_tests, router, router_angemeldet};
    use crate::speicher::meldungen::{NeueMeldung, Wiederholung};
    use crate::vertrag::api::VorgangsArt;

    async fn hole(app: &Router, pfad: &str) -> (StatusCode, Value) {
        let req = Request::get(pfad).header("host", "127.0.0.1:8787").body(Body::empty()).unwrap();
        let res = app.clone().oneshot(req).await.unwrap();
        let status = res.status();
        let bytes = res.into_body().collect().await.unwrap().to_bytes();
        (status, serde_json::from_slice(&bytes).unwrap_or_else(|_| Value::String(String::from_utf8_lossy(&bytes).into())))
    }

    fn kennungen(v: &Value) -> Vec<String> {
        let mut k: Vec<String> = v["ereignisse"].as_array().unwrap().iter().map(|e| e["kennung"].as_str().unwrap().to_string()).collect();
        k.sort();
        k
    }

    /// `jetzt` minus `d` Tage als JJJJ-MM-TT am Blickort, wie der Server `seit`/`bis` deutet
    /// (nicht im Versatz des Rechners: am Abend fiele der Tag sonst auf den Folgetag am Blickort).
    fn tag_am_blickort(state: &AppState, jetzt: &DateTime<FixedOffset>) -> impl Fn(i64) -> String + use<> {
        let orte = Orte::aus_bestand(&state.inhalt.bestand());
        let (kennung, jetzt) = (state.blickort(), *jetzt);
        move |d| orte.tag_von_zeitpunkt(kennung.as_deref(), &verlauf::zeit_text(&(jetzt - Duration::days(d)))).unwrap().format("%Y-%m-%d").to_string()
    }

    /// Ein Zustand mit Daten in jeder Quelle: zwei Starts (vor 2 und vor 100
    /// Tagen, der zweite im Archiv), eine Systemmeldung, eine Meldung eines
    /// Projekts, ein Vorgang, eine Sicherung; dazu die drei Einträge von Hand
    /// aus tests/beispiel/data/pc.toml.
    fn zustand_mit_daten() -> (AppState, DateTime<FixedOffset>) {
        let state = AppState::fuer_tests(&beispiel_fuer_tests());
        let s = state.speicher.clone().unwrap();
        let jetzt = crate::speicher::aufgaben::jetzt().with_nanosecond(0).unwrap();
        let starts = [jetzt - Duration::days(2), jetzt - Duration::days(100)];
        s.pc_ereignisse_einspielen(&crate::pc::ereignisse::starts(&starts), &jetzt).unwrap();
        let meldung = |projekt: &str, system: bool| NeueMeldung {
            projekt: projekt.into(),
            art: MeldungsArt::Fehler,
            schluessel: format!("{projekt}/bote-fehlt"),
            titel: "Der Bote fehlt.".into(),
            text: None,
            verweis: None,
            system,
            geschuetzt: false,
            von: "server".into(),
        };
        s.meldung_melden(meldung("dashboard", true), Wiederholung::Zustand, &jetzt).unwrap();
        s.meldung_melden(meldung("schaufenster", false), Wiederholung::Zustand, &jetzt).unwrap();
        s.vorgang_anlegen(VorgangsArt::Abnahme, "dashboard", "Abnahme Verlauf", None, "browser").unwrap();
        s.vorgang_anlegen(VorgangsArt::Frage, "schaufenster", "Frage an den Inhaber", None, "chat").unwrap();
        s.sichern().unwrap();
        (state, jetzt)
    }

    /// Schritt E2: ohne Anmeldung 401 ohne Ereignisse; angemeldet Einträge von
    /// Hand und Sicherung, Standard 90 Tage.
    #[tokio::test]
    async fn verlauf_standard_90_tage_und_eintraege_von_hand() {
        let (state, _) = zustand_mit_daten();
        let heute = crate::kalender::orte::heute_heimat(&state.inhalt.bestand());
        let (status, v) = hole(&router(state.clone()), "/api/pc/verlauf").await;
        assert_eq!((status, v["art"].as_str()), (StatusCode::UNAUTHORIZED, Some("anmeldung")), "{v}");
        assert!(v.get("ereignisse").is_none(), "{v}");
        let app = router_angemeldet(state);
        let (status, v) = hole(&app, "/api/pc/verlauf").await;
        assert_eq!(status, StatusCode::OK, "{v}");
        let k = kennungen(&v);
        assert!(k.iter().any(|k| k.starts_with("sicherung:dashboard-")), "{k:?}");
        assert!(!v["hinweise"].as_array().unwrap().iter().any(|h| h["art"] == "ohne-anmeldung"), "kein Hinweis mehr: {v}");
        let seit = DateTime::parse_from_rfc3339(v["seit"].as_str().unwrap()).unwrap();
        assert_eq!(seit.date_naive(), heute - Duration::days(VERLAUF_TAGE), "Tagesbeginn am Heimatort");
        assert_eq!((seit.hour(), seit.minute()), (0, 0));
        assert!(DateTime::parse_from_rfc3339(v["bis"].as_str().unwrap()).is_ok());
        let sicherung = v["ereignisse"].as_array().unwrap().iter().find(|e| e["quelle"] == "sicherung").unwrap();
        assert_eq!((sicherung["art"].as_str(), sicherung["verweis"].as_str()), (Some("routine"), Some("/daten")));
        // Einträge von Hand (Beispiel über vier Tage).
        let (_, v) = hole(&app, "/api/pc/verlauf?seit=2026-10-01&bis=2026-10-31").await;
        let k = kennungen(&v);
        for h in ["hand:erster", "hand:zweiter", "hand:dritter"] {
            assert!(k.contains(&h.to_string()), "{k:?}");
        }
        let e = v["ereignisse"].as_array().unwrap().iter().find(|e| e["kennung"] == "hand:zweiter").unwrap();
        assert_eq!((e["quelle"].as_str(), e["art"].as_str(), e["genauigkeit"].as_str()), (Some("hand"), Some("erledigt"), Some("tag")));
        assert_eq!(e["text"], "b");
    }

    /// Mit Anmeldung: dazu die Starts, die Systemmeldung (offen: problem) und
    /// der Vorgang des Dashboards (offen: begonnen); die Meldung und der Vorgang
    /// eines anderen Projekts gehören nicht in den PC-Verlauf.
    #[tokio::test]
    async fn verlauf_mit_anmeldung_mit_meldungen_und_vorgaengen() {
        let (state, jetzt) = zustand_mit_daten();
        // Ein Weckruf zum Aufräumen des Dashboard-Chats gehört nicht in den PC-Verlauf.
        state.speicher().unwrap().aufraeumen_anlegen(VORGAENGE_SLUG, "Aufräumen: 1 Eintrag steht lange unverändert", "Bitte prüfen.", &jetzt).unwrap();
        let app = router_angemeldet(state);
        let (status, v) = hole(&app, "/api/pc/verlauf").await;
        assert_eq!(status, StatusCode::OK, "{v}");
        let start = format!("start:{}", verlauf::zeit_text(&(jetzt - Duration::days(2))));
        assert!(kennungen(&v).contains(&start), "{v}");
        let e = v["ereignisse"].as_array().unwrap();
        assert_eq!(e.iter().filter(|e| e["quelle"] == "vorgang").count(), 1, "nur der Vorgang des Dashboards: {v}");
        let meldungen: Vec<&Value> = e.iter().filter(|e| e["quelle"] == "meldung").collect();
        assert_eq!(meldungen.len(), 1, "nur die Systemmeldung: {v}");
        assert_eq!((meldungen[0]["art"].as_str(), meldungen[0]["verweis"].as_str()), (Some("problem"), Some("/anstehend")));
        let vorgang = e.iter().find(|e| e["quelle"] == "vorgang").expect("Vorgang");
        assert_eq!(vorgang["art"], "begonnen");
        assert!(vorgang["kennung"].as_str().unwrap().starts_with("vorgang:v-"));
        assert!(!v["hinweise"].as_array().unwrap().iter().any(|h| h["art"] == "ohne-anmeldung"), "{v}");
    }

    /// Hotfix 3a-1: `/api/pc/verlauf/voll` ist geschützt. Ohne Anmeldung 401
    /// (unter Windows mit `WWW-Authenticate: Negotiate`, erst darauf schickt Edge
    /// den Nachweis), angemeldet derselbe Verlauf mit Starts, Meldung und Vorgang
    /// wie `/api/pc/verlauf` (Schritt E2); `seit` und `bis` gelten gleich.
    #[tokio::test]
    async fn verlauf_voll_nur_mit_anmeldung() {
        let (state, jetzt) = zustand_mit_daten();
        let req = Request::get("/api/pc/verlauf/voll").header("host", "127.0.0.1:8787").body(Body::empty()).unwrap();
        let res = router(state.clone()).oneshot(req).await.unwrap();
        assert_eq!(res.status(), StatusCode::UNAUTHORIZED);
        assert_eq!(res.headers().get("www-authenticate").and_then(|v| v.to_str().ok()), Some("Negotiate"));
        let tag = tag_am_blickort(&state, &jetzt);
        let app = router_angemeldet(state);
        let (status, v) = hole(&app, "/api/pc/verlauf/voll").await;
        assert_eq!(status, StatusCode::OK, "{v}");
        let start = format!("start:{}", verlauf::zeit_text(&(jetzt - Duration::days(2))));
        let k = kennungen(&v);
        assert!(k.contains(&start), "{k:?}");
        assert!(k.iter().any(|k| k.starts_with("meldung:")) && k.iter().any(|k| k.starts_with("vorgang:")), "{k:?}");
        let (_, kurz) = hole(&app, "/api/pc/verlauf").await;
        assert_eq!(kennungen(&kurz), k, "beide Wege zeigen dasselbe");
        let (_, v) = hole(&app, &format!("/api/pc/verlauf/voll?seit={}&bis={}", tag(120), tag(50))).await;
        assert!(!kennungen(&v).contains(&start), "{v}");
        let (status, _) = hole(&app, "/api/pc/verlauf/voll?seit=gestern").await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    }

    /// `seit` älter als 90 Tage: auch das Archiv; `seit` und `bis` begrenzen
    /// (auch als RFC 3339); falsche Angaben und `seit` nach `bis`: 422 mit Satz.
    #[tokio::test]
    async fn verlauf_zeitraum_archiv_und_falsche_angaben() {
        let (state, jetzt) = zustand_mit_daten();
        let tag = tag_am_blickort(&state, &jetzt);
        let app = router_angemeldet(state);
        let alt = format!("start:{}", verlauf::zeit_text(&(jetzt - Duration::days(100))));
        let neu = format!("start:{}", verlauf::zeit_text(&(jetzt - Duration::days(2))));
        let (_, v) = hole(&app, &format!("/api/pc/verlauf?seit={}", tag(120))).await;
        let k = kennungen(&v);
        assert!(k.contains(&alt) && k.contains(&neu), "{k:?}");
        // Nur bis vor 50 Tagen: der neue Start fehlt.
        let (_, v) = hole(&app, &format!("/api/pc/verlauf?seit={}&bis={}", tag(120), tag(50))).await;
        let k = kennungen(&v);
        assert!(k.contains(&alt) && !k.contains(&neu), "{k:?}");
        // bis = JJJJ-MM-TT schließt den ganzen Tag ein, RFC 3339 gilt genau.
        let (_, v) = hole(&app, &format!("/api/pc/verlauf?seit={}&bis={}", tag(3), tag(2))).await;
        assert!(kennungen(&v).contains(&neu), "{v}");
        let genau = verlauf::zeit_text(&(jetzt - Duration::days(2) - Duration::seconds(1))).replace('+', "%2B");
        let (_, v) = hole(&app, &format!("/api/pc/verlauf?seit={}&bis={genau}", tag(3))).await;
        assert!(!kennungen(&v).contains(&neu), "eine Sekunde davor: {v}");
        for (abfrage, stueck) in [
            ("seit=gestern", "Bei „seit“ steht „gestern“. Erlaubt ist ein Datum JJJJ-MM-TT oder eine Zeit nach RFC 3339"),
            ("bis=2026-13-01", "Bei „bis“ steht „2026-13-01“."),
            ("seit=2026-10-30&bis=2026-10-01", "„seit“ liegt nach „bis“."),
            ("seit=2025-01-01&bis=2026-10-30", "Der Zeitraum ist zu lang: höchstens 400 Tage auf einmal."),
        ] {
            let (status, v) = hole(&app, &format!("/api/pc/verlauf?{abfrage}")).await;
            assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "{abfrage}: {v}");
            assert!(v["fehler"].as_str().unwrap().starts_with(stueck), "{abfrage}: {v}");
        }
    }

    /// Ohne Datenspeicher: Einträge von Hand trotzdem, dazu der Hinweis. Direkt
    /// über `verlauf_bauen` (Schritt E2: der Weg ist geschützt, und unter macOS
    /// gibt es ohne Datenspeicher keine Anmeldung).
    #[tokio::test]
    async fn verlauf_ohne_speicher() {
        let state = AppState::fuer_tests_ohne_speicher(&beispiel_fuer_tests(), "kaputt");
        let uri: Uri = "/api/pc/verlauf?seit=2026-10-01&bis=2026-10-31".parse().unwrap();
        let v = serde_json::to_value(verlauf_bauen(&state, &uri, Umfang::Pc).await.unwrap()).unwrap();
        // Sicherungen kommen aus dem Ordner neben der (nie angelegten) Datei im Temp-Ordner; hier nur die von Hand.
        let hand: Vec<String> = kennungen(&v).into_iter().filter(|k| !k.starts_with("sicherung:")).collect();
        assert_eq!(hand, ["hand:dritter", "hand:erster", "hand:zweiter"]);
        assert!(v["hinweise"].as_array().unwrap().iter().any(|h| h["art"] == "ohne-speicher" && h["text"] == SATZ_OHNE_SPEICHER), "{v}");
    }

    #[test]
    fn pc_toml_ohne_kennung_und_doppelt() {
        let d = pcdata::lesen(
            "[[history]]\ndate = \"2026-10-12\"\ntitle = \"Netzteil getauscht\"\n\n[[history]]\nkennung = \"a\"\ndate = \"2026-10\"\ntitle = \"A\"\n\n\
             [[history]]\nkennung = \"a\"\ndate = \"irgendwann\"\ntitle = \"B\"\n\n[[history]]\nkennung = \"a\"\ndate = \"2026\"\ntitle = \"C\"\n",
        )
        .unwrap();
        let mut h = Vec::new();
        let e = aus_pc_toml(&d, NaiveDate::from_ymd_opt(2026, 10, 30).unwrap(), &mut h);
        let k: Vec<&str> = e.iter().map(|e| e.kennung.as_str()).collect();
        assert_eq!(k, ["hand:2026-10-12:netzteil-getauscht", "hand:a", "hand:a-2"]);
        assert_eq!(h.len(), 3, "{h:?}");
        assert!(h[0].text.starts_with("data/pc.toml: Der Eintrag „B“ hat kein lesbares Datum"), "{h:?}");
        assert!(h[1].text.starts_with("data/pc.toml: 1 von 4 Einträgen in [[history]] ohne `kennung`"), "{h:?}");
        // Etappe 3a+: der Satz verspricht nicht mehr fest „-2, -3“ (eindeutig_machen nimmt die nächste freie Endung).
        assert!(h[2].text.contains("nächste freie Endung") && !h[2].text.contains("hängt -2, -3 an"), "{h:?}");
        let arten: Vec<HinweisArt> = h.iter().map(|h| h.art).collect();
        assert_eq!(arten, [HinweisArt::DatumUnlesbar, HinweisArt::OhneKennung, HinweisArt::KennungDoppelt]);
        assert_eq!(serde_json::to_value(&h[0]).unwrap()["art"], "datum-unlesbar");
    }

    #[test]
    fn meldung_und_sicherung_als_ereignis() {
        let m = |art, behoben: Option<&str>| Meldung {
            id: "m-20261030-0001".into(),
            projekt: "dashboard".into(),
            art,
            schluessel: "dashboard/x".into(),
            titel: "T".into(),
            text: Some("ganz".into()),
            verweis: None,
            system: true,
            geschuetzt: false,
            von: "server".into(),
            erstellt: "2026-10-30T08:00:00+01:00".into(),
            zuletzt: "2026-10-30T09:00:00+01:00".into(),
            anzahl: 2,
            gelesen: None,
            behoben: behoben.map(str::to_string),
            archiviert: None,
            zusammengefasst: false,
        };
        let art = |a, b| aus_meldung(&m(a, b)).art;
        assert_eq!(art(MeldungsArt::Fehler, None), Art::Problem);
        assert_eq!(art(MeldungsArt::Fehler, Some("2026-10-30T10:00:00+01:00")), Art::Erledigt);
        assert_eq!(art(MeldungsArt::Frist, None), Art::Problem);
        assert_eq!(art(MeldungsArt::Info, None), Art::Routine);
        assert_eq!(art(MeldungsArt::Fertig, None), Art::Routine);
        let e = aus_meldung(&m(MeldungsArt::Info, None));
        assert_eq!((e.kennung.as_str(), e.zeit.as_str(), e.text.as_deref()), ("meldung:m-20261030-0001", "2026-10-30T08:00:00+01:00", Some("ganz")));
        let tag = NaiveDate::from_ymd_opt(2026, 10, 30).unwrap();
        let s = |vor: Option<&str>| sicherung::SicherungsDatei {
            name: "dashboard-2026-10-30-vor-schema-8.redb".into(),
            zeit: verlauf::tagesanfang(tag),
            vor: vor.map(str::to_string),
        };
        let e = aus_sicherung(&s(Some("schema-8")));
        assert_eq!((e.kennung.as_str(), e.art, e.quelle), ("sicherung:dashboard-2026-10-30-vor-schema-8.redb", Art::Erledigt, Quelle::Sicherung));
        assert_eq!(aus_sicherung(&s(None)).art, Art::Routine);
    }
}
