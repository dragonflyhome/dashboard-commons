<script lang="ts">
	/**
	 * „Neues Projekt“ über den Kacheln der Startseite: Knopf, darunter ein
	 * kleines Formular (Titel, Kurzbeschreibung, Schwerpunkt, Kennung). Die
	 * Kennung folgt dem Titel, bis der Inhaber sie selbst ändert. Gesperrt,
	 * solange die Anfrage läuft; ein Fehler zeigt den Satz des Servers. Danach
	 * geht es auf die neue Projektseite. Bewusst ohne Weiterleitung, wenn die
	 * Hauptsitzung nicht Bescheid weiß oder die Seite noch nicht sichtbar ist:
	 * Dann bleibt der Satz dazu stehen, mit einem Link auf die Seite.
	 */
	import { tick } from 'svelte';
	import { goto, refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { ApiError } from '#lib/api/client.ts';
	import {
		SUMMARY_HOECHSTENS,
		TITEL_HOECHSTENS,
		kennungAus,
		projektAnlegen
	} from '#lib/projekt-anlegen.ts';
	import { mitZugang } from '#lib/zugang.ts';
	import type { ProjektAngelegt } from '$vertrag';

	interface Props {
		/** Alle Schwerpunkte aus data/schwerpunkte.toml, in ihrer Reihenfolge. */
		schwerpunkte: readonly string[];
		/** Für Tests; sonst das globale fetch. */
		fetchFn?: typeof fetch;
	}
	let { schwerpunkte, fetchFn = (...a) => fetch(...a) }: Props = $props();

	const kennung = $props.id();

	let offen = $state(false);
	let titel = $state('');
	let summary = $state('');
	let schwerpunkt = $state('');
	let slug = $state('');
	let slugEigen = $state(false);
	let laeuft = $state(false);
	let fehler = $state<string | null>(null);
	/** Nach Zeitablauf: die Seite, die vielleicht schon entstanden ist. */
	let vielleicht = $state<string | null>(null);
	let angelegt = $state<ProjektAngelegt | null>(null);
	let titelFeld = $state<HTMLInputElement | null>(null);

	async function oeffnen(): Promise<void> {
		offen = !offen;
		if (!offen) return;
		schwerpunkt ||= schwerpunkte[0] ?? '';
		await tick();
		titelFeld?.focus();
	}

	function titelEingabe(): void {
		if (!slugEigen) slug = kennungAus(titel);
	}

	async function absenden(ev: SubmitEvent): Promise<void> {
		ev.preventDefault();
		if (laeuft) return;
		laeuft = true;
		fehler = null;
		vielleicht = null;
		angelegt = null;
		const gesendet = slug.trim();
		try {
			const a = await projektAnlegen(
				{ slug: gesendet, titel: titel.trim(), summary, schwerpunkt },
				mitZugang(fetchFn)
			);
			if (a.hauptsitzung_benachrichtigt && a.sichtbar) {
				// Neu laden, damit Seitenleiste und Kacheln das Projekt schon kennen.
				await goto(resolve('/projects/[slug]', { slug: a.slug }), { invalidateAll: true });
			} else {
				angelegt = a;
				titel = summary = slug = '';
				slugEigen = false;
				await refreshAll();
			}
		} catch (e) {
			if (e instanceof ApiError && (e.status === 408 || e.status === 504)) {
				// Der Server legt nach Ablauf seiner Zeitgrenze im Hintergrund weiter an.
				fehler =
					'Das Anlegen läuft vielleicht noch. Bitte nicht noch einmal anlegen, sondern gleich die Projektseite öffnen oder die Startseite neu laden.';
				vielleicht = gesendet;
			} else {
				fehler = e instanceof ApiError ? e.message : 'Das Projekt ließ sich nicht anlegen.';
			}
		} finally {
			laeuft = false;
		}
	}
</script>

<button
	type="button"
	class="button"
	aria-expanded={offen}
	aria-controls="{kennung}-form"
	onclick={oeffnen}>Neues Projekt</button
>

{#if offen}
	<form
		id="{kennung}-form"
		class="card neues-projekt"
		aria-labelledby="{kennung}-titel"
		aria-busy={laeuft}
		onsubmit={absenden}
	>
		<h3 id="{kennung}-titel">Neues Projekt anlegen</h3>
		<label for="{kennung}-name">Titel</label>
		<input
			id="{kennung}-name"
			type="text"
			bind:this={titelFeld}
			bind:value={titel}
			maxlength={TITEL_HOECHSTENS}
			readonly={laeuft}
			oninput={titelEingabe}
		/>
		<label for="{kennung}-summary">Kurzbeschreibung</label>
		<input
			id="{kennung}-summary"
			type="text"
			bind:value={summary}
			maxlength={SUMMARY_HOECHSTENS}
			readonly={laeuft}
		/>
		{#if schwerpunkte.length === 0}
			<p class="muted small">
				Es gibt noch keinen Schwerpunkt; ein Chat muss erst einen in data/schwerpunkte.toml
				eintragen.
			</p>
		{:else}
			<label for="{kennung}-schwerpunkt">Schwerpunkt</label>
			<select id="{kennung}-schwerpunkt" bind:value={schwerpunkt} disabled={laeuft}>
				{#each schwerpunkte as s (s)}
					<option value={s}>{s}</option>
				{/each}
			</select>
		{/if}
		<label for="{kennung}-slug">Kennung (Adresse der Seite)</label>
		<input
			id="{kennung}-slug"
			type="text"
			bind:value={slug}
			maxlength="64"
			readonly={laeuft}
			spellcheck="false"
			autocomplete="off"
			aria-describedby="{kennung}-slug-hilfe"
			oninput={() => (slugEigen = slug !== '')}
		/>
		<p class="muted small" id="{kennung}-slug-hilfe">
			Kleinbuchstaben, Ziffern und Bindestriche; die Seite steht danach unter /projects/{slug ||
				'…'}.
		</p>
		{#if fehler !== null}
			<p class="block-error" role="alert">
				{fehler}
				{#if vielleicht}
					<a href={resolve('/projects/[slug]', { slug: vielleicht })}>Zur Projektseite</a>
				{/if}
			</p>
		{/if}
		{#if angelegt !== null}
			<p role="status">
				{angelegt.satz}
				<a href={resolve('/projects/[slug]', { slug: angelegt.slug })}>Zur neuen Projektseite</a>
			</p>
		{/if}
		<div class="knoepfe">
			<button
				type="submit"
				class="button primary"
				disabled={laeuft || schwerpunkte.length === 0 || slug.trim() === ''}>Anlegen</button
			>
			<button type="button" class="button" disabled={laeuft} onclick={() => (offen = false)}
				>Abbrechen</button
			>
			{#if laeuft}
				<p class="muted small" role="status">Wird angelegt …</p>
			{/if}
		</div>
	</form>
{/if}

<style>
	.neues-projekt {
		flex-basis: 100%;
		display: grid;
		gap: 0.35rem;
		max-width: 40rem;
		margin: 0.4rem 0 0;
	}
	h3 {
		font-size: var(--text-md);
		margin: 0 0 0.2rem;
	}
	label {
		font-weight: 600;
		margin-top: 0.3rem;
	}
	.knoepfe {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 0.8rem;
		margin-top: 0.4rem;
	}
	.knoepfe .button {
		min-height: 2.75rem;
	}
	p {
		margin: 0;
	}
</style>
