/**
 * Seitenleiste: Kategorien und Gruppen klappen auf und zu, je Gerät gemerkt; anfangs ist
 * alles offen, die aktuelle Seite klappt ihren Ort auf. Alle Projekte sind erfunden.
 */
import { render, screen, within } from '@testing-library/svelte';
import { flushSync } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GruppeAnzeige, ProjectSummary } from '$vertrag';

vi.mock('$app/paths', () => ({
	resolve: (p: string, params: Record<string, string> = {}) =>
		p.replace(/\[(\w+)\]/g, (_: string, k: string) => params[k] ?? k)
}));
const { default: Seitenleiste } = await import('./Seitenleiste.svelte');
const { ZUGEKLAPPT_SCHLUESSEL, hierVergessen, zugeklappt, zugeklapptLesen } =
	await import('#lib/zugeklappt.svelte.ts');

function projekt(
	slug: string,
	title: string,
	schwerpunkt: string,
	reihenfolge: number
): ProjectSummary {
	return {
		slug,
		title,
		status: 'aktiv',
		bedeutung: 'laeuft',
		summary: '',
		chat: null,
		backup: null,
		backup_bedeutung: null,
		backup_note: '',
		vorschau: null,
		order: 100,
		open: [],
		repos: [],
		file_modified: null,
		schwerpunkt,
		schwerpunkt_reihenfolge: reihenfolge
	};
}

const LISTE: ProjectSummary[] = [
	projekt('honig', 'Honig', 'Bienen', 1),
	projekt('waben', 'Waben', 'Bienen', 1),
	projekt('stock', 'Stock', 'Bienen', 1),
	projekt('chor', 'Chor', 'Verein', 2)
];
const GRUPPEN: GruppeAnzeige[] = [{ slug: 'imkerei', titel: 'Imkerei', teile: ['waben', 'stock'] }];
const KEINE = { seite: null, projekt: null, unterseite: null };

const knopf = (name: string | RegExp) => screen.getByRole('button', { name });
/** Die Liste, auf die der Knopf zeigt; ohne sie scheitert der Test hier. */
function liste(k: HTMLElement): HTMLElement {
	const l = document.getElementById(k.getAttribute('aria-controls') ?? '');
	if (l === null) throw new Error('aria-controls zeigt ins Leere');
	return l;
}

afterEach(() => {
	vi.restoreAllMocks();
	hierVergessen();
	zugeklappt.clear();
	localStorage.clear();
});

