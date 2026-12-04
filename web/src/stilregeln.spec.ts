/**
 * Die beiden Namensregeln (src/stilregeln.js, Ticket 20, Teil 1), je Fall ein
 * kleines Stück CSS: Ein Name, den es nicht gibt, wird abgewiesen, auch im
 * Rückfallwert und in color-mix; ein alter Name ist ein Hinweis mit dem neuen
 * Namen. Dazu die Liste selbst (src/lib/rollen.js) gegen app.css.
 */
import { readFileSync } from 'node:fs';
import stylelint from 'stylelint';
import { describe, expect, it } from 'vitest';
import config from '../stylelint.config.js';
import {
	ALTE_NAMEN,
	FARBROLLEN,
	FARBROLLEN_JE_SCHEMA,
	MASS_NAMEN,
	UEBRIGE_NAMEN,
	VORSILBEN
} from './lib/rollen.js';
import { FARBNAMEN, festeFarbenIn, namenIn } from './stilregeln.js';

const BEKANNT = 'dashboard/bekannte-namen';
const ALT = 'dashboard/alte-namen';
const FEST = 'dashboard/feste-farbe';
const FORM = '--extern-<name>: <wert>; /* extern: <Herkunft> */';

interface Fund {
	regel: string;
	stufe: string;
	text: string;
}

async function funde(code: string, datei = 'probe.css', einstellung = config): Promise<Fund[]> {
	const { results } = await stylelint.lint({ code, codeFilename: datei, config: einstellung });
	return results.flatMap((r) =>
		r.warnings.map((w) => ({ regel: w.rule, stufe: w.severity, text: w.text }))
	);
}

/** Nur die Funde der beiden Namensregeln. */
async function namensfunde(code: string, datei = 'probe.css'): Promise<Fund[]> {
	return (await funde(code, datei)).filter((f) => f.regel === BEKANNT || f.regel === ALT);
}

describe('Namen in einem Wert', () => {
	it('findet jeden Namen, auch verschachtelt', () => {
		expect(namenIn('1px solid var(--linie)')).toEqual(['--linie']);
		expect(namenIn('var(--a, var(--b, VAR(--c)))')).toEqual(['--a', '--b', '--c']);
		expect(namenIn('color-mix(in srgb, var(--ton) 10%, var( --flaeche ))')).toEqual([
			'--ton',
			'--flaeche'
		]);
		expect(namenIn('calc(1rem + 2px)')).toEqual([]);
	});
});

