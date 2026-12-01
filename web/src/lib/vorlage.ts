/**
 * Gestaltungsvorlagen: nur Form, Aufbau und Fähigkeiten, nie Farbe.
 *
 * - Aussehen: Der Block `:root[data-vorlage='<wert>'], [data-vorlage-vorschau='<wert>']`
 *   in app.css setzt Form-Namen (Rundung, Rand, Zielgröße der Knöpfe, Regler,
 *   Symbolstrich, Schattengeometrie); dazu Muster und Bewegung hinter der Seite.
 *   Farbe kommt immer aus dem Farbset (#lib/farbset.ts).
 * - Aufbau: Die Vorlage wählt nur aus den Lagen, die die Hülle anbietet
 *   (`kopf`); das CSS jeder Lage gehört der Hülle (+layout.svelte). Die
 *   Reihenfolge im Dokument, für Tastatur und Vorleser, bleibt immer gleich.
 * - Fähigkeiten gelten für das ganze Dashboard, nie für ein einzelnes Teil.
 * - `farbset` ist nur ein Vorschlag: Wer die Vorlage wählt, bekommt es dazu und
 *   kann es danach getrennt ändern.
 *
 * Eine weitere Vorlage: ein Eintrag hier, ein Block in app.css unter
 * „Gestaltungsvorlagen“ und ihr Wert im Skript in app.html.
 */
import type { Farbset } from './farbset.ts';

/** Schlüssel im localStorage, derselbe wie im Skript in app.html. */
export const VORLAGE_SCHLUESSEL = 'dashboard-vorlage';

/**
 * Lage der Kopfleiste, gemerkt beim Wählen der Vorlage: Das Skript in app.html
 * setzt damit data-kopf-lage vor dem ersten Bild, sonst sprang die Leiste
 * beim Laden von oben nach unten.
 */
export const KOPF_LAGE_SCHLUESSEL = 'dashboard-kopf-lage';

/**
 * Fähigkeit „ruhig“, gemerkt beim Wählen der Vorlage: Das Skript in app.html setzt damit
 * `data-ruhig` vor dem ersten Bild. app.css hält bei `data-ruhig` jede Bewegung still,
 * wie bei „Bewegung: Aus“; die Regel kennt keinen Namen einer Vorlage, eine weitere ruhige
 * Vorlage braucht also nur ihren Eintrag hier.
 */
export const RUHIG_SCHLUESSEL = 'dashboard-ruhig';

/** Ereignis am window, wenn sich Vorlage oder Vorlesen im selben Tab ändern. */
export const GESTALTUNG_EREIGNIS = 'dashboard-gestaltung';

/** Was eine Vorlage für das ganze Dashboard einschalten kann. */
export type Faehigkeit = 'vorlesen' | 'mondbild' | 'ruhig';

interface VorlageDaten {
	wert: string;
	text: string;
	hinweis: string;
	farbset: Farbset;
	kopf: 'oben' | 'unten';
	faehigkeiten: readonly Faehigkeit[];
}

export const VORLAGEN = [
	{
		wert: 'standard',
		text: 'Standard',
		hinweis: 'Ruhige Karten, runde Knöpfe, wie bisher.',
		farbset: 'standard',
		kopf: 'oben',
		faehigkeiten: []
	},
	{
		wert: 'papier',
		text: 'Papier',
		hinweis: 'Knöpfe wie Karteikarten, feine Striche, ein Schein, der langsam atmet.',
		farbset: 'bernstein',
		kopf: 'oben',
		faehigkeiten: []
	},
	{
		wert: 'garten',
		text: 'Garten',
		hinweis: 'Weiche, gefüllte Knöpfe, kräftige Regler, Gras, das sich im Wind wiegt.',
		farbset: 'wald',
		kopf: 'oben',
		faehigkeiten: []
	},
	{
		wert: 'polarlicht',
		text: 'Polarlicht',
		hinweis: 'Scharfe Kanten, dünne Linien, Lichtbänder ziehen über den Himmel.',
		farbset: 'polar',
		kopf: 'oben',
		faehigkeiten: []
	},
	{
		wert: 'mondnacht',
		text: 'Mondnacht',
		hinweis: 'Die Leiste liegt unten wie dunkle Erde, darüber der Mond in seiner heutigen Phase.',
		farbset: 'abendrot',
		kopf: 'unten',
		faehigkeiten: ['mondbild']
	},
	{
		wert: 'klar',
		text: 'Klar',
		hinweis: 'Große Knöpfe mit kräftigem Rand, unterstrichene Links, Vorlesen, keine Bewegung.',
		farbset: 'kontrast',
		kopf: 'oben',
		faehigkeiten: ['vorlesen', 'ruhig']
	}
] as const satisfies readonly VorlageDaten[];

