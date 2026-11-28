/**
 * Tageswechsel im Browser ([klaerungen_a1] 1): Eine Frist für morgen ist
 * Bald, um Mitternacht (lokal) wird daraus heute und damit Jetzt. Eine
 * offene Seite lädt dann neu, damit die Stufen stimmen, ohne dass der Inhaber
 * etwas tun muss.
 *
 * Ein Zeitgeber steht auf der nächsten Mitternacht (plus eine Sekunde, damit
 * auch der Server schon das neue Datum hat). Schläft der PC über Mitternacht,
 * kann der Zeitgeber zu spät kommen; darum prüft auch `visibilitychange`
 * (Seite wieder sichtbar), ob der Zeitpunkt vorbei ist. Die Zeitgeber selbst
 * stellen `beiZeitpunkt` und `beiTageswechselInZone` (zeit/zonentag.ts).
 */

/** So viel nach Mitternacht feuert der Zeitgeber. */
export const PUFFER_MS = 1000;
/** So lange nach dem Ruf zum neuen Tag kommt der zweite (Geräteuhr vor der des Servers). */
export const NACHFASSEN_MS = 60_000;

/** Millisekunden von `jetzt` bis zur nächsten lokalen Mitternacht (nie 0). */
export function msBisMitternacht(jetzt: Date): number {
	const naechste = new Date(jetzt.getFullYear(), jetzt.getMonth(), jetzt.getDate() + 1);
	return naechste.getTime() - jetzt.getTime();
}

/** Das lokale Datum als JJJJ-MM-TT. */
export function lokalerTag(d: Date): string {
	const zwei = (n: number): string => String(n).padStart(2, '0');
	return `${String(d.getFullYear())}-${zwei(d.getMonth() + 1)}-${zwei(d.getDate())}`;
}

type Dokument = Pick<Document, 'addEventListener' | 'removeEventListener' | 'visibilityState'>;

/**
 * Kalender, Stufe 7b: ruft `rufen` einmal, sobald `ziel` (Millisekunden seit 1970,
 * etwa der Beginn des nächsten Tags am Blickort) vorbei ist: Zeitgeber auf
 * `ziel` + `PUFFER_MS` und beim Wiederkehren der Seite `uhr() >= ziel`. Wer
 * gerufen wird, stellt den nächsten Zeitpunkt selbst. Gibt die Abmeldung zurück.
 */
export function beiZeitpunkt(
	ziel: number,
	rufen: () => void,
	uhr: () => Date = () => new Date(),
	dokument: Dokument | null = typeof document === 'undefined' ? null : document
): () => void {
	let fertig = false;
	function einmal(): void {
		if (fertig) return;
		fertig = true;
		ab();
		rufen();
	}
	function sichtbar(): void {
		if (dokument?.visibilityState === 'visible' && uhr().getTime() >= ziel) einmal();
	}
	const zeitgeber = setTimeout(einmal, Math.max(0, ziel - uhr().getTime()) + PUFFER_MS);
	dokument?.addEventListener('visibilitychange', sichtbar);
	function ab(): void {
		clearTimeout(zeitgeber);
		dokument?.removeEventListener('visibilitychange', sichtbar);
	}
	return ab;
}

/**
 * Geht die Uhr des Geräts vor der des Servers, fragt der Ruf zum neuen Tag zu früh und
 * bekäme den alten Tag bis zum nächsten Tageswechsel. Darum ruft `rufen` des Ergebnisses
 * `rufen` sofort und noch einmal nach `NACHFASSEN_MS`; ein neuer Ruf ersetzt einen
 * ausstehenden zweiten. `ab` räumt den zweiten ab.
 */
export function mitNachfassen(rufen: () => void): { rufen: () => void; ab: () => void } {
	let zweiter: ReturnType<typeof setTimeout> | undefined;
	return {
		rufen: () => {
			clearTimeout(zweiter);
			rufen();
			zweiter = setTimeout(rufen, NACHFASSEN_MS);
		},
		ab: () => {
			clearTimeout(zweiter);
		}
	};
}
