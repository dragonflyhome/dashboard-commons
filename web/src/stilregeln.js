// @ts-check
/**
 * Die eigenen Stilregeln (Ticket 20, Teil 1): Jedes `var(--…)` nennt einen
 * Namen aus der Liste in src/lib/rollen.js, auch in `color-mix` und im
 * Rückfallwert. Ein unbekannter Name malt in CSS still nichts; darum fällt er
 * ohne diese Regeln erst am Bildschirm auf.
 *
 * `dashboard/bekannte-namen` weist ab:
 * - einen Namen, den es nicht gibt,
 * - einen Ton der Bedeutungen (`--b-…`) außerhalb von app.css,
 * - eine externe Vorgabe (`--extern-…`), die in der Datei nicht deklariert ist,
 *   deren Herkunft fehlt, die Text oder Umriss färbt oder die das Markup setzt
 *   (`style:--extern-…` oder `style="--extern-…: …"`): Dort stünde sie ohne
 *   Herkunft, darum wählt das Markup eine externe Farbe nur per Klasse,
 * - einen Namen der Farbordnung, den eine Datei außerhalb von app.css neu setzt
 *   (`.karte { --b-ok: … }` würde alle Bedeutungen darunter still umfärben).
 *
 * Durch gehen: die Namen der Liste, die Vorsilben, und eigene Namen, die in
 * derselben Datei deklariert sind (im Stil oder im Markup über `style:--name`).
 * Ein eigener Name ist nur, was nicht schon der Farbordnung gehört.
 * Was ein eigener Name als Wert nennt, wird wie jede andere Stelle geprüft.
 *
 * `dashboard/alte-namen` meldet einen alten Namen mit seinem Ersatz. Sie ist
 * eine eigene Regel, damit die Einstellung ihre Stufe für sich setzen kann:
 * erst Hinweis, später Abweisung.
 *
 * `dashboard/feste-farbe` weist jede freie Farbe in einem Wert ab: ein Hex-Wort,
 * eine Farbfunktion, einen Farbnamen. Sie ersetzt die eingebauten Regeln
 * color-no-hex, color-named und die Liste der Farbfunktionen, weil die keine
 * Ausnahme je Zeile kennen. Die eine Ausnahme ist die externe Vorgabe mit
 * Herkunft, `--extern-<name>: <wert>; /* extern: <Herkunft> *\/` in einem
 * Stilblock. Ob die Herkunft stimmt, prüft allein `dashboard/bekannte-namen`;
 * hier wird nur ausgenommen, was dort durchgeht.
 *
 * Jede Meldung beginnt mit „Stil“: Der Bau zeigt nur solche Zeilen.
 */
import wertLeser from 'postcss-value-parser';
import stylelint from 'stylelint';
import { ALTE_NAMEN, FARBROLLEN, UEBRIGE_NAMEN, VORSILBEN } from './lib/rollen.js';

const BEKANNT = 'dashboard/bekannte-namen';
const FEST = 'dashboard/feste-farbe';
const ALT = 'dashboard/alte-namen';

const EXTERN = '--extern-';
const FORM = '--extern-<name>: <wert>; /* extern: <Herkunft> */';

/** @type {ReadonlySet<string>} */
const bekannt = new Set([...FARBROLLEN, ...UEBRIGE_NAMEN]);
/** @type {ReadonlyMap<string, string>} */
const alt = new Map(ALTE_NAMEN);
/** Die Töne setzt eine Klasse `b-…`; ein Baustein darf sie für sich neu setzen. */
const TON = /^--ton(-soft|-text|-auf)?$/;
const farbrollen = /** @type {readonly string[]} */ (FARBROLLEN);

/**
 * Ob ein Name der Farbordnung gehört und darum kein eigener Name einer Datei
 * sein kann: ein Ton der Bedeutungen, eine Farbrolle außer `--ton…`, ein alter
 * Name oder ein Name mit Vorsilbe.
 * @param {string} name
 * @returns {boolean}
 */
