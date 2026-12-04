<script lang="ts">
	/**
	 * Seite /einstellungen (Etappe S2): die Farbwahl als Karten mit Vorschau,
	 * statt des Schalters unten auf jeder Seite, und was über dieses Dashboard
	 * zu wissen ist. Die Wahl gilt sofort und nur in diesem Browser
	 * (#lib/thema.ts); nach jeder Wahl nennt eine leise Zeile, was jetzt gilt,
	 * und „Rückgängig“ stellt die vorige Wahl wieder her.
	 *
	 * Die Karten zeichnet der Baustein `Wahl` in seiner Karten-Form: Tastatur
	 * und Rollen kommen von dort. Jede Karte zeigt ihr Thema selbst, über
	 * `data-thema-vorschau`. „Wie mein PC“ hat kein eigenes Thema: Die Karte
	 * zeigt das, was der Rechner gerade vorgibt, nennt es und folgt einem
	 * Wechsel.
	 *
	 * Gestaltungsvorlagen: zuerst die Vorlage (#lib/vorlage.ts, Form, Muster,
	 * Aufbau), dann das Farbset (#lib/farbset.ts, nur Farbe), dann hell oder
	 * dunkel. Eine Vorlage bringt ihr Farbset als Vorschlag mit; danach lässt es
	 * sich getrennt ändern. Jede Karte zeigt sich selbst über die
	 * Vorschau-Attribute (data-vorlage-vorschau, data-farbset-vorschau,
	 * data-thema-vorschau). Darunter „Bewegung“: Wie mein PC oder Aus
	 * (#lib/bewegung.ts), gilt wie die Farben sofort und nur in diesem Browser. „Vorlesen“ (#lib/vorlesen.ts)
	 * schaltet den Knopf unten rechts an; ohne deutsche Stimme auf diesem Gerät
	 * sagt die Seite das, statt ihn zu versprechen.
	 */
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { Abschnitt, Absatz, Wahl, type KartenIds, type Option } from '$katalog';
	import { THEMEN, istThema, themaLesen, themaSetzen, type Seite, type Thema } from '#lib/thema.ts';
	import {
		BEWEGUNGEN,
		bewegungLesen,
		bewegungSetzen,
		istBewegung,
		type Bewegung
	} from '#lib/bewegung.ts';
	import {
		VORLESEN,
		istVorlesen,
		stimmeBeobachten,
		vorlesenLesen,
		vorlesenSetzen,
		type Vorlesen
	} from '#lib/vorlesen.ts';
	import { FARBSETS, farbsetLesen, farbsetSetzen, istFarbset, type Farbset } from '#lib/farbset.ts';
	import {
		VORLAGEN,
		istVorlage,
		vorlageDaten,
		vorlageLesen,
		vorlageSetzen,
		type Vorlage
	} from '#lib/vorlage.ts';
	import { sonneJetzt } from '#lib/sonne.svelte.ts';
	import { seitenTitel } from '#lib/titel.svelte.ts';

	/** Erklärung auf der Karte „Wie mein PC“. */
	const WIE_MEIN_PC = 'Folgt deinem PC: hell oder dunkel, wie er gerade eingestellt ist.';
	/** Erklärung auf der Karte „Nach der Sonne“. */
	const NACH_DER_SONNE =
		'Hell von Sonnenaufgang bis Sonnenuntergang an deinem Blickort, sonst dunkel. Ohne Anmeldung wie dein PC.';

	let thema = $state<Thema>('system');
	/** Was zuletzt angewendet wurde, je Achse; daraus wird beim Wechsel die vorige Wahl (bind:wert ist dann schon neu). */
	let stand = {
		thema: 'system' as Thema,
		vorlage: 'standard' as Vorlage,
		farbset: 'standard' as Farbset,
		bewegung: 'system' as Bewegung,
		vorlesen: 'aus' as Vorlesen
	};
	/** „Rückgängig“ für die zuletzt geänderte Achse; null vor der ersten Wahl. */
	let rueckgaengig = $state<(() => void) | null>(null);
	let meldung = $state('');
	/** Vorlesen steht weiter unten; der Knopf hier oben nennt darum seine Achse. */
	const rueckName = $derived(
		meldung.startsWith('Vorlesen:') ? 'Vorlesen rückgängig' : 'Rückgängig'
	);
	let systemDunkel = $state(false);
	let bewegung = $state<Bewegung>('system');
	let vorlage = $state<Vorlage>('standard');
	let farbset = $state<Farbset>('standard');
	let vorlesen = $state<Vorlesen>('aus');
	/** null: noch nicht gefragt; sonst, ob eine deutsche Stimme auf dem Gerät da ist. */
	let stimmeDa = $state<boolean | null>(null);

	/** Das Thema, das der Rechner ohne eigene Wahl gerade vorgibt. */
	const geltend = $derived<Seite>(systemDunkel ? 'dunkel' : 'hell');
	/** Was „Nach der Sonne“ gerade zeigt (folgt dem Himmel); ohne Himmel wie der PC. */
	const nachSonne = $derived<Seite>(sonneJetzt.seite ?? geltend);

	function name(t: Thema): string {
		return THEMEN.find((x) => x.wert === t)?.text ?? t;
	}

	/** Hell oder dunkel, wie es gerade gilt: gewählt oder vom PC. Für die Vorschau der Vorlagen und Farbsets. */
	const jetzt = $derived<Seite>(
		thema === 'hell' || thema === 'dunkel' ? thema : thema === 'sonne' ? nachSonne : geltend
	);

	function farbsetName(f: string): string {
		return FARBSETS.find((x) => x.wert === f)?.text ?? f;
	}

	onMount(() => {
		thema = themaLesen();
		bewegung = bewegungLesen();
		vorlage = vorlageLesen();
		farbset = farbsetLesen();
		vorlesen = vorlesenLesen();
		stand = { thema, vorlage, farbset, bewegung, vorlesen };
		const stimmeAb = stimmeBeobachten((s) => {
			stimmeDa = s !== null;
		});
		const abfrage = window.matchMedia('(prefers-color-scheme: dark)');
		systemDunkel = abfrage.matches;
		const hoeren = (e: MediaQueryListEvent): void => {
			systemDunkel = e.matches;
		};
		abfrage.addEventListener('change', hoeren);
		return () => {
			abfrage.removeEventListener('change', hoeren);
			stimmeAb();
		};
	});

	function anwenden(neu: Thema): void {
		if (neu === stand.thema) return;
		const alt = stand.thema;
		rueckgaengig = () => {
			anwenden(alt);
		};
		stand.thema = neu;
		thema = neu;
		themaSetzen(neu);
		meldung = `Hell oder dunkel: ${name(neu)}.`;
	}

	/** Die Vorlage bringt ihr Farbset mit; „Rückgängig“ gibt beide zurück, wie sie vorher waren. */
	function vorlageWaehlen(neu: Vorlage, set: Farbset = vorlageDaten(neu).farbset): void {
		const { vorlage: altV, farbset: altF } = stand;
		rueckgaengig = () => {
			vorlageWaehlen(altV, altF);
		};
		stand.vorlage = neu;
		stand.farbset = set;
		vorlage = neu;
		vorlageSetzen(neu);
		farbset = set;
		farbsetSetzen(set);
		meldung = `Vorlage: ${vorlageDaten(neu).text}, mit dem Farbset ${farbsetName(set)}.`;
	}

	function farbsetWaehlen(neu: Farbset): void {
		const alt = stand.farbset;
		rueckgaengig = () => {
			farbsetWaehlen(alt);
		};
		stand.farbset = neu;
		farbset = neu;
		farbsetSetzen(neu);
		meldung = `Farbset: ${farbsetName(neu)}.`;
	}

	function bewegungWaehlen(neu: Bewegung): void {
		const alt = stand.bewegung;
		rueckgaengig = () => {
			bewegungWaehlen(alt);
		};
		stand.bewegung = neu;
		bewegung = neu;
		bewegungSetzen(neu);
		meldung = neu === 'aus' ? 'Bewegung: aus.' : 'Bewegung: wie dein PC.';
	}

	function vorlesenWaehlen(neu: Vorlesen): void {
		const alt = stand.vorlesen;
		rueckgaengig = () => {
			vorlesenWaehlen(alt);
		};
		stand.vorlesen = neu;
		vorlesen = neu;
		vorlesenSetzen(neu);
		meldung = neu === 'an' ? 'Vorlesen: an.' : 'Vorlesen: aus.';
	}

	function zurueck(): void {
		rueckgaengig?.();
	}
