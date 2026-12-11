/**
 * „Dem Chat schreiben“: Senden legt einen Vorgang antwort mit Bezug nachricht
 * und dem Text als Notiz an; leer schickt nichts; ein Fehler lässt Text und
 * Entwurf stehen. Alle Beispiele sind erfunden.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import DemChatSchreiben from './DemChatSchreiben.svelte';
import { entwurfLesen } from '#lib/etwas-anderes.ts';
import { SATZ_BEREIT, SATZ_NACHRICHT_LEER, nachrichtText, nachrichtTitel } from '#lib/nachricht.ts';

function netz(status = 201, koerper: unknown = { vorgang: {}, ereignis: {} }) {
	const anfragen: { url: string; init: RequestInit | undefined }[] = [];
	const fetchFn = vi.fn((url: string, init?: RequestInit) => {
		anfragen.push({ url, init });
		return Promise.resolve(
			new Response(JSON.stringify(koerper), {
				status,
				headers: { 'content-type': 'application/json' }
			})
		);
	}) as unknown as typeof fetch;
	return { fetchFn, anfragen };
}

const feld = (): HTMLTextAreaElement =>
	screen.getByLabelText<HTMLTextAreaElement>(/Nachricht an den Chat/);

afterEach(() => {
	sessionStorage.clear();
});

describe('Dem Chat schreiben', () => {
	it('Senden: Vorgang antwort mit Bezug nachricht und Notiz; Feld leer, Satz „liegt bereit“', async () => {
		const { fetchFn, anfragen } = netz();
		render(DemChatSchreiben, { slug: 'garten', fetchFn });
		await fireEvent.input(feld(), {
			target: { value: '  Bitte zuerst die Beete.\nDann den Zaun. ' }
		});
		expect(entwurfLesen('nachricht:garten')).toContain('Bitte zuerst die Beete.');
		await fireEvent.click(screen.getByRole('button', { name: 'Senden' }));
		expect(await screen.findByText(SATZ_BEREIT)).toBeInTheDocument();
		expect(anfragen[0]?.url).toBe('/api/vorgaenge');
		expect(JSON.parse(anfragen[0]?.init?.body as string)).toEqual({
			art: 'antwort',
			slug: 'garten',
			titel: 'Der Inhaber schreibt dir: Bitte zuerst die Beete.',
			bezug: 'nachricht',
			notiz: 'Bitte zuerst die Beete.\nDann den Zaun.'
		});
		expect(feld().value).toBe('');
		expect(entwurfLesen('nachricht:garten')).toBe('');
		expect(document.activeElement).toBe(feld());
	});

	it('nahe der Grenze: Zähler der restlichen Zeichen', async () => {
		render(DemChatSchreiben, { slug: 'garten', fetchFn: netz().fetchFn });
		expect(screen.queryByText(/Zeichen\./)).toBeNull();
		await fireEvent.input(feld(), { target: { value: 'x'.repeat(3900) } });
		expect(screen.getByText('Noch 100 von 4000 Zeichen.')).toBeInTheDocument();
	});

	it('leer: ein Satz, nichts gesendet', async () => {
		const { fetchFn } = netz();
		render(DemChatSchreiben, { slug: 'garten', fetchFn });
		await fireEvent.click(screen.getByRole('button', { name: 'Senden' }));
		expect(screen.getByRole('alert')).toHaveTextContent(SATZ_NACHRICHT_LEER);
		expect(fetchFn).not.toHaveBeenCalled();
	});

	it('Fehler: der Satz des Servers, Text und Entwurf bleiben', async () => {
		const { fetchFn } = netz(422, { fehler: 'Zu lang.', art: 'unlesbar' });
		render(DemChatSchreiben, { slug: 'garten', fetchFn });
		await fireEvent.input(feld(), { target: { value: 'Etwas Wichtiges.' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Senden' }));
		await waitFor(() => {
			expect(screen.getByRole('alert')).toHaveTextContent('Zu lang.');
		});
		expect(feld().value).toBe('Etwas Wichtiges.');
		expect(entwurfLesen('nachricht:garten')).toBe('Etwas Wichtiges.');
		expect(screen.queryByText(SATZ_BEREIT)).toBeNull();
	});

	it('Titel aus der ersten Zeile, höchstens 200 Zeichen', () => {
		expect(nachrichtTitel('Kurz.\nMehr.')).toBe('Der Inhaber schreibt dir: Kurz.');
		const t = nachrichtTitel('x'.repeat(500));
		expect(t.length).toBe(200);
		expect(t.endsWith('…')).toBe(true);
	});

	it('Leerraum aus Word: Tabulator im Titel zusammengefasst, \v und \f als Zeilenumbruch', () => {
		expect(nachrichtTitel('Bitte\t\tdas  Angebot\vZweite')).toBe(
			'Der Inhaber schreibt dir: Bitte das Angebot'
		);
		expect(nachrichtText(' Eins\fZwei\vDrei ')).toBe('Eins\nZwei\nDrei');
	});
});
