/**
 * Bewegung von Hand abschalten (Gestaltungsvorlagen): zusätzlich zu „weniger
 * Bewegung“ des Systems. Die Wahl gilt je Browser wie das Thema
 * (localStorage); `data-bewegung="aus"` am <html> löst in app.css dieselben
 * Regeln aus wie `prefers-reduced-motion: reduce`. Das Skript in app.html
 * setzt das Attribut vor dem ersten Bild; Schlüssel und Wert wie hier
 * (thema.svelte.spec.ts führt es aus).
 *
 * Bausteine, die Bewegung im Skript machen (Konfetti, Zähler, Rollen zum
 * Ziel), fragen `wenigBewegung()` statt selbst nach dem System.
 */
import { VORLAGEN } from './vorlage.ts';

/** Schlüssel im localStorage, derselbe wie im Skript in app.html. */
export const BEWEGUNG_SCHLUESSEL = 'dashboard-bewegung';

export const BEWEGUNGEN = [
	{ wert: 'system', text: 'Wie mein PC' },
	{ wert: 'aus', text: 'Aus' }
] as const;

export type Bewegung = (typeof BEWEGUNGEN)[number]['wert'];

export function istBewegung(x: unknown): x is Bewegung {
	return BEWEGUNGEN.some((b) => b.wert === x);
}

/** Die gespeicherte Wahl; ohne Wahl, mit fremdem Wert oder ohne Speicher `system`. */
export function bewegungLesen(): Bewegung {
	try {
		return localStorage.getItem(BEWEGUNG_SCHLUESSEL) === 'aus' ? 'aus' : 'system';
	} catch {
		return 'system';
	}
}

export function bewegungAnwenden(b: Bewegung, doc: Document = document): void {
	if (b === 'aus') doc.documentElement.setAttribute('data-bewegung', 'aus');
	else doc.documentElement.removeAttribute('data-bewegung');
}

/** Merkt die Wahl (System löscht sie) und wendet sie an. */
export function bewegungSetzen(b: Bewegung, doc: Document = document): void {
	try {
		if (b === 'aus') localStorage.setItem(BEWEGUNG_SCHLUESSEL, 'aus');
		else localStorage.removeItem(BEWEGUNG_SCHLUESSEL);
	} catch {
		// Speicher gesperrt: gilt nur bis zum Neuladen.
	}
	bewegungAnwenden(b, doc);
}

/**
 * Soll gerade nichts animiert werden? Ja bei „weniger Bewegung“ im System,
 * bei der Wahl „Aus“ und bei einer ruhigen Vorlage (Fähigkeit `ruhig`).
 */
export function wenigBewegung(doc: Document = document): boolean {
	const wurzel = doc.documentElement;
	if (wurzel.getAttribute('data-bewegung') === 'aus') return true;
	const vorlage = wurzel.getAttribute('data-vorlage');
	const ruhig: readonly string[] = VORLAGEN.find((v) => v.wert === vorlage)?.faehigkeiten ?? [];
	if (ruhig.includes('ruhig')) return true;
	// jsdom kennt matchMedia nicht.
	return (
		typeof window.matchMedia === 'function' &&
		window.matchMedia('(prefers-reduced-motion: reduce)').matches
	);
}
