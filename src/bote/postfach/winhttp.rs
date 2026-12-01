//! Transport mit WinHTTP (TLS und Zertifikate prüft Schannel): nur HTTPS
//! (`WINHTTP_FLAG_SECURE`), nie Weiterleitungen, keine `SECURITY_FLAG_IGNORE_*`,
//! keine Cookies, keine automatische Windows-Anmeldung. Die ganze Anfrage bleibt
//! in `frist`; mehr als `ANTWORT_HOECHSTENS` liest er nicht.

use std::ffi::c_void;
use std::ptr::{null, null_mut};
use std::time::Instant;

use windows_sys::Win32::Networking::WinHttp::*;
use zeroize::Zeroizing;

use super::{ANTWORT_HOECHSTENS, Abruf, NICHT_ERREICHBAR, Rohantwort, Transport, ZEIT, ZU_GROSS};

/// Zertifikat ungültig oder TLS gescheitert (ERROR_WINHTTP_SECURE_FAILURE und Verwandte).
const UNSICHER: &str = "Die sichere Verbindung zum Server ließ sich nicht prüfen.";

pub struct WinHttp;

/// Ein WinHTTP-Griff, beim Wegwerfen geschlossen.
struct Griff(*mut c_void);

impl Drop for Griff {
    fn drop(&mut self) {
        // SAFETY: ein von WinHTTP geöffneter, noch nicht geschlossener Griff.
        unsafe { WinHttpCloseHandle(self.0) };
    }
}

fn griff(h: *mut c_void) -> Result<Griff, &'static str> {
    if h.is_null() { Err(letzter_fehler()) } else { Ok(Griff(h)) }
}

fn breit(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

/// Ein fester Satz zum letzten WinHTTP-Fehler.
fn letzter_fehler() -> &'static str {
    match std::io::Error::last_os_error().raw_os_error().map(|c| c as u32) {
        Some(ERROR_WINHTTP_TIMEOUT) => ZEIT,
        Some(
            ERROR_WINHTTP_SECURE_FAILURE | ERROR_WINHTTP_SECURE_INVALID_CERT | ERROR_WINHTTP_SECURE_CERT_CN_INVALID | ERROR_WINHTTP_SECURE_CERT_DATE_INVALID,
        ) => UNSICHER,
        _ => NICHT_ERREICHBAR,
    }
}

fn pruefen(ok: windows_sys::core::BOOL) -> Result<(), &'static str> {
    if ok == 0 { Err(letzter_fehler()) } else { Ok(()) }
}

/// Setzt die Zeitlimits aus dem Rest bis `ende`; ist nichts mehr übrig, ein Fehler.
/// Namensauflösung, Verbinden und Senden laufen alle in einem `WinHttpSendRequest`
/// und teilen sich den Rest (ein Viertel, ein Viertel, die Hälfte), damit dieser
/// Aufruf zusammen nicht länger dauert. Das Empfangen bekommt den ganzen Rest; vor
/// jedem Empfangsaufruf wird neu gesetzt.
fn zeit_setzen(h: &Griff, ende: Instant) -> Result<(), &'static str> {
    let rest = ende.saturating_duration_since(Instant::now());
    if rest.is_zero() {
        return Err(ZEIT);
    }
    let ms = i32::try_from(rest.as_millis()).unwrap_or(i32::MAX).max(4);
    // SAFETY: gültiger Griff.
    pruefen(unsafe { WinHttpSetTimeouts(h.0, ms / 4, ms / 4, ms / 2, ms) })
}

fn option_u32(h: &Griff, option: u32, wert: u32) -> Result<(), &'static str> {
    // SAFETY: gültiger Griff, Puffer ist ein u32 dieser Funktion.
    pruefen(unsafe { WinHttpSetOption(h.0, option, (&wert as *const u32).cast(), 4) })
}

