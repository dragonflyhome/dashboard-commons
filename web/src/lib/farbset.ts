/**
 * Farbsets (Gestaltungsvorlagen): nur Farbe, von jeder Vorlage nutzbar. Ein
 * Farbset belegt in app.css die Rollen je Schema (FARBROLLEN_JE_SCHEMA), die
 * Bedeutungstöne --b-… samt Text und --schatten-farbe, je Wert mit
 * light-dark(hell, dunkel); hell oder dunkel kommt weiter aus der Wahl
 * „Hell/Dunkel“ (#lib/thema.ts). Ohne Wahl gilt der Standard (kein Attribut).
 *
 * `data-farbset` am <html> trägt die Wahl; das Skript in app.html setzt es vor
 * dem ersten Bild (thema.svelte.spec.ts hält Schlüssel und Werte fest). Jeder
 * Wert außer `standard` braucht in app.css seinen Block
 * `:root[data-farbset='<wert>'], [data-farbset-vorschau='<wert>']`;
 * kontrast.spec.ts misst ihn hell und dunkel.
 */

/** Schlüssel im localStorage, derselbe wie im Skript in app.html. */
export const FARBSET_SCHLUESSEL = 'dashboard-farbset';

export const FARBSETS = [
	{ wert: 'standard', text: 'Standard' },
	{ wert: 'bernstein', text: 'Bernstein' },
	{ wert: 'wald', text: 'Wald' },
	{ wert: 'abendrot', text: 'Abendrot' },
	{ wert: 'polar', text: 'Polar' },
	{ wert: 'kontrast', text: 'Kontrast' }
] as const;

export type Farbset = (typeof FARBSETS)[number]['wert'];

export function istFarbset(x: unknown): x is Farbset {
	return FARBSETS.some((f) => f.wert === x);
}

/** Die gespeicherte Wahl; ohne Wahl, mit fremdem Wert oder ohne Speicher `standard`. */
export function farbsetLesen(): Farbset {
	try {
		const f = localStorage.getItem(FARBSET_SCHLUESSEL);
		return istFarbset(f) ? f : 'standard';
	} catch {
		return 'standard';
	}
}

export function farbsetAnwenden(f: Farbset, doc: Document = document): void {
	const wurzel = doc.documentElement;
	if (f === 'standard') wurzel.removeAttribute('data-farbset');
	else wurzel.setAttribute('data-farbset', f);
	titelleisteFaerben(doc);
}

/** Merkt die Wahl (Standard löscht sie) und wendet sie an. */
export function farbsetSetzen(f: Farbset, doc: Document = document): void {
	try {
		if (f === 'standard') localStorage.removeItem(FARBSET_SCHLUESSEL);
		else localStorage.setItem(FARBSET_SCHLUESSEL, f);
	} catch {
		// Speicher gesperrt: gilt nur bis zum Neuladen.
	}
	farbsetAnwenden(f, doc);
}

/**
 * Farbe der Titelleiste (theme-color, angeheftete Edge-App) bei einem
 * Farbset: der berechnete Hintergrund der Seite. Ohne Farbset gelten wieder
 * die festen Werte aus app.html; jedes meta merkt sich seinen beim ersten Mal
 * (data-farbe). themaAnwenden ruft das nach jedem Wechsel hell/dunkel.
 * shortcut: folgt einem Wechsel hell/dunkel des Systems erst nach dem nächsten Anwenden, aufrüsten mit einem Hörer auf prefers-color-scheme
 */
export function titelleisteFaerben(doc: Document = document): void {
	const mitSet = doc.documentElement.hasAttribute('data-farbset');
	const farbe = mitSet ? getComputedStyle(doc.body).backgroundColor : '';
	if (mitSet && farbe === '') return;
	for (const meta of doc.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
		const fest = meta.getAttribute('data-farbe') ?? meta.getAttribute('content') ?? '';
		meta.setAttribute('data-farbe', fest);
		meta.setAttribute('content', mitSet ? farbe : fest);
	}
}