</script>

<svelte:head>
	<title>{seitenTitel('Einstellungen')}</title>
</svelte:head>

<p class="crumbs muted small"><a href={resolve('/')}>Übersicht</a> › Einstellungen</p>
<h1>Einstellungen</h1>

<Abschnitt titel="Aussehen">
	<Absatz
		>Wähle, wie dein Dashboard aussieht. Die Wahl gilt sofort und nur in diesem Browser.</Absatz
	>
	<Wahl
		bind:wert={vorlage}
		beschriftung="Vorlage"
		optionen={VORLAGEN}
		onwechsel={(w) => {
			if (istVorlage(w)) vorlageWaehlen(w);
		}}
	>
		{#snippet karte(o: Option, ids: KartenIds)}
			{@const v = vorlageDaten(istVorlage(o.wert) ? o.wert : 'standard')}
			<span
				class="vorschau"
				data-thema-vorschau={jetzt}
				data-farbset-vorschau={v.farbset}
				data-vorlage-vorschau={v.wert}
			>
				<span id={ids.name} class="v-name">{o.text}</span>
				<span class="v-muster" aria-hidden="true">
					<span class="v-knoepfe">
						<span class="button">Knopf</span>
						<span class="button primary">Los</span>
					</span>
					<span class="v-regler"><span class="v-griff"></span></span>
				</span>
			</span>
			<span id={ids.beschreibung} class="v-text">
				<span>{v.hinweis}</span>
				<span>Farbset: {farbsetName(v.farbset)}</span>
			</span>
		{/snippet}
	</Wahl>
	<Wahl
		bind:wert={farbset}
		beschriftung="Farbset"
		optionen={FARBSETS}
		onwechsel={(w) => {
			if (istFarbset(w)) farbsetWaehlen(w);
		}}
	>
		{#snippet karte(o: Option, ids: KartenIds)}
			<span class="vorschau" data-thema-vorschau={jetzt} data-farbset-vorschau={o.wert}>
				<span id={ids.name} class="v-name">{o.text}</span>
				<span class="v-muster" aria-hidden="true">
					<span class="v-neben">So sieht Nebentext aus.</span>
					<span class="v-akzent">Akzent</span>
					<span class="v-punkte">
						<span class="v-punkt ok"></span>
						<span class="v-punkt wartet"></span>
						<span class="v-punkt problem"></span>
					</span>
				</span>
			</span>
			<span id={ids.beschreibung} class="v-text"></span>
		{/snippet}
	</Wahl>
	<Wahl
		bind:wert={thema}
		beschriftung="Hell oder dunkel"
		optionen={THEMEN}
		onwechsel={(w) => {
			if (istThema(w)) anwenden(w);
		}}
	>
		{#snippet karte(o: Option, ids: KartenIds)}
			{@const zeigt = o.wert === 'system' ? geltend : o.wert === 'sonne' ? nachSonne : o.wert}
			<span class="vorschau" data-thema-vorschau={zeigt}>
				<span id={ids.name} class="v-name">{o.text}</span>
				<span class="v-muster" aria-hidden="true">
					<span class="v-neben">So sieht Nebentext aus.</span>
					<span class="v-akzent">Akzent</span>
					<span class="v-punkte">
						<span class="v-punkt ok"></span>
						<span class="v-punkt wartet"></span>
						<span class="v-punkt problem"></span>
					</span>
				</span>
			</span>
			<span id={ids.beschreibung} class="v-text">
				{#if o.wert === 'system'}
					<span>{WIE_MEIN_PC}</span>
					<span class="v-gerade">Gerade: {name(geltend)}</span>
				{:else if o.wert === 'sonne'}
					<span>{NACH_DER_SONNE}</span>
					<span class="v-gerade">Gerade: {name(nachSonne)}</span>
				{/if}
			</span>
		{/snippet}
	</Wahl>
	<p class="wahl-zeile small">
		<span role="status">{meldung}</span>
		{#if rueckgaengig !== null}
			<button type="button" class="zurueck" onclick={zurueck}>{rueckName}</button>
		{/if}
	</p>
	<Wahl
		bind:wert={bewegung}
		beschriftung="Bewegung"
		optionen={BEWEGUNGEN}
		onwechsel={(w) => {
			if (istBewegung(w)) bewegungWaehlen(w);
		}}
	/>
	<Absatz
		>Bewegung „Aus“ hält Hintergründe und Animationen still, auch wenn dein PC sie erlaubt. Die
		Vorlage „Klar“ ist immer still. Die Schriftgröße kommt von deinem System.</Absatz
	>
</Abschnitt>

<Abschnitt titel="Vorlesen">
	<Wahl
		bind:wert={vorlesen}
		beschriftung="Knopf „Vorlesen“"
		optionen={VORLESEN}
		onwechsel={(w) => {
			if (istVorlesen(w)) vorlesenWaehlen(w);
		}}
	/>
	<Absatz
		>Der Knopf steht unten rechts. Er liest vor, was du markiert hast, sonst die ganze Seite. Er
		nimmt nur Stimmen, die auf diesem PC eingerichtet sind; der Text geht nirgendwohin.</Absatz
	>
	{#if stimmeDa === false}
		<Absatz
			>Auf diesem PC ist gerade keine deutsche Stimme eingerichtet. Dann erscheint der Knopf nicht.</Absatz
		>
	{/if}
</Abschnitt>

<Abschnitt titel="Dieses Dashboard">
	<Absatz>Dein Dashboard läuft nur hier auf diesem PC.</Absatz>
	<Absatz>Deine Wahl hier bleibt in diesem Browser und geht nirgendwohin.</Absatz>
</Abschnitt>

<style>
	/* Die Vorschau zeichnet mit den Token ihres eigenen Themas (data-thema-vorschau). */
	.vorschau {
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
		padding: 0.6rem 0.7rem;
		border: 1px solid var(--line);
		border-radius: calc(var(--radius) - 4px);
		/* Nur die Farbe: das Bild einer Vorlage setzt app.css ([data-thema-vorschau]). */
		background-color: var(--card);
		color: var(--text);
	}
	.v-name {
		font-weight: 600;
		/* Platz für den Haken der gewählten Karte. */
		padding-right: 1.5rem;
	}
	.v-muster {
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
	}
	.v-neben {
		color: var(--muted);
		font-size: var(--text-sm);
	}
	.v-akzent {
		color: var(--accent-text);
		font-size: var(--text-sm);
	}
	.v-knoepfe {
		display: flex;
		gap: 0.4rem;
	}
	/* Ein Regler im Kleinen, mit den Form-Namen der Vorlage. */
	.v-regler {
		position: relative;
		display: block;
		height: var(--regler-spur-hoehe);
		margin: calc(var(--regler-griff-groesse) / 2) 0;
		border-radius: var(--regler-griff-rundung);
		background: var(--line);
	}
	.v-griff {
		position: absolute;
		top: 50%;
		left: 40%;
		width: var(--regler-griff-groesse);
		height: var(--regler-griff-groesse);
		border-radius: var(--regler-griff-rundung);
		background: var(--accent);
		transform: translate(-50%, -50%);
	}
	.v-punkte {
		display: flex;
		gap: 0.4rem;
	}
	.v-punkt {
		width: 0.75rem;
		height: 0.75rem;
		border-radius: 999px;
	}
	.v-punkt.ok {
		background: var(--ok);
	}
	.v-punkt.wartet {
		background: var(--warn);
	}
	.v-punkt.problem {
		background: var(--bad);
	}
	.v-text {
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
		color: var(--muted);
		font-size: var(--text-sm);
	}
	.v-gerade {
		color: var(--text);
	}
	.wahl-zeile {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem 0.8rem;
		min-height: 2.75rem;
		margin: 0.5rem 0;
		color: var(--muted);
	}
	.zurueck {
		min-height: 2.75rem;
		padding: 0 0.9rem;
		border: 1px solid var(--line);
		border-radius: 999px;
		background: var(--card);
		color: var(--text);
		font: inherit;
		font-size: var(--text-sm);
		cursor: pointer;
	}
	.zurueck:hover {
		background: var(--accent-soft);
	}
</style>
