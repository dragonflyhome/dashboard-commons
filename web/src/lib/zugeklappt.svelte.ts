/**
 * Zugeklappte Kategorien (Schwerpunkte) und Gruppen der Seitenleiste, je Gerät gemerkt.
 * Gemerkt wird nur, was zu ist: Eine neue Kategorie oder Gruppe steht offen, und ohne
 * Speicher (gesperrt, privates Fenster) steht alles offen. Seitenleiste und Schublade
 * teilen sich diesen einen Stand.
 *
 * Schlüssel: `kategorie:<name>` und `gruppe:<slug>` (siehe {@link klappKategorie},
 * {@link klappGruppe}).
 */
import { SvelteSet } from 'svelte/reactivity';

/** Schlüssel im localStorage: die zugeklappten Schlüssel als JSON-Liste. */
export const ZUGEKLAPPT_SCHLUESSEL = 'dashboard-zugeklappt';

/**
 * Der Vorrat unten in „Anstehend“ steht umgekehrt zu, bis der Inhaber ihn aufklappt:
 * Steht dieser Schlüssel in der Liste, ist er offen.
 */
export const KLAPP_VORRAT = 'offen:vorrat';
export const klappKategorie = (name: string): string => `kategorie:${name}`;
export const klappGruppe = (slug: string): string => `gruppe:${slug}`;

/** Die gemerkte Liste; fremde Werte und kaputtes JSON gelten als „alles offen“. */
export function zugeklapptLesen(): string[] {
	try {
		const w: unknown = JSON.parse(localStorage.getItem(ZUGEKLAPPT_SCHLUESSEL) ?? '[]');
		return Array.isArray(w) ? w.filter((x): x is string => typeof x === 'string') : [];
	} catch {
		return [];
	}
}

/** Was gerade zu ist. */
export const zugeklappt = new SvelteSet<string>(zugeklapptLesen());

function merken(): void {
	try {
		if (zugeklappt.size === 0) localStorage.removeItem(ZUGEKLAPPT_SCHLUESSEL);
		else localStorage.setItem(ZUGEKLAPPT_SCHLUESSEL, JSON.stringify([...zugeklappt]));
	} catch {
		// Speicher gesperrt: gilt bis zum Neuladen.
	}
}

/** Klappt auf, was zu ist, und zu, was offen ist; gemerkt je Gerät. */
export function umklappen(schluessel: string): void {
	if (!zugeklappt.delete(schluessel)) zugeklappt.add(schluessel);
	merken();
}

/** Klappt diese auf; nur gemerkt, wenn sich etwas ändert. */
export function aufklappen(schluessel: readonly string[]): void {
	let geaendert = false;
	for (const s of schluessel) geaendert = zugeklappt.delete(s) || geaendert;
	if (geaendert) merken();
}

/** Die Seite, deren Orte zuletzt aufgeklappt wurden (für alle Leisten zusammen). */
let zuletzt = '';

/**
 * Klappt die Orte der aktuellen Seite auf, einmal je Seitenwechsel: Eine zweite Leiste
 * (die Schublade, bei jedem Öffnen neu eingehängt) und ein neuer Stand der Liste klappen
 * nicht wieder auf, was der Inhaber auf dieser Seite selbst zugeklappt hat.
 *
 * @param seite die aktuelle Seite samt Orten, als eine Zeichenkette
 */
export function hierAufklappen(seite: string, orte: readonly string[]): void {
	if (seite === zuletzt) return;
	zuletzt = seite;
	aufklappen(orte);
}

/** Nur für Tests: vergisst die zuletzt aufgeklappte Seite. */
export function hierVergessen(): void {
	zuletzt = '';
}
