<script lang="ts">
	/**
	 * Jahreskreis (Kalender, Stufe 6): das Jahr als Kreis, oben immer der kürzeste
	 * Tag am Ort (die Wende im Winter des Festjahrs; auf der Südhalbkugel liegt sie
	 * im Juni, das rechnet der Dienst). Innen die vier Jahreszeiten als Flächen,
	 * außen die Mondmonate als Bögen mit Nummer und Namen, der laufende
	 * hervorgehoben, Vollmonde als Punkte (die nächsten drei mit Ring), die
	 * Sonnentage als Marken und ein Zeiger für den Tag. Daneben dieselben Angaben
	 * als Liste; die Tabelle für Vorlese-Programme baut `jahreskreisText`, mit Regler
	 * genau für den gezeigten Ausschnitt. Ohne
	 * Bewegung, Farben nur aus Tokens.
	 *
	 * Ausschnitt: Mit den Nachbarjahren (`nachbarn`) zeigt der Kreis ein
	 * gleitendes Fenster von einem Jahr. Ein echter Regler verschiebt es von „nur
	 * Vergangenheit“ bis „nur Zukunft“; in der Ausgangsstellung liegt heute in der
	 * Mitte, ein halbes Jahr zurück und ein halbes voraus. Die Ausrichtung bleibt
	 * fest; die Naht, wo der Anfang des Ausschnitts an sein Ende stößt, wandert
	 * gestrichelt um das Rad. Jeder Tag steht an seinem Winkel in seinem Festjahr.
	 * Ohne Nachbarn zeigt der Kreis genau das Festjahr, wie bisher, ohne Regler.
	 *
	 * Vergangen und kommend sind nicht nur über Farbe zu unterscheiden: Der
	 * vergangene Teil der Jahreszeiten ist schraffiert, vergangene Monate sind im
	 * Ring gestreift, der Zeiger trägt „heute“, die Liste nennt „vorbei“, und die
	 * Beschreibung für Vorlese-Programme sagt, wie viele Monate vorbei sind.
	 */
	import type { KalenderJahr, KalenderJahrMonat } from '$vertrag';
	import { fmtDate } from '#lib/format.ts';
	import {
		festjahrName,
		finsternisGroesse,
		jahreskreisText,
		laufenderMonat,
		vollmondeImKreis
	} from '#lib/textfassung.ts';
	import { tagPlus, tagZahl } from '#lib/zeit/tage.ts';
	import Textfassung from '../Textfassung.svelte';

	interface Props {
		jahr: KalenderJahr;
		/** Die Festjahre davor und danach; mit ihnen gibt es den Regler für den Ausschnitt. */
		nachbarn?: readonly KalenderJahr[];
		/** Der Tag des Zeigers (JJJJ-MM-TT). */
		tag: string;
		/** Textfassung gleich sichtbar (Katalog). */
		textOffen?: boolean;
	}
	let { jahr, nachbarn = [], tag, textOffen = false }: Props = $props();
	const id = $props.id();

	const M = 200;
	/** Halbmesser: Jahreszeiten innen, Marken der Sonnentage, Vollmonde, Monatsband, Namen. */
	const R = { mitte: 36, zeiten: 104, marke: 122, voll: 130, band: 150, name: 178 };
	/** Länge des Ausschnitts in Tagen und die Ausgangsstellung (heute in der Mitte). */
	const JAHR_TAGE = 365;
	const MITTE = -182;
	/** Klasse je Wort der Jahreszeit (`jahreszeit` eines Monats ohne „vollmond“). */
	const KLASSE: Record<string, string> = {
		Winter: 'winter',
		Frühling: 'fruehling',
		Sommer: 'sommer',
		Herbst: 'herbst'
	};
	/** Die Rollen der vier Sonnentage, im Uhrzeigersinn ab oben. */
	const SONNENTAGE = ['wende-winter', 'gleiche-fruehling', 'wende-sommer', 'gleiche-herbst'];

	/** Alle Festjahre nach der Zeit (die Nachbarn kommen in ihrer Reihenfolge); `jahr` ist das mit dem Tag. */
	const alle = $derived([
		...nachbarn.filter((n) => n.zeitraum.anfang < jahr.zeitraum.anfang),
		jahr,
		...nachbarn.filter((n) => n.zeitraum.anfang > jahr.zeitraum.anfang)
	]);

	/**
	 * Die Stützpunkte eines Festjahrs als Tageszahlen: die vier Sonnentage nach ihrer Rolle,
	 * Anfang und Ende und `rest`, die Tage des letzten Viertels (Herbstgleiche bis Ende und
	 * Anfang bis Wende zusammen). `null`, wenn ein Sonnentag fehlt, sie nicht in dieser
	 * Reihenfolge im Festjahr liegen oder das letzte Viertel keinen Tag hat: Dann gilt die
	 * gleichmäßige Rechnung über das ganze Festjahr.
	 */
	function stuetzenVon(j: KalenderJahr) {
		const [w, f, s, h] = SONNENTAGE.map((rolle) =>
			tagZahl(j.sonnentage.find((x) => x.kennung === rolle)?.datum ?? '')
		);
		const a = tagZahl(j.zeitraum.anfang);
		const e = tagZahl(j.zeitraum.ende);
		if (w === undefined || f === undefined || s === undefined || h === undefined) return null;
		// Ein fehlender Tag ist keine Zahl; jeder Vergleich damit ist falsch.
		if (!(a <= w && w < f && f < s && s < h && h <= e)) return null;
		const rest = e - h + (w - a);
		return rest > 0 ? { w, f, s, h, rest } : null;
	}
	const stuetzen = $derived(new Map(alle.map((j) => [j, stuetzenVon(j)])));
	const stuetzenJahr = $derived(stuetzen.get(jahr) ?? null);

	/**
	 * Winkel eines Tags in seinem Festjahr, in Grad im Uhrzeigersinn ab oben (der Wende im
	 * Winter). Die vier Sonnentage stehen auf dem Kreuz (0°, 90°, 180°, 270°), jeder Tag
	 * dazwischen liegt anteilig in seinem Viertel. Das letzte Viertel teilen sich zwei Stücke,
	 * damit der Kreis sich schließt: von der Herbstgleiche bis zum Ende und vom Anfang bis zur
	 * Wende. Die Monde in diesem Viertel sind darum gedehnt oder gestaucht, je nachdem, ob das
	 * Jahr 12 oder 13 Monde hat.
	 */
	function winkelIn(j: KalenderJahr, t: string): number {
		const n = tagZahl(t);
		const p = stuetzen.get(j) ?? null;
		if (p === null) {
			const null0 =
				j.sonnentage.find((s) => s.kennung === 'wende-winter')?.datum ?? j.zeitraum.anfang;
			const tage = tagZahl(j.zeitraum.ende) - tagZahl(j.zeitraum.anfang);
			return ((n - tagZahl(null0)) / tage) * 360;
		}
		if (n < p.w) return (-90 * (p.w - n)) / p.rest;
		if (n < p.f) return (90 * (n - p.w)) / (p.f - p.w);
		if (n < p.s) return 90 + (90 * (n - p.f)) / (p.s - p.f);
		if (n < p.h) return 180 + (90 * (n - p.s)) / (p.h - p.s);
		return 270 + (90 * (n - p.h)) / p.rest;
	}
	/** Winkel der Sonnentage nach ihrer Rolle (oben der kürzeste Tag). */
	const ROLLE: Record<string, number> = {
		'wende-winter': 0,
		'gleiche-fruehling': 90,
		'wende-sommer': 180,
		'gleiche-herbst': 270
	};
	/**
	 * Mit Regler: die Sonnentage aller Festjahre als Stützpunkte (Tageszahl, fortlaufender
	 * Winkel), nach der Zeit. Zwischen zwei Stützpunkten liegt ein Tag anteilig, auch über die
	 * Grenze zweier Festjahre: So gibt es dort weder Lücke noch Überlappung.
	 */
	const anker = $derived(
		nachbarn.length === 0
			? []
			: alle.flatMap((j, i) =>
					stuetzen.get(j) === null
						? []
						: j.sonnentage.flatMap((s) => {
								const w = ROLLE[s.kennung];
								return w === undefined
									? []
									: [{ n: tagZahl(s.datum), w: w + 360 * (i - alle.indexOf(jahr)) }];
							})
				)
	);
	/**
	 * Fortlaufender Winkel über mehrere Festjahre: zwischen zwei Sonnentagen anteilig;
	 * außerhalb im Festjahr des Tags, je Festjahr nach `jahr` 360° mehr, je Festjahr davor
	 * 360° weniger. Gezeichnet wird modulo 360.
	 */
	function g(t: string): number {
		const n = tagZahl(t);
		const i = anker.findIndex((a, k) => a.n <= n && n < (anker[k + 1]?.n ?? -Infinity));
		const [a, b] = [anker[i], anker[i + 1]];
		if (a !== undefined && b !== undefined) return a.w + ((b.w - a.w) * (n - a.n)) / (b.n - a.n);
		const j =
			alle.find((x) => x.zeitraum.anfang <= t && t < x.zeitraum.ende) ??
			(t < (alle[0]?.zeitraum.anfang ?? '') ? alle[0] : alle.at(-1)) ??
			jahr;
		return winkelIn(j, t) + 360 * (alle.indexOf(j) - alle.indexOf(jahr));
	}

	// Der Ausschnitt: mit Nachbarn ein Jahr ab `fa`, sonst genau das Festjahr.
	const erster = $derived(alle[0]?.zeitraum.anfang ?? jahr.zeitraum.anfang);
	const letzter = $derived(alle.at(-1)?.zeitraum.ende ?? jahr.zeitraum.ende);
	/** Grenzen des Reglers in Tagen ab heute, soweit Daten da sind. */
	const vonMin = $derived(Math.max(-JAHR_TAGE, tagZahl(erster) - tagZahl(tag)));
	const vonMax = $derived(Math.min(0, tagZahl(letzter) - JAHR_TAGE - tagZahl(tag)));
	const regler = $derived(nachbarn.length > 0 && vonMin <= vonMax);
	let versatz = $state(MITTE);
	const v = $derived(Math.min(vonMax, Math.max(vonMin, versatz)));
	const mitteV = $derived(Math.min(vonMax, Math.max(vonMin, MITTE)));
	const fa = $derived(regler ? tagPlus(tag, v) : jahr.zeitraum.anfang);
	const fe = $derived(regler ? tagPlus(fa, JAHR_TAGE) : jahr.zeitraum.ende);
	const gA = $derived(g(fa));
	/** Ende im Bild: höchstens eine Runde nach dem Anfang (Festjahre sind nicht gleich lang). */
	const gE = $derived(Math.min(g(fe), gA + 360));

	/** Winkel eines Zeitraums im Ausschnitt; `null`, wenn er nicht darin liegt. */
	function stueck(von: string, bis: string): [number, number] | null {
		const a = von < fa ? fa : von;
		const b = bis > fe ? fe : bis;
		if (a >= b) return null;
		const g1 = g(a);
		const g2 = Math.min(g(b), gE);
		return g2 - g1 > 0.3 ? [g1, g2] : null;
	}
	function sichtbar(t: string): boolean {
		return fa <= t && t < fe && g(t) < gE;
	}

	function lage(w: number, r: number): { x: string; y: string } {
		const a = ((w - 90) * Math.PI) / 180;
		return { x: (M + r * Math.cos(a)).toFixed(1), y: (M + r * Math.sin(a)).toFixed(1) };
	}
	function punkt(w: number, r: number): string {
		const p = lage(w, r);
		return `${p.x} ${p.y}`;
	}
	/** Mittelpunkt eines Kreises auf dem Kreis. */
	function kreis(w: number, r: number): { cx: string; cy: string } {
		const p = lage(w, r);
		return { cx: p.x, cy: p.y };
	}
	/** Bogen von `w1` nach `w2` im Uhrzeigersinn; `rueck`: gegen ihn (Schrift unten bleibt lesbar). */
	function bogen(w1: number, w2: number, r: number, rueck = false): string {
		const gross = w2 - w1 > 180 ? 1 : 0;
		return rueck
			? `M ${punkt(w2, r)} A ${String(r)} ${String(r)} 0 ${String(gross)} 0 ${punkt(w1, r)}`
			: `M ${punkt(w1, r)} A ${String(r)} ${String(r)} 0 ${String(gross)} 1 ${punkt(w2, r)}`;
	}
	/** Ringstück zwischen `r1` und `r2`; eine volle Runde als zwei Hälften (ein Bogen kann keinen ganzen Kreis). */
	function sektor(w1: number, w2: number, r1: number, r2: number): string {
		if (w2 - w1 >= 359.5)
			return `${sektor(w1, w1 + 180, r1, r2)} ${sektor(w1 + 180, w1 + 360, r1, r2)}`;
		const gross = w2 - w1 > 180 ? 1 : 0;
		return `M ${punkt(w1, r2)} A ${String(r2)} ${String(r2)} 0 ${String(gross)} 1 ${punkt(w2, r2)} L ${punkt(w2, r1)} A ${String(r1)} ${String(r1)} 0 ${String(gross)} 0 ${punkt(w1, r1)} Z`;
	}
	/** Kurzer Name im Ring: der Teil nach „ · “, ohne Klammer und ohne „vollmond“. */
	function kurz(name: string): string {
		return (name.split(' · ').at(-1) ?? name).replace(/\s*\(.*\)$/, '').replace(/s?vollmond$/, '');
	}

	/** Das Festjahr mit dem Tag (für Zeiger, laufenden Monat und Namen in der Mitte). */
	const mitTag = $derived(
		alle.find((j) => j.zeitraum.anfang <= tag && tag < j.zeitraum.ende) ?? null
	);
	const drin = $derived(mitTag !== null && sichtbar(tag));
	const laufend = $derived(mitTag === null ? null : laufenderMonat(mitTag, tag));
	const naechste = $derived(jahr.naechste_vollmonde);
	const ringe = $derived(
		regler ? jahr.naechste_vollmonde.filter((x) => sichtbar(x.datum)) : vollmondeImKreis(jahr)
	);

	/**
	 * Die Jahreszeiten als Flächen nach den Monaten, die der Dienst ihnen zuordnet: Jede
	 * beginnt mit dem Neumond nach ihrem Festmonat, nicht am Sonnentag. Ohne Regler wird
	 * dieselbe Jahreszeit über den Anfang des Festjahrs eine Fläche; mit Regler schneidet der
	 * Ausschnitt jede Fläche zu.
	 */
	function zeitenVon(j: KalenderJahr, verbinden: boolean) {
		const z: {
			wort: string;
			klasse: string;
			von: number;
			bis: number;
			ab: string;
			bisTag: string;
		}[] = [];
		for (const m of j.monate) {
			const wort = (m.jahreszeit ?? '').replace(/s?vollmond$/, '');
			const letzte = z.at(-1);
			if (letzte?.wort === wort) {
				letzte.bis = g(m.zeitraum.ende);
				letzte.bisTag = m.zeitraum.ende;
			} else
				z.push({
					wort,
					klasse: KLASSE[wort] ?? '',
					von: g(m.zeitraum.anfang),
					bis: g(m.zeitraum.ende),
					ab: m.zeitraum.anfang,
					bisTag: m.zeitraum.ende
				});
		}
		const [erste, letzte] = [z[0], z.at(-1)];
		if (verbinden && z.length > 1 && erste && erste.wort === letzte?.wort) {
			erste.von = letzte.von - 360;
			erste.ab = letzte.ab;
			z.pop();
		}
		return z.filter((x) => x.wort !== '');
	}
	const zeiten = $derived.by(() => {
		if (!regler) return zeitenVon(jahr, true);
		return alle.flatMap((j) =>
			zeitenVon(j, false).flatMap((z) => {
				const s = stueck(z.ab, z.bisTag);
				return s === null ? [] : [{ ...z, von: s[0], bis: s[1] }];
			})
		);
	});
	/**
	 * Die Wörter der Jahreszeiten: aneinanderstoßende Stücke derselben Jahreszeit (über die
	 * Grenze zweier Festjahre) als eines, und jede Jahreszeit nur einmal, am größten Stück
	 * (schneidet die Naht eine Jahreszeit, stünde sie sonst zweimal eng beieinander). Zu
	 * schmale Stücke bleiben ohne Wort.
	 */
	const woerter = $derived.by(() => {
		const gruppen: { wort: string; von: number; bis: number; schluessel: string }[] = [];
		for (const z of zeiten) {
			const l = gruppen.at(-1);
			if (l?.wort === z.wort && Math.abs(z.von - l.bis) < 1) l.bis = z.bis;
			else gruppen.push({ wort: z.wort, von: z.von, bis: z.bis, schluessel: z.klasse + z.ab });
		}
		const groesste: Record<string, number> = {};
		for (const gr of gruppen) groesste[gr.wort] = Math.max(groesste[gr.wort] ?? 0, gr.bis - gr.von);
		return gruppen.filter((gr) => gr.bis - gr.von > 24 && gr.bis - gr.von === groesste[gr.wort]);
	});
	/** Die Monate im Ausschnitt mit ihrem Bogen. */
	const monate = $derived(
		alle.flatMap((j, ji) =>
			j.monate.flatMap((m) => {
				const s = stueck(m.zeitraum.anfang, m.zeitraum.ende);
				// Ein Splitter am Rand des Ausschnitts bekommt keinen Bogen (abzüglich der Fugen bliebe er verkehrt).
				return s === null || s[1] - s[0] <= 2.4
					? []
					: [{ m, j, ji, w1: s[0] + 1.2, w2: s[1] - 1.2 }];
			})
		)
	);

	/** Was vorbei ist: vom Anfang des Ausschnitts bis heute (Winkel), `null` wenn nichts. */
	const vorbeiBis = $derived(tag <= fa ? null : tag >= fe ? gE : g(tag));
	const vorbeiFlaeche = $derived(
		vorbeiBis === null || vorbeiBis - gA < 0.5 ? null : sektor(gA, vorbeiBis, R.mitte, R.zeiten)
	);
	// Ein Ausschnitt ganz in der Zukunft hat nichts Vergangenes, auch wenn Daten anders lauten.
	const vorbei = (m: KalenderJahrMonat): boolean => vorbeiBis !== null && m.zeitraum.ende <= tag;
	const vorbeiZahl = $derived(monate.filter((x) => vorbei(x.m)).length);

	const beschreibung = $derived(
		`${
			regler
				? `Jahreskreis, Ausschnitt vom ${fmtDate(fa)} bis vor den ${fmtDate(fe)}`
				: `Jahreskreis ${festjahrName(jahr)}`
		}, ${
			monate.length > 0 ? `${String(monate.length)} Mondmonate` : 'ohne Mondmonate'
		}${drin ? `, am ${fmtDate(tag)}` : ''}${laufend && drin ? ` im ${String(laufend.nummer)}. Monat (${laufend.name})` : ''}${
			vorbeiZahl > 0 ? `, ${String(vorbeiZahl)} von ${String(monate.length)} Monaten vorbei` : ''
		}`
	);
	/** Die Festjahre, aus denen der Ausschnitt Monate zeigt (für die Liste). */
	const listenJahre = $derived(
		alle
			.filter((j) => monate.some((x) => x.j === j))
			.map((j) => ({
				j,
				monate: monate.filter((x) => x.j === j).map((x) => x.m)
			}))
	);
	const sonnentage = $derived(alle.flatMap((j) => j.sonnentage).filter((s) => sichtbar(s.datum)));
	const finsternisse = $derived(
		alle.flatMap((j) => j.finsternisse).filter((f) => sichtbar(f.datum))
	);
