/**
 * Kontrast der Token (Etappe 3a-2): liest src/app.css, rechnet die Farben
 * beider Themen aus (Hex, var(), color-mix in srgb, transparent) und prüft
 * die wichtigen Paare nach WCAG 2.2: Text ab 4,5:1, Teile der Oberfläche
 * (Punkte, Balken, Ränder mit Bedeutung, Fokusrahmen) ab 3:1.
 *
 * Bewusst nicht geprüft: --line (Trennlinien, Schmuck).
 *
 * Seit dem Prüfbericht dazu die Bedeutungen so, wie die Oberfläche
 * sie benutzt (unten, „Bedeutungen in Gebrauch“): je Klasse .b-… aus
 * bedeutung.ts der Ton auf Karte, Seite und eigener Fläche (ab 3:1, auch
 * --plan), Text auf der Fläche und die Textfarbe der Bedeutung (ab 4,5:1).
 *
 * KONTRAST_ZEIGEN=1 npx vitest run src/kontrast.spec.ts gibt die Tabelle aus.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Bedeutung } from '$vertrag';
import { BEDEUTUNGEN, klasse } from '#lib/bedeutung.ts';
import { FARBROLLEN, FARBROLLEN_JE_SCHEMA } from '#lib/rollen.js';
import { FARBSETS } from '#lib/farbset.ts';
import { THEMEN as THEMEN_DER_WAHL } from '#lib/thema.ts';
import { VORLAGEN } from '#lib/vorlage.ts';

type Rgba = [number, number, number, number];
type Token = Record<string, string>;

const CSS = readFileSync(join(import.meta.dirname, 'app.css'), 'utf8').replace(
	/\/\*[\s\S]*?\*\//g,
	''
);

/** Inhalt des Blocks ab `kopf` bis zur passenden schließenden Klammer. */
function block(text: string, kopf: RegExp): string {
	const m = kopf.exec(text);
	if (m === null) throw new Error(`Block ${String(kopf)} fehlt in app.css`);
	let tiefe = 1;
	const start = m.index + m[0].length;
	for (let i = start; i < text.length; i++) {
		if (text[i] === '{') tiefe++;
		if (text[i] === '}' && --tiefe === 0) return text.slice(start, i);
	}
	throw new Error('Block ohne Ende');
}

function token(inhalt: string): Token {
	const t: Token = {};
	for (const m of inhalt.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
		const [, name = '', wert = ''] = m;
		t[name] = wert.trim().replace(/\s+/g, ' ');
	}
	return t;
}

