/**
 * Postfach: Beim Anlegen nur `GET /api/postfach` (der Stand im
 * Arbeitsspeicher), abgerufen wird nur über den Knopf. Zeilen als Text,
 * ungelesene mit dem Wort „neu“. Alle Mails erfunden.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import type { PostfachAntwort } from '$vertrag';
import { Postfach } from './index.ts';
import quelle from './Postfach.svelte?raw';

const STAND: PostfachAntwort = {
	abgerufen: '2026-11-30T09:00:00+01:00',
	satz: null,
	konten: [
		{
			name: 'Beispiel',
			fehler: null,
			zeilen: [
				{
					von: 'jemand@example.org',
					betreff: '<b>Termin</b>',
					datum: '2026-11-30T08:15:00Z',
					vorschau: 'Passt zehn Uhr?',
					ungelesen: true
				},
				{
					von: 'post@example.org',
					betreff: 'Rechnung',
					datum: '2026-11-28T17:40:00Z',
					vorschau: 'Anbei.',
					ungelesen: false
				}
			]
		}
	]
};

const LEER: PostfachAntwort = { abgerufen: null, konten: [], satz: 'Noch nicht abgerufen.' };

function netz() {
	return vi.fn<typeof fetch>((url, init) =>
		Promise.resolve(
			new Response(JSON.stringify(init?.method === 'POST' ? STAND : LEER), {
				status: url === '/api/postfach' || url === '/api/postfach/abruf' ? 200 : 404,
				headers: { 'content-type': 'application/json' }
			})
		)
	);
}

function posts(f: ReturnType<typeof netz>): unknown[] {
	return f.mock.calls.filter(([, init]) => init?.method === 'POST').map(([url]) => url);
}

describe('Postfach', () => {
	it('beim Anlegen nur GET, kein Abruf; der Satz steht in der Statuszeile', async () => {
		const fetchFn = netz();
		render(Postfach, { fetchFn });
		await waitFor(() => {
			expect(screen.getByRole('status')).toHaveTextContent('Noch nicht abgerufen.');
		});
		expect(fetchFn).toHaveBeenCalledTimes(1);
		expect(fetchFn.mock.calls[0]?.[0]).toBe('/api/postfach');
		expect(posts(fetchFn)).toEqual([]);
	});

	it('nur der Knopf ruft ab, einmal je Klick; Zeilen als Text, ungelesen mit „neu“', async () => {
		const fetchFn = netz();
		const { container } = render(Postfach, { fetchFn });
		await waitFor(() => {
			expect(fetchFn).toHaveBeenCalledTimes(1);
		});
		await fireEvent.click(screen.getByRole('button', { name: 'Postfach jetzt abrufen' }));
		await waitFor(() => {
			expect(screen.getByText('jemand@example.org')).toBeInTheDocument();
		});
		expect(posts(fetchFn)).toEqual(['/api/postfach/abruf']);
		expect(screen.getByRole('heading', { name: 'Beispiel' })).toBeInTheDocument();
		for (const k of ['Von', 'Betreff', 'Datum', 'Vorschau']) {
			expect(screen.getByRole('columnheader', { name: k })).toBeInTheDocument();
		}
		// Als Text, nie als HTML.
		expect(screen.getByText('<b>Termin</b>', { exact: false })).toBeInTheDocument();
		expect(container.querySelector('b')).toBeNull();
		const zeilen = screen.getAllByRole('row');
		expect(zeilen[1]).toHaveTextContent('neu');
		expect(zeilen[2]).not.toHaveTextContent('neu');
	});

	it('genau eine Stelle ruft ab: der Knopf, kein Zeitplan', () => {
		expect(quelle.split('/postfach/abruf').length - 1).toBe(1);
		expect(quelle).not.toMatch(/setInterval|setTimeout|onMount/);
	});

	it('mit festem Stand (Katalog): kein Netz beim Anlegen', () => {
		const fetchFn = netz();
		render(Postfach, { stand: STAND, fetchFn });
		expect(screen.getByText('post@example.org')).toBeInTheDocument();
		expect(fetchFn).not.toHaveBeenCalled();
	});
});
