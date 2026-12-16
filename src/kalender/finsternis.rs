// Herkunft: Verfahren nach Jean Meeus, Astronomical Algorithms (2. Auflage 1998), Kapitel 54
// „Eclipses“: aus der Zahl k einer mittleren Neumond- oder Vollmondzeit die Zeit der größten
// Finsternis, γ (kleinster Abstand der Schattenachse vom Erdmittelpunkt in Erdradien), u
// (Radius des Kernschattens in der Grundebene) und daraus Art und Größe. Die Rechnung ist
// das veröffentlichte Verfahren, kein übernommener Code; der Rechenkern für ΔT und Zeitpunkte
// steht in [`super::himmel`] (Apache-2.0, Herkunft dort im Kopf).

//! Sonnen- und Mondfinsternisse (Kalender): wann, welche Art, wie groß, für die ganze Erde.
//! Ob eine Sonnenfinsternis am Ort zu sehen ist, steht nicht hier.

use super::himmel;

/// Art einer Finsternis.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Art {
    SonnenTotal,
    SonneRing,
    /// Ringförmig-total (hybrid).
    SonneHybrid,
    SonnePartiell,
    MondTotal,
    MondPartiell,
    MondHalbschatten,
}

impl Art {
    pub fn kennung(self) -> &'static str {
        match self {
            Art::SonnenTotal => "sonne-total",
            Art::SonneRing => "sonne-ring",
            Art::SonneHybrid => "sonne-hybrid",
            Art::SonnePartiell => "sonne-partiell",
            Art::MondTotal => "mond-total",
            Art::MondPartiell => "mond-partiell",
            Art::MondHalbschatten => "mond-halbschatten",
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Art::SonnenTotal => "Totale Sonnenfinsternis",
            Art::SonneRing => "Ringförmige Sonnenfinsternis",
            Art::SonneHybrid => "Ringförmig-totale Sonnenfinsternis",
            Art::SonnePartiell => "Partielle Sonnenfinsternis",
            Art::MondTotal => "Totale Mondfinsternis",
            Art::MondPartiell => "Partielle Mondfinsternis",
            Art::MondHalbschatten => "Halbschatten-Mondfinsternis",
        }
    }

    pub fn ist_sonne(self) -> bool {
        matches!(self, Art::SonnenTotal | Art::SonneRing | Art::SonneHybrid | Art::SonnePartiell)
    }
}

/// Eine Finsternis: Zeitpunkt der größten Finsternis in Weltzeit (Tage wie in
/// [`super::himmel`]) und in dynamischer Zeit, Art, γ und Größe (bei der Sonne die größte
/// Bedeckung für partielle, sonst 1; beim Mond die Größe im Kernschatten, bei
/// Halbschattenfinsternissen die im Halbschatten).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Finsternis {
    pub zeit: f64,
    pub zeit_dynamisch: f64,
    pub art: Art,
    pub gamma: f64,
    pub groesse: f64,
}

/// Julianisches Datum des Tages 0 der Zählung in [`super::himmel`].
const JD_NULL: f64 = 1721424.5;

fn sin(g: f64) -> f64 {
    g.to_radians().sin()
}
fn cos(g: f64) -> f64 {
    g.to_radians().cos()
}