describe('Regel dashboard/bekannte-namen', () => {
	it.each([
		['unbekannter Name', 'a { color: var(--gibt-es-nicht); }', '--gibt-es-nicht'],
		['Tippfehler bei einer Schriftgröße', 'a { color: var(--text-farbe); }', '--text-farbe'],
		['im Rückfallwert', 'a { color: var(--vordergrund, var(--danger)); }', '--danger'],
		[
			'in color-mix',
			'a { background: color-mix(in srgb, var(--falsch) 10%, transparent); }',
			'--falsch'
		],
		['in einer Kurzform', 'a { border: 1px solid var(--rand); }', '--rand'],
		['eigener Name aus einer anderen Datei', 'a { fill: var(--zeichen); }', '--zeichen'],
		[
			'eigener Name, dessen Wert einen unbekannten Namen nennt',
			'a { --zeichen: var(--falsch); fill: var(--zeichen); }',
			'--falsch'
		]
	])('weist ab: %s', async (_name, code, name) => {
		const f = await namensfunde(code);
		expect(f).toHaveLength(1);
		expect(f[0]?.regel).toBe(BEKANNT);
		expect(f[0]?.stufe).toBe('error');
		expect(f[0]?.text.startsWith('Stil: ')).toBe(true);
		expect(f[0]?.text).toContain(`„${name}“`);
	});

	it.each([
		['--b-ok', 'Klasse b-ok mit --ton.'],
		['--b-ok-soft', 'Klasse b-ok mit --ton-soft.'],
		['--b-wartet-text', 'Klasse b-wartet mit --ton-text.'],
		['--b-wartet-auf', 'Klasse b-wartet mit --ton-auf.']
	])('weist einen Ton der Bedeutungen ab und nennt den Ersatz: %s', async (name, ersatz) => {
		const f = await namensfunde(`a { color: var(${name}); }`);
		expect(f.map((x) => x.regel)).toEqual([BEKANNT]);
		expect(f[0]?.text).toContain(ersatz);
	});

	it('lässt jeden Namen der Liste und die Vorsilben durch', async () => {
		const zeilen = [...FARBROLLEN, ...UEBRIGE_NAMEN, '--reihe-3', '--bits-select-anchor-width']
			.map((n, i) => `.k${String(i)} { margin: var(${n}); }`)
			.join('\n');
		expect(await namensfunde(zeilen)).toEqual([]);
	});

	it('lässt eigene Namen durch, die in derselben Datei deklariert sind', async () => {
		expect(
			await funde(`.zeichen {
	--zeichen: var(--reihe-3);
	--zeichen-leise: color-mix(in srgb, var(--zeichen) 40%, var(--flaeche));
	fill: var(--zeichen);
	stroke: var(--zeichen-leise, var(--linie));
}`)
		).toEqual([]);
	});

	it('kennt eigene Namen aus dem Markup einer Svelte-Datei', async () => {
		const svelte = (stil: string): string =>
			`<table style:--tabelle-min="{breite}rem" style="--rand: 2px"></table>\n<style>\n${stil}\n</style>`;
		expect(
			await funde(
				svelte('table { min-width: var(--tabelle-min, 0); padding: var(--rand); }'),
				'x.svelte'
			)
		).toEqual([]);
		expect(
			(await namensfunde(svelte('table { min-width: var(--tabelle-max); }'), 'x.svelte')).map(
				(f) => f.regel
			)
		).toEqual([BEKANNT]);
	});

	it.each([
		['--b-ok', 'Klasse b-ok mit --ton.'],
		['--b-wartet-soft', 'Klasse b-wartet mit --ton-soft.'],
		['--ok', 'Klasse b-ok mit --ton.'],
		['--linie', 'einen eigenen Namen'],
		['--bg', 'einen eigenen Namen'],
		['--reihe-3', 'einen eigenen Namen']
	])('weist ab: eine Datei setzt %s neu', async (name, ersatz) => {
		const f = await namensfunde(`.karte { ${name}: var(--reihe-6); }`);
		expect(f.map((x) => x.regel)).toEqual([BEKANNT]);
		expect(f[0]?.text).toContain(`„${name}“ gehört zur Farbordnung`);
		expect(f[0]?.text).toContain(ersatz);
	});

	it('ein neu gesetzter Ton der Bedeutungen gilt nicht als eigener Name', async () => {
		const f = await namensfunde('.karte { --b-ok: var(--reihe-6); color: var(--b-ok); }');
		expect(f.map((x) => x.regel)).toEqual([BEKANNT, BEKANNT]);
	});

	it('einen Ton darf ein Baustein für sich setzen', async () => {
		expect(
			await funde(
				'.karte { --ton: var(--reihe-2); --ton-soft: var(--flaeche); color: var(--ton); }'
			)
		).toEqual([]);
	});

	it('ein eigener Name mit festem Farbwert bleibt ein fester Farbwert', async () => {
		const regeln = (await funde('a { --zeichen: #b8322a; fill: var(--zeichen); }')).map(
			(f) => f.regel
		);
		expect(regeln).toContain(FEST);
		expect(regeln).not.toContain(BEKANNT);
	});

	describe('externe Vorgabe', () => {
		const mit = (deklaration: string, nutzung = 'fill: var(--extern-osten);'): string =>
			`.zeichen {\n\t${deklaration}\n\t${nutzung}\n}`;

		it('geht durch: in der Datei deklariert, Herkunft hinter dem Semikolon', async () => {
			const code = mit('--extern-osten: #b8322a; /* extern: Farbe des Ostens nach Quelle */');
			expect(await namensfunde(code)).toEqual([]);
			// Die eine Ausnahme von dashboard/feste-farbe: Mit Herkunft geht der feste Wert ganz durch.
			expect(await funde(code)).toEqual([]);
		});

		it('geht im Kern ganz durch, wenn der Wert die Farbreihe nennt', async () => {
			expect(
				await funde(
					mit('--extern-osten: var(--reihe-3); /* extern: Farbe des Ostens nach Quelle */')
				)
			).toEqual([]);
		});

		it('weist ab: das Markup setzt sie über style:, je Treffer einmal', async () => {
			const svelte =
				'<div class="k" style:--extern-osten={farbe}></div>\n<p style="margin: 0"></p>\n' +
				'<style>\n.k { fill: var(--extern-osten); }\n</style>\n<style>\n.l { margin: 0; }\n</style>';
			const f = await namensfunde(svelte, 'x.svelte');
			const markup = f.filter((x) => x.text.includes('per Klasse wählen'));
			expect(markup).toHaveLength(1);
			expect(markup[0]?.text.startsWith('Stil: ')).toBe(true);
			// Im Stil gilt der Name damit nicht als deklariert.
			expect(f.filter((x) => x.text.includes('nicht deklariert'))).toHaveLength(1);
			expect(f).toHaveLength(2);
			// Der Fund zeigt auf die Zeile im Markup, nicht auf den Stilblock.
			const { results } = await stylelint.lint({
				code: `<p></p>\n${svelte}`,
				codeFilename: 'x.svelte',
				config
			});
			const zeilen = results.flatMap((r) =>
				r.warnings.filter((w) => w.text.includes('per Klasse wählen')).map((w) => w.line)
			);
			expect(zeilen).toEqual([2]);
		});

		it('weist ab: das Markup deklariert sie in style="…"', async () => {
			const svelte =
				'<div class="k" style="--extern-osten: var(--reihe-3)"></div>\n<style>\n.k { fill: var(--extern-osten); }\n</style>';
			const f = await namensfunde(svelte, 'x.svelte');
			expect(f.filter((x) => x.text.includes('per Klasse wählen'))).toHaveLength(1);
			expect(f.filter((x) => x.text.includes('nicht deklariert'))).toHaveLength(1);
		});

		it.each([
			['ohne Kommentar', '--extern-osten: #b8322a;'],
			['mit leerem Kommentar', '--extern-osten: #b8322a; /* extern: */'],
			['mit anderem Kommentar', '--extern-osten: #b8322a; /* Farbe des Ostens */'],
			['Kommentar vor dem Semikolon', '--extern-osten: #b8322a /* extern: Quelle */;'],
			['Kommentar erst in der nächsten Zeile', '--extern-osten: #b8322a;\n\t/* extern: Quelle */']
		])('weist ab: Herkunft fehlt, %s', async (_name, deklaration) => {
			const f = await namensfunde(mit(deklaration));
			expect(f.map((x) => x.regel)).toEqual([BEKANNT]);
			expect(f[0]?.text).toContain('„--extern-osten“');
			expect(f[0]?.text).toContain(FORM);
		});

		it.each([
			['color', 'color: var(--extern-osten);'],
			['outline', 'outline: 2px solid var(--extern-osten);'],
			['outline-color', 'outline-color: var(--extern-osten);']
		])('weist ab: in %s', async (eigenschaft, nutzung) => {
			const f = await namensfunde(mit('--extern-osten: #b8322a; /* extern: Quelle */', nutzung));
			expect(f.map((x) => x.regel)).toEqual([BEKANNT]);
			expect(f[0]?.text).toContain(`„${eigenschaft}“`);
		});

		it.each([
			['text-decoration-color', 'text-decoration-color: var(--extern-osten);'],
			['-webkit-text-fill-color', '-webkit-text-fill-color: var(--extern-osten);'],
			['caret-color', 'caret-color: var(--extern-osten);']
		])('weist ab: in %s', async (eigenschaft, nutzung) => {
			const f = await namensfunde(mit('--extern-osten: #b8322a; /* extern: Quelle */', nutzung));
			expect(f.map((x) => x.regel)).toEqual([BEKANNT]);
			expect(f[0]?.text).toContain(`„${eigenschaft}“`);
		});

		it('weist ab: über einen Zwischennamen in einer Text-Eigenschaft', async () => {
			const code = (nutzung: string): string =>
				`.z {\n\t--extern-osten: #b8322a; /* extern: Quelle */\n\t--zeichen: var(--extern-osten);\n\t--zeichen-leise: color-mix(in srgb, var(--zeichen) 40%, var(--flaeche));\n\t${nutzung}\n}`;
			// Eine Stufe und zwei Stufen.
			for (const [name, nutzung] of [
				['--zeichen', 'color: var(--zeichen);'],
				['--zeichen-leise', 'outline-color: var(--zeichen-leise);'],
				['--zeichen-leise', 'caret-color: var(--linie, var(--zeichen-leise));']
			] as const) {
				const f = await namensfunde(code(nutzung));
				expect(f.map((x) => x.regel)).toEqual([BEKANNT]);
				expect(f[0]?.text).toContain(`„${name}“ führt zu einer externen Vorgabe`);
			}
			// Als Fläche oder Füllung darf der Zwischenname stehen.
			expect(await funde(code('fill: var(--zeichen); background: var(--zeichen-leise);'))).toEqual(
				[]
			);
		});

		it.each([
			['--ton-text', 'var(--extern-osten)', 'color: var(--ton-text);', '--extern-osten'],
			['--ton', 'var(--extern-osten)', 'outline-color: var(--ton);', '--extern-osten'],
			// Über einen Zwischennamen und ganz ohne Nutzung in der Datei: Ein Kind färbt damit.
			['--ton-text', 'var(--zeichen)', '--zeichen: var(--extern-osten);', '--zeichen'],
			[
				'--linie',
				'color-mix(in srgb, var(--extern-osten) 50%, var(--flaeche))',
				'',
				'--extern-osten'
			]
		])(
			'weist ab: der bekannte Name %s bekommt eine externe Vorgabe',
			async (name, wert, rest, ueber) => {
				const f = await namensfunde(
					`.z {\n\t--extern-osten: #b8322a; /* extern: Quelle */\n\t${name}: ${wert};\n\t${rest}\n}`
				);
				const sperre = f.filter((x) => x.text.includes('Bekannte Namen tragen nie'));
				expect(sperre).toHaveLength(1);
				expect(sperre[0]?.text).toContain(`„${name}“`);
				expect(sperre[0]?.text).toContain(`über „${ueber}“`);
				expect(sperre[0]?.stufe).toBe('error');
			}
		);

		it('ein Ton aus der Farbordnung bleibt frei', async () => {
			expect(
				await namensfunde(
					'.z { --extern-osten: #b8322a; /* extern: Quelle */ --ton-text: var(--reihe-2); color: var(--ton-text); fill: var(--extern-osten); }'
				)
			).toEqual([]);
		});

		it('die Text-Sperre bleibt ein Fehler, wo die Regel nur ein Hinweis ist', async () => {
			const hinweis = {
				...config,
				rules: { ...config.rules, [BEKANNT]: [true, { severity: 'warning' }] }
			};
			const stufen = async (nutzung: string): Promise<string[]> =>
				(
					await funde(
						`.z {\n\t--extern-osten: #b8322a; /* extern: Quelle */\n\t--zeichen: var(--extern-osten);\n\t${nutzung}\n}`,
						'probe.css',
						hinweis
					)
				)
					.filter((f) => f.regel === BEKANNT)
					.map((f) => f.stufe);
			expect(await stufen('color: var(--extern-osten);')).toEqual(['error']);
			expect(await stufen('outline-color: var(--zeichen);')).toEqual(['error']);
			expect(await stufen('--ton-text: var(--zeichen);')).toEqual(['error']);
			// Ein unbekannter Name bleibt dort ein Hinweis.
			expect(await stufen('fill: var(--gibt-es-nicht);')).toEqual(['warning']);
		});

		it('ein eigener Name ohne externe Vorgabe darf Text färben, auch im Kreis', async () => {
			expect(
				await namensfunde(
					'.z { --a: var(--b); --b: var(--a); --c: var(--reihe-3); color: var(--c); outline-color: var(--a); }'
				)
			).toEqual([]);
		});

		it('weist ab: in der Datei nicht deklariert', async () => {
			const f = await namensfunde('a { fill: var(--extern-westen); }');
			expect(f.map((x) => x.regel)).toEqual([BEKANNT]);
			expect(f[0]?.text).toContain('nicht deklariert');
			expect(f[0]?.text).toContain(FORM);
		});
	});

	it('nimmt app.css aus', async () => {
		expect(
			await namensfunde(':root { --ok: var(--b-ok); --x: var(--text); }', 'src/app.css')
		).toEqual([]);
	});
});

