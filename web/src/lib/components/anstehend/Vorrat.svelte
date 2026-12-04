<script lang="ts">
	/**
	 * „Vorrat“ unten in „Anstehend“: Arbeiten „als nächstes“, die niemand betreibt, ohne nahe
	 * Frist und ohne eigene Stufe des Inhabers (`/api/anstehend?vorrat=1`, die Regel steht im
	 * Server: `im_vorrat`). Sie sind nicht aktuell, darum fehlen sie in der Liste darüber und
	 * zählen weder am Reiter noch im Titel. Stuft der Inhaber eine davon selbst ein oder rückt
	 * ihre Frist näher, steht sie wieder oben. Die Filter der Seite gelten auch hier.
	 *
	 * Zugeklappt, bis der Inhaber ihn aufklappt; gemerkt je Gerät (`zugeklappt`, Schlüssel
	 * {@link KLAPP_VORRAT}). Lädt neu wie „Alle Fristen“; schlägt ein Laden fehl, bleibt die
	 * letzte Liste stehen, ohne Anmeldung verschwindet sie.
	 */
	import { tick } from 'svelte';
	import EintragZeile from './EintragZeile.svelte';
	import { anstehend } from '#lib/anstehend.svelte.ts';
	import { gefiltert, ladeAnstehend, ordnen, type AnstehendFilter } from '#lib/anstehend.ts';
	import { freierKanal } from '#lib/freikanal.svelte.ts';
	import { beiNeuemTagAmBlickort } from '#lib/himmel.svelte.ts';
	import { live } from '#lib/live.svelte.ts';
	import { KLAPP_VORRAT, umklappen, zugeklappt } from '#lib/zugeklappt.svelte.ts';
	import { mitZugang } from '#lib/zugang.ts';
	import type { AnstehendEintrag, Stufe } from '$vertrag';

	interface Props {
		/** Die Filter der Seite (Art, nur für mich, Gruppe). */
		filter: AnstehendFilter;
		/** Fokusziel, wenn nach dem Umstufen auch das Klappteil verschwindet (die Überschrift der Seite). */
		titel?: HTMLElement | null;
		/** Für Tests; sonst das globale fetch. */
		fetchFn?: typeof fetch;
	}
	let { filter, titel = null, fetchFn = (...a) => fetch(...a) }: Props = $props();

	let liste = $state<AnstehendEintrag[] | null>(null);
	let kopf = $state<HTMLElement | null>(null);
	let anfrage = 0;
	const offen = $derived(zugeklappt.has(KLAPP_VORRAT));
	const sichtbar = $derived(liste === null ? [] : gefiltert(liste, filter));

	async function laden(): Promise<void> {
		const nr = ++anfrage;
		const l = await ladeAnstehend(mitZugang(fetchFn), null, true);
		if (nr !== anfrage) return;
		if (l.stand === 'fehler') return;
		// Eine Antwort ohne Liste (fremde Form) zählt wie keine; sonst die Einträge, geordnet.
		const eintraege: unknown = l.liste?.eintraege;
		liste = Array.isArray(eintraege) ? ordnen(eintraege as AnstehendEintrag[]) : null;
	}

	/**
	 * Nach dem Umstufen verschwindet die Zeile samt ihrem Knopf (sie steht jetzt oben). Liegt
	 * der Fokus danach nirgends, geht er auf den Kopf des Vorrats, sonst auf die Überschrift.
	 */
	async function umstufen(e: AnstehendEintrag, stufe: Stufe | null): Promise<void> {
		await anstehend.umstufen(e, stufe);
		await laden();
		await tick();
		const aktiv = document.activeElement;
		if (aktiv === null || aktiv === document.body) (kopf ?? titel)?.focus();
	}
	const onumstufen = (e: AnstehendEintrag, stufe: Stufe | null): void => {
		void umstufen(e, stufe);
	};
	// Im Vorrat stehen nur Arbeiten: kein Haken, keine eigenen Worte.
	const onhaken = (): void => undefined;
	const oneigene = (): Promise<string | null> => Promise.resolve(null);

	$effect(() => {
		void laden();
		const aus = [
			live.onChange((c) => {
				if (c.area === 'anstehend' || c.area === 'aufgaben') void laden();
			}),
			live.onNachholen(() => {
				void laden();
			}),
			beiNeuemTagAmBlickort(() => {
				void laden();
			}),
			live.onBereich((b) => {
				if (b === 'blickort') void laden();
			}),
			freierKanal.onAbgemeldet(() => {
				void laden();
			})
		];
		return () => {
			for (const ab of aus) ab();
		};
	});
</script>

{#if sichtbar.length > 0}
	<details
		class="card vorrat"
		open={offen}
		ontoggle={(ev) => {
			if (ev.currentTarget.open !== offen) umklappen(KLAPP_VORRAT);
		}}
	>
		<summary bind:this={kopf}>
			<h2>Vorrat <span class="anzahl">{sichtbar.length}</span></h2>
		</summary>
		<p class="muted small">
			Arbeiten, die als Nächstes kommen, aber gerade niemand betreibt; ohne nahe Frist. Sie zählen
			nicht oben. Stufst du eine selbst ein, steht sie wieder in der Liste.
		</p>
		<ul class="plain liste">
			{#each sichtbar as e (`${e.art}-${e.projekt}-${e.id}`)}
				<EintragZeile
					eintrag={e}
					gesperrt={anstehend.beschaeftigt !== null}
					{onumstufen}
					{onhaken}
					{oneigene}
					abschnitt="vorrat"
				/>
			{/each}
		</ul>
	</details>
{/if}

<style>
	.vorrat {
		margin: 1rem 0;
	}
	summary {
		cursor: pointer;
	}
	summary h2 {
		display: inline;
		font-size: var(--text-md);
	}
	.anzahl {
		color: var(--muted);
		font-weight: 400;
	}
	.liste {
		display: grid;
		gap: 0.5rem;
		margin-top: 0.6rem;
	}
</style>
