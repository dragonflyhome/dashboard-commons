/**
 * Modul Fristen (Etappe B3): Worte für die Fristenliste und das Laden der
 * Fristen aller Projekte (`GET /api/fristen`, geschützt). Gerechnet ist alles
 * im Server (aufgelöste Daten, Tage bis, Frist-Stufe, Ordnung); hier entstehen
 * nur Sätze.
 */
import type {
	Belegstufe,
	EreignisStand,
	FristBezug,
	FristenListe,
	FristQuelle,
	FristZeile,
	Name
} from '$vertrag';
import { API } from './api/client.ts';

/** Woher eine Zeile kommt, als Wort. */
export const QUELLE_WORT: Readonly<Record<FristQuelle, string>> = {
	datei: 'Frist',
	aufgabe: 'Aufgabe',
	frage: 'Frage',
	arbeit: 'Arbeit',
	kalender: 'Fest'
};

/**
 * „hängt an „Zusage ist da“ (+14 Tage)“ für eine bewegliche Frist ohne
 * Datum; `null`, wenn die Frist ein Datum hat oder nicht beweglich ist. Gibt
 * es das Ereignis nicht (mehr), steht seine Kennung da.
 */
export function haengtSatz(z: {
	frist: string | null;
	frist_bezug?: FristBezug | null | undefined;
	ereignis?: EreignisStand | null | undefined;
}): string | null {
	if (z.frist !== null || !z.frist_bezug) return null;
	const name = z.ereignis?.titel ?? null;
	const abstand = z.frist_bezug.abstand;
	return name === null
		? `hängt an „${z.frist_bezug.ereignis}“ (${abstand}; dieses Ereignis fehlt in fristen.toml)`
		: `hängt an „${name}“ (${abstand})`;
}

/** „aus „Zusage ist da“ +1 Monat“ für eine aufgelöste bewegliche Frist, sonst `null`. */
export function bezugSatz(
	z: Pick<FristZeile, 'frist' | 'frist_bezug' | 'ereignis'>
): string | null {
	if (z.frist === null || z.frist_bezug === null || z.ereignis?.datum == null) return null;
	const [, m, t] = z.ereignis.datum.split('-');
	return `aus „${z.ereignis.titel ?? z.frist_bezug.ereignis}“ (${t ?? ''}.${m ?? ''}.) ${z.frist_bezug.abstand}`;
}

/** Wie sicher ein überlieferter Name ist, als Wort. */
export const STUFE_WORT: Readonly<Record<Belegstufe, string>> = {
	belegt: 'belegt',
	erschlossen: 'erschlossen',
	neuzeitlich: 'neuzeitlich'
};

/** Zusatz zu einem Namen mit `ungeprueft` (Zuordnung oder Deutung). */
export const UNGEPRUEFT = 'nicht gegen eine Fachausgabe geprüft';

/**
 * Kurz für eine Zeile, wie im Server: „Blōtmōnaþ (altenglisch, Beda)“, die
 * Quelle bis zum ersten Komma; eine unsichere Stufe steht dabei.
 */
export function nameKurz(n: Name): string {
	const quelle = (n.quelle.split(',')[0] ?? '').trim();
	const stufe = n.stufe === 'belegt' ? '' : `, ${STUFE_WORT[n.stufe]}`;
	return `${n.name} (${n.sprache}, ${quelle}${stufe})`;
}

/** So viele Tage zeigt „Diese Woche“ auf der Startseite (heute mitgezählt bis Tag 7). */
export const WOCHE_TAGE = 7;

/**
 * „Diese Woche“: dieselbe Liste, gekürzt auf Überfälliges bis Tag `WOCHE_TAGE`
 * (Feste eingeschlossen, sie haben ein Datum). Was wegfällt, wird gezählt,
 * nicht still weggelassen: spätere Fristen und solche ohne Datum („hängt an …“).
 * Spätere Feste (Vorschau 30 Tage) sind keine Fristen und zählen nicht mit.
 */
export function wocheAus(
	l: FristenListe,
	tage = WOCHE_TAGE
): { liste: FristenListe; spaeter: number; ohneDatum: number } {
	const zeilen = l.zeilen.filter((z) => z.tage_bis !== null && z.tage_bis <= tage);
	const ohneDatum = l.zeilen.filter((z) => z.tage_bis === null).length;
	const spaeter = l.zeilen.filter(
		(z) => z.tage_bis !== null && z.tage_bis > tage && z.quelle !== 'kalender'
	).length;
	return { liste: { ...l, zeilen }, spaeter, ohneDatum };
}

/** „Diese Woche“, wenn der Abruf scheiterte (nicht ohne Anmeldung). */
export const SATZ_FRISTEN_FEHLER = 'Die Fristen ließen sich gerade nicht laden.';

/**
 * Holt die Fristen aller sichtbaren Projekte. `null` ohne Anmeldung (401,
 * 403: dann gibt es nichts zu zeigen), `'fehler'` bei jedem anderen Fehler,
 * ohne Netz oder bei einer Antwort in fremder Form. Wirft nie.
 */
export async function ladeFristen(
	fetchFn: typeof fetch = fetch
): Promise<FristenListe | null | 'fehler'> {
	try {
		const res = await fetchFn(`${API}/fristen`, {
			credentials: 'same-origin',
			headers: { accept: 'application/json' }
		});
		if (res.status === 401 || res.status === 403) return null;
		if (!res.ok) return 'fehler';
		const l = (await res.json()) as Partial<FristenListe> | null;
		// Nur eine Antwort in der Form der Fristenliste; sonst nichts zeigen.
		return l !== null && Array.isArray(l.zeilen) && Array.isArray(l.hinweise)
			? (l as FristenListe)
			: 'fehler';
	} catch {
		return 'fehler';
	}
}