</script>

<div class="jahreskreis">
	{#if regler}
		<div class="ausschnitt">
			<label for="{id}-ausschnitt" class="small">Ausschnitt</label>
			<output for="{id}-ausschnitt" class="small"
				>vom {fmtDate(fa)} bis vor den {fmtDate(fe)}</output
			>
			<input
				id="{id}-ausschnitt"
				type="range"
				min={vonMin}
				max={vonMax}
				step="1"
				value={v}
				aria-valuetext="vom {fmtDate(fa)} bis vor den {fmtDate(fe)}"
				oninput={(e) => {
					versatz = Number(e.currentTarget.value);
				}}
			/>
			<button
				type="button"
				class="button"
				disabled={v === mitteV}
				onclick={() => {
					versatz = MITTE;
				}}>Heute in die Mitte</button
			>
		</div>
	{/if}
	<div class="bild">
		<svg viewBox="-24 -24 448 448" role="img" aria-label={beschreibung}>
			<defs>
				<pattern
					id="{id}-vorbei"
					width="7"
					height="7"
					patternUnits="userSpaceOnUse"
					patternTransform="rotate(45)"
				>
					<line class="schraffur" x1="0" y1="0" x2="0" y2="7" />
				</pattern>
			</defs>
			{#each zeiten as z (z.klasse + z.ab + String(z.von))}
				<path
					class="zeit {z.klasse}"
					data-von={z.ab}
					data-bis={z.bisTag}
					d={sektor(z.von, z.bis, R.mitte, R.zeiten)}
				/>
			{/each}
			{#if vorbeiFlaeche !== null}
				<path class="vorbei" data-vorbei d={vorbeiFlaeche} fill="url(#{id}-vorbei)" />
			{/if}
			{#each woerter as w (w.schluessel)}
				<text class="wort" {...lage((w.von + w.bis) / 2, (R.mitte + R.zeiten) / 2)}>{w.wort}</text>
			{/each}
			{#each monate as x (String(x.ji) + '-' + String(x.m.nummer))}
				{@const mitte = (x.w1 + x.w2) / 2}
				{@const unten = ((mitte % 360) + 360) % 360 > 90 && ((mitte % 360) + 360) % 360 < 270}
				<path
					class="monat"
					class:laufend={x.m === laufend}
					class:vorbei={vorbei(x.m)}
					d={bogen(x.w1, x.w2, R.band)}
				/>
				{#if x.w2 - x.w1 > 8}
					<text class="nummer" class:laufend={x.m === laufend} {...lage(mitte, R.band)}
						>{x.m.nummer}</text
					>
				{/if}
				<path id="{id}-{x.ji}-{x.m.nummer}" class="leer" d={bogen(x.w1, x.w2, R.name, unten)} />
				{#if x.w2 - x.w1 > 24}
					<text class="name"
						><textPath href="#{id}-{x.ji}-{x.m.nummer}" startOffset="50%">{kurz(x.m.name)}</textPath
						></text
					>
				{/if}
				{#if sichtbar(x.m.zeitraum.vollmond)}
					<circle class="voll" {...kreis(g(x.m.zeitraum.vollmond), R.voll)} r="3.5" />
				{/if}
			{/each}
			{#each ringe as r (r.datum)}
				<circle class="naechster" {...kreis(g(r.datum), R.voll)} r="7" />
			{/each}
			{#each sonnentage as s (s.datum + s.kennung)}
				<path class="marke" d="M {punkt(g(s.datum), R.zeiten)} L {punkt(g(s.datum), R.marke)}" />
			{/each}
			{#if regler}
				<!-- Die Naht: Hier stößt der Anfang des Ausschnitts an sein Ende. -->
				<path class="naht" d="M {punkt(gA, R.mitte)} L {punkt(gA, R.name + 10)}" />
			{/if}
			{#if drin}
				<path class="zeiger" d="M {punkt(g(tag), R.mitte)} L {punkt(g(tag), R.name - 12)}" />
				<circle class="heute-punkt" {...kreis(g(tag), R.band)} r="5" />
				<text class="heute" {...lage(g(tag), R.name + 20)}>heute</text>
			{/if}
			<circle class="mitte" cx={M} cy={M} r={R.mitte} />
			<text class="jahr" x={M} y={M}>{festjahrName(mitTag ?? jahr)}</text>
		</svg>
		<!-- Beide Ringe folgen den Mondmonaten: innen die Jahreszeiten, außen die Monate; ein Festmonat wie „Imbolc“ gehört noch zur Jahreszeit davor. Zwischen den Wendekreisen gibt es beides nicht, also keine Legende. -->
		{#if monate.length > 0}
			<p class="muted small" data-legende>
				Innen die Jahreszeiten, außen die Mondmonate. Das Jahr läuft im Uhrzeigersinn; schraffiert
				und gestreift ist, was schon vorbei ist, der Zeiger zeigt heute.
				{#if regler}
					Oben steht der kürzeste Tag am Ort. Der Regler verschiebt den Ausschnitt von einem Jahr;
					die gestrichelte Naht trennt seinen Anfang von seinem Ende.
				{/if}
				{#if stuetzenJahr}
					Die Sonnentage stehen auf dem Kreuz; die Monde im Viertel vor der Wintersonnenwende sind
					gedehnt oder gestaucht, je nachdem, ob das Jahr 12 oder 13 Monde hat.
				{/if}
			</p>
		{/if}
	</div>
	<div class="liste">
		{#if jahr.hinweis}<p class="muted small">{jahr.hinweis}</p>{/if}
		{#each listenJahre as l (l.j.zeitraum.anfang)}
			<h3>Mondmonate{regler ? ` ${festjahrName(l.j)}` : ''}</h3>
			<ol class="plain">
				{#each l.monate as m (m.nummer)}
					<li class:laufend={m === laufend} aria-current={m === laufend ? 'date' : undefined}>
						<b>{m.nummer}.</b>
						{m.name}
						{#if m === laufend}<span class="small">(jetzt)</span>{:else if vorbei(m)}<span
								class="muted small">(vorbei)</span
							>{/if}
						<span class="muted small"
							>{fmtDate(m.zeitraum.anfang)} bis {fmtDate(m.zeitraum.ende)}, Vollmond {fmtDate(
								m.zeitraum.vollmond
							)}</span
						>
					</li>
				{/each}
			</ol>
		{/each}
		{#if sonnentage.length > 0}
			<h3>Sonnentage</h3>
			<ol class="plain">
				{#each sonnentage as s (s.datum + s.kennung)}
					<li>{s.name} <span class="muted small">{fmtDate(s.datum)}, {s.zeit} Uhr</span></li>
				{/each}
			</ol>
		{/if}
		{#if finsternisse.length > 0}
			<h3>Finsternisse</h3>
			<p class="muted small">Irgendwo auf der Erde; ob am Ort zu sehen, folgt.</p>
			<ol class="plain">
				{#each finsternisse as f (f.datum + f.kennung)}
					<li>
						{f.name}
						<span class="muted small"
							>{fmtDate(f.datum)}, größte Phase {f.zeit} Uhr{finsternisGroesse(f)
								? `, ${finsternisGroesse(f)}`
								: ''}</span
						>
					</li>
				{/each}
			</ol>
		{/if}
		{#if naechste.length > 0}
			<h3>Nächste Vollmonde</h3>
			<ol class="plain">
				{#each naechste as n (n.datum)}
					<li>{fmtDate(n.datum)} <span class="muted small">{n.zeit} Uhr</span></li>
				{/each}
			</ol>
		{/if}
	</div>
	<Textfassung
		fassung={regler
			? jahreskreisText(jahr, tag, { von: fa, bis: fe, jahre: alle })
			: jahreskreisText(mitTag ?? jahr, tag)}
		umschalter={false}
		offen={textOffen}
	/>
</div>

<style>
	.jahreskreis {
		display: grid;
		gap: 0.75rem 1.5rem;
		align-items: start;
	}
	.bild svg {
		display: block;
		width: 100%;
		max-width: 26rem;
		margin: 0 auto;
	}
	@media (min-width: 48rem) {
		.jahreskreis {
			grid-template-columns: minmax(0, 26rem) minmax(0, 1fr);
		}
	}
	text {
		font-size: var(--text-grafik-klein);
		fill: var(--text);
		text-anchor: middle;
		dominant-baseline: central;
	}
	.zeit.winter {
		fill: var(--info-soft);
	}
	.zeit.fruehling {
		fill: var(--ok-soft);
	}
	.zeit.sommer {
		fill: var(--warn-soft);
	}
	.zeit.herbst {
		fill: var(--plan-soft);
	}
	.monat {
		fill: none;
		stroke: var(--line);
		stroke-width: 20;
	}
	.monat.laufend {
		stroke: var(--accent);
	}
	/* Vorbei: der Ring gestreift statt voll, nicht nur eine andere Farbe. */
	.monat.vorbei {
		stroke-dasharray: 2 3;
	}
	.schraffur {
		stroke: var(--muted);
		stroke-width: 1.5;
	}
	.vorbei {
		stroke: var(--muted);
		stroke-width: 1;
	}
	.heute-punkt {
		fill: var(--accent-text);
		stroke: var(--card);
		stroke-width: 2;
	}
	.heute {
		fill: var(--accent-text);
		font-weight: 700;
	}
	.nummer.laufend {
		fill: var(--on-accent);
		font-weight: 700;
	}
	.leer {
		fill: none;
	}
	.voll {
		fill: var(--text);
	}
	.naechster {
		fill: none;
		stroke: var(--accent);
		stroke-width: 2;
	}
	.marke {
		stroke: var(--muted);
		stroke-width: 3;
	}
	.naht {
		stroke: var(--muted);
		stroke-width: 2;
		stroke-dasharray: 5 4;
	}
	/* Der Regler über die ganze Breite der Karte: 364 Schritte lassen sich so gut treffen. */
	.ausschnitt {
		grid-column: 1 / -1;
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		gap: 0.25rem 0.75rem;
	}
	.ausschnitt input {
		width: 100%;
	}
	.zeiger {
		stroke: var(--accent-text);
		stroke-width: 2.5;
		stroke-linecap: round;
	}
	.mitte {
		fill: var(--card);
		stroke: var(--line);
	}
	.jahr {
		font-weight: 600;
	}
	.liste h3 {
		margin: 0.6em 0 0.2em;
		font-size: var(--text-md);
	}
	.liste ol {
		display: grid;
		gap: 0.2rem;
	}
	.liste li {
		overflow-wrap: anywhere;
	}
	.liste li.laufend {
		font-weight: 600;
	}
	/* Schmal: im Ring nur die Nummern, die Namen stehen in der Liste. */
	@media (max-width: 30rem) {
		.name {
			display: none;
		}
	}
</style>