export function gehoertDerOrdnung(name) {
	return (
		name.startsWith('--b-') ||
		(farbrollen.includes(name) && !TON.test(name)) ||
		alt.has(name) ||
		VORSILBEN.some((v) => name.startsWith(v))
	);
}

/**
 * Die 148 benannten Farben aus CSS Color. Stylelint führt dieselbe Liste, gibt
 * sie aber nicht nach außen. `transparent` und `currentColor` sind keine
 * Farbnamen und bleiben erlaubt.
 */
export const FARBNAMEN = /** @type {const} */ ([
	'aliceblue',
	'antiquewhite',
	'aqua',
	'aquamarine',
	'azure',
	'beige',
	'bisque',
	'black',
	'blanchedalmond',
	'blue',
	'blueviolet',
	'brown',
	'burlywood',
	'cadetblue',
	'chartreuse',
	'chocolate',
	'coral',
	'cornflowerblue',
	'cornsilk',
	'crimson',
	'cyan',
	'darkblue',
	'darkcyan',
	'darkgoldenrod',
	'darkgray',
	'darkgreen',
	'darkgrey',
	'darkkhaki',
	'darkmagenta',
	'darkolivegreen',
	'darkorange',
	'darkorchid',
	'darkred',
	'darksalmon',
	'darkseagreen',
	'darkslateblue',
	'darkslategray',
	'darkslategrey',
	'darkturquoise',
	'darkviolet',
	'deeppink',
	'deepskyblue',
	'dimgray',
	'dimgrey',
	'dodgerblue',
	'firebrick',
	'floralwhite',
	'forestgreen',
	'fuchsia',
	'gainsboro',
	'ghostwhite',
	'gold',
	'goldenrod',
	'gray',
	'green',
	'greenyellow',
	'grey',
	'honeydew',
	'hotpink',
	'indianred',
	'indigo',
	'ivory',
	'khaki',
	'lavender',
	'lavenderblush',
	'lawngreen',
	'lemonchiffon',
	'lightblue',
	'lightcoral',
	'lightcyan',
	'lightgoldenrodyellow',
	'lightgray',
	'lightgreen',
	'lightgrey',
	'lightpink',
	'lightsalmon',
	'lightseagreen',
	'lightskyblue',
	'lightslategray',
	'lightslategrey',
	'lightsteelblue',
	'lightyellow',
	'lime',
	'limegreen',
	'linen',
	'magenta',
	'maroon',
	'mediumaquamarine',
	'mediumblue',
	'mediumorchid',
	'mediumpurple',
	'mediumseagreen',
	'mediumslateblue',
	'mediumspringgreen',
	'mediumturquoise',
	'mediumvioletred',
	'midnightblue',
	'mintcream',
	'mistyrose',
	'moccasin',
	'navajowhite',
	'navy',
	'oldlace',
	'olive',
	'olivedrab',
	'orange',
	'orangered',
	'orchid',
	'palegoldenrod',
	'palegreen',
	'paleturquoise',
	'palevioletred',
	'papayawhip',
	'peachpuff',
	'peru',
	'pink',
	'plum',
	'powderblue',
	'purple',
	'rebeccapurple',
	'red',
	'rosybrown',
	'royalblue',
	'saddlebrown',
	'salmon',
	'sandybrown',
	'seagreen',
	'seashell',
	'sienna',
	'silver',
	'skyblue',
	'slateblue',
	'slategray',
	'slategrey',
	'snow',
	'springgreen',
	'steelblue',
	'tan',
	'teal',
	'thistle',
	'tomato',
	'turquoise',
	'violet',
	'wheat',
	'white',
	'whitesmoke',
	'yellow',
	'yellowgreen'
]);
/** @type {ReadonlySet<string>} */
const farbnamen = new Set(FARBNAMEN);
/** Jedes Hex-Wort, auch eines mit ungültiger Länge: wie `color-no-hex` in Stylelint. */
const HEX = /^#[\da-z]+$/i;
const FARBFUNKTION = /^(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|device-cmyk)$/i;

