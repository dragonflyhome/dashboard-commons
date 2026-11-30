/**
 * Der Zustandsgeber: Achtelstufe der Mondphase, Tag und Nacht aus der Sonnenhöhe,
 * und ohne Kopf sind alle Attribute fort. Alle Werte erfunden.
 */
import { describe, expect, it } from 'vitest';
import type { KalenderKopf } from '$vertrag';
import { mondStufe, zustandAnwenden } from './zustand.svelte.ts';

const KOPF: KalenderKopf = {
	ort: 'Beispielort',
	kennung: 'beispiel',
	folgt_heimat: true,
	datum: '2026-11-27',
	zone: null,
	aufgang: '07:53',
	untergang: '16:18',
	mittag: '12:05',
	aufgang_morgen: '07:54',
	hoehe: -5,
	hoehe_mittag: 18,
	naechster_tag: '',
	text: null,
	phase_grad: 182,
	phase: 'Vollmond',
	sued: true,
	naechster_vollmond: '2026-11-27'
};

describe('zustand', () => {
	it('rundet die Phase auf die nächste Achtelstufe', () => {
		expect([0, 22, 23, 90, 180, 270, 337, 338, 360].map(mondStufe)).toEqual([
			0, 0, 1, 2, 4, 6, 7, 0, 0
		]);
	});

	it('setzt die Attribute und entfernt sie ohne Kopf', () => {
		const html = document.documentElement;
		zustandAnwenden(KOPF);
		expect(html.getAttribute('data-mondphase')).toBe('4');
		expect(html.getAttribute('data-mond-sued')).toBe('ja');
		expect(html.getAttribute('data-tageszeit')).toBe('nacht');
		expect(html.getAttribute('data-gestirn')).toBe('mond');
		zustandAnwenden({ ...KOPF, hoehe: 0, sued: false });
		expect(html.getAttribute('data-tageszeit')).toBe('tag');
		expect(html.getAttribute('data-gestirn')).toBe('sonne');
		expect(html.hasAttribute('data-mond-sued')).toBe(false);
		zustandAnwenden(null);
		for (const n of ['data-mondphase', 'data-mond-sued', 'data-tageszeit', 'data-gestirn'])
			expect(html.hasAttribute(n)).toBe(false);
	});
});