describe('Regel dashboard/feste-farbe', () => {
	const fest = async (code: string, datei = 'probe.css'): Promise<Fund[]> =>
		(await funde(code, datei)).filter((f) => f.regel === FEST);

	it('findet freie Farben in einem Wert, wie sie dastehen', () => {
		expect(festeFarbenIn('1px solid #FFF')).toEqual(['#FFF']);
		expect(festeFarbenIn('0 0 2px RGB(0 0 0), 0 0 1px hsl(0 0% 0% / 0.5)')).toEqual([
			'RGB(',
			'hsl('
		]);
		expect(festeFarbenIn('color-mix(in srgb, Red 10%, var(--flaeche))')).toEqual(['Red']);
		expect(festeFarbenIn('#aabbccdd #abcd #abc #aabbcc')).toHaveLength(4);
		// Auch ein Hex-Wort mit ungültiger Länge oder fremden Zeichen ist eine freie Farbe.
		expect(festeFarbenIn('#ab #abcde #ggg')).toEqual(['#ab', '#abcde', '#ggg']);
		// Keine Farbe: ein Wort, das nur so beginnt, ein Bild, eine Zeichenkette, ein Name.
		expect(festeFarbenIn('redo transparent currentColor inherit')).toEqual([]);
		expect(festeFarbenIn('url(#red) url(red.png) "red" var(--red, var(--blue))')).toEqual([]);
		// Im Rückfallwert steht die Farbe frei da.
		expect(festeFarbenIn('var(--linie, red)')).toEqual(['red']);
	});

	it.each([
		['Hex', 'a { color: #fff; }', '#fff'],
		['Hex mit Alpha', 'a { background: #AABBCC80; }', '#AABBCC80'],
		['Farbfunktion', 'a { background: rgb(0 0 0); }', 'rgb('],
		['Farbfunktion groß geschrieben', 'a { background: OKLCH(50% 0.1 20); }', 'OKLCH('],
		['Farbname', 'a { border: 1px solid red; }', 'red'],
		['Farbname groß geschrieben', 'a { border-color: RebeccaPurple; }', 'RebeccaPurple'],
		['in color-mix', 'a { background: color-mix(in srgb, white 10%, transparent); }', 'white'],
		['im Rückfallwert', 'a { fill: var(--linie, #000); }', '#000'],
		['in einem eigenen Namen', 'a { --zeichen: tomato; }', 'tomato'],
		['Farbname in einer Eigenschaft ohne Farbe', 'a { animation-name: red; }', 'red']
	])('weist ab: %s', async (_name, code, farbe) => {
		const f = await fest(code);
		expect(f).toHaveLength(1);
		expect(f[0]?.stufe).toBe('error');
		expect(f[0]?.text).toContain(
			`Stil: Freie Farbe „${farbe}“. Farben, Schatten und Schriften nur als Token (var(--…)); erlaubt sind daneben transparent, inherit und currentColor.`
		);
	});

	it('lässt Token, erlaubte Wörter, Bilder und Zeichenketten durch', async () => {
		expect(
			await fest(`a {
	color: var(--vordergrund);
	background: color-mix(in srgb, var(--ton) 10%, transparent);
	border-left: 4px solid currentColor;
	background-image: url(red.png);
	content: 'red #fff';
	mask: url(#blue);
	grid-area: kopf;
}`)
		).toEqual([]);
	});

	describe('die Ausnahme: externe Vorgabe mit Herkunft', () => {
		it.each([
			['Hex', '--extern-osten: #b8322a; /* extern: Farbe des Ostens nach Quelle */'],
			['Farbfunktion', '--extern-osten: rgb(184 50 42); /* extern: Quelle */'],
			['Farbname', '--extern-osten: firebrick; /* extern: Quelle */']
		])('geht durch: %s', async (_name, deklaration) => {
			expect(await funde(`.zeichen {\n\t${deklaration}\n\tfill: var(--extern-osten);\n}`)).toEqual(
				[]
			);
		});

		it.each([
			['ohne Herkunft', '.z { --extern-osten: #b8322a; }'],
			['mit leerer Herkunft', '.z { --extern-osten: #b8322a; /* extern: */ }'],
			['Herkunft vor dem Semikolon', '.z { --extern-osten: #b8322a /* extern: Quelle */; }'],
			['unter einem anderen Namen', '.z { --zeichen: #b8322a; /* extern: Quelle */ }']
		])('bleibt eine freie Farbe: %s', async (_name, code) => {
			expect((await fest(code)).map((f) => f.text)).toEqual([
				expect.stringContaining('Freie Farbe „#b8322a“') as string
			]);
		});

		it('bleibt eine freie Farbe im style="…" des Markups', async () => {
			const svelte =
				'<i style="--extern-osten: #b8322a"></i>\n<style>\n\ti { margin: 0; }\n</style>';
			expect(await fest(svelte, 'x.svelte')).toHaveLength(1);
		});
	});

	it('gilt in app.css nur über die Abschaltung mit Begründung', async () => {
		expect(await fest(':root { --hintergrund: #f4f6fb; }', 'src/app.css')).toHaveLength(1);
		expect(
			await fest(
				'/* stylelint-disable dashboard/feste-farbe -- Token-Definitionen */\n:root { --hintergrund: #f4f6fb; }\n/* stylelint-enable dashboard/feste-farbe */',
				'src/app.css'
			)
		).toEqual([]);
	});
});