/**
 * Ob eine Eigenschaft Text, Umriss oder Schreibmarke färbt. Dort trägt eine
 * externe Farbe nie, auch nicht über einen Zwischennamen.
 * @param {string} eigenschaft klein geschrieben
 * @returns {boolean}
 */
function faerbtText(eigenschaft) {
	return (
		eigenschaft === 'color' ||
		eigenschaft.startsWith('outline') ||
		eigenschaft.startsWith('text-decoration') ||
		eigenschaft === '-webkit-text-fill-color' ||
		eigenschaft === 'caret-color'
	);
}

/**
 * Die freien Farben in einem Wert, wie sie dastehen: Hex-Wörter (jede Länge), Farbfunktionen
 * (mit der Klammer, etwa `rgb(`) und Farbnamen. Ein Name zählt nur als ganzes
 * Wort; in `url(…)`, in einer Zeichenkette und als Name in `var(--…)` steht nie
 * eine Farbe.
 * @param {string} wert
 * @returns {string[]}
 */
export function festeFarbenIn(wert) {
	/** @type {string[]} */
	const funde = [];
	wertLeser(wert).walk((knoten) => {
		if (knoten.type === 'function') {
			if (knoten.value.toLowerCase() === 'url') return false;
			if (FARBFUNKTION.test(knoten.value)) funde.push(`${knoten.value}(`);
			return undefined;
		}
		if (knoten.type !== 'word') return undefined;
		if (HEX.test(knoten.value) || farbnamen.has(knoten.value.toLowerCase()))
			funde.push(knoten.value);
		return undefined;
	});
	return funde;
}

const meldungen = stylelint.utils.ruleMessages(BEKANNT, {
	/** @param {string} name */
	unbekannt: (name) =>
		`Stil: Den Namen „${name}“ gibt es nicht. Erlaubt sind die Namen aus src/lib/rollen.js und eigene Namen, die in derselben Datei deklariert sind.`,
	/** @param {string} name @param {string} ersatz */
	bedeutung: (name, ersatz) =>
		`Stil: „${name}“ ist ein Ton der Bedeutungen und steht nur in app.css. Nimm stattdessen: ${ersatz}.`,
	/** @param {string} name */
	externFehlt: (name) =>
		`Stil: Die externe Vorgabe „${name}“ ist in dieser Datei nicht deklariert. Erwartet: ${FORM}`,
	/** @param {string} name */
	externHerkunft: (name) =>
		`Stil: Bei „${name}“ fehlt die Herkunft hinter dem Semikolon. Erwartet: ${FORM}`,
	/** @param {string} name */
	externMarkup: (name) =>
		`Stil: Die externe Vorgabe „${name}“ setzt das Markup. Dort stünde sie ohne Herkunft: im Stil des Bausteins deklarieren (${FORM}) und im Markup per Klasse wählen.`,
	/** @param {string} name @param {string} ersatz */
	ordnung: (name, ersatz) =>
		`Stil: „${name}“ gehört zur Farbordnung und wird nur in app.css gesetzt. Nimm stattdessen: ${ersatz}.`,
	/** @param {string} name @param {string} eigenschaft */
	externUeber: (name, eigenschaft) =>
		`Stil: „${name}“ führt zu einer externen Vorgabe und steht in „${eigenschaft}“. Externe Farben tragen nie Text, Bedeutung oder Fokus, auch nicht über einen Zwischennamen.`,
	/** @param {string} name @param {string} ueber */
	externBekannt: (name, ueber) =>
		`Stil: „${name}“ ist ein bekannter Name und bekommt über „${ueber}“ eine externe Vorgabe. Bekannte Namen tragen nie eine externe Vorgabe: Wer sie nutzt, färbt damit auch Text, Bedeutung oder Fokus.`,
	/** @param {string} name @param {string} eigenschaft */
	externText: (name, eigenschaft) =>
		`Stil: Die externe Vorgabe „${name}“ steht in „${eigenschaft}“. Externe Farben tragen nie Text, Bedeutung oder Fokus.`
});

