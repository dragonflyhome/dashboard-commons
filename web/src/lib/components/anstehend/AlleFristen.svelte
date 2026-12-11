<script lang="ts">
	/**
	 * „Alle Fristen“ unten in „Anstehend“ (Etappe B3, Modul Fristen): die
	 * Fristenliste über alle Projekte (`GET /api/fristen`, geschützt), mit dem
	 * Baustein `Fristenliste` aus `$katalog`. Warum hier und nicht auf einer
	 * eigenen Seite: Anstehend ist der eine Ort, an dem der Inhaber sieht, was
	 * kommt; eine eigene Seite bräuchte einen Weg in die Kopfleiste und zeigte
	 * dieselben Aufgaben ein zweites Mal ohne Antwortknöpfe. Archivierte
	 * Projekte fehlen; für sie steht oben die neutrale Zeile.
	 *
	 * Zugeklappt, damit die Liste der Einträge oben bleibt; lädt neu bei
	 * `change` für Anstehend oder Aufgaben, nach dem Nachholen, um Mitternacht am Blickort, bei einem neuen Blickort und
	 * nach dem Abmelden (auch Widerruf, Ablauf; ohne Anmeldung verschwindet der Abschnitt).
	 *
	 * `woche` („Diese Woche“ auf der Startseite): dieselbe Liste aus demselben
	 * Abruf, offen und gekürzt auf Überfälliges bis Tag 7 (`wocheAus`); was
	 * später kommt oder kein Datum hat, steht als Zahl mit dem Weg zu Anstehend.
	 */
	import { tick } from 'svelte';
	import { resolve } from '$app/paths';
	import type { FristenListe } from '$vertrag';
	import { Fristenliste } from '$katalog';
	import { SATZ_FRISTEN_FEHLER, ladeFristen, wocheAus } from '#lib/fristen.ts';
	import { ansteuern } from '#lib/ziel.ts';
	import { freierKanal } from '#lib/freikanal.svelte.ts';
	import { beiNeuemTagAmBlickort } from '#lib/himmel.svelte.ts';
	import { live } from '#lib/live.svelte.ts';
	import { mitZugang } from '#lib/zugang.ts';

	interface Props {
		/** Für Tests; sonst das globale fetch. */
		fetchFn?: typeof fetch;
		/** „Diese Woche“: offen, nur bis Tag 7. */
		woche?: boolean;
	}
	let { fetchFn = (...a) => fetch(...a), woche = false }: Props = $props();

	let liste = $state<FristenListe | null>(null);
	const kurz = $derived(liste === null ? null : wocheAus(liste));
	const rest = $derived.by(() => {
		if (kurz === null) return '';
		const teile: string[] = [];
		if (kurz.spaeter > 0)
			teile.push(
				kurz.spaeter === 1 ? 'eine spätere Frist' : `${String(kurz.spaeter)} spätere Fristen`
			);
		if (kurz.ohneDatum > 0)
			teile.push(
				kurz.ohneDatum === 1
					? 'eine ohne festes Datum'
					: `${String(kurz.ohneDatum)} ohne festes Datum`
			);
		return teile.join(' und ');
	});
	let anfrage = 0;
	/** Der letzte Abruf scheiterte (nicht: ohne Anmeldung). */
	let fehler = $state(false);
	/** Der Anker #alle-fristen wird einmal angesteuert, sobald die Liste da ist. */
	let angesteuert = false;

	async function laden(): Promise<void> {
		const nr = ++anfrage;
		const l = await ladeFristen(mitZugang(fetchFn));
		if (nr !== anfrage) return;
		fehler = l === 'fehler';
		// „Diese Woche“ behält bei einem Fehler den letzten guten Stand.
		if (l !== 'fehler') liste = l;
		else if (!woche) liste = null;
		if (!woche && liste !== null && !angesteuert && location.hash === '#alle-fristen') {
			angesteuert = true;
			// Beim Navigieren steht die Marke erst jetzt da, und kein Browser klappt details auf.
			await tick();
			ansteuern('alle-fristen');
		}
	}

	$effect(() => {
		void laden();
		const aus = [
			live.onChange((c) => {
				if (c.area === 'anstehend' || c.area === 'aufgaben') void laden();
			}),
			live.onNachholen(() => {
				void laden();
			}),
			// Mitternacht am Blickort; trifft die Zone nach dem ersten Laden mit einem anderen Tag ein,
			// lädt das ein zweites Mal. Gewollt: eine Stelle für alle Lader, die Projektteile brauchen
			// dann ein neues `seit`; hier kostet es eine Anfrage, einmal je Seite.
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

{#if woche && (kurz !== null || fehler)}
	<section class="card diese-woche" aria-labelledby="diese-woche-titel">
		<h2 id="diese-woche-titel">Diese Woche</h2>
		<p class="muted small">Was bis in sieben Tagen fällig ist, Überfälliges zuerst, dazu Feste.</p>
		{#if fehler}
			<p class="block-error" role="alert">{SATZ_FRISTEN_FEHLER}</p>
		{/if}
		{#if kurz !== null}
			<Fristenliste
				liste={kurz.liste}
				mitProjekt
				leerSatz="In den nächsten sieben Tagen ist nichts fällig, und kein Fest steht an."
			/>
		{/if}
		{#if rest !== ''}
			<p class="small rest">
				Dazu {rest}: <a href="{resolve('/anstehend')}#alle-fristen">alle Fristen in Anstehend</a>
			</p>
		{/if}
	</section>
{:else if !woche && liste !== null}
	<details class="card alle-fristen" id="alle-fristen">
		<summary>
			<h2>Alle Fristen <span class="anzahl">{liste.zeilen.length}</span></h2>
		</summary>
		<p class="muted small">
			Aus Aufgaben, Fragen, Arbeiten und den Fristen der Projekte, nach Datum; bewegliche Fristen
			ohne Datum am Ende. Dazu Feste der nächsten 30 Tage aus den Kalendern der Projekte.
		</p>
		<Fristenliste {liste} mitProjekt leerSatz="Gerade läuft keine Frist, und kein Fest steht an." />
	</details>
{/if}

<style>
	.alle-fristen {
		margin: 1rem 0;
	}
	.diese-woche {
		margin-bottom: 18px;
	}
	.rest {
		margin: 0.5rem 0 0;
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
</style>
