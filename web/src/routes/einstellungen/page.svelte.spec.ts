/**
 * Etappe S2: die Seite Einstellungen. Die Farbwahl steht hier als Karten
 * (Baustein `Wahl` in der Karten-Form) statt im Fuß jeder Seite; die Tests des
 * früheren Schalters sind hierher gewandert und prüfen dasselbe an der Seite.
 */
import { fireEvent, render, screen, within } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BEWEGUNG_SCHLUESSEL } from '#lib/bewegung.ts';
import { THEMA_SCHLUESSEL, THEMEN } from '#lib/thema.ts';
import { VORLAGEN } from '#lib/vorlage.ts';

vi.mock('$app/paths', () => ({ resolve: (p: string) => p }));
const { default: Page } = await import('./+page.svelte');

/** Eine gefälschte Abfrage des Systems (hell oder dunkel), mit Wechsel. */
function system(dunkel: boolean): { wechseln: (dunkel: boolean) => void } {
	const hoerer = new Set<(e: MediaQueryListEvent) => void>();
	const abfrage = {
		matches: dunkel,
		media: '(prefers-color-scheme: dark)',
		addEventListener: (_art: string, h: (e: MediaQueryListEvent) => void) => hoerer.add(h),
		removeEventListener: (_art: string, h: (e: MediaQueryListEvent) => void) => hoerer.delete(h)
	};
	vi.stubGlobal(
		'matchMedia',
		vi.fn(() => abfrage)
	);
	return {
		wechseln(neu) {
			abfrage.matches = neu;
			for (const h of hoerer) h({ matches: neu } as MediaQueryListEvent);
		}
	};
}