const meldungenFest = stylelint.utils.ruleMessages(FEST, {
	/** @param {string} farbe */
	frei: (farbe) =>
		`Stil: Freie Farbe „${farbe}“. Farben, Schatten und Schriften nur als Token (var(--…)); erlaubt sind daneben transparent, inherit und currentColor.`
});

const meldungenAlt = stylelint.utils.ruleMessages(ALT, {
	/** @param {string} name @param {string} ersatz */
	alt: (name, ersatz) => `Stil: „${name}“ ist ein alter Name. Neu: ${ersatz}.`
});

/**
 * Alle Namen, die ein Wert über `var(--…)` nennt, auch verschachtelt in
 * `color-mix(…)` und im Rückfallwert.
 * @param {string} wert
 * @returns {string[]}
 */
export function namenIn(wert) {
	/** @type {string[]} */
	const namen = [];
	wertLeser(wert).walk((knoten) => {
		if (knoten.type !== 'function' || knoten.value.toLowerCase() !== 'var') return;
		const erster = knoten.nodes.find((n) => n.type === 'word');
		if (erster?.value.startsWith('--') === true) namen.push(erster.value);
	});
	return namen;
}

/**
 * Der Ersatz für einen Ton der Bedeutungen: `--b-ok-soft` wird zu
 * „Klasse b-ok mit --ton-soft“.
 * @param {string} name
 * @returns {string}
 */
function ersatzFuerBedeutung(name) {
	const teil = /^--b-(.+?)(-soft|-text|-auf)?$/.exec(name);
	return `Klasse b-${teil?.[1] ?? '…'} mit --ton${teil?.[2] ?? ''}`;
}

/**
 * Die eigenen Namen einer Datei: was ihr Stil deklariert und was ihr Markup
 * über `style:--name` setzt.
 * In einer Svelte-Datei ist jeder Stilblock eine eigene Wurzel; gemeint ist
 * darum immer die ganze Datei.
 * @param {import('postcss').Root} wurzel
 * @returns {Set<string>}
 */
function eigeneNamen(wurzel) {
	/** @type {Set<string>} */
	const eigene = new Set();
	// postcss-html hängt die ganze Datei als `document` an jede Wurzel.
	const mit = /** @type {{ document?: import('postcss').Document }} */ (wurzel);
	const datei = mit.document ?? wurzel;
	datei.walkDecls(/^--/, (d) => {
		// Eine externe Vorgabe zählt nur aus einem Stilblock, nie aus `style="…"`.
		if (d.prop.startsWith(EXTERN) ? !imMarkup(d) : !gehoertDerOrdnung(d.prop)) eigene.add(d.prop);
	});
	for (const { name } of direktiven(wurzel)) {
		if (!gehoertDerOrdnung(name)) eigene.add(name);
	}
	return eigene;
}

/**
 * Was jeder eigene Name der Datei in seinem Wert nennt: der Weg, auf dem eine
 * externe Vorgabe über Zwischennamen weiterwandert.
 * @param {import('postcss').Root} wurzel
 * @returns {Map<string, string[]>}
 */
function wegeDerNamen(wurzel) {
	const mit = /** @type {{ document?: import('postcss').Document }} */ (wurzel);
	/** @type {Map<string, string[]>} */
	const wege = new Map();
	(mit.document ?? wurzel).walkDecls(/^--/, (d) => {
		wege.set(d.prop, [...(wege.get(d.prop) ?? []), ...namenIn(d.value)]);
	});
	return wege;
}

/**
 * Ob eine Deklaration in einem `style="…"` des Markups steht.
 * @param {import('postcss').Declaration} d
 * @returns {boolean}
 */
function imMarkup(d) {
	const wurzel = /** @type {{ source?: { inline?: boolean } }} */ (d.root());
	return wurzel.source?.inline === true;
}

/**
 * Die Namen, die das Markup der Datei über `style:--name` setzt, je mit ihrer
 * Zeile in der Datei.
 * @param {import('postcss').Root} wurzel
 * @returns {{ name: string, zeile: number, spalte: number }[]}
 */
