/**
 * Vorlesen: nur Stimmen auf dem Gerät, Markierung nur im Hauptbereich, nie
 * die Glocke; der Knopf erscheint nur mit Wahl „An“ und lokaler Stimme.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	VORLESEN_EREIGNIS,
	VORLESEN_SCHLUESSEL,
	lokaleStimme,
	vorleseText,
	vorlesenLesen,
	vorlesenSetzen
} from './vorlesen.ts';

vi.mock('$app/navigation', () => ({ afterNavigate: () => undefined }));
const { default: Knopf } = await import('./components/Vorlesen.svelte');

function stimme(lang: string, lokal: boolean, name = lang): SpeechSynthesisVoice {
	return { lang, localService: lokal, name, voiceURI: name, default: false };
}

/** Eine gefälschte Sprachausgabe mit diesen Stimmen. */
function ausgabe(stimmen: SpeechSynthesisVoice[]): {
	gesprochen: { text: string; voice: SpeechSynthesisVoice | null }[];
	cancel: ReturnType<typeof vi.fn>;
} {
	const gesprochen: { text: string; voice: SpeechSynthesisVoice | null }[] = [];
	const cancel = vi.fn();
	vi.stubGlobal('speechSynthesis', {
		getVoices: () => stimmen,
		addEventListener: () => undefined,
		removeEventListener: () => undefined,
		speak: (u: { text: string; voice: SpeechSynthesisVoice | null }) => gesprochen.push(u),
		cancel
	});
	vi.stubGlobal(
		'SpeechSynthesisUtterance',
		class {
			voice: SpeechSynthesisVoice | null = null;
			lang = '';
			onend: (() => void) | null = null;
			onerror: (() => void) | null = null;
			constructor(public text: string) {}
		}
	);
	return { gesprochen, cancel };
}