afterEach(() => {
	localStorage.clear();
	document.documentElement.removeAttribute('data-theme');
	document.documentElement.removeAttribute('data-bewegung');
	document.documentElement.removeAttribute('data-vorlage');
	document.documentElement.removeAttribute('data-farbset');
	document.documentElement.removeAttribute('data-kopf-lage');
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('Seite Einstellungen: Farben', () => {
	it('Gruppe „Farben“ mit den Optionsfeldern; die gemerkte Wahl ist gewählt', async () => {
		system(false);
		localStorage.setItem(THEMA_SCHLUESSEL, 'dunkel');
		render(Page);
		const gruppe = await screen.findByRole('radiogroup', { name: 'Hell oder dunkel' });
		expect(gruppe).toBeInTheDocument();
		const felder = within(farben()).getAllByRole('radio');
		expect(felder.map((f) => f.getAttribute('aria-labelledby'))).not.toContain(null);
		expect(felder.map((f) => within(farben()).getByRole('radio', { name: namen(f) }))).toEqual(
			felder
		);
		expect(felder.map(namen)).toEqual(THEMEN.map((t) => t.text));
		expect(await within(farben()).findByRole('radio', { name: 'Dunkel' })).toHaveAttribute(
			'aria-checked',
			'true'
		);
	});

	it('Klick und Pfeiltaste wählen, merken und setzen data-theme; „Wie mein PC“ löscht die Wahl', async () => {
		system(false);
		render(Page);
		const hell = within(farben()).getByRole('radio', { name: 'Hell' });
		await fireEvent.click(hell);
		expect(document.documentElement.getAttribute('data-theme')).toBe('hell');
		expect(localStorage.getItem(THEMA_SCHLUESSEL)).toBe('hell');
		hell.focus();
		await fireEvent.keyDown(hell, { key: 'ArrowRight' });
		expect(within(farben()).getByRole('radio', { name: 'Dunkel' })).toHaveAttribute(
			'aria-checked',
			'true'
		);
		expect(document.documentElement.getAttribute('data-theme')).toBe('dunkel');
		await fireEvent.click(within(farben()).getByRole('radio', { name: 'Wie mein PC' }));
		expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
		expect(localStorage.getItem(THEMA_SCHLUESSEL)).toBeNull();
	});

	it('alle vier Pfeile wechseln und wenden sofort an', async () => {
		system(false);
		render(Page);
		const pc = within(farben()).getByRole('radio', { name: 'Wie mein PC' });
		pc.focus();
		await fireEvent.keyDown(pc, { key: 'ArrowDown' });
		expect(document.documentElement.getAttribute('data-theme')).toBe('hell');
		const hell = within(farben()).getByRole('radio', { name: 'Hell' });
		await fireEvent.keyDown(hell, { key: 'ArrowRight' });
		expect(document.documentElement.getAttribute('data-theme')).toBe('dunkel');
		const dunkel = within(farben()).getByRole('radio', { name: 'Dunkel' });
		await fireEvent.keyDown(dunkel, { key: 'ArrowUp' });
		expect(document.documentElement.getAttribute('data-theme')).toBe('hell');
		await fireEvent.keyDown(within(farben()).getByRole('radio', { name: 'Hell' }), {
			key: 'ArrowLeft'
		});
		expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
	});

	it('Tab geht nur auf die gewählte Karte: allein sie hat tabIndex 0', async () => {
		system(false);
		localStorage.setItem(THEMA_SCHLUESSEL, 'hell');
		render(Page);
		await within(farben()).findByRole('radio', { name: 'Hell', checked: true });
		const reihenfolge = (): number[] =>
			within(farben())
				.getAllByRole('radio')
				.map((f) => f.tabIndex);
		const nur = (wert: string): number[] => THEMEN.map((t) => (t.wert === wert ? 0 : -1));
		expect(reihenfolge()).toEqual(nur('hell'));
		await fireEvent.click(within(farben()).getByRole('radio', { name: 'Dunkel' }));
		expect(reihenfolge()).toEqual(nur('dunkel'));
	});

	it('S1: die Seite zeigt genau eine Karte je Eintrag der Liste, in ihrer Reihenfolge', () => {
		system(false);
		render(Page);
		expect(within(farben()).getAllByRole('radio').map(namen)).toEqual(THEMEN.map((t) => t.text));
	});

	it('der Name jedes Optionsfelds ist nur der Name der Karte; die Erklärung ist die Beschreibung', () => {
		system(false);
		render(Page);
		for (const t of THEMEN) {
			const feld = within(farben()).getByRole('radio', { name: t.text });
			expect(feld).toHaveAccessibleName(t.text);
			// Im Knopf nur span-Elemente und der Haken als Symbol (svg, verborgen), nichts Bedienbares, keine Überschrift.
			expect(feld.querySelectorAll('*:not(span, svg, svg *)')).toHaveLength(0);
			for (const s of feld.querySelectorAll('svg'))
				expect(s).toHaveAttribute('aria-hidden', 'true');
			expect(feld.querySelectorAll('a, button, input, [tabindex]')).toHaveLength(0);
			expect(feld.querySelector('.v-muster')).toHaveAttribute('aria-hidden', 'true');
		}
		expect(
			within(farben()).getByRole('radio', { name: 'Wie mein PC' })
		).toHaveAccessibleDescription(
			'Folgt deinem PC: hell oder dunkel, wie er gerade eingestellt ist. Gerade: Hell'
		);
		expect(within(farben()).getByRole('radio', { name: 'Hell' })).toHaveAccessibleDescription('');
	});

	it('jede Karte trägt data-thema-vorschau mit ihrem Wert, „Wie mein PC“ den geltenden', async () => {
		const s = system(true);
		render(Page);
		const vorschau = (name: string): string | null =>
			within(farben())
				.getByRole('radio', { name })
				.querySelector('[data-thema-vorschau]')
				?.getAttribute('data-thema-vorschau') ?? null;
		expect(vorschau('Hell')).toBe('hell');
		expect(vorschau('Dunkel')).toBe('dunkel');
		expect(
			await within(within(farben()).getByRole('radio', { name: 'Wie mein PC' })).findByText(
				'Gerade: Dunkel'
			)
		).toBeInTheDocument();
		expect(vorschau('Wie mein PC')).toBe('dunkel');
		// Der Rechner wechselt auf hell: Die Karte folgt.
		s.wechseln(false);
		expect(
			await within(within(farben()).getByRole('radio', { name: 'Wie mein PC' })).findByText(
				'Gerade: Hell'
			)
		).toBeInTheDocument();
		expect(vorschau('Wie mein PC')).toBe('hell');
		expect(vorschau('Dunkel')).toBe('dunkel');
	});

	it('nach der Wahl meldet die Zeile, was gilt; „Rückgängig“ stellt die vorige Wahl wieder her', async () => {
		system(false);
		localStorage.setItem(THEMA_SCHLUESSEL, 'hell');
		render(Page);
		const zeile = screen.getByRole('status');
		// Der Bereich steht von Anfang an leer da; den Knopf gibt es erst nach einer Wahl.
		expect(zeile.textContent).toBe('');
		expect(screen.queryByRole('button', { name: 'Rückgängig' })).toBeNull();
		await within(farben()).findByRole('radio', { name: 'Hell', checked: true });

		await fireEvent.click(within(farben()).getByRole('radio', { name: 'Dunkel' }));
		expect(zeile).toHaveTextContent('Hell oder dunkel: Dunkel.');
		const zurueck = screen.getByRole('button', { name: 'Rückgängig' });
		// Der Knopf steht neben dem Bereich, nicht darin.
		expect(zeile).not.toContainElement(zurueck);

		// Per Klick: zurück zu Hell.
		await fireEvent.click(zurueck);
		expect(document.documentElement.getAttribute('data-theme')).toBe('hell');
		expect(localStorage.getItem(THEMA_SCHLUESSEL)).toBe('hell');
		expect(zeile).toHaveTextContent('Hell oder dunkel: Hell.');
		expect(within(farben()).getByRole('radio', { name: 'Hell' })).toHaveAttribute(
			'aria-checked',
			'true'
		);
		// Der Knopf bleibt stehen. Er ist ein echter Knopf: Enter und Leertaste sichert
		// damit der Browser, jsdom kann das nicht zeigen. Noch einmal, zurück zu Dunkel.
		const wieder = screen.getByRole('button', { name: 'Rückgängig' });
		expect(wieder.tagName).toBe('BUTTON');
		expect(wieder).toHaveAttribute('type', 'button');
		expect(wieder.tabIndex).toBe(0);
		wieder.focus();
		expect(wieder).toHaveFocus();
		await fireEvent.click(wieder);
		expect(document.documentElement.getAttribute('data-theme')).toBe('dunkel');
		expect(zeile).toHaveTextContent('Hell oder dunkel: Dunkel.');
		expect(screen.getByRole('button', { name: 'Rückgängig' })).toHaveFocus();
	});

	it('„Rückgängig“ nach „Wie mein PC“ stellt die gemerkte Wahl wieder her', async () => {
		system(false);
		localStorage.setItem(THEMA_SCHLUESSEL, 'dunkel');
		render(Page);
		await within(farben()).findByRole('radio', { name: 'Dunkel', checked: true });
		await fireEvent.click(within(farben()).getByRole('radio', { name: 'Wie mein PC' }));
		expect(localStorage.getItem(THEMA_SCHLUESSEL)).toBeNull();
		expect(screen.getByRole('status')).toHaveTextContent('Hell oder dunkel: Wie mein PC.');
		await fireEvent.click(screen.getByRole('button', { name: 'Rückgängig' }));
		expect(localStorage.getItem(THEMA_SCHLUESSEL)).toBe('dunkel');
		expect(document.documentElement.getAttribute('data-theme')).toBe('dunkel');
	});
});

describe('Seite Einstellungen: Gestaltungsvorlagen und Bewegung', () => {
	it('Vorlage wählen: setzt data-vorlage und ihr Farbset; das Farbset bleibt getrennt wählbar', async () => {
		system(false);
		render(Page);
		const vorlagen = screen.getByRole('radiogroup', { name: 'Vorlage' });
		for (const v of VORLAGEN) {
			expect(within(vorlagen).getByRole('radio', { name: v.text })).toHaveAccessibleDescription(
				expect.stringContaining(v.hinweis) as string
			);
		}
		await fireEvent.click(within(vorlagen).getByRole('radio', { name: 'Papier' }));
		expect(document.documentElement.getAttribute('data-vorlage')).toBe('papier');
		expect(document.documentElement.getAttribute('data-farbset')).toBe('bernstein');
		const sets = screen.getByRole('radiogroup', { name: 'Farbset' });
		await fireEvent.click(within(sets).getByRole('radio', { name: 'Polar' }));
		expect(document.documentElement.getAttribute('data-vorlage')).toBe('papier');
		expect(document.documentElement.getAttribute('data-farbset')).toBe('polar');
	});

	it('„Rückgängig“ gilt je Achse: Vorlage samt Farbset, Farbset, Bewegung; das Thema bleibt', async () => {
		system(false);
		localStorage.setItem(THEMA_SCHLUESSEL, 'dunkel');
		render(Page);
		await within(farben()).findByRole('radio', { name: 'Dunkel', checked: true });
		const wurzel = document.documentElement;
		const zurueck = (): Promise<boolean> =>
			fireEvent.click(screen.getByRole('button', { name: 'Rückgängig' }));

		const vorlagen = screen.getByRole('radiogroup', { name: 'Vorlage' });
		await fireEvent.click(within(vorlagen).getByRole('radio', { name: 'Papier' }));
		await zurueck();
		expect(wurzel.hasAttribute('data-vorlage')).toBe(false);
		expect(wurzel.hasAttribute('data-farbset')).toBe(false);
		expect(within(vorlagen).getByRole('radio', { name: 'Standard' })).toHaveAttribute(
			'aria-checked',
			'true'
		);

		const sets = screen.getByRole('radiogroup', { name: 'Farbset' });
		await fireEvent.click(within(sets).getByRole('radio', { name: 'Wald' }));
		await fireEvent.click(within(sets).getByRole('radio', { name: 'Polar' }));
		await zurueck();
		expect(wurzel.getAttribute('data-farbset')).toBe('wald');
		expect(screen.getByRole('status')).toHaveTextContent('Farbset: Wald.');

		const bewegung = screen.getByRole('radiogroup', { name: 'Bewegung' });
		await fireEvent.click(within(bewegung).getByRole('radio', { name: 'Aus' }));
		await zurueck();
		expect(wurzel.hasAttribute('data-bewegung')).toBe(false);
		expect(localStorage.getItem(BEWEGUNG_SCHLUESSEL)).toBeNull();

		// Keiner dieser Schritte hat das Thema angefasst.
		expect(localStorage.getItem(THEMA_SCHLUESSEL)).toBe('dunkel');
		expect(within(farben()).getByRole('radio', { name: 'Dunkel' })).toHaveAttribute(
			'aria-checked',
			'true'
		);
	});

	it('„Rückgängig“ nach Vorlesen nennt die Achse und stellt Vorlesen zurück', async () => {
		system(false);
		render(Page);
		const gruppe = screen.getByRole('radiogroup', { name: 'Knopf „Vorlesen“' });
		await fireEvent.click(within(gruppe).getByRole('radio', { name: 'An' }));
		expect(screen.queryByRole('button', { name: 'Rückgängig' })).toBeNull();
		await fireEvent.click(screen.getByRole('button', { name: 'Vorlesen rückgängig' }));
		expect(within(gruppe).getByRole('radio', { name: 'Aus' })).toHaveAttribute(
			'aria-checked',
			'true'
		);
		// Eine andere Achse danach heißt wieder nur „Rückgängig“.
		const bewegung = screen.getByRole('radiogroup', { name: 'Bewegung' });
		await fireEvent.click(within(bewegung).getByRole('radio', { name: 'Aus' }));
		expect(screen.getByRole('button', { name: 'Rückgängig' })).toBeInTheDocument();
	});

	it('„Bewegung“: Aus merkt die Wahl und setzt data-bewegung; Wie mein PC löscht beides', async () => {
		system(false);
		render(Page);
		const gruppe = screen.getByRole('radiogroup', { name: 'Bewegung' });
		expect(
			within(gruppe)
				.getAllByRole('radio')
				.map((f) => f.textContent.trim())
		).toEqual(['Wie mein PC', 'Aus']);
		await fireEvent.click(within(gruppe).getByRole('radio', { name: 'Aus' }));
		expect(document.documentElement.getAttribute('data-bewegung')).toBe('aus');
		expect(localStorage.getItem(BEWEGUNG_SCHLUESSEL)).toBe('aus');
		expect(screen.getByRole('status')).toHaveTextContent('Bewegung: aus.');
		await fireEvent.click(within(gruppe).getByRole('radio', { name: 'Wie mein PC' }));
		expect(document.documentElement.hasAttribute('data-bewegung')).toBe(false);
		expect(localStorage.getItem(BEWEGUNG_SCHLUESSEL)).toBeNull();
	});

	it('„Bewegung“: die gemerkte Wahl ist gewählt', async () => {
		system(false);
		localStorage.setItem(BEWEGUNG_SCHLUESSEL, 'aus');
		render(Page);
		const gruppe = screen.getByRole('radiogroup', { name: 'Bewegung' });
		expect(await within(gruppe).findByRole('radio', { name: 'Aus' })).toHaveAttribute(
			'aria-checked',
			'true'
		);
	});
});

describe('Seite Einstellungen: Texte', () => {
	it('zwei Abschnitte mit den festen Sätzen', () => {
		system(false);
		render(Page);
		expect(screen.getByRole('heading', { level: 1, name: 'Einstellungen' })).toBeInTheDocument();
		expect(screen.getByRole('heading', { name: 'Aussehen' })).toBeInTheDocument();
		expect(screen.getByRole('heading', { name: 'Dieses Dashboard' })).toBeInTheDocument();
		for (const satz of [
			'Wähle, wie dein Dashboard aussieht. Die Wahl gilt sofort und nur in diesem Browser.',
			'Bewegung „Aus“ hält Hintergründe und Animationen still, auch wenn dein PC sie erlaubt. Die Vorlage „Klar“ ist immer still. Die Schriftgröße kommt von deinem System.',
			'Dein Dashboard läuft nur hier auf diesem PC.',
			'Deine Wahl hier bleibt in diesem Browser und geht nirgendwohin.'
		]) {
			expect(screen.getByText(satz)).toBeInTheDocument();
		}
		// Kein Betriebssystem im Wortlaut.
		expect(document.body.textContent).not.toMatch(/Windows|macOS/);
	});
});

/** Die Gruppe der Farbwahl (daneben steht die Gruppe „Bewegung“). */
function farben(): HTMLElement {
	return screen.getByRole('radiogroup', { name: 'Hell oder dunkel' });
}

/** Der Name eines Optionsfelds, wie ihn `aria-labelledby` vorgibt. */
function namen(feld: HTMLElement): string {
	const id = feld.getAttribute('aria-labelledby') ?? '';
	return document.getElementById(id)?.textContent.trim() ?? '';
}
