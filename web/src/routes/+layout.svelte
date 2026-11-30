<script lang="ts">
	import '../app.css';
	import { afterNavigate, invalidate, refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import { bereichBetroffen, betroffen, live, vorgangBetroffen } from '#lib/live.svelte.ts';
	import { assetStand } from '#lib/assets.svelte.ts';
	import { freierKanal } from '#lib/freikanal.svelte.ts';
	import { aufgaben } from '#lib/aufgaben.svelte.ts';
	import { anstehend } from '#lib/anstehend.svelte.ts';
	import { bauLage } from '#lib/bau.svelte.ts';
	import { passkeyAntraege } from '#lib/passkey.svelte.ts';
	import { kopfleiste } from '#lib/kopfleiste.ts';
	import { aktualitaet } from '#lib/aktualitaet.svelte.ts';
	import { pcMinute } from '#lib/pcminute.svelte.ts';
	import { beiNeuemTagAmBlickort } from '#lib/himmel.svelte.ts';
	import { Schublade } from '$katalog';
	import Brotkrumen from '#lib/components/kopf/Brotkrumen.svelte';
	import Seitenleiste from '#lib/components/kopf/Seitenleiste.svelte';
	import { KOPF_ENDE } from '#lib/huelle.ts';
	import { themaAnwenden, themaLesen } from '#lib/thema.ts';
	import FassungWache from '#lib/components/FassungWache.svelte';
	import FassungFuss from '#lib/components/FassungFuss.svelte';
	import NeuIn from '#lib/components/NeuIn.svelte';
	import Vorlesen from '#lib/components/Vorlesen.svelte';
	import Mondbild from '#lib/components/Mondbild.svelte';
	import { titelleisteFaerben } from '#lib/farbset.ts';
	import {
		GESTALTUNG_EREIGNIS,
		vorlageAnwenden,
		vorlageDaten,
		vorlageLesen,
		type Vorlage
	} from '#lib/vorlage.ts';
	import { zustandBeobachten } from '#lib/zustand.svelte.ts';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	/**
	 * Gestaltungsvorlagen: Die Vorlage wählt nur aus Lagen, die diese Hülle
	 * anbietet (Kopfleiste oben oder unten), und schaltet Fähigkeiten ein
	 * (Mondbild). Die Reihenfolge im Dokument bleibt immer gleich.
	 */
	let vorlage = $state<Vorlage>('standard');
	const gestalt = $derived(vorlageDaten(vorlage));
	const kopfUnten = $derived(gestalt.kopf === 'unten');
	const mondbild = $derived((gestalt.faehigkeiten as readonly string[]).includes('mondbild'));

	/**
	 * Was ein `load` aus geschützten Wegen holt (`depends`); nach dem Abmelden neu.
	 * Schritt E2: darunter die Projektliste des Layouts; ihre 401 leitet zur Anmeldung (`+layout.ts`).
	 */
	const GESCHUETZT_GELADEN = new Set([
		'api:projects',
		'api:pc:benutzer',
		'api:daten',
		'api:vorgaenge',
		'api:entscheidungen',
		'api:zielbild',
		'api:anleitung',
		'api:schluessel'
	]);

	// Kopfleiste, Fassung 3: Brotkrumen und Markierung der Leiste aus Route und den schon geladenen Daten.
	const kopf = $derived(kopfleiste(page.route.id, page.params, page.data));

	/** Die Schublade (unter 1024 px); schließt bei jedem Seitenwechsel. */
	let schublade = $state(false);
	afterNavigate(() => {
		schublade = false;
	});

	// Etappe 4c: Jede neue Projektliste ist der Bau-Stand des Servers (frei).
	// shortcut: ohne den Runden-Schutz der FassungWache kann ein späteres load eine neuere Liste überschreiben, Zustand 3 flackert einige Sekunden; aufrüsten: Zähler in BauLage
	$effect(() => {
		bauLage.liste(data.leisteProjekte);
	});

	// Das PC-Symbol: die Werte des geschützten Kanals (der freie trägt seit Schritt E2 keine).
	$effect(() => {
		pcMinute.aufnehmen(live.pc);
	});

	/** Der Klick auf das Blatt: alles nachziehen, was die Seite zeigt (ohne neue Browserseite). */
	function nachziehen(): Promise<unknown> {
		return Promise.all([
			// SvelteKit 3: refreshAll ist das frühere invalidateAll (alle load neu).
			refreshAll(),
			anstehend.laden(),
			aufgaben.zaehlen(),
			aufgaben.benutzt ? aufgaben.laden() : undefined,
			passkeyAntraege.zaehlen()
		]);
	}

	onMount(() => {
		// Etappe S2: Die gemerkte Farbwahl gilt auf jeder Seite auch für die Farbe der
		// Titelleiste (theme-color, angeheftete App). Das tat bis S2 der Schalter im Fuß;
		// gewählt wird jetzt auf der Seite Einstellungen.
		themaAnwenden(themaLesen());
		// Gestaltungsvorlagen: Lage der Kopfleiste und Fähigkeiten aus der Vorlage,
		// Titelleiste in der Farbe des Farbsets; Wechsel kommen aus den Einstellungen.
		vorlage = vorlageLesen();
		vorlageAnwenden(vorlage);
		titelleisteFaerben();
		const gestaltung = (): void => {
			vorlage = vorlageLesen();
			titelleisteFaerben();
		};
		window.addEventListener(GESTALTUNG_EREIGNIS, gestaltung);
		// Mondphase und Tag/Nacht am <html> (data-mondphase …) für Vorlagen, aus dem Himmel am Blickort.
		const offZustand = zustandBeobachten();
		// Kopfleiste, Fassung 2: genau ein Kanal je Seite. Angemeldet der geschützte
		// (live.svelte.ts), sonst der freie; freikanal.svelte.ts wählt und wechselt.
		freierKanal.start();
		// Live-Kanal der offenen Aufgaben; die Liste laden die Kästen selbst (Start, Projekte).
		const offAufgaben = aufgaben.start();
		// „Anstehend“ einmal für alle: Zahl an „Anstehend“, Glocke, Zähler „wartet“ der Leiste.
		const offAnstehend = anstehend.start();
		// Offene Passkey-Anträge an „Schlüssel“ (Etappe 7c); ohne Anmeldung 0.
		const offAntraege = passkeyAntraege.start();
		// Etappe 4c: Bau-Stand der Seiten (Sätze nur angemeldet; Zustand 3 am Live-Punkt).
		const offBau = bauLage.start();
		// Ein Bau ist fertig (grün oder rot): die Projektliste mit dem Bau-Stand neu.
		const offBauListe = live.onBau((b) => {
			if (b.zustand !== 'laeuft') void invalidate((u) => u.href === 'api:projects');
		});
		// Kopfleiste, Fassung 3: mitzählen, was der Kanal bringt (Aktualitätsprüfung im Blatt).
		const offAktualitaet = aktualitaet.start();
		// Etappe 2d: Nur was sich geändert hat, lädt neu (ein Projekt: Liste und
		// seine Seite; data/pc.toml: die PC-Werte), ohne Neuladen der Seite.
		// Viele auf einmal kommen als ein Ereignis, also auch nur ein Neuladen.
		const off = live.onInhalt((a) => {
			void invalidate(betroffen(a));
		});
		// Abmelden, Widerruf, Ablauf: Benutzer-Daten (Rechnername, Platten, Ordner, Systemanwendungen)
		// und die Seiten aus geschützten Wegen kamen im Klartext; neu laden, ohne Anmeldung kommt nichts davon.
		const offAbgemeldet = freierKanal.onAbgemeldet(() => {
			void invalidate((u) => GESCHUETZT_GELADEN.has(u.href));
		});
		// Vorgänge kommen nicht als Dateiänderung, sondern als eigenes Ereignis.
		// Live-Lücken: gezielt die Übersicht der Vorgänge statt refreshAll; was ein
		// Vorgang sonst ändert, kommt als `speicher` mit Bereich `vorgaenge`.
		const offVorgang = live.onVorgang(() => {
			void invalidate(vorgangBetroffen());
		});
		// Live-Lücken: Datenspeicher, Benutzer-Daten und docs/, je Bereich gezielt.
		const offBereich = live.onBereich((b) => {
			void invalidate(bereichBetroffen(b));
		});
		// Stufe 7c: Verlauf (`seit`) und Tageszähler der Vorgänge hängen am Tag am Blickort;
		// neu zur Mitternacht dort und wenn die Zone nach dem ersten Laden mit anderem Tag eintrifft.
		const offTag = beiNeuemTagAmBlickort(() => {
			void invalidate((u) => u.href === 'api:verlauf' || u.href === 'api:vorgaenge');
		});
		// Geänderte Bilder und Vorschauen: neue Version in der Adresse (beide Kanäle).
		const offAssets = assetStand.start();
		// Verpasste Ereignisse (Lücke in den Nummern, Verbindung war weg): alles neu laden.
		const offNachholen = live.onNachholen(() => {
			void refreshAll();
		});
		// Wird das Fenster breit (ab 1024 px steht die Leiste fest), ist die Schublade überflüssig.
		// Ihr Knopf ist dann ausgeblendet; der Fokus geht auf den Inhalt (`ersatz` oben).
		const breit = window.matchMedia('(min-width: 64rem)');
		const beiBreite = (e: MediaQueryListEvent): void => {
			if (e.matches) schublade = false;
		};
		breit.addEventListener('change', beiBreite);
		return () => {
			window.removeEventListener(GESTALTUNG_EREIGNIS, gestaltung);
			offZustand();
			off();
			offAbgemeldet();
			freierKanal.stop();
			offVorgang();
			offBereich();
			offTag();
			offAssets();
			offNachholen();
			offAufgaben();
			offAnstehend();
			offAntraege();
			offBau();
			offBauListe();
			offAktualitaet();
			breit.removeEventListener('change', beiBreite);
		};
	});
</script>

{#snippet leiste(ongewaehlt?: () => void)}
	<Seitenleiste
		projekte={data.leisteProjekte}
		gruppen={data.projektListe?.gruppen ?? []}
		markiert={kopf.markiert}
		daten={page.data}
		wartet={anstehend.wartet}
		bau={bauLage.live}
		jetztZahl={anstehend.jetzt}
		antragZahl={passkeyAntraege.offen}
		{ongewaehlt}
	/>
{/snippet}

<header class="top" class:unten={kopfUnten}>
	<!-- Unter 1024 px: die Seitenleiste als Schublade hinter einem Knopf (44 px). -->
	<div class="schublade">
		<Schublade
			beschriftung="Seiten und Projekte"
			titel="Seiten und Projekte"
			bind:offen={schublade}
			ersatz={() => document.getElementById('inhalt')}
		>
			{@render leiste(() => (schublade = false))}
		</Schublade>
	</div>
	<!-- Links: Brotkrumen; das Blatt prüft, ob alles aktuell ist, und scrollt nach oben. -->
	<div class="links">
		<Brotkrumen
			{kopf}
			laeuft={aktualitaet.laeuft}
			ergebnis={aktualitaet.ergebnis}
			onblatt={() => aktualitaet.pruefen(nachziehen)}
		/>
	</div>
	<!-- Rechts: die Teile aus KOPF_ENDE (huelle.ts), in der Reihenfolge der Liste. -->
	<div class="rechts">
		{#each KOPF_ENDE as t (t.id)}
			<t.teil />
		{/each}
	</div>
</header>

<div class="rahmen">
	<!-- Ab 1024 px steht die Leiste fest links. -->
	<div class="leiste-fest" class:unten={kopfUnten}>
		{@render leiste()}
	</div>
	<!-- tabindex -1: Fokusziel (etwa nach „gelesen“, wenn nichts mehr dasteht). -->
	<main id="inhalt" tabindex="-1">
		<!-- Einmal nach einer neuen Fassung: was sie bringt (Freigabe in einem Schritt). -->
		<NeuIn />
		{@render children()}
	</main>
</div>

<footer class="muted small" class:unten={kopfUnten}>
	<!-- Etappe S2: Farbwahl und der Satz zum Ort stehen auf der Seite Einstellungen. -->
	<!-- Die laufende Fassung, Link auf den Änderungsverlauf. -->
	<FassungFuss />
</footer>

<!-- Neue Fassung nach einem Bau: Hinweis am Live-Punkt, lädt nach 30 s von selbst (Etappe 4b, Wunsch). -->
<FassungWache />

{#if mondbild}
	<!-- Fähigkeit der Vorlage: der Mond in seiner heutigen Phase, nur Schmuck. -->
	<Mondbild />
{/if}

<!-- Vorlesen unten rechts, nur wenn in den Einstellungen an und eine Stimme auf dem Gerät da ist. -->
<Vorlesen />

<style>
	.top {
		position: sticky;
		top: 0;
		z-index: 10;
		display: flex;
		align-items: center;
		gap: 0.5rem;
		min-height: 4rem;
		padding: 0.625rem clamp(0.875rem, 3vw, 2rem);
		background: var(--kopf-flaeche);
		backdrop-filter: blur(10px);
		border-bottom: 1px solid var(--line);
	}
	/* Kopfleiste unten (Vorlage): nur die Anordnung wechselt (order in der
	   Spalte, die app.css für data-kopf-lage am body setzt), die Reihenfolge im
	   Dokument bleibt. Unter 37.5rem steht sie wie oben nicht klebend da, dann
	   am Ende der Seite vor dem Fuß. */
	.top.unten {
		top: auto;
		bottom: 0;
		order: 1;
		border-top: 1px solid var(--line);
		border-bottom: 0;
	}
	footer.unten {
		order: 2;
	}
	.schublade {
		display: flex;
		flex: none;
	}
	.links {
		flex: 1 1 auto;
		min-width: 0;
	}
	/* Rechts: die Teile aus KOPF_ENDE (huelle.ts), nie umbrechend. */
	.rechts {
		display: flex;
		flex: none;
		align-items: center;
		gap: 0.25rem;
		margin-inline-start: auto;
	}
	.rahmen {
		display: block;
	}
	.leiste-fest {
		display: none;
	}
	main:focus {
		outline: none;
	}
	main {
		min-width: 0;
		max-width: 1180px;
		margin: 0 auto;
		padding: 22px clamp(14px, 3vw, 32px) 40px;
	}
	/* Ab 1024 px: die Leiste fest links, kein Knopf für die Schublade. */
	@media (min-width: 64rem) {
		.schublade {
			display: none;
		}
		.rahmen {
			display: grid;
			grid-template-columns: 16rem minmax(0, 1fr);
			align-items: start;
		}
		.leiste-fest {
			position: sticky;
			top: 4rem;
			display: block;
			max-height: calc(100vh - 4rem);
			overflow-y: auto;
			overscroll-behavior: contain;
			border-right: 1px solid var(--line);
		}
		/* Kopfleiste unten: die Leiste klebt oben am Fenster. */
		.leiste-fest.unten {
			top: 0;
		}
		main {
			width: 100%;
		}
	}
	/* Handy: zwei Zeilen. Oben Knopf und rechts die Zeichen, darunter die
	   Brotkrumen über die ganze Breite; nicht klebend, damit der Inhalt sichtbar
	   bleibt. */
	@media (max-width: 37.5rem) {
		.top {
			position: static;
			flex-wrap: wrap;
			gap: 0 0.25rem;
			padding: 0.375rem 0.75rem 0.25rem;
		}
		.links {
			order: 3;
			flex: 1 0 100%;
		}
	}
	footer {
		display: grid;
		justify-items: center;
		gap: 0.5rem;
		text-align: center;
		padding: 20px;
	}
</style>
