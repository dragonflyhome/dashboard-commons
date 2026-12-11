<script lang="ts">
	/**
	 * „Dem Chat schreiben“ auf jeder Projektseite: ein Feld, in das der Inhaber
	 * von sich aus einen Gedanken oder Wunsch schreibt (nicht nur Antworten auf
	 * Fragen und Aufgaben). Senden legt einen Vorgang an (`nachrichtSenden`);
	 * danach sagt ein Satz, dass es bereitliegt. Der Entwurf steht je Tab in
	 * sessionStorage wie bei „Etwas anderes …“ und geht beim Neuladen nicht
	 * verloren; geleert wird er erst, wenn das Senden gelang.
	 */
	import { untrack } from 'svelte';
	import { ApiError } from '#lib/api/client.ts';
	import { entwurfLesen, entwurfSchreiben } from '#lib/etwas-anderes.ts';
	import {
		NACHRICHT_HOECHSTENS,
		NACHRICHT_ZAEHLER_AB,
		SATZ_BEREIT,
		SATZ_NACHRICHT_LEER,
		nachrichtSenden
	} from '#lib/nachricht.ts';
	import { mitZugang } from '#lib/zugang.ts';

	interface Props {
		slug: string;
		/** Für Tests; sonst das globale fetch. */
		fetchFn?: typeof fetch;
	}
	let { slug, fetchFn = (...a) => fetch(...a) }: Props = $props();

	const kennung = $props.id();
	const schluessel = $derived(`nachricht:${slug}`);
	let text = $state(untrack(() => entwurfLesen(`nachricht:${slug}`)));
	let fehler = $state<string | null>(null);
	let gesendet = $state(false);
	let laeuft = $state(false);
	let feld = $state<HTMLTextAreaElement | null>(null);

	function eingabe(): void {
		entwurfSchreiben(schluessel, text);
		gesendet = false;
		if (fehler === SATZ_NACHRICHT_LEER && text.trim() !== '') fehler = null;
	}

	async function absenden(ev: SubmitEvent): Promise<void> {
		ev.preventDefault();
		if (laeuft) return;
		const eigene = text.trim();
		if (eigene === '') {
			fehler = SATZ_NACHRICHT_LEER;
			feld?.focus();
			return;
		}
		laeuft = true;
		fehler = null;
		try {
			await nachrichtSenden(slug, eigene, mitZugang(fetchFn));
			// Nur leeren, was noch genau so dasteht.
			if (text.trim() === eigene) {
				text = '';
				entwurfSchreiben(schluessel, '');
			}
			gesendet = true;
			// Der Knopf war während des Sendens gesperrt; der Fokus soll nicht auf die Seite fallen.
			feld?.focus();
		} catch (e) {
			fehler = e instanceof ApiError ? e.message : 'Die Nachricht ließ sich nicht senden.';
			feld?.focus();
		} finally {
			laeuft = false;
		}
	}
</script>

<form
	class="card dem-chat"
	aria-labelledby="{kennung}-titel"
	aria-busy={laeuft}
	onsubmit={absenden}
>
	<h2 id="{kennung}-titel">Dem Chat schreiben</h2>
	<label for="{kennung}-text" class="muted small"
		>Ein Gedanke, ein Wunsch, eine Nachricht an den Chat dieses Projekts</label
	>
	<textarea
		id="{kennung}-text"
		bind:this={feld}
		bind:value={text}
		rows="3"
		maxlength={NACHRICHT_HOECHSTENS}
		readonly={laeuft}
		aria-invalid={fehler !== null}
		aria-describedby={fehler === null ? undefined : `${kennung}-fehler`}
		oninput={eingabe}></textarea>
	{#if text.length >= NACHRICHT_ZAEHLER_AB}
		<p class="muted small" id="{kennung}-rest" aria-live="polite">
			Noch {NACHRICHT_HOECHSTENS - text.length} von {NACHRICHT_HOECHSTENS} Zeichen.
		</p>
	{/if}
	{#if fehler !== null}
		<p id="{kennung}-fehler" class="block-error" role="alert">{fehler}</p>
	{/if}
	<div class="knoepfe">
		<button type="submit" class="button primary" disabled={laeuft}>Senden</button>
		{#if laeuft || gesendet}
			<p class="muted small" role="status">{laeuft ? 'Wird gesendet …' : SATZ_BEREIT}</p>
		{/if}
	</div>
</form>

<style>
	.dem-chat {
		display: grid;
		gap: 0.4rem;
		margin-bottom: 18px;
	}
	h2 {
		font-size: var(--text-md);
		margin: 0;
	}
	textarea {
		width: 100%;
		box-sizing: border-box;
		min-height: 4.5rem;
		font: inherit;
		color: var(--text);
		background: var(--card);
		border: 1px solid var(--line);
		border-radius: 0.5rem;
		padding: 0.4rem 0.55rem;
		resize: vertical;
		overflow-wrap: anywhere;
	}
	textarea:focus-visible {
		outline: 0.125rem solid var(--accent);
		outline-offset: 0.0625rem;
	}
	textarea[aria-invalid='true'] {
		border-color: var(--bad);
	}
	.knoepfe {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 0.8rem;
	}
	.knoepfe .button {
		min-height: 2.75rem;
	}
	p {
		margin: 0;
	}
</style>
