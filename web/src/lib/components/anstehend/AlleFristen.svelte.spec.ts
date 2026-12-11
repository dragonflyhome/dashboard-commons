/**
 * „Alle Fristen“ hält `/api/fristen` (geschützt, Titel aller Projekte). Nach
 * dem Abmelden (auch Widerruf, Ablauf) lädt der Abschnitt neu und verschwindet
 * ohne Anmeldung. Alle Beispiele sind erfunden.
 */
import { render, screen, waitFor } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import type { FristenListe, FristZeile } from '$vertrag';

// Der freie Kanal als Platzhalter: die Hörer von `onAbgemeldet` stehen in `abgemeldet`.
const { abgemeldet } = vi.hoisted(() => ({ abgemeldet: new Set<() => void>() }));
vi.mock('#lib/freikanal.svelte.ts', () => ({
	freierKanal: {
		onAbgemeldet: (l: () => void) => {
			abgemeldet.add(l);
			return () => abgemeldet.delete(l);
		}
	}
}));
const { default: AlleFristen } = await import('./AlleFristen.svelte');
const { SATZ_FRISTEN_FEHLER } = await import('#lib/fristen.ts');

const ZEILE: FristZeile = {
	quelle: 'datei',
	projekt: 'antrag',
	projekt_titel: 'Antrag',
	id: 'plakate',
	titel: 'Plakate bestellen',
	frist: '2026-11-03',
	tage_bis: -1,
	frist_stufe: 'ueberfaellig',
	frist_bezug: null,
	ereignis: null,
	hinweis: null,
	ziel: '/projects/antrag#frist-plakate'
};

const LISTE: FristenListe = {
	heute: '2026-11-04',
	frist_bald_tage: 7,
	zeilen: [ZEILE],
	hinweise: [],
	speicher_fehlt: false,
	mond: null
};

describe('„Alle Fristen“ nach dem Abmelden', () => {
	it('lädt neu und verschwindet; nach dem Schließen kein Hörer mehr', async () => {
		let angemeldet = true;
		const fetchFn = vi.fn(() =>
			Promise.resolve(
				new Response(JSON.stringify(angemeldet ? LISTE : { fehler: 'x', art: 'anmeldung' }), {
					status: angemeldet ? 200 : 401,
					headers: { 'content-type': 'application/json' }
				})
			)
		);
		const r = render(AlleFristen, { fetchFn });
		expect(await screen.findByRole('heading', { name: /Alle Fristen/ })).toBeInTheDocument();
		expect(screen.getByText(/Plakate bestellen/)).toBeInTheDocument();
		expect(abgemeldet.size).toBe(1);
		angemeldet = false;
		for (const l of abgemeldet) l();
		await waitFor(() => {
			expect(screen.queryByRole('heading', { name: /Alle Fristen/ })).toBeNull();
		});
		expect(screen.queryByText(/Plakate bestellen/)).toBeNull();
		expect(fetchFn).toHaveBeenCalledTimes(2);
		r.unmount();
		expect(abgemeldet.size).toBe(0);
	});
});

describe('„Diese Woche“ auf der Startseite', () => {
	const zeile = ZEILE;
	const WOCHE: FristenListe = {
		...LISTE,
		zeilen: [
			zeile,
			{ ...zeile, id: 'heute', titel: 'Miete überweisen', frist: '2026-11-04', tage_bis: 0 },
			{ ...zeile, id: 'tag7', titel: 'Antrag abgeben', frist: '2026-11-11', tage_bis: 7 },
			{ ...zeile, id: 'tag8', titel: 'Reifen wechseln', frist: '2026-11-12', tage_bis: 8 },
			{ ...zeile, id: 'offen', titel: 'Nach der Zusage melden', frist: null, tage_bis: null },
			// Ein Fest nach Tag 7 ist keine spätere Frist.
			{
				...zeile,
				quelle: 'kalender',
				id: 'fest',
				titel: 'Laternenfest',
				frist: '2026-11-24',
				tage_bis: 20
			}
		]
	};
	const antwort = (l: FristenListe): typeof fetch =>
		vi.fn(() =>
			Promise.resolve(
				new Response(JSON.stringify(l), {
					status: 200,
					headers: { 'content-type': 'application/json' }
				})
			)
		);

	it('offen, Überfälliges bis Tag 7; Späteres und ohne Datum als Zahl mit Weg zu Anstehend', async () => {
		render(AlleFristen, { fetchFn: antwort(WOCHE), woche: true });
		expect(await screen.findByRole('heading', { name: 'Diese Woche' })).toBeInTheDocument();
		for (const t of ['Plakate bestellen', 'Miete überweisen', 'Antrag abgeben'])
			expect(screen.getByText(new RegExp(t))).toBeInTheDocument();
		expect(screen.queryByText(/Reifen wechseln/)).toBeNull();
		expect(screen.queryByText(/Nach der Zusage melden/)).toBeNull();
		expect(
			screen.getByText(/Dazu eine spätere Frist und eine ohne festes Datum/)
		).toBeInTheDocument();
		expect(screen.getByRole('link', { name: 'alle Fristen in Anstehend' })).toHaveAttribute(
			'href',
			'/anstehend#alle-fristen'
		);
		expect(document.querySelector('details')).toBeNull();
	});

	it('nichts in sieben Tagen: der Leersatz, kein Rest', async () => {
		render(AlleFristen, { fetchFn: antwort({ ...LISTE, zeilen: [] }), woche: true });
		expect(
			await screen.findByText(/In den nächsten sieben Tagen ist nichts fällig/)
		).toBeInTheDocument();
		expect(screen.queryByText(/^Dazu/)).toBeNull();
	});

	it('Fehler (500): ein Satz; beim Nachladen bleibt der letzte gute Stand; 401 zeigt nichts', async () => {
		let status = 500;
		const fetchFn = vi.fn(() =>
			Promise.resolve(
				new Response(JSON.stringify(status === 200 ? WOCHE : { fehler: 'x' }), {
					status,
					headers: { 'content-type': 'application/json' }
				})
			)
		);
		const r = render(AlleFristen, { fetchFn, woche: true });
		expect(await screen.findByRole('alert')).toHaveTextContent(SATZ_FRISTEN_FEHLER);
		status = 200;
		for (const l of abgemeldet) l();
		expect(await screen.findByText(/Plakate bestellen/)).toBeInTheDocument();
		expect(screen.queryByRole('alert')).toBeNull();
		status = 500;
		for (const l of abgemeldet) l();
		expect(await screen.findByRole('alert')).toHaveTextContent(SATZ_FRISTEN_FEHLER);
		expect(screen.getByText(/Plakate bestellen/)).toBeInTheDocument();
		status = 401;
		for (const l of abgemeldet) l();
		await waitFor(() => {
			expect(screen.queryByRole('heading', { name: 'Diese Woche' })).toBeNull();
		});
		r.unmount();
	});
});

describe('Weg aus „Diese Woche“: #alle-fristen', () => {
	it('klappt „Alle Fristen“ auf und setzt den Fokus, sobald die Liste da ist', async () => {
		location.hash = '#alle-fristen';
		const fetchFn = vi.fn(() =>
			Promise.resolve(
				new Response(JSON.stringify(LISTE), {
					status: 200,
					headers: { 'content-type': 'application/json' }
				})
			)
		);
		const r = render(AlleFristen, { fetchFn });
		await waitFor(() => {
			expect(document.getElementById('alle-fristen')).toHaveAttribute('open');
		});
		expect(document.activeElement).toBe(document.getElementById('alle-fristen'));
		r.unmount();
		location.hash = '';
	});
});
