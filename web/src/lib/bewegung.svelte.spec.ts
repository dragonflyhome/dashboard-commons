/**
 * Bewegung von Hand abschalten (Gestaltungsvorlagen): Wahl merken, Attribut
 * setzen, und wenigBewegung() fragt System, Wahl und ruhige Vorlage.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	BEWEGUNG_SCHLUESSEL,
	bewegungLesen,
	bewegungSetzen,
	istBewegung,
	wenigBewegung
} from './bewegung.ts';
import {
	RUHIG_SCHLUESSEL,
	VORLAGEN,
	VORLAGE_SCHLUESSEL,
	vorlageAnwenden,
	vorlageLesen,
	vorlageSetzen
} from './vorlage.ts';

function systemRuhig(ruhig: boolean): void {
	vi.stubGlobal('matchMedia', (q: string) => ({ matches: ruhig && q.includes('reduce') }));
}

afterEach(() => {
	localStorage.clear();
	document.documentElement.removeAttribute('data-bewegung');
	document.documentElement.removeAttribute('data-vorlage');
	document.documentElement.removeAttribute('data-ruhig');
	document.documentElement.removeAttribute('data-kopf-lage');
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('bewegung.ts', () => {
	it('merkt „Aus“ und setzt das Attribut; System löscht beides', () => {
		bewegungSetzen('aus');
		expect(localStorage.getItem(BEWEGUNG_SCHLUESSEL)).toBe('aus');
		expect(document.documentElement.getAttribute('data-bewegung')).toBe('aus');
		expect(bewegungLesen()).toBe('aus');
		bewegungSetzen('system');
		expect(localStorage.getItem(BEWEGUNG_SCHLUESSEL)).toBeNull();
		expect(document.documentElement.hasAttribute('data-bewegung')).toBe(false);
		expect(bewegungLesen()).toBe('system');
	});

	it('fremder Wert oder gesperrter Speicher: System, ohne Fehler', () => {
		localStorage.setItem(BEWEGUNG_SCHLUESSEL, 'vielleicht');
		expect(bewegungLesen()).toBe('system');
		expect(istBewegung('vielleicht')).toBe(false);
		vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
			throw new Error('gesperrt');
		});
		vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
			throw new Error('gesperrt');
		});
		expect(bewegungLesen()).toBe('system');
		expect(() => {
			bewegungSetzen('aus');
		}).not.toThrow();
		expect(document.documentElement.getAttribute('data-bewegung')).toBe('aus');
	});

	it('wenigBewegung: nein ohne Grund, ja bei System, Wahl oder ruhiger Vorlage', () => {
		systemRuhig(false);
		expect(wenigBewegung()).toBe(false);
		systemRuhig(true);
		expect(wenigBewegung()).toBe(true);
		systemRuhig(false);
		bewegungSetzen('aus');
		expect(wenigBewegung()).toBe(true);
		bewegungSetzen('system');
		for (const v of VORLAGEN) {
			vorlageAnwenden(v.wert);
			expect(wenigBewegung()).toBe((v.faehigkeiten as readonly string[]).includes('ruhig'));
		}
	});

	it('eine früher gewählte ruhige Vorlage bekommt beim Start ihren Merker fürs erste Bild', () => {
		localStorage.setItem(VORLAGE_SCHLUESSEL, 'klar');
		expect(localStorage.getItem(RUHIG_SCHLUESSEL)).toBeNull();
		// So startet die Hülle: die gemerkte Vorlage anwenden.
		vorlageAnwenden(vorlageLesen());
		expect(localStorage.getItem(RUHIG_SCHLUESSEL)).toBe('ja');
		vorlageSetzen('papier');
		expect(localStorage.getItem(RUHIG_SCHLUESSEL)).toBeNull();
	});

	it('ohne matchMedia (jsdom): keine Ausnahme, nur Wahl und Vorlage zählen', () => {
		vi.stubGlobal('matchMedia', undefined);
		expect(wenigBewegung()).toBe(false);
	});
});
