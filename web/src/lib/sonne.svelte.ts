/**
 * Thema „Nach der Sonne“ (#lib/thema.ts): hell zwischen Sonnenaufgang und
 * Sonnenuntergang am Blickort, sonst dunkel. Die Zeiten kommen aus dem Himmel,
 * den das Dashboard ohnehin lädt (`himmel.kopf`); kein fremder Dienst, keine
 * Standortabfrage.
 *
 * Die zuletzt geltende Seite steht im localStorage (SONNE_SCHLUESSEL), damit das
 * Skript in app.html sie vor dem ersten Bild setzt und nichts aufblitzt. Solange
 * der Himmel noch lädt, bleibt sie stehen. Sagt der Himmel nichts (abgemeldet,
 * Fehler beim Laden), fällt sie weg, und es gilt das System.
 */
import { himmel } from './himmel.svelte.ts';
import { sonneSeite } from './sonne.ts';
import { SONNE_SCHLUESSEL, sonneGemerkt, themaAnwenden, themaLesen, type Seite } from './thema.ts';

/** Die Seite nach der Sonne, wie sie gerade gilt; für die Karte in den Einstellungen. */
export const sonneJetzt = $state<{ seite: Seite | null }>({ seite: sonneGemerkt() });

function merken(seite: Seite | null): void {
	sonneJetzt.seite = seite;
	try {
		if (seite === null) localStorage.removeItem(SONNE_SCHLUESSEL);
		else localStorage.setItem(SONNE_SCHLUESSEL, seite);
	} catch {
		// Speicher gesperrt: gilt bis zum Neuladen.
	}
	if (themaLesen() === 'sonne') themaAnwenden('sonne', document, seite);
}

/**
 * Folgt dem Himmel und der Uhr (jede Minute): merkt die Seite und wendet sie
 * an, solange „Nach der Sonne“ gewählt ist. Gibt die Abmeldung zurück.
 */
export function sonneBeobachten(): () => void {
	let jetzt = $state(Date.now());
	const uhr = setInterval(() => {
		jetzt = Date.now();
	}, 60_000);
	const ende = $effect.root(() => {
		$effect(() => {
			const k = himmel.kopf;
			if (k === null) {
				// Noch am Laden: die gemerkte Seite bleibt. Kein Himmel (Fehler, abgemeldet): wie das System.
				if (himmel.fehler !== null) merken(null);
				return;
			}
			const seite = sonneSeite(k, jetzt);
			if (seite !== null) merken(seite);
		});
	});
	return () => {
		clearInterval(uhr);
		ende();
	};
}