function direktiven(wurzel) {
	const mit = /** @type {{ document?: import('postcss').Document }} */ (wurzel);
	const quelle = (mit.document ?? wurzel).source?.input.css ?? '';
	/** @type {{ name: string, zeile: number, spalte: number }[]} */
	const treffer = [];
	for (const t of quelle.matchAll(/\bstyle:(--[\w-]+)/g)) {
		if (t[1] === undefined) continue;
		const davor = quelle.slice(0, t.index).split('\n');
		treffer.push({ name: t[1], zeile: davor.length, spalte: (davor.at(-1)?.length ?? 0) + 1 });
	}
	return treffer;
}

/**
 * Ob diese Wurzel die erste der Datei ist. Was die ganze Datei betrifft, wird
 * nur dort gemeldet, sonst stünde es je Stilblock einmal da.
 * @param {import('postcss').Root} wurzel
 * @returns {boolean}
 */
function istErste(wurzel) {
	const mit = /** @type {{ document?: import('postcss').Document }} */ (wurzel);
	return mit.document === undefined || mit.document.first === wurzel;
}

/**
 * Was statt eines Namens der Farbordnung zu nehmen ist.
 * @param {string} name
 * @returns {string}
 */
export function ersatzFuerOrdnung(name) {
	if (name.startsWith('--b-')) return ersatzFuerBedeutung(name);
	const neu = alt.get(name);
	if (neu?.startsWith('Klasse') === true) return neu;
	return 'einen eigenen Namen, dessen Wert die Farbordnung nennt';
}

/**
 * Ob hinter der Deklaration, in derselben Zeile, ihre Herkunft steht:
 * ein Kommentar `extern: …` mit Inhalt. Ein Kommentar vor dem Semikolon gehört zum Wert
 * und zählt darum nicht.
 * @param {import('postcss').Declaration} d
 * @returns {boolean}
 */
function hatHerkunft(d) {
	const danach = d.next();
	if (danach?.type !== 'comment') return false;
	if (danach.source?.start?.line !== d.source?.end?.line) return false;
	return /^extern:\s*\S/.test(danach.text);
}

