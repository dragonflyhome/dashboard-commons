/**
 * Die Linien der Symbole für `<Symbol>`: je Name die Pfade in einem Feld von
 * 24 × 24, nur Striche (Füllung, Farbe und Strichstärke setzt die Komponente).
 * Eigene, einfache Zeichnungen, damit keine Lizenz einer Symbol-Sammlung mitreist.
 */
export const SYMBOLE = {
	glocke: ['M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z', 'M10 20.5a2 2 0 0 0 4 0'],
	schloss: [
		'M7 11V7a5 5 0 0 1 10 0v4',
		'M6.5 11h11a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2z',
		'M12 15.3v1.4'
	],
	'schloss-offen': [
		'M7 11V7a5 5 0 0 1 9.6-1.9',
		'M6.5 11h11a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2z',
		'M12 15.3v1.4'
	],
	haus: ['M3.5 11 12 4l8.5 7', 'M6 9.5V20h12V9.5', 'M10 20v-5h4v5'],
	zahnrad: [
		'M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
		'M18.5 12a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0z',
		'M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1'
	],
	suche: ['M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0z', 'M15.2 15.2 20 20'],
	menue: ['M4 7h16M4 12h16M4 17h16'],
	schliessen: ['M6 6l12 12M18 6L6 18'],
	'pfeil-links': ['M19 12H5', 'M11 6l-6 6 6 6'],
	'pfeil-rechts': ['M5 12h14', 'M13 6l6 6-6 6'],
	haken: ['M5 12.5l4.5 4.5L19 7.5'],
	plus: ['M12 5v14M5 12h14'],
	sonne: [
		'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0z',
		'M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4'
	],
	mond: ['M19.5 14.5A8 8 0 1 1 9.5 4.5a7.5 7.5 0 0 0 10 10z'],
	lautsprecher: [
		'M4 9.5h3.5L12 5.5v13l-4.5-4H4z',
		'M15.5 9a4 4 0 0 1 0 6',
		'M18 6.5a7.5 7.5 0 0 1 0 11'
	],
	stern: ['M12 3.5l2.2 5.9 6.4.3-5 4 1.7 6.1L12 16.3l-5.3 3.5 1.7-6.1-5-4 6.4-.3z'],
	// Briefkasten von der Seite: Kasten mit runder Klappe, Pfosten, Fähnchen am Mast außen (Post, Kopfteil der Post-Seite).
	briefkasten: [
		'M4 16V10.5A3.5 3.5 0 0 1 7.5 7h9a3.5 3.5 0 0 1 3.5 3.5V16z',
		'M7.5 7A3.5 3.5 0 0 1 11 10.5V16',
		'M12 16v5',
		'M21.5 12V3h-3.5v2.5h3.5'
	],
	// Briefumschlag von vorn: Rechteck mit leicht runden Ecken, die Klappe als Spitze bis zur Mitte (Post).
	umschlag: [
		'M4.5 6h15a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1z',
		'M3.8 6.6 12 13l8.2-6.4'
	]
} as const satisfies Record<string, readonly string[]>;

/** Die Namen, die `<Symbol name>` kennt. */
export type SymbolName = keyof typeof SYMBOLE;

/** Alle Namen in fester Reihenfolge, etwa für den Katalog. */
export const SYMBOL_NAMEN = Object.keys(SYMBOLE) as SymbolName[];
