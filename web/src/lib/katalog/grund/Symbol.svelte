<script lang="ts">
	/**
	 * Ein Symbol aus Linien (Liste in `symbole.ts`) statt eines Unicode-Zeichens:
	 * Es sieht auf jedem System gleich aus und nimmt die Textfarbe an.
	 *
	 *   <Symbol name="glocke" />                       (nur Schmuck, aria-hidden)
	 *   <Symbol name="schloss" beschriftung="Gesperrt" /> (Bild mit Namen)
	 *
	 * Größe und Strich setzt die Umgebung über `--symbol-groesse` und
	 * `--symbol-strich`, damit eine Gestaltungsvorlage alle Symbole auf einmal ändert.
	 */
	import { SYMBOLE, type SymbolName } from './symbole.ts';

	interface Props {
		name: SymbolName;
		/** Name für Vorlese-Programme; ohne ihn ist das Symbol nur Schmuck. */
		beschriftung?: string;
	}
	let { name, beschriftung }: Props = $props();
</script>

<svg
	viewBox="0 0 24 24"
	fill="none"
	stroke="currentColor"
	focusable="false"
	role={beschriftung === undefined ? undefined : 'img'}
	aria-label={beschriftung}
	aria-hidden={beschriftung === undefined ? 'true' : undefined}
	data-symbol={name}
>
	{#each SYMBOLE[name] as d (d)}<path {d} />{/each}
</svg>

<style>
	svg {
		flex: none;
		width: var(--symbol-groesse, 1.25em);
		height: var(--symbol-groesse, 1.25em);
		vertical-align: middle;
		stroke-width: var(--symbol-strich, 2);
		stroke-linecap: round;
		stroke-linejoin: round;
	}
</style>
