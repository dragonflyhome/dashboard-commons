<script lang="ts">
	/**
	 * Kopfteile der Projekte (Ticket 21, Bereich kopf.ende der Hülle): je Projekt mit
	 * `kopf/Ende.svelte` ein Zeichen am Ende der Kopfleiste, vor den Teilen des Kerns.
	 * Die Bauliste führt sie in `projektKopfEnde`, schon vom Scanner nach dem Namen des
	 * Projektordners geordnet (hier wird nicht sortiert, siehe anstehend.grenze.spec.ts;
	 * Slugs, die wie Zahlen aussehen, stellt JavaScript in Objekten nach vorn); gezeigt
	 * werden höchstens drei, weitere werden nie geladen.
	 *
	 * - Jedes steht in einem festen Feld von 2.75rem mit `contain: layout paint`: Es kann die
	 *   Kopfleiste weder verschieben noch über Schloss und Live-Punkt zeichnen. Den Fokusring
	 *   zeichnet das Feld selbst, weil es den des Kindes abschneidet.
	 * - Jedes hat seinen Projekt-Kontext und eine Fehlergrenze (Kopfteil.svelte); ein Teil,
	 *   das nicht lädt oder beim Zeichnen wirft, fehlt allein.
	 * - Nach der Breite: unter 64rem keines, bis unter 80rem eines, ab 80rem drei (die
	 *   Kopfleiste ist eng; die Seite des Projekts bleibt über die Liste erreichbar).
	 * - Die Bauliste gibt es nur mit Anmeldung: Gefragt wird erst, wenn der geschützte Kanal
	 *   gilt, sonst nach `onBereit('geschuetzt')`; beim Abmelden leert sich der Bereich.
	 */
	import { untrack, type Component } from 'svelte';
	import { bauliste } from '#lib/components/projekt/bauliste-laden.ts';
	import { freierKanal } from '#lib/freikanal.svelte.ts';
	import Kopfteil from './Kopfteil.svelte';

	/** Mehr zeichnet die Kopfleiste nie, auch auf breiten Schirmen. */
	const HOECHSTENS = 3;

	let teile = $state.raw<{ slug: string; teil: Component }[]>([]);
	let nr = 0;

	async function laden(): Promise<void> {
		const meine = ++nr;
		try {
			const liste = await bauliste();
			const geladen = await Promise.all(
				Object.entries(liste.projektKopfEnde)
					.slice(0, HOECHSTENS)
					.map(([slug, lade]) =>
						lade().then(
							(m) => ({ slug, teil: m.default }),
							(e: unknown) => {
								console.error(`Kopfteil von ${slug} lädt nicht:`, e);
								return null;
							}
						)
					)
			);
			if (meine === nr) teile = geladen.filter((t) => t !== null);
		} catch {
			// Abgelaufene Anmeldung oder ein alter Bau: keine Kopfteile, die Kopfleiste bleibt wie sie ist.
			if (meine === nr) teile = [];
		}
	}

	$effect(() => {
		// Nur beim Einhängen gelesen; Wechsel melden onBereit und onAbgemeldet.
		if (untrack(() => freierKanal.aktiv) === 'geschuetzt') void laden();
		const ab = [
			freierKanal.onBereit((k) => {
				if (k === 'geschuetzt') void laden();
			}),
			freierKanal.onAbgemeldet(() => {
				nr++;
				teile = [];
			})
		];
		return () => {
			for (const a of ab) a();
		};
	});
</script>

{#if teile.length > 0}
	<div class="kopfteile">
		<!-- shortcut: nach Breite versteckte Kopfteile laufen trotzdem (Effekte, Laden), bei schweren Teilen per matchMedia nur Sichtbares einhängen. -->
		{#each teile as t (t.slug)}
			<div class="kopfteil" data-kopfteil={t.slug}><Kopfteil slug={t.slug} teil={t.teil} /></div>
		{/each}
	</div>
{/if}

<style>
	/* Unter 64rem ist kein Teil sichtbar: auch der Behälter nicht, sonst bliebe sein Abstand. */
	.kopfteile {
		display: none;
		align-items: center;
		gap: 0.25rem;
	}
	.kopfteil {
		display: none;
		place-items: center;
		width: 2.75rem;
		height: 2.75rem;
		overflow: hidden;
		contain: layout paint;
	}
	@media (min-width: 64rem) {
		.kopfteile {
			display: flex;
		}
		.kopfteil:nth-child(-n + 1) {
			display: grid;
		}
	}
	@media (min-width: 80rem) {
		.kopfteil:nth-child(-n + 3) {
			display: grid;
		}
	}
</style>
