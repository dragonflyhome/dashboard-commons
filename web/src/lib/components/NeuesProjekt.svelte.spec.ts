/**
 * „Neues Projekt“: Kennung aus dem Titel, Anfrage mit genau vier Feldern,
 * Weiterleitung auf die neue Seite, Satz des Servers bei Fehler, Hinweis,
 * wenn die Hauptsitzung nichts weiß. Alle Beispiele sind erfunden.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';

const { goto, refreshAll } = vi.hoisted(() => ({
	goto: vi.fn<(url: string, o?: unknown) => Promise<void>>(() => Promise.resolve()),
	refreshAll: vi.fn<() => Promise<void>>(() => Promise.resolve())
}));
vi.mock('$app/navigation', () => ({ goto, refreshAll }));
vi.mock('$app/paths', () => ({
	resolve: (p: string, a?: Record<string, string>) => p.replace('[slug]', a?.slug ?? '')
}));

import NeuesProjekt from './NeuesProjekt.svelte';
import { kennungAus, projektAnlegen } from '#lib/projekt-anlegen.ts';

/** Wie aus `GET /api/projects`: alle Schwerpunkte, auch einer ohne Projekt. */
const schwerpunkte = ['Garten', 'Haus', 'Neu und leer'];

function netz(status: number, koerper: unknown) {
	let resolveAntwort: () => void = () => undefined;
	const halt = new Promise<void>((r) => (resolveAntwort = r));
	const anfragen: { url: string; init: RequestInit | undefined }[] = [];
	const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
		anfragen.push({ url, init });
		await halt;
		return new Response(JSON.stringify(koerper), {
			status,
			headers: { 'content-type': 'application/json' }
		});
	}) as unknown as typeof fetch;
	return {
		fetchFn,
		anfragen,
		weiter: () => {
			resolveAntwort();
		}
	};
}

async function ausfuellen(): Promise<void> {
	await fireEvent.click(screen.getByRole('button', { name: 'Neues Projekt' }));
	await fireEvent.input(screen.getByLabelText('Titel'), { target: { value: 'Größere Äpfel' } });
	await fireEvent.input(screen.getByLabelText('Kurzbeschreibung'), {
		target: { value: ' Mehr Ernte. ' }
	});
}

