/**
 * Zustandsgeber für Gestaltungsvorlagen: schreibt den Himmel am Blickort, den der
 * Laden `himmel` ohnehin hat, als Attribute an <html>, damit eine Vorlage allein mit
 * CSS darauf antworten kann (etwa `[data-tageszeit='nacht']`). Kein eigener Dienst,
 * keine Standortabfrage im Browser.
 *
 * - `data-mondphase`: 0 bis 7 in Achtelschritten, 0 Neumond, 2 erstes Viertel,
 *   4 Vollmond, 6 letztes Viertel.
 * - `data-mond-sued="ja"`: Blickort auf der Südhalbkugel.
 * - `data-tageszeit`: `tag`, solange die Sonne nicht unter dem Horizont steht, sonst `nacht`.
 * - `data-gestirn`: `sonne` am Tag, `mond` in der Nacht.
 */
import { himmel } from './himmel.svelte.ts';
import type { KalenderKopf } from '$vertrag';

const NAMEN = ['data-mondphase', 'data-mond-sued', 'data-tageszeit', 'data-gestirn'] as const;

/** Die Achtelstufe der Phase, auf die nächste gerundet; 360° fällt wieder auf 0. */
export function mondStufe(phaseGrad: number): number {
	return ((Math.round(phaseGrad / 45) % 8) + 8) % 8;
}

/** Setzt die Attribute nach `k`; `null` entfernt alle. */
export function zustandAnwenden(k: KalenderKopf | null, doc: Document = document): void {
	const html = doc.documentElement;
	if (k === null) {
		for (const n of NAMEN) html.removeAttribute(n);
		return;
	}
	html.setAttribute('data-mondphase', String(mondStufe(k.phase_grad)));
	if (k.sued) html.setAttribute('data-mond-sued', 'ja');
	else html.removeAttribute('data-mond-sued');
	// Ohne Lage gibt es keine Höhe; dann lieber nichts sagen als raten.
	if (k.hoehe === null) {
		html.removeAttribute('data-tageszeit');
		html.removeAttribute('data-gestirn');
		return;
	}
	// 0 ist die Höhe zur Aufgangszeit (mit Refraktion), also schon Tag.
	const tag = k.hoehe >= 0;
	html.setAttribute('data-tageszeit', tag ? 'tag' : 'nacht');
	html.setAttribute('data-gestirn', tag ? 'sonne' : 'mond');
}

/**
 * Folgt `himmel.kopf` und setzt bei jeder Änderung die Attribute; gibt die Abmeldung
 * zurück, die sie wieder entfernt. Lädt selbst nichts: Geladen wird, solange ein
 * Nutzer des Ladens (etwa die Kopfleiste) angemeldet ist.
 */
export function zustandBeobachten(): () => void {
	const ende = $effect.root(() => {
		$effect(() => {
			zustandAnwenden(himmel.kopf);
		});
	});
	return () => {
		ende();
		zustandAnwenden(null);
	};
}
