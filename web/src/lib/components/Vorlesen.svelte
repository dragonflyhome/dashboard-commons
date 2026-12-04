<script lang="ts">
	/**
	 * Knopf „Vorlesen“ unten rechts (#lib/vorlesen.ts): nur, wenn er auf der
	 * Seite Einstellungen angeschaltet ist oder die Vorlage ihn mitbringt, und es eine deutsche Stimme auf
	 * diesem Gerät gibt. Liest die Markierung im Hauptbereich, sonst den
	 * Hauptbereich; ein zweiter Klick hält an. Beim Wechsel der Seite hört er
	 * auf zu sprechen.
	 */
	import { onMount } from 'svelte';
	import { afterNavigate } from '$app/navigation';
	import {
		VORLESEN_EREIGNIS,
		sprachausgabe,
		stimmeBeobachten,
		vorleseText,
		vorlesenGilt
	} from '#lib/vorlesen.ts';

	let an = $state(false);
	let stimme = $state<SpeechSynthesisVoice | null>(null);
	let spricht = $state(false);

	function anhalten(): void {
		sprachausgabe()?.cancel();
		spricht = false;
	}

	onMount(() => {
		an = vorlesenGilt();
		const wahl = (): void => {
			an = vorlesenGilt();
			if (!an) anhalten();
		};
		window.addEventListener(VORLESEN_EREIGNIS, wahl);
		const ab = stimmeBeobachten((s) => {
			stimme = s;
		});
		return () => {
			window.removeEventListener(VORLESEN_EREIGNIS, wahl);
			ab();
			anhalten();
		};
	});

	afterNavigate(() => {
		if (spricht) anhalten();
	});

	function umschalten(): void {
		const sa = sprachausgabe();
		if (sa === null || stimme === null) return;
		if (spricht) {
			anhalten();
			return;
		}
		const text = vorleseText();
		if (text === '') return;
		const satz = new SpeechSynthesisUtterance(text);
		satz.voice = stimme;
		satz.lang = stimme.lang;
		satz.onend = () => {
			spricht = false;
		};
		satz.onerror = () => {
			spricht = false;
		};
		sa.cancel();
		sa.speak(satz);
		spricht = true;
	}
</script>

{#if an && stimme !== null}
	<button type="button" class="vorlesen" aria-pressed={spricht} onclick={umschalten}>
		{spricht ? 'Vorlesen anhalten' : 'Vorlesen'}
	</button>
{/if}

<style>
	.vorlesen {
		position: fixed;
		inset-inline-end: 1rem;
		/* Bei der Leiste unten hebt app.css den Knopf über sie. */
		bottom: 1rem;
		z-index: 20;
		min-height: 2.75rem;
		padding: 0 1.1rem;
		border: 2px solid var(--fokus);
		border-radius: 999px;
		background: var(--flaeche);
		color: var(--vordergrund);
		box-shadow: var(--shadow);
		font: inherit;
		font-weight: 600;
		cursor: pointer;
	}
	.vorlesen[aria-pressed='true'] {
		background: var(--grundfarbe-soft);
	}
</style>