describe('Seitenleiste: Kategorien und Gruppen aufklappen', () => {
	it('anfangs alles offen: jeder Knopf zeigt auf seine Liste', () => {
		render(Seitenleiste, { projekte: LISTE, gruppen: GRUPPEN, markiert: KEINE, daten: null });
		const bienen = knopf('Bienen');
		expect(bienen).toHaveAttribute('aria-expanded', 'true');
		expect(within(liste(bienen)).getByRole('link', { name: 'Honig' })).toBeTruthy();
		const teile = knopf('Teile von Imkerei');
		expect(teile).toHaveAttribute('aria-expanded', 'true');
		expect(liste(teile)).toBe(screen.getByRole('list', { name: 'Teile von Imkerei' }));
		expect(localStorage.getItem(ZUGEKLAPPT_SCHLUESSEL)).toBeNull();
	});

	it('eine Kategorie zuklappen: ihre Einträge fehlen, die anderen bleiben, gemerkt', () => {
		render(Seitenleiste, { projekte: LISTE, gruppen: GRUPPEN, markiert: KEINE, daten: null });
		knopf('Bienen').click();
		flushSync();
		const bienen = knopf('Bienen');
		expect(bienen).toHaveAttribute('aria-expanded', 'false');
		expect(bienen).not.toHaveAttribute('aria-controls');
		expect(screen.queryByRole('link', { name: 'Honig' })).toBeNull();
		expect(screen.queryByRole('link', { name: /^Imkerei/ })).toBeNull();
		expect(screen.getByRole('link', { name: 'Chor' })).toBeTruthy();
		expect(zugeklapptLesen()).toEqual(['kategorie:Bienen']);
		// Wieder auf: alles wie vorher, der Speicher leer.
		bienen.click();
		flushSync();
		expect(screen.getByRole('link', { name: 'Honig' })).toBeTruthy();
		expect(localStorage.getItem(ZUGEKLAPPT_SCHLUESSEL)).toBeNull();
	});

	it('zu sagt die Kategorie, wie viel auf dich wartet', () => {
		render(Seitenleiste, {
			projekte: LISTE,
			gruppen: GRUPPEN,
			markiert: KEINE,
			daten: null,
			wartet: { honig: 1, stock: 2 }
		});
		expect(knopf('Bienen')).toBeTruthy();
		knopf('Bienen').click();
		flushSync();
		expect(knopf('Bienen, 3 warten auf dich')).toHaveAttribute('aria-expanded', 'false');
	});

	it('die Teile einer Gruppe zuklappen: der Eintrag der Gruppe bleibt', () => {
		render(Seitenleiste, { projekte: LISTE, gruppen: GRUPPEN, markiert: KEINE, daten: null });
		knopf('Teile von Imkerei').click();
		flushSync();
		expect(knopf('Teile von Imkerei')).toHaveAttribute('aria-expanded', 'false');
		expect(screen.queryByRole('list', { name: 'Teile von Imkerei' })).toBeNull();
		expect(screen.queryByRole('link', { name: 'Waben' })).toBeNull();
		expect(screen.getByRole('link', { name: /^Imkerei/ })).toHaveAttribute(
			'href',
			'/gruppen/imkerei'
		);
		expect(zugeklapptLesen()).toEqual(['gruppe:imkerei']);
	});

	it('gemerkt je Gerät: eine neue Leiste (Schublade, Neuladen) zeigt denselben Stand', () => {
		const erste = render(Seitenleiste, {
			projekte: LISTE,
			gruppen: GRUPPEN,
			markiert: KEINE,
			daten: null
		});
		knopf('Verein').click();
		flushSync();
		erste.unmount();
		render(Seitenleiste, { projekte: LISTE, gruppen: GRUPPEN, markiert: KEINE, daten: null });
		expect(knopf('Verein')).toHaveAttribute('aria-expanded', 'false');
		expect(screen.queryByRole('link', { name: 'Chor' })).toBeNull();
	});

	it('die aktuelle Seite klappt ihre Kategorie und Gruppe auf; danach lässt sie sich wieder zuklappen', async () => {
		zugeklappt.add('kategorie:Bienen');
		zugeklappt.add('gruppe:imkerei');
		zugeklappt.add('kategorie:Verein');
		const r = render(Seitenleiste, {
			projekte: LISTE,
			gruppen: GRUPPEN,
			markiert: { seite: null, projekt: 'stock', unterseite: null },
			daten: null
		});
		flushSync();
		expect(screen.getByRole('link', { name: 'Stock' })).toHaveAttribute('aria-current', 'page');
		expect(knopf('Teile von Imkerei')).toHaveAttribute('aria-expanded', 'true');
		// Der Rest bleibt, wie er war.
		expect(knopf('Verein')).toHaveAttribute('aria-expanded', 'false');
		expect(zugeklapptLesen()).toEqual(['kategorie:Verein']);
		// Selbst zugeklappt bleibt zu, auch wenn ein neuer Stand der Liste kommt.
		knopf('Bienen').click();
		flushSync();
		await r.rerender({ wartet: { honig: 1 } });
		flushSync();
		expect(knopf(/^Bienen/)).toHaveAttribute('aria-expanded', 'false');
		expect(screen.queryByRole('link', { name: 'Stock' })).toBeNull();
	});

	it('Wechsel auf eine Unterseite klappt den Ort wieder auf; eine kurz leere Liste nicht', async () => {
		const r = render(Seitenleiste, {
			projekte: LISTE,
			gruppen: GRUPPEN,
			markiert: { seite: null, projekt: 'honig', unterseite: null },
			daten: null
		});
		flushSync();
		knopf('Bienen').click();
		flushSync();
		// Ladefehler oder Neustart: die Liste fehlt kurz und kommt wieder; zu bleibt zu.
		await r.rerender({ projekte: null });
		flushSync();
		await r.rerender({ projekte: LISTE });
		flushSync();
		expect(knopf('Bienen')).toHaveAttribute('aria-expanded', 'false');
		// Auf eine Unterseite desselben Projekts: die Markierung ist wieder zu sehen.
		await r.rerender({ markiert: { seite: null, projekt: 'honig', unterseite: 'notizen' } });
		flushSync();
		expect(knopf('Bienen')).toHaveAttribute('aria-expanded', 'true');
		expect(screen.getByRole('link', { name: 'Honig' })).toHaveClass('hier');
	});

	it('zwei Leisten gleichzeitig (feste Leiste und Schublade): jede zeigt auf ihre eigene Liste', () => {
		render(Seitenleiste, { projekte: LISTE, gruppen: GRUPPEN, markiert: KEINE, daten: null });
		render(Seitenleiste, { projekte: LISTE, gruppen: GRUPPEN, markiert: KEINE, daten: null });
		const ziele = screen
			.getAllByRole('button', { name: 'Bienen' })
			.map((b) => b.getAttribute('aria-controls'));
		expect(ziele).toHaveLength(2);
		expect(new Set(ziele).size).toBe(2);
		const ids = [...document.querySelectorAll('[id]')].map((e) => e.id);
		expect(ids.length).toBe(new Set(ids).size);
	});

	it('Wechsel zwischen zwei Projekten derselben zugeklappten Kategorie: sie klappt wieder auf', async () => {
		const r = render(Seitenleiste, {
			projekte: LISTE,
			gruppen: GRUPPEN,
			markiert: { seite: null, projekt: 'honig', unterseite: null },
			daten: null
		});
		flushSync();
		knopf('Bienen').click();
		flushSync();
		expect(knopf('Bienen')).toHaveAttribute('aria-expanded', 'false');
		await r.rerender({ markiert: { seite: null, projekt: 'waben', unterseite: null } });
		flushSync();
		expect(knopf('Bienen')).toHaveAttribute('aria-expanded', 'true');
		expect(screen.getByRole('link', { name: 'Waben' })).toHaveAttribute('aria-current', 'page');
	});

	it('eine zweite Leiste (Schublade neu geöffnet) klappt die eigene Kategorie nicht wieder auf', () => {
		const markiert = { seite: null, projekt: 'chor', unterseite: null };
		const erste = render(Seitenleiste, {
			projekte: LISTE,
			gruppen: GRUPPEN,
			markiert,
			daten: null
		});
		flushSync();
		knopf('Verein').click();
		flushSync();
		erste.unmount();
		render(Seitenleiste, { projekte: LISTE, gruppen: GRUPPEN, markiert, daten: null });
		flushSync();
		expect(knopf('Verein')).toHaveAttribute('aria-expanded', 'false');
		expect(screen.queryByRole('link', { name: 'Chor' })).toBeNull();
	});

	it('auf der Gruppenseite klappt die Kategorie auf, die Teile bleiben, wie sie sind', () => {
		zugeklappt.add('kategorie:Bienen');
		zugeklappt.add('gruppe:imkerei');
		render(Seitenleiste, {
			projekte: LISTE,
			gruppen: GRUPPEN,
			markiert: { seite: null, projekt: null, unterseite: null, gruppe: 'imkerei' },
			daten: null
		});
		flushSync();
		expect(screen.getByRole('link', { name: /^Imkerei/ })).toHaveAttribute('aria-current', 'page');
		expect(knopf('Teile von Imkerei')).toHaveAttribute('aria-expanded', 'false');
	});
});

describe('zugeklapptLesen', () => {
	it('fremde Werte und kaputtes JSON gelten als „alles offen“', () => {
		localStorage.setItem(ZUGEKLAPPT_SCHLUESSEL, '{kaputt');
		expect(zugeklapptLesen()).toEqual([]);
		localStorage.setItem(ZUGEKLAPPT_SCHLUESSEL, '{"a":1}');
		expect(zugeklapptLesen()).toEqual([]);
		localStorage.setItem(ZUGEKLAPPT_SCHLUESSEL, '["kategorie:A", 3, null, "gruppe:b"]');
		expect(zugeklapptLesen()).toEqual(['kategorie:A', 'gruppe:b']);
	});

	it('gesperrter Speicher: alles offen, Klappen gilt bis zum Neuladen', async () => {
		vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
			throw new Error('gesperrt');
		});
		vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
			throw new Error('gesperrt');
		});
		expect(zugeklapptLesen()).toEqual([]);
		const { umklappen } = await import('#lib/zugeklappt.svelte.ts');
		umklappen('kategorie:A');
		expect(zugeklappt.has('kategorie:A')).toBe(true);
	});
});
