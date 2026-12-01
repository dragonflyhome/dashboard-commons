use std::cell::Cell;
use std::path::PathBuf;
use std::sync::Mutex;

use super::*;
use crate::vertrag::bote::{Anfrage, MAX_ZEILE};

type Antworter = Box<dyn Fn(&Abruf<'_>) -> Result<Rohantwort, &'static str>>;
/// Methode, Host, Port, Pfad, Körper, Zugang.
type Aufruf = (String, String, u16, String, Value, String);

/// Ein falscher Transport: merkt sich jeden Aufruf.
struct Falsch {
    antworter: Antworter,
    gesehen: Mutex<Vec<Aufruf>>,
}

impl Falsch {
    fn neu(f: impl Fn(&Abruf<'_>) -> Result<Rohantwort, &'static str> + 'static) -> Falsch {
        Falsch { antworter: Box::new(f), gesehen: Mutex::new(Vec::new()) }
    }
    fn aufrufe(&self) -> Vec<Aufruf> {
        self.gesehen.lock().unwrap().clone()
    }
}

impl Transport for Falsch {
    fn senden(&self, a: &Abruf<'_>) -> Result<Rohantwort, &'static str> {
        assert!(a.frist <= HTTP_HOECHSTENS && !a.frist.is_zero());
        let koerper = a.koerper.map(|k| serde_json::from_slice(k).unwrap()).unwrap_or(Value::Null);
        let verb = if a.koerper.is_some() { "POST" } else { "GET" };
        self.gesehen.lock().unwrap().push((verb.into(), a.ziel.host.clone(), a.ziel.port, a.ziel.pfad.clone(), koerper, a.zugang.into()));
        (self.antworter)(a)
    }
}

fn ok(v: Value) -> Result<Rohantwort, &'static str> {
    Ok(Rohantwort { status: 200, koerper: serde_json::to_vec(&v).unwrap() })
}

fn sitzung(api: &str) -> Value {
    json!({
        "capabilities": {"urn:ietf:params:jmap:core": {}, MAIL: {}},
        "accounts": {
            "A1": {"name": "jemand@example.org", "accountCapabilities": {MAIL: {}}},
            "A2": {"name": "Kontakte", "accountCapabilities": {"urn:ietf:params:jmap:contacts": {}}},
        },
        "apiUrl": api,
    })
}

fn mail(nr: u32, gelesen: bool) -> Value {
    let keywords = if gelesen { json!({"$seen": true}) } else { json!({}) };
    json!({
        "id": format!("m{nr}"),
        "from": [{"name": if nr.is_multiple_of(2) { Value::Null } else { json!("Jemand") }, "email": "jemand@example.org"}],
        "subject": format!("Betreff {nr}"),
        "receivedAt": format!("2026-11-{:02}T08:00:00Z", nr),
        "preview": "Erste Zeile\n\n   zweite\tZeile",
        "keywords": keywords,
    })
}

/// Ein JMAP-Server unter `https://<host>`: Sitzung, Posteingang, `mails`.
fn server(api: &'static str, mails: Vec<Value>) -> impl Fn(&Abruf<'_>) -> Result<Rohantwort, &'static str> {
    move |a| match a.koerper {
        None => ok(sitzung(api)),
        Some(k) => {
            let anfrage: Value = serde_json::from_slice(k).unwrap();
            match anfrage["methodCalls"][0][0].as_str().unwrap() {
                "Mailbox/query" => ok(json!({"methodResponses": [["Mailbox/query", {"ids": ["eingang-1"]}, "m"]]})),
                _ => ok(json!({"methodResponses": [
                    ["Email/query", {"ids": []}, "q"],
                    ["Email/get", {"list": mails.clone()}, "g"],
                ]})),
            }
        }
    }
}

/// `data/postfach.toml` in einem eigenen Temp-Ordner.
fn datei(name: &str, text: &str) -> PathBuf {
    let ordner = std::env::temp_dir().join(format!("dashboard-postfach-{name}-{}", std::process::id()));
    std::fs::create_dir_all(&ordner).unwrap();
    let d = ordner.join(DATEI);
    std::fs::write(&d, text).unwrap();
    d
}

fn konto(name: &str, url: &str) -> String {
    format!("[[konto]]\nname = \"{name}\"\nsession_url = \"{url}\"\nbenutzer = \"jemand@example.org\"\nschluessel = \"postfach-test\"\n\n")
}

fn tresor(ziel: &str) -> Option<Zeroizing<String>> {
    assert_eq!(ziel, "ranke/postfach-test");
    Some(Zeroizing::new("geheim".to_string()))
}

fn konten(a: Antwort) -> Vec<PostfachKonto> {
    match a {
        Antwort::Postfach(k) => k,
        a => panic!("{a:?}"),
    }
}

/// M1: Die Anfrage trägt keine Adresse.
#[test]
fn anfrage_ohne_adresse() {
    assert_eq!(serde_json::to_string(&Anfrage::Postfach).unwrap(), r#"{"art":"postfach"}"#);
}

/// M2: nur https, kein Benutzerteil, Host und Port der apiUrl wie die Sitzung.
#[test]
fn url_pruefen_regeln() {
    let z = url_pruefen("HTTPS://Example.ORG:8443/jmap?x=1", None).unwrap();
    assert_eq!(z, Ziel { host: "example.org".into(), port: 8443, pfad: "/jmap?x=1".into() });
    assert_eq!(url_pruefen("https://example.org", None).unwrap().pfad, "/");
    assert_eq!(url_pruefen("https://example.org?a", None).unwrap().pfad, "/?a");
    assert_eq!(url_pruefen("https://[2001:db8::1]:8443/a", None).unwrap().host, "2001:db8::1");
    for schlecht in [
        "http://example.org/",
        "ftp://example.org/",
        "https://jemand@example.org/",
        "https://jemand:pw@example.org/",
        "https://example.org:0/",
        "https://example.org:/",
        "https://example.org:99999/",
        "https://example.org:+443/",
        "https://exa mple.org/",
        "https://example.org/#teil",
        "https://example.org\\@example.com/",
        "https:///pfad",
        "https://[::1/",
        "https://[::1]x/",
        "https://exämple.org/",
        "",
    ] {
        assert_eq!(url_pruefen(schlecht, None), Err(ADRESSE_UNGUELTIG), "{schlecht}");
    }
    let basis = url_pruefen("https://example.org/.well-known/jmap", None).unwrap();
    assert!(url_pruefen("https://EXAMPLE.org:443/api", Some(&basis)).is_ok());
    assert_eq!(url_pruefen("https://example.org:8443/api", Some(&basis)), Err(API_FREMD));
    assert_eq!(url_pruefen("https://api.example.org/api", Some(&basis)), Err(API_FREMD));
    assert_eq!(url_pruefen("http://example.org/api", Some(&basis)), Err(ADRESSE_UNGUELTIG));
}

/// M2: Mail muss angeboten sein; nur Konten mit Mail.
#[test]
fn sitzung_regeln() {
    let basis = url_pruefen("https://example.org/.well-known/jmap", None).unwrap();
    let s = sitzung_pruefen(&sitzung("https://example.org/api"), &basis).unwrap();
    assert_eq!(s.konten, vec!["A1".to_string()]);
    assert_eq!(s.api.pfad, "/api");
    let mut ohne = sitzung("https://example.org/api");
    ohne["capabilities"].as_object_mut().unwrap().remove(MAIL);
    assert_eq!(sitzung_pruefen(&ohne, &basis), Err(KEIN_MAIL));
    let mut keins = sitzung("https://example.org/api");
    keins["accounts"].as_object_mut().unwrap().remove("A1");
    assert_eq!(sitzung_pruefen(&keins, &basis), Err(KEIN_KONTO));
    assert_eq!(sitzung_pruefen(&sitzung("https://example.org:444/api"), &basis), Err(API_FREMD));
}

/// H7: Das Hauptkonto für Mail zuerst, dann die übrigen bis zur Grenze.
#[test]
fn hauptkonto_zuerst() {
    let basis = url_pruefen("https://example.org/.well-known/jmap", None).unwrap();
    let mut s = sitzung("https://example.org/api");
    for id in ["B1", "B2", "B3", "Z9"] {
        s["accounts"][id] = json!({"accountCapabilities": {MAIL: {}}});
    }
    s["primaryAccounts"] = json!({MAIL: "Z9"});
    assert_eq!(sitzung_pruefen(&s, &basis).unwrap().konten, ["Z9", "A1", "B1"]);
    // Ein Hauptkonto ohne Mail zählt nicht.
    s["primaryAccounts"] = json!({MAIL: "A2"});
    assert_eq!(sitzung_pruefen(&s, &basis).unwrap().konten, ["A1", "B1", "B2"]);
}

/// M4: Positivliste, using fest, properties ohne Körper.
#[test]
fn nur_methoden_der_positivliste() {
    for a in [anfrage_posteingang("A1"), anfrage_mails("A1", "eingang-1")] {
        assert!(nur_erlaubte_methoden(&a), "{a}");
        assert_eq!(a["using"], json!(USING));
        for m in a["methodCalls"].as_array().unwrap() {
            assert!(METHODEN.contains(&m[0].as_str().unwrap()), "{m}");
        }
    }
    let mails = anfrage_mails("A1", "eingang-1");
    assert_eq!(mails["methodCalls"][1][1]["properties"], json!(["from", "subject", "receivedAt", "preview", "keywords"]));
    assert_eq!(mails["methodCalls"][1][1]["#ids"]["resultOf"], "q");
    assert_eq!(mails["methodCalls"][0][1]["limit"], 50);
    let mut fremd = anfrage_posteingang("A1");
    fremd["methodCalls"][0][0] = json!("Email/set");
    assert!(!nur_erlaubte_methoden(&fremd));
    let mut using = anfrage_posteingang("A1");
    using["using"] = json!(["urn:ietf:params:jmap:core", MAIL, "urn:ietf:params:jmap:submission"]);
    assert!(!nur_erlaubte_methoden(&using));
}

/// Zwei Zugänge; ein JMAP-Konto ohne Mail wird übersprungen; neueste zuerst, ungelesen aus `$seen`.
#[test]
fn gluecklicher_weg() {
    let d = datei("gut", &(konto("Eins", "https://example.org/.well-known/jmap") + &konto("Zwei", "https://example.org:8443/jmap")));
    let netz = Falsch::neu(|a| {
        if a.ziel.port == 443 {
            server("https://example.org/api", vec![mail(1, true), mail(3, false), mail(2, false)])(a)
        } else {
            server("https://example.org:8443/api", vec![mail(5, true)])(a)
        }
    });
    let k = konten(abrufen(Some(&d), &tresor, &netz));
    assert_eq!(k.len(), 2);
    assert_eq!((k[0].name.as_str(), k[0].fehler.as_deref(), k[0].zeilen.len()), ("Eins", None, 3));
    assert_eq!(k[0].zeilen.iter().map(|z| z.betreff.as_str()).collect::<Vec<_>>(), ["Betreff 3", "Betreff 2", "Betreff 1"]);
    assert_eq!(k[0].zeilen[0].von, "Jemand <jemand@example.org>");
    assert_eq!(k[0].zeilen[1].von, "jemand@example.org");
    assert_eq!(k[0].zeilen[0].vorschau, "Erste Zeile zweite Zeile");
    assert_eq!(k[0].zeilen[0].datum, "2026-11-03T08:00:00Z");
    assert_eq!(k[0].zeilen.iter().map(|z| z.ungelesen).collect::<Vec<_>>(), [true, true, false]);
    assert_eq!((k[1].zeilen.len(), k[1].zeilen[0].ungelesen), (1, false));
    let aufrufe = netz.aufrufe();
    // Je Zugang: Sitzung, Posteingang, Mails; A2 (ohne Mail) nie.
    assert_eq!(aufrufe.len(), 6);
    assert!(aufrufe.iter().all(|a| a.4.is_null() || a.4["methodCalls"][0][1]["accountId"] == "A1"));
    assert!(aufrufe.iter().all(|a| a.5 == "Basic amVtYW5kQGV4YW1wbGUub3JnOmdlaGVpbQ=="));
    assert_eq!((aufrufe[0].0.as_str(), aufrufe[0].3.as_str()), ("GET", "/.well-known/jmap"));
    assert_eq!((aufrufe[1].0.as_str(), aufrufe[1].3.as_str()), ("POST", "/api"));
}

/// M2/M3: http oder ein Benutzerteil: weder Tresor noch Netz; apiUrl fremd: kein POST.
#[test]
fn adressen_abgelehnt() {
    for url in ["http://example.org/.well-known/jmap", "https://jemand:pw@example.org/.well-known/jmap"] {
        let d = datei("http", &konto("Eins", url));
        let gelesen = Cell::new(0);
        let netz = Falsch::neu(|_| panic!("kein Aufruf"));
        let k = konten(abrufen(
            Some(&d),
            &|z| {
                gelesen.set(gelesen.get() + 1);
                tresor(z)
            },
            &netz,
        ));
        assert_eq!(k[0].fehler.as_deref(), Some(ADRESSE_UNGUELTIG), "{url}");
        assert_eq!(gelesen.get(), 0, "Tresor vor der Prüfung gelesen: {url}");
    }
    // H2: Ein Eintrag ohne die Vorsilbe wird nie gelesen.
    let d = datei("vorsilbe", &konto("Eins", "https://example.org/jmap").replace("postfach-test", "mail-test"));
    let netz = Falsch::neu(|_| panic!("kein Aufruf"));
    let k = konten(abrufen(Some(&d), &|_| panic!("Tresor gelesen"), &netz));
    assert_eq!(k[0].fehler.as_deref(), Some(SCHLUESSEL_FREMD));
    for api in ["https://example.com/api", "https://example.org:8443/api"] {
        let d = datei("fremd", &konto("Eins", "https://example.org/.well-known/jmap"));
        let netz = Falsch::neu(move |_| ok(sitzung(api)));
        let k = konten(abrufen(Some(&d), &tresor, &netz));
        assert_eq!(k[0].fehler.as_deref(), Some(API_FREMD), "{api}");
        assert_eq!(netz.aufrufe().len(), 1, "nur die Sitzung: {api}");
    }
}

/// M6: Ein Konto scheitert mit festem Satz, das andere bleibt.
#[test]
fn ein_fehler_laesst_die_anderen() {
    let d = datei("teil", &(konto("Eins", "https://example.org/.well-known/jmap") + &konto("Zwei", "https://example.org:8443/jmap")));
    for (antwort, satz) in [
        (Ok(Rohantwort { status: 302, koerper: Vec::new() }), WEITERLEITUNG),
        (Ok(Rohantwort { status: 401, koerper: b"Bitte anmelden".to_vec() }), ZUGANG_ABGELEHNT),
        (Ok(Rohantwort { status: 500, koerper: b"Server-Text".to_vec() }), SERVER_FEHLER),
        (Ok(Rohantwort { status: 200, koerper: b"kein json".to_vec() }), UNLESBAR),
        (Ok(Rohantwort { status: 200, koerper: vec![b' '; ANTWORT_HOECHSTENS + 1] }), ZU_GROSS),
        (Err(ZEIT), ZEIT),
    ] {
        let netz = Falsch::neu(move |a| if a.ziel.port == 443 { antwort.clone() } else { server("https://example.org:8443/api", vec![mail(1, false)])(a) });
        let k = konten(abrufen(Some(&d), &tresor, &netz));
        assert_eq!((k[0].fehler.as_deref(), k[0].zeilen.len()), (Some(satz), 0));
        assert_eq!((k[1].fehler.as_deref(), k[1].zeilen.len()), (None, 1));
    }
}

/// S3: ohne Datei, ohne Einträge oder unlesbar: ein fester Satz für alles.
#[test]
fn quelle_fehlt_oder_ungueltig() {
    let fehler = |a: Antwort| match a {
        Antwort::Fehler { satz } => satz,
        a => panic!("{a:?}"),
    };
    let netz = Falsch::neu(|_| panic!("kein Aufruf"));
    assert_eq!(fehler(abrufen(None, &tresor, &netz)), QUELLE_FEHLT);
    assert_eq!(fehler(abrufen(Some(Path::new("C:/gibt-es-nicht/postfach.toml")), &tresor, &netz)), QUELLE_FEHLT);
    assert_eq!(fehler(abrufen(Some(&datei("leer", "")), &tresor, &netz)), QUELLE_FEHLT);
    let fremd = konto("Eins", "https://example.org/") + "url = \"https://example.org/\"\n";
    let viele = konto("Eins", "https://example.org/").repeat(KONTEN_HOECHSTENS + 1);
    let schluessel = konto("Eins", "https://example.org/").replace("postfach-test", "../x");
    for (name, text) in [("kaputt", "[[konto]\n"), ("fremd", fremd.as_str()), ("viele", viele.as_str()), ("schluessel", schluessel.as_str())] {
        assert_eq!(fehler(abrufen(Some(&datei(name, text)), &tresor, &netz)), QUELLE_UNGUELTIG, "{name}");
    }
    let d = datei("ohne-tresor", &konto("Eins", "https://example.org/"));
    assert_eq!(konten(abrufen(Some(&d), &|_| None, &netz))[0].fehler.as_deref(), Some(SCHLUESSEL_FEHLT));
}

/// M5: Felder gekürzt, ohne Steuerzeichen.
#[test]
fn felder_gekuerzt() {
    let lang = format!("{}\u{0}\u{1b}[31m", "Wort\n".repeat(1000));
    let z = zeile(&json!({"from": [{"name": lang, "email": "jemand@example.org"}], "subject": lang, "preview": lang, "receivedAt": lang}));
    assert_eq!(z.betreff.chars().count(), BETREFF_ZEICHEN);
    assert_eq!(z.vorschau.chars().count(), VORSCHAU_ZEICHEN);
    assert_eq!(z.von.chars().count(), VON_ZEICHEN);
    assert_eq!(z.datum.chars().count(), DATUM_ZEICHEN);
    assert!(z.ungelesen, "ohne keywords: ungelesen");
    assert_eq!(kuerzen("  a\u{0}b \n\t c\u{1b} ", 10), "ab c");
    assert_eq!(zeile(&json!({})).von, "");
    // H1: Richtungs- und Nullbreite-Zeichen fallen weg.
    let z = zeile(&json!({"from": [{"name": "Bank\u{202E}gro.elpmaxe\u{200B}\u{2066}\u{FEFF}", "email": "jemand@example.org"}]}));
    assert_eq!(z.von, "Bankgro.elpmaxe <jemand@example.org>");
}

/// H3: Solange der Merker steht, bekommt ein zweiter Abruf keinen; nach dem Ende wieder frei.
#[test]
fn ein_abruf_zur_zeit() {
    static MERKER: AtomicBool = AtomicBool::new(false);
    let erster = belegen(&MERKER).expect("frei");
    assert!(belegen(&MERKER).is_none());
    drop(erster);
    assert!(belegen(&MERKER).is_some());
}

/// M5: Die volle Antwort (alle Konten, je 50 Zeilen in voller Länge, 4 Bytes je Zeichen) passt in die Pipe.
#[test]
fn antwort_passt_in_die_pipe() {
    let voll = "😀".repeat(1000);
    let z = zeile(&json!({"from": [{"name": voll, "email": voll}], "subject": voll, "preview": voll, "receivedAt": voll}));
    let k = PostfachKonto { name: kuerzen(&voll, NAME_ZEICHEN), zeilen: vec![z; ZEILEN], fehler: Some(WEITERLEITUNG.into()) };
    let zeile = serde_json::to_string(&Antwort::Postfach(vec![k; KONTEN_HOECHSTENS])).unwrap();
    assert!(zeile.len() < MAX_ZEILE, "{} Bytes", zeile.len());
}

/// M3: WinHTTP spricht nur TLS; ein Server ohne TLS (hier lokal) liefert nichts.
#[cfg(windows)]
#[test]
fn winhttp_nur_mit_tls() {
    use std::io::{Read, Write};
    let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = l.local_addr().unwrap().port();
    // Nicht blockierend mit Frist: Scheitert WinHTTP vor dem Verbinden, endet der Faden trotzdem (H4).
    l.set_nonblocking(true).unwrap();
    let t = std::thread::spawn(move || {
        let ende = std::time::Instant::now() + Duration::from_secs(10);
        while std::time::Instant::now() < ende {
            match l.accept() {
                Ok((mut s, _)) => {
                    let _ = s.set_nonblocking(false);
                    let _ = s.set_read_timeout(Some(Duration::from_secs(5)));
                    let mut b = [0u8; 1024];
                    let _ = s.read(&mut b);
                    let _ = s.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n{}");
                    return;
                }
                Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => std::thread::sleep(Duration::from_millis(20)),
                Err(_) => return,
            }
        }
    });
    let ziel = url_pruefen(&format!("https://127.0.0.1:{port}/"), None).unwrap();
    let r = WinHttp.senden(&Abruf { ziel: &ziel, zugang: "Basic eA==", koerper: None, frist: Duration::from_secs(5) });
    assert!(matches!(r, Err(NICHT_ERREICHBAR) | Err("Die sichere Verbindung zum Server ließ sich nicht prüfen.")), "{r:?}");
    let _ = t.join();
}
