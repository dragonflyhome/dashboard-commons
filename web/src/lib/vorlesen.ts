/**
 * Vorlesen (Gestaltungsvorlagen, erster Schritt zur Barrierefreiheit): Ein
 * Knopf liest den markierten Text vor, sonst den Hauptbereich der Seite.
 * Gewählt wird er auf der Seite Einstellungen, oder eine Vorlage bringt ihn
 * mit (Fähigkeit `vorlesen`); die Wahl gilt je Browser (localStorage).
 *
 * Nur Stimmen auf diesem Gerät (`localService`): Stimmen aus dem Netz
 * schicken den Text der Seite an einen fremden Dienst. Gibt es keine deutsche
 * Stimme auf dem Gerät, erscheint kein Knopf. Die Glocke und alles außerhalb
 * des Hauptbereichs liest er nie von selbst vor; eine Markierung zählt nur,
 * wenn sie ganz im Hauptbereich liegt.
 */

/** Schlüssel im localStorage. */
export const VORLESEN_SCHLUESSEL = 'dashboard-vorlesen';

import { GESTALTUNG_EREIGNIS, vorlageKann } from './vorlage.ts';

/** Ereignis am window, wenn sich die Wahl oder die Vorlage im selben Tab ändert. */
export const VORLESEN_EREIGNIS = GESTALTUNG_EREIGNIS;

export const VORLESEN = [
	{ wert: 'aus', text: 'Aus' },
	{ wert: 'an', text: 'An' }
] as const;

export type Vorlesen = (typeof VORLESEN)[number]['wert'];

export function istVorlesen(x: unknown): x is Vorlesen {
	return VORLESEN.some((v) => v.wert === x);
}

/** Die gespeicherte Wahl; ohne Wahl, mit fremdem Wert oder ohne Speicher `aus`. */
export function vorlesenLesen(): Vorlesen {
	try {
		return localStorage.getItem(VORLESEN_SCHLUESSEL) === 'an' ? 'an' : 'aus';
	} catch {
		return 'aus';
	}
}

/** Soll es den Knopf geben: Wahl „An“ oder eine Vorlage mit Vorlesen. */
export function vorlesenGilt(): boolean {
	return vorlesenLesen() === 'an' || vorlageKann('vorlesen');
}

/** Merkt die Wahl (Aus löscht sie) und sagt es dem Knopf im selben Tab. */
export function vorlesenSetzen(v: Vorlesen, win: Window = window): void {
	try {
		if (v === 'an') localStorage.setItem(VORLESEN_SCHLUESSEL, 'an');
		else localStorage.removeItem(VORLESEN_SCHLUESSEL);
	} catch {
		// Speicher gesperrt: gilt nur bis zum Neuladen.
	}
	win.dispatchEvent(new CustomEvent(VORLESEN_EREIGNIS, { detail: v }));
}

/**
 * Eine deutsche Stimme auf diesem Gerät, `de-DE` zuerst; sonst `null`.
 * Stimmen aus dem Netz zählen nie.
 */
export function lokaleStimme(
	stimmen: readonly SpeechSynthesisVoice[]
): SpeechSynthesisVoice | null {
	const deutsch = stimmen.filter((s) => s.localService && /^de\b/i.test(s.lang));
	return deutsch.find((s) => /^de-DE$/i.test(s.lang)) ?? deutsch[0] ?? null;
}

/** Die Sprachausgabe des Browsers, falls es sie gibt. */
export function sprachausgabe(win: Window = window): SpeechSynthesis | null {
	return 'speechSynthesis' in win ? win.speechSynthesis : null;
}

/**
 * Ruft `melden` mit der lokalen Stimme auf, sobald der Browser seine Stimmen
 * kennt (sie kommen oft erst mit `voiceschanged`), und bei jeder Änderung.
 * Gibt eine Funktion zum Abmelden zurück.
 */
export function stimmeBeobachten(
	melden: (s: SpeechSynthesisVoice | null) => void,
	win: Window = window
): () => void {
	const sa = sprachausgabe(win);
	if (sa === null) {
		melden(null);
		return () => undefined;
	}
	const neu = (): void => {
		melden(lokaleStimme(sa.getVoices()));
	};
	neu();
	sa.addEventListener('voiceschanged', neu);
	return () => {
		sa.removeEventListener('voiceschanged', neu);
	};
}

/** Was nie vorgelesen wird. */
const VERBORGEN = '[aria-hidden="true"], [hidden], script, style, template';

/** Elemente, zwischen denen eine Pause steht (sonst liefen Absätze ineinander). */
const ABSATZ = new Set([
	'ADDRESS',
	'ARTICLE',
	'ASIDE',
	'BLOCKQUOTE',
	'BR',
	'BUTTON',
	'DD',
	'DETAILS',
	'DIV',
	'DL',
	'DT',
	'FIELDSET',
	'FIGCAPTION',
	'FIGURE',
	'FOOTER',
	'FORM',
	'H1',
	'H2',
	'H3',
	'H4',
	'H5',
	'H6',
	'HEADER',
	'HR',
	'LABEL',
	'LI',
	'MAIN',
	'NAV',
	'OL',
	'P',
	'PRE',
	'SECTION',
	'SUMMARY',
	'TABLE',
	'TD',
	'TH',
	'TR',
	'UL'
]);

/** Text eines Bereichs ohne Verborgenes, mit einer Pause zwischen Absätzen. */
function sichtbarerText(el: Element): string {
	const teile: string[] = [];
	const gehen = (k: Node): void => {
		if (k.nodeType === Node.TEXT_NODE) {
			teile.push(k.textContent ?? '');
			return;
		}
		if (!(k instanceof Element) || k.matches(VERBORGEN)) return;
		const absatz = ABSATZ.has(k.tagName);
		if (absatz) teile.push(' ');
		for (const kind of k.childNodes) gehen(kind);
		if (absatz) teile.push(' ');
	};
	for (const kind of el.childNodes) gehen(kind);
	return teile.join('').replace(/\s+/g, ' ').trim();
}

/**
 * Was vorgelesen wird: die Markierung, wenn sie ganz im Hauptbereich liegt,
 * sonst der Text des Hauptbereichs. Ohne Hauptbereich nichts.
 */
export function vorleseText(doc: Document = document): string {
	const haupt = doc.querySelector('main');
	if (haupt === null) return '';
	const auswahl = doc.getSelection();
	if (auswahl !== null && !auswahl.isCollapsed && auswahl.rangeCount > 0) {
		const bereich = auswahl.getRangeAt(0);
		if (haupt.contains(bereich.startContainer) && haupt.contains(bereich.endContainer)) {
			const text = auswahl.toString().replace(/\s+/g, ' ').trim();
			if (text !== '') return text;
		}
	}
	return sichtbarerText(haupt);
}
