/** Thema „Nach der Sonne“: hell zwischen Auf- und Untergang am Blickort, sonst dunkel. */
import { describe, expect, it } from 'vitest';
import { sonneSeite } from './sonne.ts';
import type { KalenderKopf } from '$vertrag';

const kopf = (teil: Partial<KalenderKopf>): KalenderKopf =>
	({
		zone: 'Europe/Berlin',
		aufgang: '07:45',
		untergang: '16:20',
		hoehe: null,
		...teil
	}) as KalenderKopf;

/** 1. Dezember, Uhrzeit in Berlin (UTC+1). */
const um = (hhmm: string): number => Date.parse(`2026-12-01T${hhmm}:00+01:00`);

describe('sonneSeite', () => {
	it('hell ab dem Aufgang bis vor dem Untergang, sonst dunkel', () => {
		expect(sonneSeite(kopf({}), um('07:44'))).toBe('dunkel');
		expect(sonneSeite(kopf({}), um('07:45'))).toBe('hell');
		expect(sonneSeite(kopf({}), um('16:19'))).toBe('hell');
		expect(sonneSeite(kopf({}), um('16:20'))).toBe('dunkel');
	});

	it('rechnet in der Zone des Blickorts, nicht in der des PCs', () => {
		const tokio = kopf({ zone: 'Asia/Tokyo', aufgang: '06:30', untergang: '16:30' });
		// 12:00 in Berlin ist 20:00 in Tokio.
		expect(sonneSeite(tokio, um('12:00'))).toBe('dunkel');
	});

	it('Untergang nach Mitternacht (hoher Norden): hell vom Aufgang bis über Mitternacht', () => {
		const nord = kopf({ aufgang: '01:50', untergang: '00:35 (am 22.6.)' });
		expect(sonneSeite(nord, um('12:00'))).toBe('hell');
		expect(sonneSeite(nord, um('00:20'))).toBe('hell');
		expect(sonneSeite(nord, um('01:00'))).toBe('dunkel');
		// Ein Zonenkürzel hinter der Zeit stört nicht.
		expect(sonneSeite(kopf({ aufgang: '07:45 CET' }), um('08:00'))).toBe('hell');
	});

	it('nur Auf- oder nur Untergang: die eine Zeit entscheidet; keiner: die Sonnenhöhe; ohne alles null', () => {
		expect(sonneSeite(kopf({ untergang: null, aufgang: '02:10' }), um('01:00'))).toBe('dunkel');
		expect(sonneSeite(kopf({ untergang: null, aufgang: '02:10' }), um('12:00'))).toBe('hell');
		expect(sonneSeite(kopf({ aufgang: null, untergang: '23:10' }), um('23:30'))).toBe('dunkel');
		expect(sonneSeite(kopf({ aufgang: null, untergang: null, hoehe: 5 }), um('03:00'))).toBe(
			'hell'
		);
		expect(sonneSeite(kopf({ aufgang: null, untergang: null }), um('12:00'))).toBeNull();
		expect(sonneSeite(null, um('12:00'))).toBeNull();
	});

	it('unbekannte Zone: die Uhr des Geräts statt eines Fehlers', () => {
		expect(() => sonneSeite(kopf({ zone: 'Nirgendwo/Gibtsnicht' }), um('12:00'))).not.toThrow();
	});
});