/** @type {import('stylelint').Rule} */
const bekannteNamen = (an) => (wurzel, ergebnis) => {
	if (!stylelint.utils.validateOptions(ergebnis, BEKANNT, { actual: an, possible: [true] })) return;
	const eigene = eigeneNamen(wurzel);
	const wege = wegeDerNamen(wurzel);
	/**
	 * Ob ein Name eine externe Vorgabe ist oder über eigene Namen der Datei zu
	 * einer führt, auch über mehrere Stufen.
	 * @param {string} name @param {Set<string>} [gesehen]
	 * @returns {boolean}
	 */
	const fuehrtZuExtern = (name, gesehen = new Set()) => {
		if (name.startsWith(EXTERN)) return true;
		if (gesehen.has(name)) return false;
		gesehen.add(name);
		return (wege.get(name) ?? []).some((n) => fuehrtZuExtern(n, gesehen));
	};
	/** @param {import('postcss').Declaration} d @param {string} text */
	const melde = (d, text) => {
		stylelint.utils.report({ ruleName: BEKANNT, result: ergebnis, node: d, message: text });
	};
	/**
	 * Ein Fund der Text-Sperre. Er ist immer ein Fehler, auch dort, wo die Regel
	 * sonst nur ein Hinweis ist: Text in einer festen Fremdfarbe war es schon immer.
	 * @param {import('postcss').Declaration} d @param {string} text
	 */
	const sperre = (d, text) => {
		stylelint.utils.report({
			ruleName: BEKANNT,
			result: ergebnis,
			node: d,
			message: text,
			severity: 'error'
		});
	};
	// Was das Markup über `style:--extern-…` setzt, je Treffer einmal.
	if (istErste(wurzel)) {
		for (const { name, zeile, spalte } of direktiven(wurzel)) {
			if (!name.startsWith(EXTERN)) continue;
			stylelint.utils.report({
				ruleName: BEKANNT,
				result: ergebnis,
				node: wurzel,
				start: { line: zeile, column: spalte },
				end: { line: zeile, column: spalte + 'style:'.length + name.length },
				message: meldungen.externMarkup(name)
			});
		}
	}
	wurzel.walkDecls((d) => {
		if (d.prop.startsWith(EXTERN)) {
			if (imMarkup(d)) melde(d, meldungen.externMarkup(d.prop));
			else if (!hatHerkunft(d)) melde(d, meldungen.externHerkunft(d.prop));
		} else if (d.prop.startsWith('--') && gehoertDerOrdnung(d.prop)) {
			melde(d, meldungen.ordnung(d.prop, ersatzFuerOrdnung(d.prop)));
		}
		const eigenschaft = d.prop.toLowerCase();
		// Ein bekannter Name färbt irgendwo Text, in dieser Datei oder in einem Kind
		// einer anderen. Darum darf sein Wert nie zu einer externen Vorgabe führen.
		const istBekannt = bekannt.has(d.prop);
		let gesperrt = false;
		for (const name of namenIn(d.value)) {
			if (istBekannt && !gesperrt && fuehrtZuExtern(name)) {
				gesperrt = true;
				sperre(d, meldungen.externBekannt(d.prop, name));
			}
			if (bekannt.has(name) || alt.has(name)) continue;
			if (name.startsWith(EXTERN)) {
				if (!eigene.has(name)) melde(d, meldungen.externFehlt(name));
				else if (faerbtText(eigenschaft)) sperre(d, meldungen.externText(name, d.prop));
				continue;
			}
			if (eigene.has(name)) {
				// Die Sperre gilt auch über Zwischennamen.
				if (faerbtText(eigenschaft) && fuehrtZuExtern(name)) {
					sperre(d, meldungen.externUeber(name, d.prop));
				}
				continue;
			}
			if (VORSILBEN.some((v) => name.startsWith(v))) continue;
			if (name.startsWith('--b-')) melde(d, meldungen.bedeutung(name, ersatzFuerBedeutung(name)));
			else melde(d, meldungen.unbekannt(name));
		}
	});
};
bekannteNamen.ruleName = BEKANNT;
bekannteNamen.messages = meldungen;

/** @type {import('stylelint').Rule} */
const festeFarbe = (an) => (wurzel, ergebnis) => {
	if (!stylelint.utils.validateOptions(ergebnis, FEST, { actual: an, possible: [true] })) return;
	wurzel.walkDecls((d) => {
		// Die eine Ausnahme: eine externe Vorgabe im Stilblock, mit Herkunft.
		if (d.prop.startsWith(EXTERN) && !imMarkup(d) && hatHerkunft(d)) return;
		for (const farbe of festeFarbenIn(d.value)) {
			stylelint.utils.report({
				ruleName: FEST,
				result: ergebnis,
				node: d,
				message: meldungenFest.frei(farbe)
			});
		}
	});
};
festeFarbe.ruleName = FEST;
festeFarbe.messages = meldungenFest;

/** @type {import('stylelint').Rule} */
const alteNamen = (an) => (wurzel, ergebnis) => {
	if (!stylelint.utils.validateOptions(ergebnis, ALT, { actual: an, possible: [true] })) return;
	wurzel.walkDecls((d) => {
		for (const name of namenIn(d.value)) {
			const ersatz = alt.get(name);
			if (ersatz === undefined) continue;
			stylelint.utils.report({
				ruleName: ALT,
				result: ergebnis,
				node: d,
				message: meldungenAlt.alt(name, ersatz)
			});
		}
	});
};
alteNamen.ruleName = ALT;
alteNamen.messages = meldungenAlt;

/** Die Regeln als Plugins für `plugins` in stylelint.config.js. */
export default [
	stylelint.createPlugin(BEKANNT, bekannteNamen),
	stylelint.createPlugin(FEST, festeFarbe),
	stylelint.createPlugin(ALT, alteNamen)
];
