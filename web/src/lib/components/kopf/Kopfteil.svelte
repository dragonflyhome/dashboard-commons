<script lang="ts">
	/**
	 * Hülle um ein Kopfteil (ProjektKopfteile): setzt den Projekt-Kontext mit dem Slug
	 * aus der Bauliste, nie mit dem der offenen Seite, damit `ladeDaten`, `ladeKopf` und
	 * `Bild` die Daten des eigenen Projekts holen (wie NeueForm.svelte). Wirft das Teil
	 * beim Zeichnen oder in einem Effekt, bleibt nur sein Feld leer; die Kopfleiste läuft
	 * weiter (Muster aus Grenze.svelte, ohne Fehlerbild: dafür ist das Feld zu klein).
	 */
	import type { Component } from 'svelte';
	import { setzeProjekt } from '#lib/projekt/laden.svelte.ts';

	interface Props {
		slug: string;
		teil: Component;
	}
	let { slug, teil: Teil }: Props = $props();
	setzeProjekt(() => slug);

	function melden(e: unknown): void {
		console.error(`Fehler im Kopfteil von ${slug}:`, e);
	}
</script>

<svelte:boundary onerror={melden}>
	<Teil />

	{#snippet failed()}{/snippet}
</svelte:boundary>