afterEach(() => {
	localStorage.clear();
	document.body.innerHTML = '';
	document.getSelection()?.removeAllRanges();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('vorlesen.ts', () => {
	it('lokaleStimme: nur deutsche Stimmen auf dem Gerät, de-DE zuerst', () => {
		expect(lokaleStimme([stimme('de-DE', false), stimme('en-US', true)])).toBeNull();
		expect(lokaleStimme([stimme('de-AT', true), stimme('de-DE', true)])?.lang).toBe('de-DE');
		expect(lokaleStimme([stimme('de-CH', true)])?.lang).toBe('de-CH');
		expect(lokaleStimme([stimme('dee', true)])).toBeNull();
	});

	it('merkt An, Aus löscht; meldet die Wahl im selben Tab', () => {
		const gehoert: unknown[] = [];
		window.addEventListener(VORLESEN_EREIGNIS, (e) => gehoert.push((e as CustomEvent).detail));
		vorlesenSetzen('an');
		expect(localStorage.getItem(VORLESEN_SCHLUESSEL)).toBe('an');
		expect(vorlesenLesen()).toBe('an');
		vorlesenSetzen('aus');
		expect(localStorage.getItem(VORLESEN_SCHLUESSEL)).toBeNull();
		expect(vorlesenLesen()).toBe('aus');
		expect(gehoert).toEqual(['an', 'aus']);
	});

	it('vorleseText: Hauptbereich ohne Verborgenes; nie die Glocke', () => {
		document.body.innerHTML =
			'<header><button class="glocke">3 neue Meldungen</button></header>' +
			'<main><h1>Übersicht</h1><span aria-hidden="true">★</span><p>Alles  in\n Ordnung.</p>' +
			'<p>Ganz <b>fett</b>es Wort.</p></main>';
		expect(vorleseText()).toBe('Übersicht Alles in Ordnung. Ganz fettes Wort.');
	});

	it('vorleseText: eine Markierung im Hauptbereich zählt, eine außerhalb nicht', () => {
		document.body.innerHTML =
			'<header><span id="g">Glocke</span></header><main><p id="a">Erster Satz.</p><p>Zweiter.</p></main>';
		const element = (id: string): HTMLElement => {
			const e = document.getElementById(id);
			if (e === null) throw new Error(id);
			return e;
		};
		const bereich = document.createRange();
		bereich.selectNodeContents(element('a'));
		document.getSelection()?.addRange(bereich);
		expect(vorleseText()).toBe('Erster Satz.');
		document.getSelection()?.removeAllRanges();
		const draussen = document.createRange();
		draussen.selectNodeContents(element('g'));
		document.getSelection()?.addRange(draussen);
		expect(vorleseText()).toBe('Erster Satz. Zweiter.');
	});

	it('vorleseText: ohne Hauptbereich nichts', () => {
		document.body.innerHTML = '<p>Nur Text</p>';
		expect(vorleseText()).toBe('');
	});
});

describe('Knopf „Vorlesen“', () => {
	it('ohne Wahl kein Knopf, auch mit Stimme', () => {
		ausgabe([stimme('de-DE', true)]);
		render(Knopf);
		expect(screen.queryByRole('button')).toBeNull();
	});

	it('Wahl „An“, aber nur eine Stimme aus dem Netz: kein Knopf', () => {
		ausgabe([stimme('de-DE', false)]);
		localStorage.setItem(VORLESEN_SCHLUESSEL, 'an');
		render(Knopf);
		expect(screen.queryByRole('button')).toBeNull();
	});

	it('Wahl „An“ und lokale Stimme: liest den Hauptbereich mit dieser Stimme, zweiter Klick hält an', async () => {
		const { gesprochen, cancel } = ausgabe([
			stimme('de-DE', false, 'netz'),
			stimme('de-DE', true, 'hier')
		]);
		localStorage.setItem(VORLESEN_SCHLUESSEL, 'an');
		const main = document.createElement('main');
		main.textContent = 'Guten Morgen.';
		document.body.append(main);
		render(Knopf);
		const knopf = await screen.findByRole('button', { name: 'Vorlesen' });
		await fireEvent.click(knopf);
		expect(gesprochen.map((g) => [g.text, g.voice?.name])).toEqual([['Guten Morgen.', 'hier']]);
		const halt = screen.getByRole('button', { name: 'Vorlesen anhalten' });
		expect(halt).toHaveAttribute('aria-pressed', 'true');
		const vorher = cancel.mock.calls.length;
		await fireEvent.click(halt);
		expect(cancel.mock.calls.length).toBe(vorher + 1);
		expect(screen.getByRole('button', { name: 'Vorlesen' })).toHaveAttribute(
			'aria-pressed',
			'false'
		);
	});

	it('Wahl in den Einstellungen schaltet den Knopf im selben Tab an und aus', async () => {
		ausgabe([stimme('de-DE', true)]);
		render(Knopf);
		expect(screen.queryByRole('button')).toBeNull();
		vorlesenSetzen('an');
		expect(await screen.findByRole('button', { name: 'Vorlesen' })).toBeInTheDocument();
		vorlesenSetzen('aus');
		await vi.waitFor(() => {
			expect(screen.queryByRole('button')).toBeNull();
		});
	});

	it('Leiste unten: der Knopf steht über ihr, nie auf Live-Punkt und Schloss', async () => {
		ausgabe([stimme('de-DE', true)]);
		vorlesenSetzen('an');
		render(Knopf);
		// app.css trifft den Knopf über seine Klasse; ohne Layout in jsdom zählen die Regeln.
		expect(await screen.findByRole('button', { name: 'Vorlesen' })).toHaveClass('vorlesen');
		const stil = readFileSync(join(import.meta.dirname, '..', 'app.css'), 'utf8').replace(
			/\s+/g,
			' '
		);
		// Nur breit: Unter 37.5rem steht die Leiste am Seitenende, angehoben läge der Knopf auf Schloss und Live-Punkt.
		const ab = stil.indexOf('@media (width > 37.5rem) {');
		expect(ab).toBeGreaterThan(-1);
		const breit = stil.slice(ab, stil.indexOf('} }', ab) + 3);
		expect(stil.replace(breit, '')).not.toContain(":root[data-kopf-lage='unten'] .vorlesen");
		expect(breit).toContain(
			":root[data-kopf-lage='unten'] .vorlesen { bottom: calc(var(--kopf-hoehe) + 1rem); }"
		);
		expect(breit).toContain(
			":root[data-kopf-lage='unten']:has(.vorlesen) { scroll-padding-bottom: calc(var(--kopf-hoehe) + 4rem); }"
		);
	});
});