describe('Neues Projekt', () => {
	it('Kennung aus dem Titel: klein, Umlaute, Bindestriche, höchstens 64 Zeichen', () => {
		expect(kennungAus('Größere Äpfel & Birnen!')).toBe('groessere-aepfel-birnen');
		expect(kennungAus('  -Café 2027- ')).toBe('cafe-2027');
		expect(kennungAus('x'.repeat(63) + ' y')).toBe('x'.repeat(63));
		expect(kennungAus('…')).toBe('');
	});

	it('Schwerpunkte vom Server, auch einer ohne Projekt', async () => {
		render(NeuesProjekt, { schwerpunkte, fetchFn: netz(201, {}).fetchFn });
		await fireEvent.click(screen.getByRole('button', { name: 'Neues Projekt' }));
		const optionen = [...screen.getByLabelText<HTMLSelectElement>('Schwerpunkt').options];
		expect(optionen.map((o) => o.value)).toEqual(schwerpunkte);
	});

	it('Zeilenumbrüche in der Kurzbeschreibung werden zu Leerzeichen', async () => {
		const { fetchFn, anfragen, weiter } = netz(201, {});
		weiter();
		await projektAnlegen(
			{ slug: 'x', titel: 'X', summary: 'Erste Zeile\r\n  zweite\nZeile ', schwerpunkt: 'Haus' },
			fetchFn
		);
		const koerper = JSON.parse(anfragen[0]?.init?.body as string) as { summary: string };
		expect(koerper.summary).toBe('Erste Zeile zweite Zeile');
	});

	it('Erfolg: Knopf gesperrt während der Anfrage, genau vier Felder, dann Weiterleitung', async () => {
		goto.mockClear();
		const { fetchFn, anfragen, weiter } = netz(201, {
			slug: 'groessere-aepfel',
			hauptsitzung_benachrichtigt: true,
			sichtbar: true,
			satz: 'Projekt „Größere Äpfel“ angelegt.'
		});
		render(NeuesProjekt, { schwerpunkte, fetchFn });
		await ausfuellen();
		const kennung = screen.getByLabelText<HTMLInputElement>(/Kennung/);
		expect(kennung.value).toBe('groessere-aepfel');
		await fireEvent.change(screen.getByLabelText('Schwerpunkt'), { target: { value: 'Haus' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }));
		expect(screen.getByRole('button', { name: 'Anlegen' })).toBeDisabled();
		weiter();
		await waitFor(() => {
			expect(goto).toHaveBeenCalledWith('/projects/groessere-aepfel', { invalidateAll: true });
		});
		expect(anfragen[0]?.url).toBe('/api/projects');
		expect(JSON.parse(anfragen[0]?.init?.body as string)).toEqual({
			slug: 'groessere-aepfel',
			titel: 'Größere Äpfel',
			summary: 'Mehr Ernte.',
			schwerpunkt: 'Haus'
		});
	});

	it('eigene Kennung bleibt, wenn der Titel sich danach ändert', async () => {
		render(NeuesProjekt, { schwerpunkte, fetchFn: netz(201, {}).fetchFn });
		await ausfuellen();
		const kennung = screen.getByLabelText<HTMLInputElement>(/Kennung/);
		await fireEvent.input(kennung, { target: { value: 'obst' } });
		await fireEvent.input(screen.getByLabelText('Titel'), { target: { value: 'Anders' } });
		expect(kennung.value).toBe('obst');
	});

	it('Fehler: der Satz des Servers, keine Weiterleitung, Knopf wieder frei', async () => {
		goto.mockClear();
		const satz = 'Ein Projekt „groessere-aepfel“ gibt es schon; bitte eine andere Kennung wählen.';
		const { fetchFn, weiter } = netz(422, { fehler: satz, art: 'unlesbar' });
		render(NeuesProjekt, { schwerpunkte, fetchFn });
		await ausfuellen();
		await fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }));
		weiter();
		expect(await screen.findByRole('alert')).toHaveTextContent(satz);
		expect(goto).not.toHaveBeenCalled();
		expect(screen.getByRole('button', { name: 'Anlegen' })).toBeEnabled();
	});

	it('Hauptsitzung nicht benachrichtigt: Satz und Link statt Weiterleitung, Felder leer, Kacheln neu', async () => {
		goto.mockClear();
		refreshAll.mockClear();
		const satz = 'Projekt „Größere Äpfel“ angelegt. Die Hauptsitzung wurde nicht benachrichtigt.';
		const { fetchFn, weiter } = netz(201, {
			slug: 'groessere-aepfel',
			hauptsitzung_benachrichtigt: false,
			sichtbar: true,
			satz
		});
		render(NeuesProjekt, { schwerpunkte, fetchFn });
		await ausfuellen();
		await fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }));
		weiter();
		expect(await screen.findByText(satz)).toBeInTheDocument();
		expect(screen.getByRole('link', { name: 'Zur neuen Projektseite' })).toHaveAttribute(
			'href',
			'/projects/groessere-aepfel'
		);
		expect(goto).not.toHaveBeenCalled();
		expect(refreshAll).toHaveBeenCalled();
		expect(screen.getByLabelText<HTMLInputElement>('Titel').value).toBe('');
		expect(screen.getByRole('button', { name: 'Anlegen' })).toBeDisabled();
	});

	it('Seite noch nicht sichtbar: keine Weiterleitung, der Satz bleibt stehen', async () => {
		goto.mockClear();
		const satz =
			'Projekt „Größere Äpfel“ angelegt. Die Seite erscheint gleich; sonst bitte neu laden.';
		const { fetchFn, weiter } = netz(201, {
			slug: 'groessere-aepfel',
			hauptsitzung_benachrichtigt: true,
			sichtbar: false,
			satz
		});
		render(NeuesProjekt, { schwerpunkte, fetchFn });
		await ausfuellen();
		await fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }));
		weiter();
		expect(await screen.findByText(satz)).toBeInTheDocument();
		expect(goto).not.toHaveBeenCalled();
	});

	it('Zeitgrenze (408): eigener Satz, kein neuer Versuch, Link auf die Seite', async () => {
		goto.mockClear();
		const { fetchFn, weiter } = netz(408, {
			fehler: 'Das hat zu lange gedauert. Bitte noch einmal versuchen.',
			art: 'zeitlimit'
		});
		render(NeuesProjekt, { schwerpunkte, fetchFn });
		await ausfuellen();
		await fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }));
		weiter();
		const meldung = await screen.findByRole('alert');
		expect(meldung).toHaveTextContent('Das Anlegen läuft vielleicht noch');
		expect(meldung).not.toHaveTextContent('noch einmal versuchen');
		expect(screen.getByRole('link', { name: 'Zur Projektseite' })).toHaveAttribute(
			'href',
			'/projects/groessere-aepfel'
		);
		expect(goto).not.toHaveBeenCalled();
	});
});
