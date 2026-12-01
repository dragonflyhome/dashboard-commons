/**
 * Postfach: Beim Anlegen nur `GET /api/postfach` (der Stand im
 * Arbeitsspeicher), abgerufen wird nur über den Knopf. Zeilen als Text,
 * ungelesene mit dem Wort „neu“. Fehler als Alarm, nach dem Abmelden leer.
 * Alle Mails erfunden.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import type { PostfachAntwort } from '$vertrag';
import quelle from './Postfach.svelte?raw';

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
const { default: Postfach } = await import('./Postfach.svelte');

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

	it('POST mit 502: der Satz als Alarm', async () => {
		const fetchFn = vi.fn<typeof fetch>((_url, init) =>
			Promise.resolve(
				init?.method === 'POST'
					? new Response('', { status: 502 })
					: new Response(JSON.stringify(LEER), { status: 200 })
			)
		);
		render(Postfach, { fetchFn });
		await fireEvent.click(screen.getByRole('button', { name: 'Postfach jetzt abrufen' }));
		await waitFor(() => {
			expect(screen.getByRole('alert')).toHaveTextContent('nicht erreichbar');
		});
		expect(screen.getByRole('alert')).toHaveClass('block-error');
	});

	it('ein Konto mit Fehler: der Satz als Alarm', () => {
		const stand: PostfachAntwort = {
			...STAND,
			konten: [{ name: 'Beispiel', fehler: 'Anmeldung abgelehnt.', zeilen: [] }]
		};
		render(Postfach, { stand, fetchFn: netz() });
		expect(screen.getByRole('alert')).toHaveTextContent('Anmeldung abgelehnt.');
	});

	it('während des Abrufs aria-busy, der Knopf bleibt fokussierbar', async () => {
		let fertig: (r: Response) => void = () => undefined;
		const fetchFn = vi.fn<typeof fetch>((_url, init) =>
			init?.method === 'POST'
				? new Promise<Response>((r) => {
						fertig = r;
					})
				: Promise.resolve(new Response(JSON.stringify(LEER), { status: 200 }))
		);
		render(Postfach, { fetchFn });
		const knopf = screen.getByRole('button', { name: 'Postfach jetzt abrufen' });
		await fireEvent.click(knopf);
		await waitFor(() => {
			expect(knopf).toHaveAttribute('aria-busy', 'true');
		});
		expect(knopf).not.toBeDisabled();
		fertig(new Response(JSON.stringify(STAND), { status: 200 }));
		await waitFor(() => {
			expect(knopf).toHaveAttribute('aria-busy', 'false');
		});
	});

	it('nach dem Abmelden sind die Zeilen weg', async () => {
		const fetchFn = netz();
		render(Postfach, { fetchFn });
		await fireEvent.click(screen.getByRole('button', { name: 'Postfach jetzt abrufen' }));
		await waitFor(() => {
			expect(screen.getByText('jemand@example.org')).toBeInTheDocument();
		});
		for (const l of abgemeldet) l();
		await waitFor(() => {
			expect(screen.queryByText('jemand@example.org')).toBeNull();
		});
	});
});