describe('Liste der Farbnamen', () => {
	it('nennt die 148 benannten Farben aus CSS Color, jede einmal und klein', () => {
		expect(FARBNAMEN).toHaveLength(148);
		expect(new Set(FARBNAMEN).size).toBe(148);
		for (const name of FARBNAMEN) expect(name).toMatch(/^[a-z]+$/);
	});

	it('kennt die Randfälle', () => {
		const namen: readonly string[] = FARBNAMEN;
		expect(namen).toContain('rebeccapurple');
		expect(namen).toContain('gray');
		expect(namen).toContain('grey');
		expect(namen).toContain('darkslategray');
		expect(namen).toContain('darkslategrey');
		// Keine Farbnamen: Sie bleiben erlaubt.
		expect(namen).not.toContain('transparent');
		expect(namen).not.toContain('currentcolor');
		expect(namen).not.toContain('inherit');
	});
});

describe('Regel dashboard/alte-namen', () => {
	it.each(ALTE_NAMEN)('meldet %s als Hinweis mit dem Ersatz %s', async (name, ersatz) => {
		const f = await namensfunde(`a { border-color: var(${name}); }`);
		expect(f).toEqual([
			{ regel: ALT, stufe: 'warning', text: expect.stringContaining(`Neu: ${ersatz}.`) as string }
		]);
		expect(f[0]?.text.startsWith('Stil: ')).toBe(true);
	});

	it('wird mit der Einstellung zur Abweisung', async () => {
		const streng = { ...config, rules: { ...config.rules, [ALT]: true } };
		const f = await funde('a { color: var(--text); }', 'probe.css', streng);
		expect(f.map((x) => [x.regel, x.stufe])).toEqual([[ALT, 'error']]);
	});
});

