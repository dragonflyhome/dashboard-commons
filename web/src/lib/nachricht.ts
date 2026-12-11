/**
 * „Dem Chat schreiben“: Der Inhaber schreibt auf einer Projektseite dem Chat
 * des Projekts. Das wird ein Vorgang `antwort` mit Bezug `nachricht` und dem
 * Text als Notiz (`POST /api/vorgaenge`, nur aus dem Browser); er weckt den
 * Chat, der gerade wartet, oder liegt bereit, bis einer nachsieht.
 */
import { API, readError } from './api/client';
import type { VorgangAngelegt } from '$vertrag';

/** Bezug des Vorgangs: Daran erkennt der Chat eine Nachricht des Inhabers. */
export const NACHRICHT_BEZUG = 'nachricht';
/** Wie lang der Text sein darf (wie NACHRICHT_HOECHSTENS im Server). */
export const NACHRICHT_HOECHSTENS = 4000;
const TITEL_VORN = 'Der Inhaber schreibt dir: ';
/** Höchstlänge des Titels eines Vorgangs im Server (`TITEL_HOECHSTENS`). */
const TITEL_HOECHSTENS = 200;

export const SATZ_BEREIT =
	'Liegt bereit. Der Chat des Projekts bekommt es, sobald er nachsieht; es steht auch im Verlauf.';
/** Ab hier zeigt das Feld, wie viele Zeichen noch gehen (maxlength kappt Eingefügtes still). */
export const NACHRICHT_ZAEHLER_AB = 3800;
export const SATZ_NACHRICHT_LEER = 'Das Feld ist leer. Schreib hinein, was der Chat wissen soll.';

/** Der Text, wie er gesendet wird: Seiten- und Zeilenvorschub aus Word (\v, \f) als Zeilenumbruch. */
export function nachrichtText(text: string): string {
	return text.replace(/[\v\f]/g, '\n').trim();
}

/** Titel aus der ersten Zeile, auf die Länge eines Vorgangstitels gekürzt. */
export function nachrichtTitel(text: string): string {
	// Tabulatoren und andere Leerzeichen sind im Titel nicht erlaubt: zu einem Leerzeichen.
	const zeile = (nachrichtText(text).split('\n')[0] ?? '').replace(/\s+/g, ' ').trim();
	const platz = TITEL_HOECHSTENS - TITEL_VORN.length;
	// Nach UTF-16-Einheiten gekürzt (nie mehr Zeichen als der Server zählt), ohne halbes Ersatzpaar am Ende.
	const kurz =
		zeile.length > platz ? `${zeile.slice(0, platz - 1).replace(/[\uD800-\uDBFF]$/, '')}…` : zeile;
	return TITEL_VORN + kurz;
}

/** Schickt die Nachricht. Wirft `ApiError` (etwa zu lang, ohne Anmeldung). */
export async function nachrichtSenden(
	slug: string,
	text: string,
	fetchFn: typeof fetch = fetch
): Promise<VorgangAngelegt> {
	const res = await fetchFn(`${API}/vorgaenge`, {
		method: 'POST',
		credentials: 'same-origin',
		headers: { accept: 'application/json', 'content-type': 'application/json' },
		body: JSON.stringify({
			art: 'antwort',
			slug,
			titel: nachrichtTitel(text),
			bezug: NACHRICHT_BEZUG,
			notiz: nachrichtText(text)
		})
	});
	if (!res.ok) throw await readError(res);
	return (await res.json()) as VorgangAngelegt;
}
