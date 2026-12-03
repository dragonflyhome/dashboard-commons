/**
 * Zielbild wartet-brauchbar: Was auf den Inhaber wartet, führt dorthin, wo er antworten
 * kann. Eine Arbeit, die auf eine Frage wartet, hält diese Frage sichtbar, auch hinter
 * Platz 1; ihre Zeile im Backlog führt zur Frage oder Aufgabe. Alles ist erfunden.
 */
import { render, screen, within } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import { Backlog } from '$katalog';
import {
	auswaehlen,
	jetztFuerDich,
	ordnen,
	unterDashboardAnsicht,
	VERMERK_WARTET
} from '#lib/anstehend.ts';
import { eintrag } from '#lib/anstehend.beispiel.ts';
import { etappenNamen } from '#lib/projektteile.ts';
import { backlog, projektPlan } from '../routes/katalog/beispiele.ts';

const frage = (id: string, platz: number, projekt = 'beispiel') =>
	eintrag({ art: 'frage', id, projekt, warteschlange: { platz, offen: 3 } });

describe('auswaehlen: Fragen, auf die eine Arbeit wartet', () => {
	it('bleiben sichtbar, auch hinter Platz 1; nur im eigenen Projekt', () => {
		const arbeit = eintrag({
			art: 'arbeit',
			id: 'ar-20261202-0001',
			projekt: 'beispiel',
			zustand: 'wartet',
			wartet_auf: 'inhaber',
			vermerk: VERMERK_WARTET,
			offene_verweise: ['saatgut']
		});
		const fremd = eintrag({
			art: 'arbeit',
			id: 'ar-20261202-0002',
			projekt: 'anderes',
			vermerk: VERMERK_WARTET,
			offene_verweise: ['labor']
		});
		const aus = auswaehlen([
			frage('vorn', 1),
			frage('labor', 2),
			frage('saatgut', 3),
			arbeit,
			fremd
		]);
		expect(aus.filter((e) => e.art === 'frage').map((e) => e.id)).toEqual(['vorn', 'saatgut']);
		// Platz 1 trägt weiter den Satz zu den übrigen, ohne die mitgenommene; diese trägt keinen.
		expect(aus.find((e) => e.id === 'vorn')?.vermerk).toBe('noch 1 Frage wartet');
		expect(aus.find((e) => e.id === 'saatgut')?.vermerk).toBeNull();
		// Ohne die Arbeit wie bisher: nur Platz 1.
		expect(auswaehlen([frage('vorn', 1), frage('saatgut', 3)]).map((e) => e.id)).toEqual(['vorn']);
		// Eine Arbeit ohne Weg (liegt beim Chat) nimmt keine Frage mit, auch mit offene_verweise.
		const ohneWeg = { ...arbeit, vermerk: 'liegt beim Chat: die Frage oder Aufgabe dazu fehlt' };
		expect(
			auswaehlen([frage('vorn', 1), frage('saatgut', 3), ohneWeg])
				.filter((e) => e.art === 'frage')
				.map((e) => e.id)
		).toEqual(['vorn']);
	});
});

describe('die vorderste Frage bleibt vorn (W4)', () => {
	it('„Jetzt für dich“ und die Projektseite nehmen Platz 1, nicht die erste nach ordnen', () => {
		const jetzt = (id: string, platz: number) =>
			eintrag({
				...frage(id, platz),
				stufe: 'jetzt',
				erstellt: platz === 1 ? '2026-12-02' : '2026-11-01'
			});
		const arbeit = eintrag({
			art: 'arbeit',
			id: 'ar-20261202-0004',
			projekt: 'beispiel',
			zustand: 'wartet',
			wartet_auf: 'inhaber',
			vermerk: VERMERK_WARTET,
			offene_verweise: ['alt']
		});
		const liste = ordnen(auswaehlen([jetzt('vorn', 1), jetzt('alt', 2), arbeit]));
		// ordnen stellt die ältere „alt“ vor „vorn“.
		expect(liste.filter((e) => e.art === 'frage').map((e) => e.id)).toEqual(['alt', 'vorn']);
		expect(jetztFuerDich(liste)[0]?.frage?.id).toBe('vorn');
		const a = unterDashboardAnsicht(null, [jetzt('vorn', 1), jetzt('alt', 2), arbeit]);
		expect(a.wartet.fragen.map((f) => f.id)).toEqual(['vorn', 'alt']);
	});
});

describe('Projektseite: der Anker der wartenden Arbeit löst auf', () => {
	it('eine Arbeit, die auf Frage 3 wartet: die Frage steht unter „für dich“, ihr Anker ist das Ziel der Arbeit', () => {
		const arbeit = eintrag({
			art: 'arbeit',
			id: 'ar-20261202-0003',
			projekt: 'beispiel',
			zustand: 'wartet',
			wartet_auf: 'inhaber',
			vermerk: 'wartet auf deine Antwort',
			offene_verweise: ['saatgut'],
			ziel: '/projects/beispiel#frage-saatgut'
		});
		const a = unterDashboardAnsicht(null, [
			frage('vorn', 1),
			frage('labor', 2),
			frage('saatgut', 3),
			arbeit
		]);
		const anker = arbeit.ziel.slice(arbeit.ziel.indexOf('#') + 1);
		expect(a.wartet.fragen.map((f) => `frage-${f.id}`)).toContain(anker);
		expect(a.wartet.fragen.map((f) => f.id).sort()).toEqual(['saatgut', 'vorn']);
	});
});

describe('Backlog: eine wartende Arbeit führt zur Antwort', () => {
	it('mit Ziel auf eine Frage: der Titel ist ein Link dorthin; ohne bleibt die Zeile selbst das Ziel', () => {
		const daten = backlog();
		const andere = daten.spalten.find((s) => s.art === 'wartet');
		const extern = andere?.karten[0];
		const chat = andere?.karten[1];
		if (extern === undefined || chat === undefined) throw new Error('Beispiel fehlt');
		Object.assign(extern, {
			wartet_auf: 'inhaber',
			hinweis: 'wartet auf deine Antwort',
			ziel: '/projects/beispiel#frage-farbe'
		});
		render(Backlog, { backlog: daten, etappen: etappenNamen(projektPlan()) });
		const link = screen.getByRole('link', { name: extern.titel });
		expect(link.getAttribute('href')).toMatch(/\/projects\/beispiel#frage-farbe$/);
		// Die Zeile behält ihren Anker, ohne Link auf sich selbst.
		expect(document.getElementById(`arbeit-${chat.id}`)).not.toBeNull();
		expect(screen.queryByRole('link', { name: chat.titel })).toBeNull();
		expect(
			within(link.closest('li') ?? document.body).getByText('wartet auf deine Antwort')
		).toBeTruthy();
	});
});
