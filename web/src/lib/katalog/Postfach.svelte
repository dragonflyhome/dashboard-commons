<script lang="ts">
	/**
	 * Postfach: der Posteingang je Konto, nur als Text.
	 *
	 * Beim Anlegen liest der Baustein nur den letzten Abruf aus dem
	 * Arbeitsspeicher des Dienstes (`GET /api/postfach`); das fragt nie den
	 * Mailserver. Abgerufen wird nur über den Knopf „Postfach jetzt abrufen“
	 * (POST auf den Abruf-Weg in `abrufen`), einmal je Klick: kein Abruf beim Laden,
	 * kein Zeitplan, kein Wiederholen (Abschnitt 13). Alles als Text, nie HTML.
	 */
	import type { PostfachAntwort } from '$vertrag';
	import { API, ApiError, fehlerText, getJson, postJson } from '#lib/api/client.ts';
	import { fmtDateTime } from '#lib/format.ts';
	import { freierKanal } from '#lib/freikanal.svelte.ts';
	import { mitZugang } from '#lib/zugang.ts';
	import Tabelle from './Tabelle.svelte';
	import Knopf from './grund/Knopf.svelte';

	interface Props {
		/** Nur für Beispiele: ein fester Stand, dann kein GET. */
		stand?: PostfachAntwort | undefined;
		/** Nur für Beispiele und Tests. */
		fetchFn?: typeof fetch | undefined;
	}
	let { stand, fetchFn }: Props = $props();

	const f: typeof fetch = (...a) => (fetchFn ?? fetch)(...a);

	let antwort = $state<PostfachAntwort | null>(null);
	let laeuft = $state(false);
	let fehler = $state<string | null>(null);
	/** Nur die jüngste Anfrage zählt: ein spätes GET überschreibt keinen frischen Abruf. */
	let anfrage = 0;

	/** Ohne Anmeldung (401) keine Post mehr zeigen, auch keine schon geladene. */
	function fehlgeschlagen(e: unknown): void {
		if (e instanceof ApiError && e.status === 401) antwort = null;
		fehler = fehlerText(e);
	}

	$effect(() => {
		if (stand !== undefined) {
			antwort = stand;
			return;
		}
		// Nur der Stand im Arbeitsspeicher; kein Abruf beim Laden.
		const nr = ++anfrage;
		getJson<PostfachAntwort>(`${API}/postfach`, mitZugang(f)).then(
			(a) => {
				if (nr === anfrage) antwort = a;
			},
			(e: unknown) => {
				if (nr === anfrage) fehlgeschlagen(e);
			}
		);
		// Abmelden, Widerruf, Ablauf: der Dienst verwirft die Post, der Tab auch.
		return freierKanal.onAbgemeldet(() => {
			anfrage += 1;
			antwort = null;
			fehler = null;
		});
	});

	/** Die einzige Stelle, die abruft: der Knopf. */
	async function abrufen(): Promise<void> {
		const nr = ++anfrage;
		laeuft = true;
		fehler = null;
		try {
			const a = await postJson<PostfachAntwort>(`${API}/postfach/abruf`, f);
			if (nr === anfrage) antwort = a;
		} catch (e) {
			if (nr === anfrage) fehlgeschlagen(e);
		} finally {
			laeuft = false;
		}
	}

	const zeile = $derived(
		fehler ??
			antwort?.satz ??
			(antwort?.abgerufen ? `Abgerufen ${fmtDateTime(antwort.abgerufen)}.` : '')
	);
</script>

<div class="postfach">
	<Knopf laeuft={laeuft ? 'Rufe das Postfach ab …' : null} onclick={() => void abrufen()}>
		Postfach jetzt abrufen
	</Knopf>
	<p class="small" class:block-error={fehler !== null} role={fehler !== null ? 'alert' : 'status'}>
		{zeile}
	</p>
	{#each antwort?.konten ?? [] as konto, i (i)}
		<section>
			<h3>{konto.name}</h3>
			{#if konto.fehler}
				<p class="small block-error" role="alert">{konto.fehler}</p>
			{:else}
				<Tabelle
					beschriftung="Posteingang {konto.name}"
					beschriftungZeigen={false}
					mindestbreite={32}
				>
					<thead>
						<tr><th>Von</th><th>Betreff</th><th>Datum</th><th>Vorschau</th></tr>
					</thead>
					<tbody>
						{#each konto.zeilen as z, j (j)}
							<tr class:ungelesen={z.ungelesen}>
								<td>{z.von}</td>
								<td>
									{#if z.ungelesen}<span class="neu small">neu</span>{/if}
									{z.betreff}
								</td>
								<td>{fmtDateTime(z.datum)}</td>
								<td class="muted">{z.vorschau}</td>
							</tr>
						{:else}
							<tr><td colspan="4" class="muted">Keine Mails im Posteingang.</td></tr>
						{/each}
					</tbody>
				</Tabelle>
			{/if}
		</section>
	{/each}
</div>

<style>
	.postfach {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 8px;
	}
	.postfach section {
		width: 100%;
	}
	.ungelesen td {
		font-weight: 600;
	}
	.neu {
		margin-right: 4px;
	}
</style>
