<script lang="ts">
	/**
	 * Kopfteile der Projekte (Ticket 21, Bereich kopf.ende der Hülle): je Projekt mit
	 * `kopf/Ende.svelte` ein Zeichen am Ende der Kopfleiste, vor den Teilen des Kerns.
	 * Die Bauliste führt sie in `projektKopfEnde`, schon nach dem Namen des
	 * Projektordners geordnet; gezeigt werden höchstens drei.
	 *
	 * - Jedes steht in einem festen Feld von 2.75rem mit `contain: layout paint`: Es kann die
	 *   Kopfleiste weder verschieben noch über Schloss und Live-Punkt zeichnen.
	 * - Nach der Breite: unter 64rem keines, bis unter 80rem eines, ab 80rem drei (die
	 *   Kopfleiste ist eng; die Seite des Projekts bleibt über die Liste erreichbar).
	 * - Die Bauliste gibt es nur mit Anmeldung. Ohne sie bleibt der Bereich leer, ohne
	 *   Meldung; nach der Anmeldung lädt er, beim Abmelden leert er sich.
	 */
	import type { Component } from 'svelte';
	import { bauliste } from '#lib/components/projekt/bauliste-laden.ts';
	import { freierKanal } from '#lib/freikanal.svelte.ts';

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
					.map(async ([slug, lade]) => ({ slug, teil: (await lade()).default }))
			);
			if (meine === nr) teile = geladen;
		} catch {
			// Ohne Anmeldung oder bei einem alten Bau: keine Kopfteile, die Kopfleiste bleibt wie sie ist.
			if (meine === nr) teile = [];
		}
	}

	$effect(() => {
		void laden();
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
		{#each teile as t (t.slug)}
			<div class="kopfteil" data-kopfteil={t.slug}><t.teil /></div>
		{/each}
	</div>
{/if}

<style>
	.kopfteile {
		display: flex;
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