export type Vorlage = (typeof VORLAGEN)[number]['wert'];

export function istVorlage(x: unknown): x is Vorlage {
	return VORLAGEN.some((v) => v.wert === x);
}

export function vorlageDaten(v: Vorlage): VorlageDaten {
	return VORLAGEN.find((x) => x.wert === v) ?? VORLAGEN[0];
}

/** Die gespeicherte Wahl; ohne Wahl, mit fremdem Wert oder ohne Speicher `standard`. */
export function vorlageLesen(): Vorlage {
	try {
		const v = localStorage.getItem(VORLAGE_SCHLUESSEL);
		return istVorlage(v) ? v : 'standard';
	} catch {
		return 'standard';
	}
}

function istRuhig(v: Vorlage): boolean {
	return vorlageDaten(v).faehigkeiten.includes('ruhig');
}

/** Hat die gerade gewählte Vorlage diese Fähigkeit? */
export function vorlageKann(f: Faehigkeit): boolean {
	return vorlageDaten(vorlageLesen()).faehigkeiten.includes(f);
}

/**
 * Setzt `data-vorlage` und die Lage der Kopfleiste (`data-kopf-lage`, nur
 * „unten“ steht da) und sagt es der Hülle im selben Tab.
 */
export function vorlageAnwenden(v: Vorlage, doc: Document = document): void {
	const wurzel = doc.documentElement;
	if (v === 'standard') wurzel.removeAttribute('data-vorlage');
	else wurzel.setAttribute('data-vorlage', v);
	if (vorlageDaten(v).kopf === 'unten') wurzel.setAttribute('data-kopf-lage', 'unten');
	else wurzel.removeAttribute('data-kopf-lage');
	if (istRuhig(v)) wurzel.setAttribute('data-ruhig', 'ja');
	else wurzel.removeAttribute('data-ruhig');
	// Die Merker fürs erste Bild (Skript in app.html) bei jedem Anwenden nachziehen, auch beim
	// Start: Wer eine Vorlage vor diesen Merkern gewählt hat, hat sie sonst nie.
	try {
		if (vorlageDaten(v).kopf === 'unten') localStorage.setItem(KOPF_LAGE_SCHLUESSEL, 'unten');
		else localStorage.removeItem(KOPF_LAGE_SCHLUESSEL);
		if (istRuhig(v)) localStorage.setItem(RUHIG_SCHLUESSEL, 'ja');
		else localStorage.removeItem(RUHIG_SCHLUESSEL);
	} catch {
		// Speicher gesperrt: gilt nur bis zum Neuladen.
	}
	doc.defaultView?.dispatchEvent(new CustomEvent(GESTALTUNG_EREIGNIS, { detail: v }));
}

/** Merkt die Wahl (Standard löscht sie) und wendet sie an. */
export function vorlageSetzen(v: Vorlage, doc: Document = document): void {
	try {
		if (v === 'standard') localStorage.removeItem(VORLAGE_SCHLUESSEL);
		else localStorage.setItem(VORLAGE_SCHLUESSEL, v);
	} catch {
		// Speicher gesperrt: gilt nur bis zum Neuladen.
	}
	vorlageAnwenden(v, doc);
}
