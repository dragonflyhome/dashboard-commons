/**
 * Regel „keine freien Farben“ für ganz web/src (Plan 3a, ab 3a-2).
 *
 * Arbeitsteilung, damit nichts doppelt gemeldet wird:
 * - Stylelint (stylelint.config.js) prüft alle Stile: *.css, die
 *   <style>-Blöcke in *.svelte und über postcss-html auch die Attribute
 *   style="…" darin.
 * - Dieser Test prüft, was Stylelint nicht sieht: Markup und Skript in
 *   *.svelte (style:…, fill=, stroke=, Zeichenketten) und *.ts; style="…"
 *   prüft er zur Sicherheit auch.
 *
 * Seit Ticket 20 hält er dort auch die Namen gegen die Liste in
 * lib/rollen.js: Jedes var(--…) und jedes style:--name in Markup und Skript
 * nennt einen Namen, den es gibt. Die Stile selbst prüft die Regel
 * dashboard/bekannte-namen (stilregeln.js); beide lesen dieselbe Liste.
 *
 * Ausgenommen sind die Token-Definitionen (app.css, Stylelint mit
 * Begründung), erzeugte Dateien (ts-rs in lib/vertrag, *.generated.ts) und
 * Tests (*.spec.ts, sie enthalten absichtlich Beispiele).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ALTE_NAMEN, FARBROLLEN, UEBRIGE_NAMEN, VORSILBEN } from './lib/rollen.js';
import { ersatzFuerOrdnung, gehoertDerOrdnung } from './stilregeln.js';

const SRC = import.meta.dirname;

/**
 * Hex-Farben (#abc, #aabbcc, #aabbccdd) und Farbfunktionen, auch color()
 * und device-cmyk() wie in Stylelint. Ein Anker ist keine Farbe (Auflage aus
 * 3a-2): nicht nach href=, nicht hinter einem Pfad (/pc#bad) oder Wort,
 * nicht vor einem Bindestrich oder weiteren Zeichen (#bad-stelle).
 */
