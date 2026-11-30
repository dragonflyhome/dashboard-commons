<script lang="ts">
	/**
	 * Großer Mond als Schmuck für Gestaltungsvorlagen: oben rechts hinter dem Inhalt,
	 * in der Phase von heute am Blickort (`himmel.kopf`), auf der Südhalbkugel
	 * gespiegelt wie `kalender/Mond.svelte`. Nur Schmuck (`aria-hidden`); ohne Kopf
	 * steht nichts da. Eingehängt wird er nur, wenn eine Vorlage ihn verlangt.
	 */
	import { himmel, mondPfad } from '#lib/himmel.svelte.ts';

	const kopf = $derived(himmel.kopf);
	const mond = $derived(kopf === null ? null : mondPfad(kopf.phase_grad, 9));
</script>

{#if kopf !== null && mond !== null}
	<svg class="mondbild" viewBox="-10 -10 20 20" aria-hidden="true" focusable="false">
		<circle class="dunkel" r="9" />
		<path
			class="hell"
			d={mond.d}
			transform={mond.spiegeln !== kopf.sued ? 'scale(-1 1)' : undefined}
		/>
	</svg>
{/if}

<style>
	/* Hinter dem Inhalt und nie im Weg: kein Klick, kein Fokus, kein Platz im Fluss. */
	.mondbild {
		position: fixed;
		top: 1.5rem;
		right: 1.5rem;
		z-index: -1;
		width: min(28vw, 14rem);
		height: min(28vw, 14rem);
		pointer-events: none;
		filter: drop-shadow(0 0 1.5rem color-mix(in srgb, var(--vordergrund) 25%, transparent));
	}
	.dunkel {
		fill: color-mix(in srgb, var(--vordergrund) 12%, transparent);
	}
	/* Gedämpft, damit Text davor lesbar bleibt. */
	.hell {
		fill: var(--vordergrund);
		opacity: 0.35;
	}
</style>