describe('Liste der Namen', () => {
	const css = readFileSync('src/app.css', 'utf8');
	const inAppCss = new Set([...css.matchAll(/^\s*(--[a-z0-9-]+)\s*:/gm)].map((t) => t[1] ?? ''));
	const farbrollen: readonly string[] = FARBROLLEN;
	const uebrige: readonly string[] = UEBRIGE_NAMEN;
	const alte = ALTE_NAMEN.map(([name]): string => name);

	it('nennt keinen Namen zweimal und beginnt jeden mit --', () => {
		const alle = [...farbrollen, ...uebrige, ...alte];
		expect(new Set(alle).size).toBe(alle.length);
		for (const name of [...alle, ...VORSILBEN]) expect(name).toMatch(/^--[a-z0-9-]+$/);
	});

	it('kennt jeden Namen, den app.css deklariert', () => {
		const fremd = [...inAppCss].filter(
			(n) =>
				!farbrollen.includes(n) &&
				!uebrige.includes(n) &&
				!alte.includes(n) &&
				!n.startsWith('--b-') &&
				!VORSILBEN.some((v) => n.startsWith(v))
		);
		expect(fremd).toEqual([]);
	});

	it('nennt nur Namen, die app.css deklariert', () => {
		// --karte-oben setzt ein Baustein für die Karten darunter; app.css kennt ihn nicht.
		const ohne = [...farbrollen, ...uebrige, ...alte].filter(
			(n) => !inAppCss.has(n) && n !== '--karte-oben'
		);
		expect(ohne).toEqual([]);
	});

	it('führt die Maß-Namen als Teil der übrigen Namen', () => {
		for (const name of MASS_NAMEN) expect(uebrige).toContain(name);
	});

	it('die Vorlagen mit Maß-Namen sind die, die thema-edge.mjs bei 360 und 1280 px lädt (dieselbe Suche)', () => {
		// Wie massVorlagen() in tests/skripte/thema-edge.mjs.
		const mass = [...css.matchAll(/^:root\[data-vorlage='([a-z]+)'\],[^{]*\{([^}]*)\}/gm)]
			.filter(([, , inhalt = '']) => MASS_NAMEN.some((n) => inhalt.includes(`${n}:`)))
			.map(([, wert]) => wert);
		expect(mass).toEqual(['papier', 'garten', 'polarlicht', 'klar']);
	});

	it('führt die Farbrollen je Schema als Teil der Farbrollen', () => {
		for (const name of FARBROLLEN_JE_SCHEMA) expect(farbrollen).toContain(name);
	});

	it('jeder Ersatz eines alten Namens ist ein Name der Liste oder eine Klasse b-… mit --ton', () => {
		for (const [, ersatz] of ALTE_NAMEN) {
			const ton = /^Klasse b-[a-z]+ mit (--ton(?:-soft|-text|-auf)?)$/.exec(ersatz);
			expect(farbrollen).toContain(ton?.[1] ?? ersatz);
		}
	});
});
