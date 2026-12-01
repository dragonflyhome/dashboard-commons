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
	import { API, fehlerText, getJson, postJson } from '#lib/api/client.ts';
	import { fmtDateTime } from '#lib/format.ts';
	import { mitZugang } from '#lib/zugang.ts';
	import Tabelle from './Tabelle.svelte';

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

	$effect(() => {
		if (stand !== undefined) {
			antwort = stand;
			return;
		}
		// Nur der Stand im Arbeitsspeicher; kein Abruf beim Laden.
		getJson<PostfachAntwort>(`${API}/postfach`, mitZugang(f)).then(
			(a) => {
				antwort = a;
			},
			(e: unknown) => {
				fehler = fehlerText(e);
			}
		);
	});

	/** Die einzige Stelle, die abruft: der Knopf. */
	async function abrufen(): Promise<void> {
		laeuft = true;
		fehler = null;
		try {
			antwort = await postJson<PostfachAntwort>(`${API}/postfach/abruf`, f);
		} catch (e) {
			fehler = fehlerText(e);
		} finally {
			laeuft = false;
		}
	}

	const zeile = $derived(
		laeuft
			? 'Rufe das Postfach ab …'
			: (fehler ??
					antwort?.satz ??
					(antwort?.abgerufen ? `Abgerufen ${fmtDateTime(antwort.abgerufen)}.` : ''))
	);
</script>

<div class="postfach">
	<button type="button" class="button" disabled={laeuft} onclick={() => void abrufen()}>
		Postfach jetzt abrufen
	</button>
	<p class="small" role="status">{zeile}</p>
	{#each antwort?.konten ?? [] as konto, i (i)}
		<section>
			<h3>{konto.name}</h3>
			{#if konto.fehler}
				<p class="small block-error">{konto.fehler}</p>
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
