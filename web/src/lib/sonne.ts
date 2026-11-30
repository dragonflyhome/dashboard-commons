/** Hell oder dunkel nach der Sonne am Blickort (Thema „Nach der Sonne“, #lib/sonne.svelte.ts). */
import type { Seite } from './thema.ts';
import type { KalenderKopf } from '$vertrag';

/**
 * Die Uhrzeit „HH:MM“ jetzt am Blickort. Kennt der Browser die Zone nicht (ältere
 * Zeitzonendaten), gilt die Uhr des Geräts, wie bei den Uhrzeiten des Kalenders.
 */
function ortsZeit(jetzt: number, zone: string | null): string {
	const art = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } as const;
	// shortcut: ohne IANA-Zone gilt die Uhr des PCs, auch bei festem Versatz des Orts; aufrüsten, wenn der Kopf den Versatz mitliefert
	if (zone !== null) {
		try {
			return new Intl.DateTimeFormat('de-DE', { ...art, timeZone: zone }).format(jetzt);
		} catch {
			// Unbekannte Zone: weiter mit der Uhr des Geräts.
		}
	}
	return new Intl.DateTimeFormat('de-DE', art).format(jetzt);
}

/** Nur „HH:MM“ einer Zeit des Kopfs; dahinter kann ein Zonenkürzel oder „(am T.M.)“ stehen. */
const uhrzeit = (s: string): string => s.slice(0, 5);

/**
 * Hell oder dunkel nach der Sonne; `null`, wenn der Himmel nichts dazu sagt.
 *
 * - Auf- und Untergang am selben Tag: hell dazwischen.
 * - Untergang erst nach Mitternacht (im hohen Norden im Sommer, dann mit „(am T.M.)“
 *   oder früher als der Aufgang): hell ab dem Aufgang und bis zum Untergang nach Mitternacht.
 * - Nur einer von beiden (der Tag, an dem Mitternachtssonne oder Polarnacht beginnt oder
 *   endet): hell ab dem Aufgang bzw. bis zum Untergang.
 * - Keiner (Polartag, Polarnacht): die Sonnenhöhe, deren Vorzeichen dann den Tag über bleibt.
 */
export function sonneSeite(k: KalenderKopf | null, jetzt: number): Seite | null {
	if (k === null) return null;
	const uhr = ortsZeit(jetzt, k.zone);
	const auf = k.aufgang === null ? null : uhrzeit(k.aufgang);
	const unter = k.untergang === null ? null : uhrzeit(k.untergang);
	if (auf !== null && unter !== null) {
		const ueberNacht = k.untergang?.includes('(am ') === true || unter < auf;
		const hell = ueberNacht ? uhr >= auf || uhr < unter : uhr >= auf && uhr < unter;
		return hell ? 'hell' : 'dunkel';
	}
	if (auf !== null) return uhr >= auf ? 'hell' : 'dunkel';
	if (unter !== null) return uhr < unter ? 'hell' : 'dunkel';
	if (k.hoehe !== null) return k.hoehe >= 0 ? 'hell' : 'dunkel';
	return null;
}
