/**
 * Thema „Nach der Sonne“ (#lib/thema.ts): hell zwischen Sonnenaufgang und
 * Sonnenuntergang am Blickort, sonst dunkel. Die Zeiten kommen aus dem Himmel,
 * den das Dashboard ohnehin lädt (`himmel.kopf`); kein fremder Dienst, keine
 * Standortabfrage.
 *
 * Die zuletzt geltende Seite steht im localStorage (SONNE_SCHLUESSEL), damit das
 * Skript in app.html sie vor dem ersten Bild setzt und nichts aufblitzt. Ohne
 * Himmel (nicht angemeldet, noch nicht geladen) bleibt die gemerkte Seite
 * stehen; ohne gemerkte Seite gilt das System.
 */
import { himmel } from './himmel.svelte.ts';
import { sonneSeite } from './sonne.ts';
import { SONNE_SCHLUESSEL, themaAnwenden, themaLesen } from './thema.ts';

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
			const seite = sonneSeite(himmel.kopf, jetzt);
			if (seite === null) return;
			try {
				localStorage.setItem(SONNE_SCHLUESSEL, seite);
			} catch {
				// Speicher gesperrt: gilt bis zum Neuladen.
			}
			if (themaLesen() === 'sonne') themaAnwenden('sonne', document, seite);
		});
	});
	return () => {
		clearInterval(uhr);
		ende();
	};
}