const HELL = token(block(CSS, /^:root,\s*\[data-thema-vorschau\]\s*\{/m));
/** Dunkles System ohne Wahl (und nicht „Hell“ gewählt). */
const DUNKEL_NUR_BLOCK = token(
	block(
		block(CSS, /@media \(prefers-color-scheme: dark\)\s*\{/),
		/:root:not\(\[data-theme='hell'\]\)\s*\{/
	)
);
const DUNKEL: Token = { ...HELL, ...DUNKEL_NUR_BLOCK };
/**
 * Etappe 3b, Wahl „Farben“ (Wie mein PC, Hell, Dunkel): „Hell“ gewählt (bei jedem System)
 * nimmt :root und den Block `[data-theme='hell']`, „Dunkel“ gewählt den Block
 * `[data-theme='dunkel']` über :root. Gleiche Werte, also gleiche Kontraste.
 */
const HELL_BLOCK = token(
	block(CSS, /^:root\[data-theme='hell'\],\s*\[data-thema-vorschau='hell'\]\s*\{/m)
);
const DUNKEL_GEWAEHLT_BLOCK = token(
	block(CSS, /^:root\[data-theme='dunkel'\],\s*\[data-thema-vorschau='dunkel'\]\s*\{/m)
);
const HELL_GEWAEHLT: Token = { ...HELL, ...HELL_BLOCK };
const DUNKEL_GEWAEHLT: Token = { ...HELL, ...DUNKEL_GEWAEHLT_BLOCK };

function hex(h: string): Rgba {
	let s = h.slice(1);
	if (s.length <= 4) s = s.replace(/./g, (c) => c + c);
	const n = (i: number): number => parseInt(s.slice(i, i + 2), 16) / 255;
	return [n(0), n(2), n(4), s.length === 8 ? n(6) : 1];
}

/** Zerlegt „a, b, c“ auf oberster Ebene (Kommas in Klammern zählen nicht). */
function teile(s: string): string[] {
	const out: string[] = [];
	let tiefe = 0;
	let akt = '';
	for (const c of s) {
		if (c === '(') tiefe++;
		if (c === ')') tiefe--;
		if (c === ',' && tiefe === 0) {
			out.push(akt.trim());
			akt = '';
		} else akt += c;
	}
	out.push(akt.trim());
	return out;
}

/** Farbe eines Werts in einem Thema. */
function farbe(wert: string, t: Token): Rgba {
	const w = wert.trim();
	if (w === 'transparent') return [0, 0, 0, 0];
	if (w.startsWith('#')) return hex(w);
	const v = /^var\((--[a-z0-9-]+)\)$/.exec(w);
	if (v !== null) {
		const name = v[1] ?? '';
		const ziel = t[name];
		if (ziel === undefined) throw new Error(`Token ${name} fehlt`);
		return farbe(ziel, t);
	}
	// Farbsets: light-dark(hell, dunkel), gelesen nach dem Schema des Falls (Schlüssel __schema).
	const ld = /^light-dark\((.*)\)$/.exec(w);
	if (ld !== null) {
		const [hell = '', dunkel = ''] = teile(ld[1] ?? '');
		return farbe(t.__schema === 'dunkel' ? dunkel : hell, t);
	}
	const mix = /^color-mix\(in srgb,(.*)\)$/.exec(w);
	if (mix !== null) {
		const [a = '', b = ''] = teile(mix[1] ?? '');
		const anteil = (x: string): [string, number | null] => {
			const p = /^(.*?)\s+([\d.]+)%$/.exec(x);
			return p === null ? [x, null] : [p[1] ?? '', Number(p[2]) / 100];
		};
		const [fa, pa] = anteil(a);
		const [fb, pb] = anteil(b);
		const p = pa ?? (pb === null ? 0.5 : 1 - pb);
		const ca = farbe(fa, t);
		const cb = farbe(fb, t);
		// Mischung mit vormultipliziertem Alpha, wie color-mix im Browser.
		const alpha = ca[3] * p + cb[3] * (1 - p);
		if (alpha === 0) return [0, 0, 0, 0];
		const k = (x: number, y: number): number => (x * ca[3] * p + y * cb[3] * (1 - p)) / alpha;
		return [k(ca[0], cb[0]), k(ca[1], cb[1]), k(ca[2], cb[2]), alpha];
	}
	throw new Error(`Farbe nicht lesbar: ${w}`);
}

/** Vordergrund über Hintergrund gelegt (Hintergrund wird deckend gemacht). */
function ueber(vorne: Rgba, hinten: Rgba): Rgba {
	const a = vorne[3];
	const k = (x: number, y: number): number => x * a + y * (1 - a);
	return [k(vorne[0], hinten[0]), k(vorne[1], hinten[1]), k(vorne[2], hinten[2]), 1];
}

function leuchtdichte(c: Rgba): number {
	const lin = (x: number): number => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
	return 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
}

/** Ein Token (`--ok`) oder ein ganzer Wert (`color-mix(…)`). */
const wert = (x: string): string => (x.startsWith('--') ? `var(${x})` : x);

/**
 * Kontrast von `vorne` auf Fläche `flaeche` (Token oder Wert); durchscheinende
 * Flächen liegen auf `grund`.
 */
function kontrast(t: Token, vorne: string, flaeche: string, grund = '--card'): number {
	const unten = ueber(farbe(wert(flaeche), t), farbe(wert(grund), t));
	const oben = ueber(farbe(wert(vorne), t), unten);
	const lo = leuchtdichte(oben);
	const lu = leuchtdichte(unten);
	return (Math.max(lo, lu) + 0.05) / (Math.min(lo, lu) + 0.05);
}

/** [vorne, Fläche, Mindestwert, wofür] */
const PAARE: [string, string, number, string][] = [
	['--text', '--bg', 4.5, 'Text auf der Seite'],
	['--text', '--card', 4.5, 'Text auf Karten'],
	['--muted', '--bg', 4.5, 'Nebentext auf der Seite'],
	['--muted', '--card', 4.5, 'Nebentext auf Karten'],
	['--text', '--code-bg', 4.5, 'Code auf Karten'],
	['--text', '--accent-soft', 4.5, 'Text auf gewähltem Knopf'],
	['--accent', '--card', 4.5, 'Links auf Karten'],
	['--accent', '--bg', 4.5, 'Links auf der Seite'],
	[
		'--accent-text',
		'--accent-soft',
		4.5,
		'Aktiver Seitenlink eines Projekts (Akzent auf heller Akzentfläche)'
	],
	['--on-accent', '--accent', 4.5, 'Knopf in Akzentfarbe'],
	['--on-warn', '--warn', 4.5, 'Zähler auf Gelb'],
	['--ok-text', '--card', 4.5, 'Text „in Ordnung“'],
	['--ok-text', '--ok-soft', 4.5, 'Text „in Ordnung“ auf eigener Fläche'],
	['--warn-text', '--card', 4.5, 'Text „wartet“'],
	['--warn-text', '--warn-soft', 4.5, 'Text „wartet“ auf eigener Fläche'],
	['--bad-text', '--card', 4.5, 'Text „Problem“'],
	['--bad-text', '--bad-soft', 4.5, 'Text „Problem“ auf eigener Fläche'],
	['--info-text', '--card', 4.5, 'Text „Hinweis“'],
	['--info-text', '--info-soft', 4.5, 'Text „Hinweis“ auf eigener Fläche'],
	['--text', '--ok-soft', 4.5, 'Text auf grüner Fläche'],
	['--text', '--warn-soft', 4.5, 'Text auf gelber Fläche'],
	['--text', '--bad-soft', 4.5, 'Text auf roter Fläche'],
	['--text', '--info-soft', 4.5, 'Text auf türkiser Fläche (läuft)'],
	['--text', '--done-soft', 4.5, 'Text auf blauer Fläche (Hinweis, Hinweis.svelte)'],
	['--text', '--plan-soft', 4.5, 'Text auf grauer Fläche (neutral)'],
	['--ok', '--card', 3, 'Punkt/Balken „in Ordnung“'],
	['--warn', '--card', 3, 'Punkt/Balken „wartet“'],
	['--bad', '--card', 3, 'Punkt/Balken „Problem“'],
	['--info', '--card', 3, 'Punkt/Balken „läuft“'],
	['--done', '--card', 3, 'Punkt/Balken „Hinweis“'],
	['--fokus', '--card', 3, 'Fokusrahmen auf Karten'],
	['--fokus', '--bg', 3, 'Fokusrahmen auf der Seite']
];

/** [Name, Token, Grundthema für die festgehaltenen Messwerte] */
const THEMEN: [string, Token, 'hell' | 'dunkel'][] = [
	['hell', HELL, 'hell'],
	['dunkel', DUNKEL, 'dunkel'],
	['hell gewählt', HELL_GEWAEHLT, 'hell'],
	['dunkel gewählt', DUNKEL_GEWAEHLT, 'dunkel']
];

describe('Wahl Hell/Dunkel (Etappe 3b): gewählte Themen haben dieselben Werte', () => {
	it('„Dunkel“ gewählt setzt genau die Token des dunklen Systems', () => {
		expect(DUNKEL_GEWAEHLT_BLOCK).toEqual(DUNKEL_NUR_BLOCK);
		expect(Object.keys(DUNKEL_NUR_BLOCK).length).toBeGreaterThan(15);
	});

	it('„Hell“ gewählt setzt keine eigenen Token (nur die Werte aus :root)', () => {
		expect(HELL_BLOCK).toEqual({});
		expect(HELL_GEWAEHLT).toEqual(HELL);
	});

	it('die Blöcke heißen so, wie thema.ts sie setzt, und die Bedienelemente folgen', () => {
		expect(CSS).toMatch(
			/:root\[data-theme='hell'\],\s*\[data-thema-vorschau='hell'\]\s*\{\s*color-scheme: light;/
		);
		expect(CSS).toMatch(
			/:root\[data-theme='dunkel'\],\s*\[data-thema-vorschau='dunkel'\]\s*\{\s*color-scheme: dark;/
		);
	});
});

/** Die Themen der Liste, die jemand wählen kann: alle außer `system`. */
const gewaehlt = THEMEN_DER_WAHL.map((t) => t.wert).filter((w) => w !== 'system' && w !== 'sonne');
/** Der Block eines gewählten Themas in app.css; fehlt er, fällt das auf. */
const blockVon = (wert: string): Token =>
	token(
		block(
			CSS,
			new RegExp(
				`^:root\\[data-theme='${wert}'\\],\\s*\\[data-thema-vorschau='${wert}'\\]\\s*\\{`,
				'm'
			)
		)
	);

/**
 * Etappe S1: Die Prüfungen laufen über die Liste THEMEN aus thema.ts. Jeder
 * Wert außer `system` braucht seinen Block in app.css, und der muss die
 * Kontraste bestehen. Jeder Block außer `hell` (der nimmt die Werte aus :root)
 * setzt genau dieselben Token wie der dunkle Block für das System: Sonst erbte
 * ein späteres Schema ein fehlendes Token still vom hellen.
 */
describe('Themen der Liste (Etappe S1): Block je Wert, Kontrast, dieselben Token', () => {
	it.each(gewaehlt)('„%s“: der Block steht in app.css', (wert) => {
		expect(() => blockVon(wert)).not.toThrow();
	});

	it('ein Wert ohne Block fiele auf', () => {
		expect(() => blockVon('kein-thema-der-liste')).toThrow(/fehlt in app\.css/);
	});

	it.each(gewaehlt)('„%s“: alle Paare erreichen ihren Mindestwert', (wert) => {
		const t: Token = { ...HELL, ...blockVon(wert) };
		const zeilen = PAARE.map(([vorne, flaeche, mindest, wofuer]) => {
			const k = kontrast(t, vorne, flaeche);
			return { paar: `${vorne} auf ${flaeche}`, kontrast: Number(k.toFixed(2)), mindest, wofuer };
		});
		expect(zeilen.filter((z) => z.kontrast < z.mindest)).toEqual([]);
	});

	it.each(gewaehlt.filter((w) => w !== 'hell'))(
		'„%s“: setzt genau die Token des dunklen Blocks für das System',
		(wert) => {
			expect(Object.keys(blockVon(wert)).sort()).toEqual(Object.keys(DUNKEL_NUR_BLOCK).sort());
		}
	);

	it('blockVon findet dieselben Blöcke wie die festen Konstanten', () => {
		expect(blockVon('hell')).toEqual(HELL_BLOCK);
		expect(blockVon('dunkel')).toEqual(DUNKEL_GEWAEHLT_BLOCK);
	});
});

/**
 * Ticket 20, Teil 1: Die Liste in lib/rollen.js sagt, welche Farbrollen es
 * gibt und welche jedes Schema selbst setzen muss. `:root` setzt alle Rollen,
 * die keine Töne sind (die Töne `--ton…` setzt eine Klasse `b-…`). Jeder
 * Schemablock außer `hell` setzt die Rollen je Schema. Die Prüfung läuft über
 * die Liste der Themen: Ein neues Schema, dem eine Rolle fehlt, fällt hier auf,
 * statt den Wert still vom hellen zu erben.
 */
describe('Farbrollen der Liste: jedes Schema setzt die seinen', () => {
	/** Die Rollen, die ein Block nicht setzt. */
	const fehlende = (t: Token, rollen: readonly string[]): string[] =>
		rollen.filter((r) => !(r in t));
	const TON = /^--ton(-soft|-text|-auf)?$/;
	const grundrollen = FARBROLLEN.filter((r) => !TON.test(r));
	const jeSchema: readonly string[] = FARBROLLEN_JE_SCHEMA;

	it(':root setzt jede Farbrolle der Liste außer den Tönen', () => {
		expect(fehlende(HELL, grundrollen)).toEqual([]);
	});

	it('die Töne setzt keine Wurzel, sondern die Klasse b-…', () => {
		expect(FARBROLLEN.filter((r) => TON.test(r) && r in HELL)).toEqual([]);
	});

	it('das dunkle System setzt jede Farbrolle je Schema', () => {
		expect(fehlende(DUNKEL_NUR_BLOCK, jeSchema)).toEqual([]);
	});

	it.each(gewaehlt.filter((w) => w !== 'hell'))(
		'„%s“: der Block setzt jede Farbrolle je Schema',
		(wert) => {
			expect(fehlende(blockVon(wert), jeSchema)).toEqual([]);
		}
	);

	/**
	 * Die Töne der Bedeutungen stehen nicht in der Liste, weil kein Baustein sie
	 * nennt. Ein Schema muss sie trotzdem setzen: je Bedeutung aus bedeutung.ts
	 * den Grundton `--b-<bedeutung>`. Fehlte einer im dunklen Block, erbte das
	 * dunkle Schema still den hellen Ton.
	 */
	const grundtoene = BEDEUTUNGEN.map((b) => `--b-${b}`);

	it(':root setzt den Grundton jeder Bedeutung', () => {
		expect(fehlende(HELL, grundtoene)).toEqual([]);
	});

	it('das dunkle System setzt den Grundton jeder Bedeutung', () => {
		expect(fehlende(DUNKEL_NUR_BLOCK, grundtoene)).toEqual([]);
	});

	it.each(gewaehlt.filter((w) => w !== 'hell'))(
		'„%s“: der Block setzt den Grundton jeder Bedeutung',
		(wert) => {
			expect(fehlende(blockVon(wert), grundtoene)).toEqual([]);
		}
	);

	it('ein fehlender Grundton fiele auf', () => {
		const ohne = Object.fromEntries(
			Object.entries(DUNKEL_NUR_BLOCK).filter(([name]) => name !== '--b-info')
		);
		expect(fehlende(ohne, grundtoene)).toEqual(['--b-info']);
	});

	it('eine fehlende Rolle fiele auf', () => {
		const ohne = Object.fromEntries(
			Object.entries(DUNKEL_NUR_BLOCK).filter(([name]) => name !== '--linie')
		);
		expect(fehlende(ohne, jeSchema)).toEqual(['--linie']);
	});

	it('die Liste je Schema nennt genau die Farbrollen, die der dunkle Block setzt', () => {
		const imBlock = grundrollen.filter((r) => r in DUNKEL_NUR_BLOCK);
		expect([...imBlock].sort()).toEqual([...jeSchema].sort());
	});
});

describe('Kontrast der Token', () => {
	it('liest app.css: Hex, var() und color-mix', () => {
		expect(farbe('var(--flaeche)', HELL)).toEqual([1, 1, 1, 1]);
		expect(farbe('var(--card)', HELL)).toEqual([1, 1, 1, 1]);
		expect(farbe('color-mix(in srgb, #000000 50%, transparent)', HELL)).toEqual([0, 0, 0, 0.5]);
		expect(kontrast({ '--a': '#000000', '--b': '#ffffff' }, '--a', '--b', '--b')).toBeCloseTo(21);
		expect(DUNKEL['--flaeche']).not.toBe(HELL['--flaeche']);
	});

	it.each(THEMEN)('%s: alle Paare erreichen ihren Mindestwert', (thema, t) => {
		const zeilen = PAARE.map(([vorne, flaeche, mindest, wofuer]) => {
			const k = kontrast(t, vorne, flaeche);
			return { paar: `${vorne} auf ${flaeche}`, kontrast: Number(k.toFixed(2)), mindest, wofuer };
		});
		if (process.env.KONTRAST_ZEIGEN) {
			console.log(thema);
			console.table(zeilen);
		}
		expect(zeilen.filter((z) => z.kontrast < z.mindest)).toEqual([]);
	});

	it('gewählte Themen: dieselben Verhältnisse wie das System-Thema', () => {
		const messen = (t: Token): number[] => PAARE.map(([v, f]) => kontrast(t, v, f));
		expect(messen(HELL_GEWAEHLT)).toEqual(messen(HELL));
		expect(messen(DUNKEL_GEWAEHLT)).toEqual(messen(DUNKEL));
	});
});

/**
 * Reihen und „wartet“ (Auflage aus 3a-2, Plan 3a+): Die Werte stehen hier
 * auf zwei Stellen fest, dazu der verlangte Mindestwert (Text 4,5:1, Grafik
 * 3:1), in beiden Themen auf --bg und --card. Fünf Token hat Architektur in
 * 3a+ geändert (plan-3a.toml [plan_3a_plus.kontrast_token]): --warn und
 * --warn-text hell, --reihe-1, --reihe-3, --reihe-7. Ändert sich ein Token,
 * schlägt das Festhalten an; dann neu messen und vorher entscheiden lassen.
 * Prüfbericht (von Architektur freigegeben): --warn hell #c46b06,
 * darum --warn-text auf --warn-soft 5,03 statt 5,07 und --warn auf --bg 3,56
 * statt 3,13.
 *
 * Die Reihen (--reihe-1 … --reihe-10) sind in beiden Themen gleich; sie
 * tragen Balken und Konfetti, also Grafik ab 3:1, auf --bg und auf --card.
 */
const OFFEN: [string, string, number, string, { hell: number; dunkel: number }][] = [
	[
		'--warn-text',
		'--warn-soft',
		4.5,
		'Text „wartet“ auf eigener Fläche',
		{ hell: 5.03, dunkel: 8.14 }
	],
	['--warn', '--bg', 3, 'Punkt/Balken „wartet“ auf der Seite', { hell: 3.56, dunkel: 11.02 }],
	...(
		[
			[4.96, 5.36, 3.43, 3.1],
			[4.08, 4.41, 4.17, 3.77],
			[3.1, 3.35, 5.48, 4.96],
			[4.08, 4.42, 4.17, 3.77],
			[4.7, 5.08, 3.62, 3.27],
			[3.15, 3.41, 5.4, 4.88],
			[3.14, 3.4, 5.42, 4.9],
			[3.77, 4.07, 4.52, 4.09],
			[4.8, 5.19, 3.55, 3.21],
			[4.52, 4.89, 3.77, 3.41]
		] as const
	).flatMap(([hellBg, hellCard, dunkelBg, dunkelCard], i): (typeof OFFEN)[number][] => [
		[
			`--reihe-${String(i + 1)}`,
			'--bg',
			3,
			'Reihe (Balken, Konfetti) auf der Seite',
			{ hell: hellBg, dunkel: dunkelBg }
		],
		[
			`--reihe-${String(i + 1)}`,
			'--card',
			3,
			'Reihe (Balken, Konfetti) auf Karten',
			{ hell: hellCard, dunkel: dunkelCard }
		]
	])
];

describe('Kontrast: Reihen und wartet (Token 3a+, plan-3a.toml [plan_3a_plus.kontrast_token])', () => {
	it.each(THEMEN)('%s: Messwerte von heute festgehalten', (_thema, t, grund) => {
		const ist = OFFEN.map(([vorne, flaeche]) => Number(kontrast(t, vorne, flaeche).toFixed(2)));
		const soll = OFFEN.map(([, , , , w]) => (grund === 'hell' ? w.hell : w.dunkel));
		expect(ist).toEqual(soll);
	});

	for (const [thema, t] of THEMEN) {
		for (const [vorne, flaeche, mindest, wofuer] of OFFEN) {
			const k = kontrast(t, vorne, flaeche);
			const name = `${thema}: ${vorne} auf ${flaeche} ab ${String(mindest)}:1, heute ${k.toFixed(2)}:1 (${wofuer})`;
			it(name, () => {
				expect(k).toBeGreaterThanOrEqual(mindest);
			});
		}
	}
});

/**
 * Bedeutungen in Gebrauch: Die Paare oben nennen die
 * Token; hier stehen die Paare, die die Oberfläche wirklich malt. Die Klassen
 * kommen aus bedeutung.ts (klasse()) und ihre Werte aus app.css (.b-…), die
 * Bausteine unten (Marke, StandHinweis, Ampel mit StatusDot, Widget Stand,
 * Hinweis, ProjektSpalten, Seitenleiste) malen damit:
 *
 * - Ton (--ton) als Punkt, Lampe, Balken, Ring oder Rand: ab 3:1 auf Karte,
 *   Seite, der eigenen Fläche (Punkt in Marke und StandHinweis), der Spalte
 *   in ProjektSpalten und dem gewählten Eintrag der Seitenleiste (Bau-Marke).
 * - Text auf der Fläche (--text, --muted auf --ton-soft): ab 4,5:1.
 * - Textfarbe der Bedeutung (--ton-text aus .b-…; bei info und neutral aus der
 *   Farbreihe): ab 4,5:1 auf Karte, Seite und eigener Fläche.
 *
 * Töne tragen nie Text (eigener Test unten); wer das will, nimmt --ton-text.
 */
const SPALTE = 'color-mix(in srgb, var(--ton-soft) 60%, var(--bg))';

/** [vorne, Fläche, Mindestwert, wo] je Bedeutung; --ton und --ton-soft aus .b-… */
const TON_PAARE: [string, string, number, string][] = [
	['--ton', '--card', 3, 'Punkt, Lampe, Balken, Ring, Widget-Rand auf Karten (StatusDot, Ampel)'],
	['--ton', '--bg', 3, 'Rand und Marke auf der Seite (ProjektSpalten, Seitenleiste)'],
	['--ton', '--ton-soft', 3, 'Punkt in Marke und StandHinweis auf eigener Fläche'],
	['--ton', SPALTE, 3, 'Rand oben an der Spalte (ProjektSpalten)'],
	['--ton', '--accent-soft', 3, 'Bau-Marke auf gewähltem Eintrag (Seitenleiste)'],
	['--text', '--ton-soft', 4.5, 'Wort in Marke, StandHinweis alt, Zahlen im Widget Stand, Hinweis'],
	['--muted', '--ton-soft', 4.5, 'Nebentext auf eigener Fläche (BackupCard, Hinweis)'],
	['--text', SPALTE, 4.5, 'Text in der Spalte (ProjektSpalten)'],
	['--muted', SPALTE, 4.5, 'Anzahl in der Spalte (ProjektSpalten)']
];

/** Einzelne Stellen mit eigener Mischung: [vorne, Fläche, Mindestwert, wo]. */
const STELLEN: [string, string, number, string][] = [
	[
		'--text',
		'color-mix(in srgb, var(--warn) 30%, transparent)',
		4.5,
		'Frist „achtung“ (EintragZeile, AufgabenKasten)'
	],
	[
		'--text',
		'color-mix(in srgb, var(--warn) 10%, transparent)',
		4.5,
		'Zeile „wartet“ (AufgabenKasten, SystemApps)'
	],
	[
		'--text',
		'color-mix(in srgb, var(--ok) 12%, transparent)',
		4.5,
		'Antwort angekommen (AntwortStatus)'
	],
	[
		'--bad-text',
		'color-mix(in srgb, var(--bad) 6%, transparent)',
		4.5,
		'Fehler im Vorgang (VorgangZeile)'
	],
	[
		'color-mix(in srgb, var(--bad-text) 80%, transparent)',
		'--card',
		4.5,
		'fehlende Kopie, Deckkraft 0,8 (BackupCard)'
	],
	['--muted', '--card', 4.5, '„Wie vorgeschlagen“, auch gesperrt (EintragZeile, ohne Deckkraft)'],
	['--on-warn', '--warn', 4.5, 'Zähler auf Gelb (Glocke, Menü, Seitenleiste)'],
	['--accent-text', '--accent-soft', 4.5, 'Zähler „wartet“ in der Seitenleiste']
];

/** Werte von --ton, --ton-soft und --ton-text einer Klasse .b-… aus app.css. */
function bedeutungsToken(b: Bedeutung): Token {
	const t = token(block(CSS, new RegExp(`^\\.${klasse(b)}\\s*\\{`, 'm')));
	if (t['--ton'] === undefined || t['--ton-soft'] === undefined || t['--ton-text'] === undefined) {
		throw new Error(`.${klasse(b)} setzt --ton, --ton-soft und --ton-text nicht`);
	}
	return t;
}

/** Textfarbe einer Bedeutung: --ton-text aus ihrer Klasse, falls sie ihn setzt. */
function textToken(b: Bedeutung): string | null {
	return bedeutungsToken(b)['--ton-text'] === undefined ? null : '--ton-text';
}

interface Zeile {
	paar: string;
	kontrast: number;
	mindest: number;
	wo: string;
}

function inGebrauch(t: Token): Zeile[] {
	const zeile = (
		tt: Token,
		vorne: string,
		flaeche: string,
		mindest: number,
		wo: string,
		vor = ''
	) => ({
		paar: `${vor}${vorne} auf ${flaeche}`,
		kontrast: Number(kontrast(tt, vorne, flaeche).toFixed(2)),
		mindest,
		wo
	});
	const jeBedeutung = BEDEUTUNGEN.flatMap((b) => {
		const tb: Token = { ...t, ...bedeutungsToken(b) };
		const text = textToken(b);
		const textPaare: [string, string, number, string][] =
			text === null
				? []
				: [
						[text, '--card', 4.5, 'Text der Bedeutung auf Karten'],
						[text, '--bg', 4.5, 'Text der Bedeutung auf der Seite'],
						[text, '--ton-soft', 4.5, 'Text der Bedeutung auf eigener Fläche']
					];
		return [...TON_PAARE, ...textPaare].map(([vorne, flaeche, mindest, wo]) =>
			zeile(tb, vorne, flaeche, mindest, wo, `${klasse(b)}: `)
		);
	});
	const stellen = STELLEN.map(([vorne, flaeche, mindest, wo]) =>
		zeile(t, vorne, flaeche, mindest, wo)
	);
	return [...jeBedeutung, ...stellen];
}

/** Quelltext unter src, Leerraum zu einem Leerzeichen. */
const quelle = (...teile: string[]): string =>
	readFileSync(join(import.meta.dirname, ...teile), 'utf8').replace(/\s+/g, ' ');

/** Was die Bausteine malen; ändert sich eine Zeile, gehört das neue Paar oben dazu. */
const BAUSTEINE: [string, string[]][] = [
	[
		'lib/katalog/Marke.svelte',
		[
			'background: var(--ton-soft, var(--plan-soft));',
			'color: var(--text);',
			'background: var(--ton, var(--plan));'
		]
	],
	[
		'lib/katalog/StandHinweis.svelte',
		[
			'color: var(--muted);',
			'color: var(--text); background: var(--ton-soft);',
			'background: var(--ton);'
		]
	],
	['lib/katalog/widgets/Stand.svelte', ['background: var(--ton-soft, var(--plan-soft));']],
	[
		'lib/katalog/Hinweis.svelte',
		[
			'border-left: 4px solid var(--ton, var(--done));',
			'background: var(--ton-soft, var(--done-soft));'
		]
	],
	[
		'lib/components/blocks/Ampel.svelte',
		['<StatusDot bedeutung={r.bedeutung} />', '<StandHinweis']
	],
	[
		'lib/components/ProjektSpalten.svelte',
		[
			'border-top: 0.25rem solid var(--ton, var(--plan));',
			'background: color-mix(in srgb, var(--ton-soft, var(--card)) 60%, var(--bg));'
		]
	],
	['app.css', ['.dot {', 'background: var(--ton, var(--plan));']],
	[
		'lib/components/anstehend/EintragZeile.svelte',
		['.vorschlag { color: var(--muted); }', '.vorschlag:disabled { opacity: 1;']
	]
];

/** Alle Stile der Oberfläche (*.svelte und *.css unter src). */
function stilDateien(ordner: string): string[] {
	return readdirSync(ordner).flatMap((name) => {
		const pfad = join(ordner, name);
		if (statSync(pfad).isDirectory()) return stilDateien(pfad);
		return /\.(svelte|css)$/.test(name) ? [pfad] : [];
	});
}

describe('Kontrast: Bedeutungen in Gebrauch', () => {
	it('jede Bedeutung aus bedeutung.ts hat ihre Klasse mit Ton, Fläche und Textton', () => {
		expect(BEDEUTUNGEN.map((b) => Object.keys(bedeutungsToken(b)).sort())).toEqual(
			BEDEUTUNGEN.map((b) =>
				b === 'wartet'
					? ['--ton', '--ton-auf', '--ton-soft', '--ton-text']
					: ['--ton', '--ton-soft', '--ton-text']
			)
		);
		// Textfarben für jede Bedeutung; info und neutral aus der Farbreihe.
		expect(BEDEUTUNGEN.filter((b) => textToken(b) !== null)).toEqual([...BEDEUTUNGEN]);
		expect(bedeutungsToken('info')['--ton-text']).toBe('var(--grundfarbe-text)');
		expect(bedeutungsToken('neutral')['--ton-text']).toBe('var(--vordergrund-leise)');
	});

	it.each(THEMEN)('%s: alle benutzten Paare erreichen ihren Mindestwert', (thema, t) => {
		const zeilen = inGebrauch(t);
		if (process.env.KONTRAST_ZEIGEN) {
			console.log(`${thema} (in Gebrauch)`);
			console.table(zeilen);
		}
		// Vor den neuen Namen 74 Paare, seit Schritt 1 der Farben mindestens 80 (info und neutral mit Textton).
		expect(zeilen.length).toBeGreaterThanOrEqual(80);
		expect(zeilen.filter((z) => z.kontrast < z.mindest)).toEqual([]);
	});

	it.each(BAUSTEINE)('%s malt mit den geprüften Paaren', (pfad, stellen) => {
		const text = quelle(...pfad.split('/'));
		for (const s of stellen) expect(text).toContain(s);
	});

	it.each(THEMEN)(
		'%s: im Mondsymbol ist der beleuchtete Teil heller als der Schatten, über 3:1',
		(_thema, t, grundthema) => {
			const mond = quelle('lib', 'components', 'kalender', 'Mond.svelte');
			const fuellung = (klasse: string): string => {
				const m = new RegExp(
					`\\.${klasse}\\s*\\{[^}]*fill:\\s*light-dark\\(var\\((--[\\w-]+)\\),\\s*var\\((--[\\w-]+)\\)\\)`
				).exec(mond);
				const name = m?.[grundthema === 'hell' ? 1 : 2];
				if (name === undefined) throw new Error(`.${klasse} ohne fill: light-dark(var(…), var(…))`);
				return name;
			};
			// light-dark() folgt color-scheme; ohne „light dark“ in :root nähme es immer die helle Seite.
			expect(block(CSS, /^:root,\s*\[data-thema-vorschau\]\s*\{/m)).toMatch(
				/color-scheme:\s*light dark;/
			);
			const licht = fuellung('hell');
			const schatten = fuellung('dunkel');
			expect(leuchtdichte(farbe(wert(licht), t))).toBeGreaterThan(
				leuchtdichte(farbe(wert(schatten), t))
			);
			expect(kontrast(t, licht, schatten)).toBeGreaterThanOrEqual(3);
		}
	);

	it('Töne tragen keinen Text: nie color: var(--ok), var(--b-ok) und Co., dafür gibt es --ton-text', () => {
		const ton =
			/(?<![\w-])color\s*[:=]\s*["'{]*\s*var\(--(?:ton|b-(?:ok|laeuft|wartet|problem|info|neutral)|ok|warn|bad|info|done|plan)\s*[,)]/;
		const funde = stilDateien(import.meta.dirname)
			.filter((d) => ton.test(readFileSync(d, 'utf8')))
			.map((d) => relative(import.meta.dirname, d));
		expect(funde).toEqual([]);
	});
});

/**
 * Farbsets (#lib/farbset.ts): Jedes Set schreibt seine Werte als
 * light-dark(hell, dunkel) und wird darum zweimal gemessen, über dem hellen
 * und über dem dunklen Grundthema (gewählt oder vom System, dieselben Werte).
 * Es setzt jede Rolle je Schema, jeden Grundton samt Textton und
 * --schatten-farbe. Für „kontrast“ gilt Text ab 7:1 (WCAG AAA).
 */
const FARBSET_LISTE = FARBSETS.filter((f) => f.wert !== 'standard');
const farbsetBlock = (wert: string): Token =>
	token(
		block(
			CSS,
			new RegExp(
				`^:root\\[data-farbset='${wert}'\\],\\s*\\[data-farbset-vorschau='${wert}'\\]\\s*\\{`,
				'm'
			)
		)
	);
const FARBSET_FAELLE: [string, 'hell' | 'dunkel', Token][] = FARBSET_LISTE.flatMap((f) =>
	(
		[
			['hell', HELL],
			['dunkel', DUNKEL]
		] as const
	).map(([schema, grund]): [string, 'hell' | 'dunkel', Token] => [
		f.wert,
		schema,
		{ ...grund, ...farbsetBlock(f.wert), __schema: schema }
	])
);

describe('Farbsets', () => {
	const pflicht = [
		...FARBROLLEN_JE_SCHEMA,
		...BEDEUTUNGEN.map((b) => `--b-${b}`),
		'--b-ok-text',
		'--b-laeuft-text',
		'--b-wartet-text',
		'--b-problem-text',
		'--schatten-farbe'
	];

	it.each(FARBSET_LISTE)('„$wert“: jede Rolle, jeder Grundton, jeder Wert hell und dunkel', (f) => {
		const t = farbsetBlock(f.wert);
		expect(pflicht.filter((r) => !(r in t))).toEqual([]);
		expect(Object.entries(t).filter(([, w]) => !w.startsWith('light-dark('))).toEqual([]);
	});

	it.each(FARBSET_FAELLE)('„%s“ %s: alle Paare erreichen ihren Mindestwert', (wert, _s, t) => {
		const zu = PAARE.map(([vorne, flaeche, mindest]) => ({
			paar: `${vorne} auf ${flaeche}`,
			k: Number(kontrast(t, vorne, flaeche).toFixed(2)),
			// Der Zähler auf Gelb bleibt bei 4,5:1: ein Ton, der auf Weiß 3:1 hat, trägt keinen dunklen Text mit 7:1.
			mindest: wert === 'kontrast' && mindest === 4.5 && vorne !== '--on-warn' ? 7 : mindest
		})).filter((z) => z.k < z.mindest);
		expect(zu).toEqual([]);
	});

	it.each(FARBSET_FAELLE)('„%s“ %s: Bedeutungen in Gebrauch', (_w, _s, t) => {
		expect(inGebrauch(t).filter((z) => z.kontrast < z.mindest)).toEqual([]);
	});

	it.each(FARBSET_FAELLE)('„%s“ %s: Reihen und wartet ab Mindestwert', (_w, _s, t) => {
		const zu = OFFEN.map(([vorne, flaeche, mindest]) => ({
			paar: `${vorne} auf ${flaeche}`,
			k: Number(kontrast(t, vorne, flaeche).toFixed(2)),
			mindest
		})).filter((z) => z.k < z.mindest);
		expect(zu).toEqual([]);
	});

	it('light-dark wird je Schema gelesen', () => {
		const t: Token = { '--x': 'light-dark(#ffffff, #000000)' };
		expect(farbe('var(--x)', { ...t, __schema: 'hell' })).toEqual([1, 1, 1, 1]);
		expect(farbe('var(--x)', { ...t, __schema: 'dunkel' })).toEqual([0, 0, 0, 1]);
	});

	it('Bewegung aus und die ruhige Vorlage lösen dieselbe Regel aus wie das System', () => {
		const regel = block(CSS, /^:root\[data-bewegung='aus'\] \*,[^{]*\{/m);
		const imSystem = block(
			block(CSS, /@media \(prefers-reduced-motion: reduce\)\s*\{/),
			/^\s*\*,[^{]*\{/m
		);
		expect(regel.replace(/\s+/g, ' ')).toBe(imSystem.replace(/\s+/g, ' '));
		const kopf = /^(:root\[data-bewegung='aus'\] \*,[^{]*)\{/m.exec(CSS)?.[1] ?? '';
		// Ruhige Vorlagen setzen data-ruhig; die Regel nennt keinen Namen einer Vorlage.
		expect(VORLAGEN.some((v) => (v.faehigkeiten as readonly string[]).includes('ruhig'))).toBe(
			true
		);
		for (const teil of ['*', '*::before', '*::after']) {
			expect(kopf).toContain(`:root[data-ruhig] ${teil}`);
		}
		expect(kopf).not.toContain('data-vorlage');
	});
});

/**
 * Gestaltungsvorlagen über jedem Farbset, hell und dunkel: Text, Nebentext und
 * Links auf der Kopfleiste (+layout.svelte, --kopf-flaeche, durchscheinend über
 * der Seite) und, bei einer Vorlage mit Mondbild, auf dem Mond hinter dem
 * Inhalt (Mondbild.svelte). Für „kontrast“ gilt Text ab 7:1 wie oben.
 */
const vorlageBlock = (wert: string): Token =>
	wert === 'standard'
		? {}
		: token(
				block(
					CSS,
					new RegExp(
						`^:root\\[data-vorlage='${wert}'\\],\\s*\\[data-vorlage-vorschau='${wert}'\\]\\s*\\{`,
						'm'
					)
				)
			);
const GESTALT_FAELLE: [string, string, 'hell' | 'dunkel', Token][] = VORLAGEN.flatMap((v) =>
	FARBSETS.flatMap((f) =>
		(['hell', 'dunkel'] as const).map((schema): [string, string, 'hell' | 'dunkel', Token] => [
			v.wert,
			f.wert,
			schema,
			{
				...(schema === 'hell' ? HELL : DUNKEL),
				...(f.wert === 'standard' ? {} : farbsetBlock(f.wert)),
				...vorlageBlock(v.wert),
				__schema: schema
			}
		])
	)
);
const TEXT_AUF: [string, string][] = [
	['--vordergrund', 'Text'],
	['--vordergrund-leise', 'Nebentext'],
	['--grundfarbe', 'Links']
];

/**
 * Kontrast von `vorne` auf dem hellsten Fleck des Monds (Mondbild.svelte): der
 * beleuchtete Teil (--mond) über der Scheibe über der Seite. Schein und Scheibe
 * malen mit --mond und höchstens so kräftig.
 */
function aufDemMond(t: Token, vorne: string): number {
	const mond = quelle('lib', 'components', 'Mondbild.svelte');
	const name = /--mond: (light-dark\(.*?\)\));/.exec(mond)?.[1];
	const scheibe =
		/\.dunkel \{ fill: (color-mix\(in srgb, var\(--mond\) [\d.]+%, transparent\));/.exec(mond)?.[1];
	if (
		name === undefined ||
		scheibe === undefined ||
		!mond.includes('.hell { fill: var(--mond); }') ||
		!mond.includes('filter: drop-shadow(0 0 1.5rem var(--mond));')
	)
		throw new Error('Mondbild.svelte anders gebaut');
	const tm: Token = { ...t, '--mond': name };
	const unten = ueber(
		farbe('var(--mond)', tm),
		ueber(farbe(scheibe, tm), farbe('var(--hintergrund)', tm))
	);
	const lo = leuchtdichte(ueber(farbe(wert(vorne), tm), unten));
	const lu = leuchtdichte(unten);
	return (Math.max(lo, lu) + 0.05) / (Math.min(lo, lu) + 0.05);
}

describe('Gestaltungsvorlagen: Kopfleiste und Mond', () => {
	const mindest = (farbset: string): number => (farbset === 'kontrast' ? 7 : 4.5);

	it.each(GESTALT_FAELLE)(
		'Vorlage „%s“, Farbset „%s“, %s: Text auf der Kopfleiste',
		(_v, f, _s, t) => {
			const zu = TEXT_AUF.map(([vorne, was]) => ({
				was,
				k: Number(kontrast(t, vorne, '--kopf-flaeche', '--hintergrund').toFixed(2))
			})).filter((z) => z.k < mindest(f));
			expect(zu).toEqual([]);
		}
	);

	it.each(GESTALT_FAELLE.filter(([v]) => v === 'mondnacht'))(
		'Vorlage „%s“, Farbset „%s“, %s: Text auf dem Mond',
		(_v, f, _s, t) => {
			const zu = TEXT_AUF.map(([vorne, was]) => ({
				was,
				k: Number(aufDemMond(t, vorne).toFixed(2))
			})).filter((z) => z.k < mindest(f));
			expect(zu).toEqual([]);
		}
	);

	it('der Mond gehört zu genau den Vorlagen mit Fähigkeit mondbild', () => {
		expect(
			VORLAGEN.filter((v) => (v.faehigkeiten as readonly string[]).includes('mondbild')).map(
				(v) => v.wert
			)
		).toEqual(['mondnacht']);
	});

	it('mehr Kontrast, erzwungene Farben und Druck: kein Mond, keine Schatten der Vorlagen', () => {
		const abfrage = '@media (forced-colors: active), (prefers-contrast: more), print';
		expect(quelle('lib', 'components', 'Mondbild.svelte')).toContain(
			`${abfrage} { .mondbild { display: none; } }`
		);
		const regel = token(
			block(
				block(CSS, new RegExp(`${abfrage.replace(/[()]/g, '\\$&')}\\s*\\{`)),
				/:root\[data-vorlage\],\s*\[data-vorlage-vorschau\]\s*\{/
			)
		);
		expect(regel).toEqual({
			'--shadow': 'none',
			'--shadow-hover': 'none',
			'--shadow-gross': 'none',
			'--shadow-bild': 'none',
			'--knopf-schatten': 'none'
		});
	});
});

/**
 * Erzwungene Farben (Windows-Kontrast): Der Browser malt Flächen in Canvas;
 * was einen Zustand nur über background zeigt (Schalter an/aus, gewähltes
 * Segment, markierter Eintrag), bekommt dort Systemfarben.
 */
describe('Erzwungene Farben: Zustand bleibt sichtbar', () => {
	it.each([
		[
			'Schalter.svelte',
			[
				'.daumen { background: CanvasText;',
				".spur[data-state='checked'] { background: Highlight;",
				".daumen[data-state='checked'] { background: HighlightText;"
			]
		],
		[
			'Wahl.svelte',
			[".segment[data-state='checked'] { background: Highlight; color: HighlightText;"]
		],
		[
			'Auswahl.svelte',
			['.eintrag[data-highlighted] { background: Highlight; color: HighlightText;']
		]
	])('%s', (datei, stellen) => {
		const text = quelle('lib', 'katalog', 'grund', datei);
		const ab = text.indexOf('@media (forced-colors: active) {');
		expect(ab).toBeGreaterThan(-1);
		for (const s of stellen) expect(text.slice(ab)).toContain(s);
	});
});

/**
 * Dreiklang-Partner (Farbreihe): --dreiklang-2 und --dreiklang-3 liegen im Farbkreis
 * (OKLCH) 120° und 240° von der Grundfarbe entfernt. Weil einer davon in Rot und einer in
 * Grün oder Gelb liegen kann, wie „problem“ und „ok“, sind sie in der Helligkeit deutlich
 * von den Zustandstönen getrennt: mindestens ABSTAND_L dunkler als der dunkelste oder heller
 * als der hellste von ok, wartet, problem und läuft. So bleibt eine Linie in
 * Partnerfarbe auch bei Rot-Grün-Schwäche von einem Zustand zu unterscheiden. Sie tragen
 * keinen Text; als Teil der Oberfläche brauchen sie 3:1 auf Fläche und Hintergrund.
 */
const ABSTAND_L = 0.15;
function oklch([r, g, b]: Rgba): [number, number, number] {
	const lin = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
	const [R, G, B] = [lin(r), lin(g), lin(b)];
	const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
	const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
	const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
	const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
	const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
	const Bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
	return [L, Math.hypot(A, Bb), ((Math.atan2(Bb, A) * 180) / Math.PI + 360) % 360];
}
/** Abstand zweier Farbtöne im Kreis, 0 bis 180. */
const winkel = (a: number, b: number): number => Math.abs(((a - b + 540) % 360) - 180);
/** Was an einem Schema für die Partner nicht stimmt, als Sätze. */
function dreiklangFehler(t: Token): string[] {
	const f = (n: string): [number, number, number] => oklch(farbe(`var(${n})`, t));
	const [, , hGrund] = f('--grundfarbe');
	const zustand = ['--b-ok', '--b-wartet', '--b-problem', '--b-laeuft'].map((n) => f(n)[0]);
	const fehler: string[] = [];
	for (const [n, soll] of [
		['--dreiklang-2', 120],
		['--dreiklang-3', 240]
	] as const) {
		const [L, , h] = f(n);
		const ab = winkel(h, (hGrund + soll) % 360);
		if (ab > 3) fehler.push(`${n}: Farbton ${ab.toFixed(1)}° neben Grundfarbe + ${String(soll)}°`);
		if (L > Math.min(...zustand) - ABSTAND_L && L < Math.max(...zustand) + ABSTAND_L)
			fehler.push(`${n}: Helligkeit ${L.toFixed(2)} zu nah an den Zustandstönen`);
		for (const fl of ['--flaeche', '--hintergrund']) {
			const k = kontrast(t, n, fl, fl);
			if (k < 3) fehler.push(`${n} auf ${fl}: ${k.toFixed(2)}:1`);
		}
	}
	return fehler;
}

describe('Dreiklang-Partner der Grundfarbe', () => {
	const faelle: [string, Token][] = [
		['hell', HELL],
		['dunkel', DUNKEL],
		['dunkel gewählt', DUNKEL_GEWAEHLT],
		...FARBSET_FAELLE.map(([wert, schema, t]): [string, Token] => [`${wert} ${schema}`, t])
	];

	it.each(faelle)('„%s“: Farbton ±120°, Helligkeit fern der Zustände, 3:1', (_name, t) => {
		expect(dreiklangFehler(t)).toEqual([]);
	});

	it('ein Partner so hell wie „ok“ fiele auf, ebenso einer im falschen Farbton oder ohne Kontrast', () => {
		expect(dreiklangFehler({ ...HELL, '--dreiklang-3': 'var(--b-ok)' })).toContain(
			'--dreiklang-3: Helligkeit 0.58 zu nah an den Zustandstönen'
		);
		expect(
			dreiklangFehler({ ...HELL, '--dreiklang-2': HELL['--dreiklang-3'] ?? '' }).some((s) =>
				s.startsWith('--dreiklang-2: Farbton')
			)
		).toBe(true);
		expect(
			dreiklangFehler({ ...HELL, '--dreiklang-2': 'var(--hintergrund)' }).some((s) =>
				s.startsWith('--dreiklang-2 auf --flaeche:')
			)
		).toBe(true);
	});
});