/// Die Finsternis zur Zahl `k` (ganz: Neumond, halb: Vollmond), wenn es eine gibt.
fn zu_k(k: f64) -> Option<Finsternis> {
    let sonne = k.fract().abs() < 0.25;
    let t = k / 1236.85;
    let (t2, t3, t4) = (t * t, t * t * t, t * t * t * t);
    let f = 160.7108 + 390.670_502_84 * k - 0.001_611_8 * t2 - 0.000_002_27 * t3 + 0.000_000_011 * t4;
    if sin(f).abs() > 0.36 {
        return None;
    }
    let mittel = 2_451_550.097_66 + 29.530_588_861 * k + 0.000_154_37 * t2 - 0.000_000_150 * t3 + 0.000_000_000_73 * t4;
    let m = 2.5534 + 29.105_356_70 * k - 0.000_001_4 * t2 - 0.000_000_11 * t3;
    let ms = 201.5643 + 385.816_935_28 * k + 0.010_758_2 * t2 + 0.000_012_38 * t3 - 0.000_000_058 * t4;
    let om = 124.7746 - 1.563_755_88 * k + 0.002_067_2 * t2 + 0.000_002_15 * t3;
    let e = 1.0 - 0.002_516 * t - 0.000_007_4 * t2;
    let f1 = f - 0.02665 * sin(om);
    let a1 = 299.77 + 0.107_408 * k - 0.009_173 * t2;
    let (c1, c2) = if sonne { (-0.4075, 0.1721) } else { (-0.4065, 0.1727) };
    let jde = mittel + c1 * sin(ms) + c2 * e * sin(m) + 0.0161 * sin(2.0 * ms) - 0.0097 * sin(2.0 * f1) + 0.0073 * e * sin(ms - m)
        - 0.0050 * e * sin(ms + m)
        - 0.0023 * sin(ms - 2.0 * f1)
        + 0.0021 * e * sin(2.0 * m)
        + 0.0012 * sin(ms + 2.0 * f1)
        + 0.0006 * e * sin(2.0 * ms + m)
        - 0.0004 * sin(3.0 * ms)
        - 0.0003 * e * sin(m + 2.0 * f1)
        + 0.0003 * sin(a1)
        - 0.0002 * e * sin(m - 2.0 * f1)
        - 0.0002 * e * sin(2.0 * ms - m)
        - 0.0002 * sin(om);
    let p = 0.2070 * e * sin(m) + 0.0024 * e * sin(2.0 * m) - 0.0392 * sin(ms) + 0.0116 * sin(2.0 * ms) - 0.0073 * e * sin(ms + m)
        + 0.0067 * e * sin(ms - m)
        + 0.0118 * sin(2.0 * f1);
    let q = 5.2207 - 0.0048 * e * cos(m) + 0.0020 * e * cos(2.0 * m) - 0.3299 * cos(ms) - 0.0060 * e * cos(ms + m) + 0.0041 * e * cos(ms - m);
    let w = cos(f1).abs();
    let gamma = (p * cos(f1) + q * sin(f1)) * (1.0 - 0.0048 * w);
    let u = 0.0059 + 0.0046 * e * cos(m) - 0.0182 * cos(ms) + 0.0004 * cos(2.0 * ms) - 0.0005 * cos(m + ms);
    let g = gamma.abs();
    let (art, groesse) = if sonne {
        if g > 1.5433 + u {
            return None;
        }
        if g < 0.9972 {
            let art = if u < 0.0 {
                Art::SonnenTotal
            } else if u > 0.0047 || u >= 0.00464 * (1.0 - gamma * gamma).sqrt() {
                Art::SonneRing
            } else {
                Art::SonneHybrid
            };
            (art, 1.0)
        } else if g < 0.9972 + u.abs() {
            // Nicht zentral (die Achse verfehlt die Erde knapp, der Kernschatten streift sie).
            (if u < 0.0 { Art::SonnenTotal } else { Art::SonneRing }, 1.0)
        } else {
            (Art::SonnePartiell, (1.5433 + u - g) / (0.5461 + 2.0 * u))
        }
    } else {
        let halb = (1.5573 + u - g) / 0.5450;
        let kern = (1.0128 - u - g) / 0.5450;
        if halb <= 0.0 {
            return None;
        }
        if kern <= 0.0 {
            (Art::MondHalbschatten, halb)
        } else if kern >= 1.0 {
            (Art::MondTotal, kern)
        } else {
            (Art::MondPartiell, kern)
        }
    };
    let zeit_dynamisch = jde - JD_NULL;
    Some(Finsternis { zeit: himmel::weltzeit_aus_dynamisch(zeit_dynamisch), zeit_dynamisch, art, gamma, groesse })
}

/// Alle Finsternisse, deren größte Phase (Weltzeit) in `[von, bis)` liegt, nach der Zeit.
pub fn zwischen(von: f64, bis: f64) -> Vec<Finsternis> {
    // k = 0: mittlerer Neumond am 6.1.2000 (JDE 2451550,09766).
    let k_von = ((von - (2_451_550.097_66 - JD_NULL)) / 29.530_588_861).floor() - 1.0;
    let k_bis = ((bis - (2_451_550.097_66 - JD_NULL)) / 29.530_588_861).ceil() + 1.0;
    let mut aus = Vec::new();
    let mut k = k_von;
    while k <= k_bis {
        for kk in [k, k + 0.5] {
            if let Some(f) = zu_k(kk).filter(|f| (von..bis).contains(&f.zeit)) {
                aus.push(f);
            }
        }
        k += 1.0;
    }
    aus
}

#[cfg(test)]
mod tests {
    use super::*;
    use calendrical_calculations::gregorian;

    fn tag(j: i32, m: u8, d: u8) -> f64 {
        gregorian::fixed_from_gregorian(j, m, d).to_i64_date() as f64
    }

    /// Beispiele aus Meeus, Kapitel 54: 54.a (Sonne, 1993) und 54.b (Mond, 1973).
    #[test]
    fn beispiele_aus_meeus() {
        let s = zu_k(-82.0).expect("Sonnenfinsternis Mai 1993");
        assert_eq!(s.art, Art::SonnePartiell);
        assert!((s.zeit_dynamisch + JD_NULL - 2_449_129.097_8).abs() < 0.0002, "{}", s.zeit_dynamisch + JD_NULL);
        assert!((s.gamma - 1.1348).abs() < 0.0005, "{}", s.gamma);
        assert!((s.groesse - 0.740).abs() < 0.002, "{}", s.groesse);
        let m = zu_k(-328.5).expect("Mondfinsternis Juni 1973");
        assert_eq!(m.art, Art::MondHalbschatten);
        assert!((m.zeit_dynamisch + JD_NULL - 2_441_849.368_7).abs() < 0.0002, "{}", m.zeit_dynamisch + JD_NULL);
        assert!((m.gamma + 1.3249).abs() < 0.0005, "{}", m.gamma);
        assert!((m.groesse - 0.4625).abs() < 0.002, "{}", m.groesse);
    }

    /// Ein Jahr mit bekannten Finsternissen: 2026 (zwei Sonnen-, zwei Mondfinsternisse).
    #[test]
    fn jahr_2026() {
        let l = zwischen(tag(2026, 1, 1), tag(2027, 1, 1));
        let arten: Vec<Art> = l.iter().map(|f| f.art).collect();
        assert_eq!(arten, [Art::SonneRing, Art::MondTotal, Art::SonnenTotal, Art::MondPartiell]);
    }
}
