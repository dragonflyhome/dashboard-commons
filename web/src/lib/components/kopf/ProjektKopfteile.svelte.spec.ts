/**
 * Kopfteile der Projekte: höchstens drei, in der Reihenfolge der Bauliste, je mit eigenem
 * Projekt-Kontext und Fehlergrenze; ohne Anmeldung wird die Bauliste gar nicht gefragt.
 */
import { render } from '@testing-library/svelte';
import { createRawSnippet } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { kontext } from '#lib/projekt/laden.svelte.ts';

type Lader = () => Promise<{ default: unknown }>;

const { liste, kanal } = vi.hoisted(() => ({
	liste: { wert: {} },
	kanal: {
		aktiv: 'geschuetzt',
		bereit: new Set<(k: 'frei' | 'geschuetzt') => void>(),
		abgemeldet: new Set<() => void>()
	}
}));

const bauliste = vi.hoisted(() =>
	vi.fn(() =>
		Promise.resolve({ projektSeiten: {}, projektUnterseiten: {}, projektKopfEnde: liste.wert })
	)
);
vi.mock('#lib/components/projekt/bauliste-laden.ts', () => ({ bauliste }));

vi.mock('#lib/freikanal.svelte.ts', () => ({
	freierKanal: {
		get aktiv() {
			return kanal.aktiv;
		},
		onBereit: (l: (k: 'frei' | 'geschuetzt') => void) => {
			kanal.bereit.add(l);
			return () => kanal.bereit.delete(l);
		},
		onAbgemeldet: (l: () => void) => {
			kanal.abgemeldet.add(l);
			return () => kanal.abgemeldet.delete(l);
		}
	}
}));

const { default: ProjektKopfteile } = await import('./ProjektKopfteile.svelte');

/** Zeichnet `text` an den Anker; im Test genügt die innere Form eines Bausteins. */
function zeichne(anker: Comment, text: string): void {
	const s = createRawSnippet(() => ({ render: () => `<span>${text}</span>` }));
	(s as unknown as (a: Comment) => void)(anker);
}

/** Ein Kopfteil, das nur seinen Namen zeigt. */
function teil(name: string) {
	return vi.fn<Lader>(() =>
		Promise.resolve({
			default: (anker: Comment) => {
				zeichne(anker, name);
			}
		})
	);
}

/** Die Slugs der gezeigten Kopfteile. */
function slugs(container: HTMLElement): (string | null)[] {
	return [...container.querySelectorAll('.kopfteil')].map((k) => k.getAttribute('data-kopfteil'));
}

afterEach(() => {
	liste.wert = {};
	kanal.aktiv = 'geschuetzt';
	bauliste.mockClear();
	vi.restoreAllMocks();
});

describe('ProjektKopfteile', () => {
	it('höchstens drei, in der Reihenfolge der Bauliste; das vierte wird nie geladen', async () => {
		const delta = teil('d');
		liste.wert = { alpha: teil('a'), beta: teil('b'), gamma: teil('c'), delta };
		const { container } = render(ProjektKopfteile);
		await vi.waitFor(() => {
			expect(slugs(container)).toEqual(['alpha', 'beta', 'gamma']);
		});
		expect(delta).not.toHaveBeenCalled();
	});

	it('ohne Anmeldung (Kanal frei): die Bauliste wird nicht gefragt, nichts gezeigt', async () => {
		kanal.aktiv = 'frei';
		liste.wert = { alpha: teil('a') };
		const { container } = render(ProjektKopfteile);
		await new Promise((r) => setTimeout(r, 0));
		expect(bauliste).not.toHaveBeenCalled();
		expect(container.querySelector('.kopfteile')).toBeNull();
	});

	it('nach onBereit(geschuetzt) lädt es, beim Abmelden leert es sich', async () => {
		kanal.aktiv = 'frei';
		liste.wert = { alpha: teil('a') };
		const { container } = render(ProjektKopfteile);
		for (const l of kanal.bereit) l('frei');
		await new Promise((r) => setTimeout(r, 0));
		expect(bauliste).not.toHaveBeenCalled();
		kanal.aktiv = 'geschuetzt';
		for (const l of kanal.bereit) l('geschuetzt');
		await vi.waitFor(() => {
			expect(slugs(container)).toEqual(['alpha']);
		});
		for (const l of kanal.abgemeldet) l();
		await vi.waitFor(() => {
			expect(container.querySelector('.kopfteile')).toBeNull();
		});
	});

	it('lehnt der Import des mittleren ab, erscheinen die beiden anderen', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => undefined);
		liste.wert = {
			alpha: teil('a'),
			beta: () => Promise.reject(new Error('Teil fehlt')),
			gamma: teil('c')
		};
		const { container } = render(ProjektKopfteile);
		await vi.waitFor(() => {
			expect(slugs(container)).toEqual(['alpha', 'gamma']);
		});
	});

	it('wirft ein Kopfteil beim Zeichnen, bleiben die anderen und der Bereich', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => undefined);
		liste.wert = {
			alpha: teil('a'),
			beta: () =>
				Promise.resolve({
					default: () => {
						throw new Error('kaputt');
					}
				}),
			gamma: teil('c')
		};
		const { container } = render(ProjektKopfteile);
		await vi.waitFor(() => {
			expect(container.querySelector('[data-kopfteil="alpha"]')?.textContent).toBe('a');
			expect(container.querySelector('[data-kopfteil="gamma"]')?.textContent).toBe('c');
		});
		expect(slugs(container)).toEqual(['alpha', 'beta', 'gamma']);
		expect(container.querySelector('[data-kopfteil="beta"]')?.textContent).toBe('');
	});

	it('jedes Kopfteil sieht im Kontext sein eigenes Projekt (außerhalb einer Projektseite)', async () => {
		const zeigtSlug = () =>
			Promise.resolve({
				default: (anker: Comment) => {
					zeichne(anker, kontext('Probe').slug);
				}
			});
		liste.wert = { alpha: zeigtSlug, beta: zeigtSlug };
		const { container } = render(ProjektKopfteile);
		await vi.waitFor(() => {
			expect(container.querySelector('[data-kopfteil="alpha"]')?.textContent).toBe('alpha');
			expect(container.querySelector('[data-kopfteil="beta"]')?.textContent).toBe('beta');
		});
	});
});
