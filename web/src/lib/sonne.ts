/** Hell oder dunkel nach der Sonne am Blickort (Thema „Nach der Sonne“, #lib/sonne.svelte.ts). */
import type { Seite } from './thema.ts';
import type { KalenderKopf } from '$vertrag';

/** Die Uhrzeit „HH:MM“ jetzt am Blickort. */
function ortsZeit(jetzt: number, zone: string | null): string {
	// shortcut: ohne IANA-Zone gilt die Uhr des PCs, auch bei festem Versatz des Orts; aufrüsten, wenn der Kopf den Versatz mitliefert
	return new Intl.DateTimeFormat('de-DE', {
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23',
		...(zone === null ? {} : { timeZone: zone })
	}).format(jetzt);
}

/**
 * Hell oder dunkel nach der Sonne; `null`, wenn der Himmel nichts dazu sagt.
 * Fehlen Auf- oder Untergang (Polartag, Polarnacht), entscheidet die Sonnenhöhe.
 */
export function sonneSeite(k: KalenderKopf | null, jetzt: number): Seite | null {
	if (k === null) return null;
	if (k.aufgang !== null && k.untergang !== null) {
		const uhr = ortsZeit(jetzt, k.zone);
		return uhr >= k.aufgang && uhr < k.untergang ? 'hell' : 'dunkel';
	}
	if (k.hoehe !== null) return k.hoehe >= 0 ? 'hell' : 'dunkel';
	return null;
}