impl Transport for WinHttp {
    fn senden(&self, a: &Abruf<'_>) -> Result<Rohantwort, &'static str> {
        let ende = Instant::now() + a.frist;
        let agent = breit("dashboard-bote");
        // SAFETY: nullterminierte Texte dieser Funktion; Griffe schließt `Griff`.
        let sitzung = griff(unsafe { WinHttpOpen(agent.as_ptr(), WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, null(), null(), 0) })?;
        zeit_setzen(&sitzung, ende)?;
        option_u32(&sitzung, WINHTTP_OPTION_REDIRECT_POLICY, WINHTTP_OPTION_REDIRECT_POLICY_NEVER)?;
        let host = breit(&a.ziel.host);
        // SAFETY: wie oben.
        let verbindung = griff(unsafe { WinHttpConnect(sitzung.0, host.as_ptr(), a.ziel.port, 0) })?;
        let verb = breit(if a.koerper.is_some() { "POST" } else { "GET" });
        let pfad = breit(&a.ziel.pfad);
        // SAFETY: wie oben; ohne Version, Referrer und Accept-Liste (Standard).
        let anfrage = griff(unsafe { WinHttpOpenRequest(verbindung.0, verb.as_ptr(), pfad.as_ptr(), null(), null(), null(), WINHTTP_FLAG_SECURE) })?;
        // Weiterleitung, Cookies und eigene Anmeldung von WinHTTP aus; nie Windows-Zugang senden.
        option_u32(&anfrage, WINHTTP_OPTION_DISABLE_FEATURE, WINHTTP_DISABLE_REDIRECTS | WINHTTP_DISABLE_COOKIES | WINHTTP_DISABLE_AUTHENTICATION)?;
        option_u32(&anfrage, WINHTTP_OPTION_AUTOLOGON_POLICY, WINHTTP_AUTOLOGON_SECURITY_LEVEL_HIGH)?;

        // Kopfzeilen mit dem Zugang: vorab groß genug, danach überschrieben.
        let typ = if a.koerper.is_some() { "\r\nContent-Type: application/json" } else { "" };
        let teile = ["Authorization: ", a.zugang, "\r\nAccept: application/json", typ];
        let mut kopf = Zeroizing::new(Vec::<u16>::with_capacity(teile.iter().map(|t| t.len()).sum::<usize>() + 1));
        for t in teile {
            kopf.extend(t.encode_utf16());
        }
        let koerper = a.koerper.unwrap_or_default();
        let laenge = u32::try_from(koerper.len()).map_err(|_| ZU_GROSS)?;
        zeit_setzen(&anfrage, ende)?;
        // SAFETY: Kopf und Körper leben bis zum Ende dieser Funktion; Längen passen.
        pruefen(unsafe { WinHttpSendRequest(anfrage.0, kopf.as_ptr(), kopf.len() as u32, koerper.as_ptr().cast(), laenge, laenge, 0) })?;
        drop(kopf);
        zeit_setzen(&anfrage, ende)?;
        // SAFETY: gültiger Griff, reserviert ist null.
        pruefen(unsafe { WinHttpReceiveResponse(anfrage.0, null_mut()) })?;

        let mut status: u32 = 0;
        let mut groesse: u32 = 4;
        // SAFETY: Puffer ist ein u32 dieser Funktion, Länge 4.
        pruefen(unsafe {
            WinHttpQueryHeaders(
                anfrage.0,
                WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
                null(),
                (&mut status as *mut u32).cast(),
                &mut groesse,
                null_mut(),
            )
        })?;

        let mut daten = Vec::new();
        let mut puffer = vec![0u8; 64 * 1024];
        loop {
            zeit_setzen(&anfrage, ende)?;
            let mut gelesen: u32 = 0;
            // SAFETY: Puffer dieser Funktion mit seiner Länge.
            pruefen(unsafe { WinHttpReadData(anfrage.0, puffer.as_mut_ptr().cast(), puffer.len() as u32, &mut gelesen) })?;
            if gelesen == 0 {
                break;
            }
            if daten.len() + gelesen as usize > ANTWORT_HOECHSTENS {
                return Err(ZU_GROSS);
            }
            daten.extend_from_slice(&puffer[..gelesen as usize]);
        }
        Ok(Rohantwort { status: u16::try_from(status).unwrap_or(0), koerper: daten })
    }
}