const FREIE_FARBE =
	/(?<![\w/.-]|\bhref\s*=\s*["'{`]*)#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|device-cmyk)\s*\(/gi;

/** Farbnamen, die in Stilen vorkommen könnten (ohne transparent, currentColor, inherit). */
const FARBNAMEN =
	'white|black|red|green|blue|yellow|orange|gray|grey|silver|gold|purple|pink|navy|teal|lime|maroon|olive|aqua|fuchsia|cyan|magenta|brown|beige|ivory|tomato|crimson|coral|salmon|violet|indigo|turquoise';

/**
 * Farbnamen nur dort, wo sie Farbe sind: in style="…", style:x="…",
 * style:x={'…'} oder style:x={"…"}, fill="…", fill={"…"} und stroke=… ebenso.
 * Im Fließtext wäre „red“ kein Fehler.
 */
const FARBNAME_IM_MARKUP = new RegExp(
	`(?:\\bstyle(?::[a-z-]+)?|\\bfill|\\bstroke)\\s*=\\s*(?:\\{?"[^"]*?|\\{?'[^']*?)\\b(${FARBNAMEN})\\b`,
	'gi'
);

function dateien(ordner: string): string[] {
	return readdirSync(ordner).flatMap((name) => {
		const pfad = join(ordner, name);
		if (statSync(pfad).isDirectory()) {
			return pfad.endsWith(`${sep}lib${sep}vertrag`) ? [] : dateien(pfad);
		}
		if (/\.(spec|test)\.ts$/.test(name) || name.endsWith('.generated.ts')) return [];
		return /\.(svelte|ts)$/.test(name) ? [pfad] : [];
	});
}

/** Stile prüft Stylelint; übrig bleiben Markup und Skript (Zeilen bleiben gleich). */
function ohneStilbloecke(text: string): string {
	return text.replace(/<style[^>]*>[\s\S]*?<\/style>/g, (block) => block.replace(/[^\n]/g, ' '));
}

/** Funde mit Zeile: „3: #fff“. */
function freieFarben(text: string): string[] {
	const zeile = (i: number): number => text.slice(0, i).split('\n').length;
	return [
		...[...text.matchAll(FREIE_FARBE)].map((m) => `${String(zeile(m.index))}: ${m[0]}`),
		...[...text.matchAll(FARBNAME_IM_MARKUP)].map(
			(m) => `${String(zeile(m.index))}: ${String(m[1])}`
		)
	];
}

const BEKANNT = new Set<string>([...FARBROLLEN, ...UEBRIGE_NAMEN]);
const ALT = new Map<string, string>(ALTE_NAMEN);
const EXTERN = '--extern-';
/** Die eine Stelle, die einen Namen zusammensetzt: Sie bildet die nummerierten Reihen. */
const DARF_ZUSAMMENSETZEN = join('lib', 'reihen.ts');

/**
 * Was das Markup selbst setzt, mit der Stelle im Text: jedes `style:--name`
 * und jede Deklaration `--name:` in einem `style="…"`, auch die zweite und
 * dritte im selben Attribut. Erst wird der ganze Wert des Attributs gegriffen,
 * dann darin gesucht.
 */
function gesetzteNamen(text: string): { name: string; stelle: number }[] {
	const gesetzt: { name: string; stelle: number }[] = [];
	for (const m of text.matchAll(/\bstyle:(--[\w-]+)/g)) {
		gesetzt.push({ name: m[1] ?? '', stelle: m.index });
	}
	for (const attribut of text.matchAll(/\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
		const wert = attribut[1] ?? attribut[2] ?? '';
		const beginn = attribut.index + attribut[0].indexOf(wert);
		for (const m of wert.matchAll(/(?<![\w-])(--[\w-]+)\s*:/g)) {
			gesetzt.push({ name: m[1] ?? '', stelle: beginn + m.index });
		}
	}
	return gesetzt.sort((a, b) => a.stelle - b.stelle);
}

/**
 * Die eigenen Namen einer Datei: was ihr Stil deklariert und was ihr Markup
 * über style:--name setzt. Ein Name der Farbordnung ist nie ein eigener, und
 * eine externe Vorgabe zählt nur aus einem Stilblock.
 */
function eigeneNamen(ganz: string): Set<string> {
	const eigene = new Set<string>();
	for (const stil of ganz.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) {
		for (const m of (stil[1] ?? '').matchAll(/(?<![\w-])(--[\w-]+)\s*:/g)) {
			const name = m[1] ?? '';
			if (name.startsWith(EXTERN) || !gehoertDerOrdnung(name)) eigene.add(name);
		}
	}
	for (const { name } of gesetzteNamen(ohneStilbloecke(ganz))) {
		if (!name.startsWith(EXTERN) && !gehoertDerOrdnung(name)) eigene.add(name);
	}
	return eigene;
}

/**
 * Funde zu Namen in Markup und Skript, mit Zeile: „3: …“. `text` ist die Datei
 * ohne Stilblöcke, `ganz` die ganze Datei (für ihre eigenen Namen), `pfad` ihr
 * Ort unter web/src.
 */
function namensfunde(text: string, ganz = text, pfad = ''): string[] {
	const zeile = (i: number): number => text.slice(0, i).split('\n').length;
	const eigene = eigeneNamen(ganz);
	const funde: string[] = [];
	const melde = (i: number, satz: string): void => {
		funde.push(`${String(zeile(i))}: ${satz}`);
	};
	// Was das Markup selbst setzt: nie eine externe Vorgabe, nie einen Namen der Farbordnung.
	for (const { name, stelle } of gesetzteNamen(text)) {
		if (name.startsWith(EXTERN)) {
			melde(
				stelle,
				`${name} setzt das Markup; im Stil des Bausteins deklarieren und per Klasse wählen`
			);
		} else if (gehoertDerOrdnung(name)) {
			melde(stelle, `${name} gehört zur Farbordnung; nimm ${ersatzFuerOrdnung(name)}`);
		}
	}
	for (const m of text.matchAll(/\bvar\(\s*([^\s,)]*)/gi)) {
		const name = m[1] ?? '';
		if (!name.startsWith('--')) continue;
		if (!/^--[\w-]+$/.test(name)) {
			if (pfad !== DARF_ZUSAMMENSETZEN) melde(m.index, `${name} ist ein zusammengesetzter Name`);
			continue;
		}
		if (BEKANNT.has(name) || eigene.has(name)) continue;
		const ersatz = ALT.get(name);
		if (ersatz !== undefined) melde(m.index, `${name} ist ein alter Name; neu: ${ersatz}`);
		else if (name.startsWith(EXTERN)) {
			melde(m.index, `${name} ist in dieser Datei nicht im Stil deklariert`);
		} else if (name.startsWith('--b-')) {
			melde(m.index, `${name} steht nur in app.css; nimm ${ersatzFuerOrdnung(name)}`);
		} else if (!VORSILBEN.some((v) => name.startsWith(v))) {
			melde(m.index, `${name} gibt es nicht`);
		}
	}
	return funde;
}

describe('Namen in Markup und Skript (Ticket 20, Teil 1)', () => {
	const ohneZeile = (funde: string[]): string[] => funde.map((f) => f.slice(f.indexOf(' ') + 1));

	it('lässt Namen der Liste, Vorsilben und eigene Namen der Datei durch', () => {
		const svelte =
			'<table style:--tabelle-min="{breite}rem" style="--rand: 2px; color: var(--vordergrund)"></table>\n' +
			'<path fill="var(--reihe-3)" stroke={`var(--linie)`} style:--ton="var(--reihe-2)" />\n' +
			'<i style:color={\'var(--tabelle-min)\'} style:width="var(--rand, var(--eigen))"></i>\n' +
			'<style>\n\ti { --eigen: var(--radius); }\n</style>';
		expect(namensfunde(ohneStilbloecke(svelte), svelte)).toEqual([]);
		expect(
			namensfunde("const ton = 'var(--ton)'; const breite = `var(--bits-select-anchor-width)`;")
		).toEqual([]);
	});

	it.each([
		[
			'unbekannter Name in style:',
			'<i style:color="var(--gibt-es-nicht)"></i>',
			'--gibt-es-nicht gibt es nicht'
		],
		['Tippfehler in fill', '<path fill="var(--text-farbe)" />', '--text-farbe gibt es nicht'],
		['im Rückfallwert', '<path stroke="var(--linie, var(--danger))" />', '--danger gibt es nicht'],
		['in einer Zeichenkette im Skript', "const farbe = 'var(--falsch)';", '--falsch gibt es nicht'],
		[
			'alter Name',
			'<i style="color: var(--text)"></i>',
			'--text ist ein alter Name; neu: --vordergrund'
		],
		[
			'alter Ton',
			'<path fill="var(--ok)" />',
			'--ok ist ein alter Name; neu: Klasse b-ok mit --ton'
		],
		[
			'Ton der Bedeutungen',
			"const ton = 'var(--b-ok-soft)';",
			'--b-ok-soft steht nur in app.css; nimm Klasse b-ok mit --ton-soft'
		],
		[
			'eigener Name aus einer anderen Datei',
			'<i style:width="var(--tabelle-min)"></i>',
			'--tabelle-min gibt es nicht'
		]
	])('weist ab: %s', (_name, code, satz) => {
		expect(ohneZeile(namensfunde(code))).toEqual([satz]);
	});

	it('weist eine externe Vorgabe im Markup ab, in jeder Form', () => {
		const stil =
			'\n<style>\n\t.k { --extern-osten: var(--reihe-3); /* extern: Quelle */ }\n</style>';
		const funde = (markup: string): string[] =>
			ohneZeile(namensfunde(ohneStilbloecke(markup + stil), markup + stil));
		expect(funde('<i style:--extern-osten={farbe}></i>')).toEqual([
			'--extern-osten setzt das Markup; im Stil des Bausteins deklarieren und per Klasse wählen'
		]);
		expect(funde('<i style="--extern-osten: var(--reihe-1)"></i>')).toHaveLength(1);
		// Im Stil deklariert, darf das Markup sie nennen; ohne Deklaration nicht.
		expect(funde('<path fill="var(--extern-osten)" />')).toEqual([]);
		expect(ohneZeile(namensfunde('<path fill="var(--extern-westen)" />'))).toEqual([
			'--extern-westen ist in dieser Datei nicht im Stil deklariert'
		]);
	});

	it('liest jede Deklaration in einem style="…", nicht nur die erste', () => {
		// Die zweite ist eine externe Vorgabe: Sie fällt auf.
		expect(ohneZeile(namensfunde('<i style="--a: 1; --extern-x: 2"></i>'))).toEqual([
			'--extern-x setzt das Markup; im Stil des Bausteins deklarieren und per Klasse wählen'
		]);
		// Die zweite ist ein eigener Name: Er gilt in der Datei als deklariert.
		const svelte =
			'<i style="--a: 1px; --b: 2px"></i>\n<b style:width="calc(var(--a) + var(--b))"></b>';
		expect(namensfunde(svelte)).toEqual([]);
		expect(
			ohneZeile(
				namensfunde("<i style='--a: 1px; --b-ok: var(--reihe-2); --linie: var(--reihe-3)'></i>")
			)
		).toEqual([
			'--b-ok gehört zur Farbordnung; nimm Klasse b-ok mit --ton',
			'--linie gehört zur Farbordnung; nimm einen eigenen Namen, dessen Wert die Farbordnung nennt'
		]);
	});

	it('sieht Namen in einem Einschub und neben einem Einschub', () => {
		expect(
			ohneZeile(namensfunde("<i style:color={aktiv ? 'var(--ok)' : 'var(--linie)'}></i>"))
		).toEqual(['--ok ist ein alter Name; neu: Klasse b-ok mit --ton']);
		expect(ohneZeile(namensfunde('<i style="color: {x}; background: var(--falsch)"></i>'))).toEqual(
			['--falsch gibt es nicht']
		);
	});

	it('weist ab, wenn das Markup einen Namen der Farbordnung setzt', () => {
		expect(ohneZeile(namensfunde('<i style:--b-ok="var(--reihe-6)"></i>'))).toEqual([
			'--b-ok gehört zur Farbordnung; nimm Klasse b-ok mit --ton'
		]);
		expect(ohneZeile(namensfunde('<i style:--linie="var(--reihe-6)"></i>'))).toHaveLength(1);
		expect(namensfunde('<i style:--ton="var(--reihe-6)"></i>')).toEqual([]);
	});

	it('weist zusammengesetzte Namen ab, außer an der einen Stelle für die Reihen', () => {
		const code = 'const farbe = `var(--reihe-${String(i + 1)})`;';
		expect(ohneZeile(namensfunde(code))).toEqual([
			'--reihe-${String(i ist ein zusammengesetzter Name'
		]);
		expect(namensfunde(code, code, DARF_ZUSAMMENSETZEN)).toEqual([]);
		expect(namensfunde("const x = 'var(--' + name + ')';")).toHaveLength(1);
	});

	it('nennt die Zeile des Fundes und überlässt <style> der Stil-Prüfung', () => {
		const svelte =
			'<p>x</p>\n<style>\n\tp { color: var(--falsch); }\n</style>\n<i style="color: var(--falsch)"></i>';
		expect(namensfunde(ohneStilbloecke(svelte), svelte)).toEqual(['5: --falsch gibt es nicht']);
	});

	it('ganz web/src nennt in Markup und Skript nur Namen, die es gibt', () => {
		const funde = dateien(SRC).flatMap((pfad) => {
			const ganz = readFileSync(pfad, 'utf8');
			const text = pfad.endsWith('.svelte') ? ohneStilbloecke(ganz) : ganz;
			return namensfunde(text, ganz, relative(SRC, pfad)).map((f) => `${relative(SRC, pfad)}:${f}`);
		});
		expect(funde).toEqual([]);
	});
});

describe('keine freien Farben', () => {
	it('erkennt Hex, Farbfunktionen und Farbnamen in Stil-Attributen', () => {
		expect(
			freieFarben(
				'<a style="color: #fff"></a><b style:background="rgb(1 2 3)"></b>\n<path fill="red" stroke="hsla(0, 0%, 0%, 1)" /><i style:color={\'white\'}></i>'
			).map((f) => f.slice(f.indexOf(' ') + 1))
		).toEqual(['#fff', 'rgb(', 'hsla(', 'red', 'white']);
	});

	it('erkennt color(), device-cmyk() und Farbnamen in fill={"…"} (Auflage aus 3a-2)', () => {
		expect(
			freieFarben(
				'<b style:color="color(srgb 1 0 0)"></b><i style="color: device-cmyk(0 0 0 1)"></i>\n<path fill={"red"} stroke={"#abc"} /><u style:background={"navy"}></u>'
			).map((f) => f.slice(f.indexOf(' ') + 1))
		).toEqual(['color(', 'device-cmyk(', '#abc', 'red', 'navy']);
	});

	it('Anker wie #bad sind keine Farbe, auch nicht mit Pfad oder in href={…}', () => {
		expect(
			freieFarben(
				"<a href=\"#bad\">x</a><a href='#add'>y</a><a href={'#fade'}>z</a><a href={`#cafe`}>w</a>\nconst ziel = `/pc#bad`; const z2 = resolve('/') + '/anstehend#dead-beef';"
			)
		).toEqual([]);
		// Dieselben Buchstaben als Farbe bleiben ein Fund.
		expect(freieFarben('<i style="color: #bad"></i>')).toEqual(['1: #bad']);
	});

	it('lässt Token, Anker, Importe und Wörter im Text in Ruhe', () => {
		expect(
			freieFarben(
				'<a style:color="var(--accent)" href=\'#ziel\'>red</a><path fill="currentColor" stroke="none" />\nimport x from \'#lib/zeit\''
			)
		).toEqual([]);
	});

	it('überlässt <style> der Stil-Prüfung (Stylelint)', () => {
		const svelte = '<p>x</p>\n<style>\n\tp { color: #fff; }\n</style>\n<i style="color: #000"></i>';
		expect(freieFarben(ohneStilbloecke(svelte))).toEqual(['5: #000']);
	});

	it('ganz web/src nutzt nur Token', () => {
		const funde = dateien(SRC).flatMap((pfad) => {
			const text = readFileSync(pfad, 'utf8');
			return freieFarben(pfad.endsWith('.svelte') ? ohneStilbloecke(text) : text).map(
				(f) => `${relative(SRC, pfad)}:${f}`
			);
		});
		expect(funde).toEqual([]);
	});
});
