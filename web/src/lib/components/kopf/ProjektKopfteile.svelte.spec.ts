/** Kopfteile der Projekte: höchstens drei, in der Reihenfolge der Bauliste, ohne Anmeldung keine. */
import { render } from '@testing-library/svelte';
import { createRawSnippet } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';

const liste = vi.hoisted(() => ({ wert: null as null | Record<string, () => Promise<unknown>> }));

vi.mock('#lib/components/projekt/bauliste-laden.ts', () => ({
	bauliste: () =>
		liste.wert === null
			? Promise.reject(new Error('ohne Anmeldung'))
			: Promise.resolve({ projektSeiten: {}, projektUnterseiten: {}, projektKopfEnde: liste.wert })
}));

const { default: ProjektKopfteile } = await import('./ProjektKopfteile.svelte');

/** Ein Kopfteil, das nur seinen Namen zeigt. */
function teil(name: string): () => Promise<{ default: unknown }> {
	const zeichen = createRawSnippet(() => ({ render: () => `<span>${name}</span>` }));
	return () =>
		import('./ProjektKopfteile.svelte').then(() => ({
			default: ($$anchor: Comment) => {
				// Im Test genügt die innere Form eines Bausteins: eine Funktion, die an den Anker zeichnet.
				(zeichen as unknown as (anker: Comment) => void)($$anchor);
			}
		}));
}

afterEach(() => {
	liste.wert = null;
});

describe('ProjektKopfteile', () => {
	it('höchstens drei, in der Reihenfolge der Bauliste', async () => {
		liste.wert = { alpha: teil('a'), beta: teil('b'), gamma: teil('c'), delta: teil('d') };
		const { container } = render(ProjektKopfteile);
		await vi.waitFor(() => {
			expect(
				[...container.querySelectorAll('.kopfteil')].map((k) => k.getAttribute('data-kopfteil'))
			).toEqual(['alpha', 'beta', 'gamma']);
		});
	});

	it('ohne Anmeldung (Bauliste nicht ladbar): nichts, kein Fehler', async () => {
		const { container } = render(ProjektKopfteile);
		await new Promise((r) => setTimeout(r, 0));
		expect(container.querySelector('.kopfteile')).toBeNull();
	});
});
