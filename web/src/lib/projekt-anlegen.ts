/**
 * „Neues Projekt“ auf der Startseite: `POST /api/projects` mit Kennung, Titel,
 * Kurzbeschreibung und Schwerpunkt. Der Server prüft alles (Kennung frei,
 * Längen, Schwerpunkt vorhanden); der Bote legt projekt.toml an, trägt die
 * Kennung in data/schwerpunkte.toml ein und committet. Die Oberfläche leitet
 * danach auf `/projects/<slug>`. Die Schwerpunkte zur Auswahl liefert
 * `GET /api/projects` (`schwerpunkte`).
 */
import { API, senden } from './api/client';
import type { ProjektAngelegt } from '$vertrag';

/** Höchstlängen wie im Server (`projekte::anlegen`). */
export const TITEL_HOECHSTENS = 200;
export const SUMMARY_HOECHSTENS = 400;
/** Länge einer Kennung (`seite::is_valid_slug`). */
const KENNUNG_HOECHSTENS = 64;

const UMLAUTE: Record<string, string> = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' };

/** Kennung aus dem Titel: klein, Umlaute als ae/oe/ue/ss, alles andere als Bindestrich. */
export function kennungAus(titel: string): string {
	return titel
		.toLowerCase()
		.replace(/[äöüß]/g, (z) => UMLAUTE[z] ?? z)
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+/, '')
		.slice(0, KENNUNG_HOECHSTENS)
		.replace(/-+$/, '');
}

export interface NeuesProjekt {
	slug: string;
	titel: string;
	summary: string;
	schwerpunkt: string;
}

/** Legt das Projekt an. Wirft `ApiError` mit dem Satz des Servers. */
export function projektAnlegen(
	eingabe: NeuesProjekt,
	fetchFn: typeof fetch = fetch
): Promise<ProjektAngelegt> {
	const { slug, titel, schwerpunkt } = eingabe;
	// Der Server nimmt keine Zeilenumbrüche (Steuerzeichen); eingefügter Text wird eine Zeile.
	const summary = eingabe.summary.replace(/\s*[\r\n]+\s*/g, ' ').trim();
	return senden<ProjektAngelegt>(`${API}/projects`, { slug, titel, summary, schwerpunkt }, fetchFn);
}
