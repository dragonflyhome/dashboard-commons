/**
 * Zielbild wartet-brauchbar: Was auf den Inhaber wartet, führt dorthin, wo er antworten
 * kann. Eine Arbeit, die auf eine Frage wartet, hält diese Frage sichtbar, auch hinter
 * Platz 1; ihre Zeile im Backlog führt zur Frage oder Aufgabe. Alles ist erfunden.
 */
import { render, screen, within } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import { Backlog } from '$katalog';
import { auswaehlen, unterDashboardAnsicht } from '#lib/anstehend.ts';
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
			offene_verweise: ['saatgut']
		});
		const fremd = eintrag({
			art: 'arbeit',
			id: 'ar-20261202-0002',
			projekt: 'anderes',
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
		// Platz 1 trägt weiter den Satz zu den übrigen; die mitgenommene Frage keinen.
		expect(aus.find((e) => e.id === 'vorn')?.vermerk).toBe('noch 2 Fragen warten');
		expect(aus.find((e) => e.id === 'saatgut')?.vermerk).toBeNull();
		// Ohne die Arbeit wie bisher: nur Platz 1.
		expect(auswaehlen([frage('vorn', 1), frage('saatgut', 3)]).map((e) => e.id)).toEqual(['vorn']);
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
