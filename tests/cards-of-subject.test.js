/**
 * Anzeigen nur für das aktuelle Fach (docs/PLAN-KARTE-FACH.md, Schritt 2). Reine Filter.
 *   CS-01  Regeln: fremdes Fach ausgeblendet, alte und verwaiste Karten sichtbar, „-sync“
 *   CS-02  Zufällige Stände (zwei Fächer, alt/neu gemischt): nichts verschwindet aus allen Ansichten,
 *          Eingaben byte-gleich, dieselben Objekte, ein einzelnes Fach sieht aus wie bisher
 *   CS-03  Die echte Ansicht am Sitzungsende: Karten eines anderen Fachs mit Block 1 zählen nicht mit
 *   CS-04  App.jsx gibt den Anzeigen die gefilterte Liste, Speichern und Bewerten laufen über alle Karten
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { renderToString } from 'react-dom/server';
import { createElement } from 'react';
import { cardsOfSubject, cardsOfBlock } from '../src/utils/cardsOfSubject.js';
import { appReducer, initialState } from '../src/state/appReducer.js';

const clone = (x) => JSON.parse(JSON.stringify(x));
const rng = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const pick = (r, list) => list[Math.floor(r() * list.length)];
const DAY = 86_400_000;
const at = (days) => new Date(Date.now() + days * DAY).toISOString();
const block = (id, title) => ({ id, title, status: 'completed', confidence: 'unsicher', subject: 'x' });
const PA = { id: 'p-a', blocks: [block(1, 'Zelle'), block(2, 'Membran')] };
const PB = { id: 'p-b', blocks: [block(1, 'Revolution'), block(2, 'Bastille')] };
const card = (id, blockId, blockTitle, projectId, extra = {}) => ({ id, blockId, ...(blockTitle ? { blockTitle } : {}), ...(projectId ? { projectId } : {}), concept: 'K' + id, status: 'new', ...extra });
const ids = (list) => list.map((c) => c.id);

describe('CS-01 Regeln', () => {
  const cards = [
    card('alt-a', 1, 'Zelle'), card('alt-b', 1, 'Revolution'), card('neu-a', 1, 'Zelle', 'p-a'), card('neu-b', 1, 'Revolution', 'p-b'),
    card('waise', 1, 'Weg', 'p-geloescht'), card('ohne-titel', 1, undefined),
  ];
  it('Liste: nur die Karte des anderen Fachs fehlt', () => {
    assert.deepEqual(ids(cardsOfSubject(cards, 'p-a', [PA, PB])), ['alt-a', 'alt-b', 'neu-a', 'waise', 'ohne-titel']);
  });
  it('Blockzähler: alte Karten nur mit passendem Titel (ohne Titel wie bisher), neue nach Fach', () => {
    const mine = cardsOfSubject(cards, 'p-a', [PA, PB]);
    assert.deepEqual(ids(cardsOfBlock(mine, PA.blocks[0], 'p-a')), ['alt-a', 'neu-a', 'ohne-titel']);
  });
  it('„<nummer>-sync“: solange das Original fehlt, bleiben dessen Karten sichtbar; sonst gehören sie zum Original', () => {
    const c = [card('n', 1, 'Zelle', 'p-a')];
    const sync = { ...PA, id: 'p-a-sync' };
    assert.equal(cardsOfSubject(c, 'p-a-sync', [sync]).length, 1);
    assert.equal(cardsOfSubject(c, 'p-a-sync', [PA, sync]).length, 0);
  });
  it('noch ohne Fach-Nummer (nie gespeichert): alte Karten sichtbar, Karten gespeicherter Fächer nicht', () => {
    assert.deepEqual(ids(cardsOfSubject(cards, null, [PA])), ['alt-a', 'alt-b', 'neu-b', 'waise', 'ohne-titel']);
  });
});

describe('CS-02 zufällige Stände', () => {
  it('200 Stände: kein Verlust über alle Ansichten, Daten byte-gleich, ein Fach allein sieht alles', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const r = rng(seed);
      const label = `Startwert ${seed}`;
      const cards = Array.from({ length: 1 + Math.floor(r() * 12) }, (_, i) => {
        const subject = pick(r, [PA, PB]);
        const b = pick(r, subject.blocks);
        const projectId = pick(r, [undefined, undefined, subject.id, subject.id, 'p-weg']);
        const title = pick(r, [b.title, b.title, 'Früherer Titel', undefined]);
        return card(String(i), b.id, title, projectId, { fsrs: { reps: i, due: at(i) }, nextReview: at(i) });
      });
      const before_ = JSON.stringify(cards);
      const projects = [PA, PB];
      const views = [PA.id, PB.id, null].map((active) => cardsOfSubject(cards, active, projects));
      for (const c of cards) assert.ok(views.some((v) => v.includes(c)), `${label}: ${c.id} verschwindet aus allen Ansichten`);
      for (const [active, view] of [[PA.id, views[0]], [PB.id, views[1]]]) {
        const other = active === PA.id ? PB.id : PA.id;
        assert.ok(view.every((c) => c.projectId !== other), `${label}: fremdes Fach sichtbar`);
        for (const c of cards.filter((x) => !x.projectId)) assert.ok(view.includes(c), `${label}: alte Karte ${c.id} wie bisher sichtbar`);
        for (const b of (active === PA.id ? PA : PB).blocks) {
          for (const c of cardsOfBlock(view, b, active)) {
            assert.equal(c.blockId, b.id, label);
            assert.ok(c.projectId === active || !c.blockTitle || c.blockTitle === b.title, `${label}: fremder Titel gezählt`);
          }
        }
      }
      assert.deepEqual(cardsOfSubject(cards, PA.id, [PA]).length, cards.length, `${label}: nur ein gespeichertes Fach → alles wie bisher`);
      assert.deepEqual(cardsOfSubject(cards, null, []).length, cards.length, label);
      assert.equal(JSON.stringify(cards), before_, `${label}: Eingabe unverändert`);
    }
  });
});

describe('CS-03 Sitzungsende', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  let vite, Screen;
  before(async () => {
    vite = await createServer({ configFile: false, root, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
    ({ default: Screen } = await vite.ssrLoadModule('/src/screens/session/SessionSummaryScreen.jsx'));
  });
  after(() => vite.close());
  const draw = (flashcards, activeProjectId) => renderToString(createElement(Screen, {
    block: PB.blocks[0], evaluation: { status: 'unsicher' }, allBlocks: PB.blocks, flashcards, activeProjectId, onContinue() {}, onPause() {},
  })).replace(/<!-- -->/g, '').replace(/<[^>]+>/g, '');

  it('alte Karten eines anderen Fachs mit Block 1 ändern den Hinweis nicht mehr', () => {
    const bio = [card('b1', 1, 'Zelle', undefined, { status: 'review', fsrs: { due: at(20) } }), card('b2', 1, 'Zelle', undefined, { status: 'review', fsrs: { due: at(20) } })];
    const neu = [card('g1', 1, 'Revolution', 'p-b'), card('g2', 1, 'Revolution', 'p-b')];
    const all = [...bio, ...neu];
    const before_ = clone(all);
    assert.match(draw(cardsOfSubject(all, 'p-b', [PA, PB]), 'p-b'), /Deine Karten liegen jetzt bereit/);
    assert.deepEqual(all, before_);
  });
});

describe('CS-04 Verdrahtung in App.jsx', () => {
  const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  it('jede Anzeige bekommt die gefilterte Liste', () => {
    assert.match(app, /import \{ cardsOfSubject \} from '\.\/utils\/cardsOfSubject\.js';/, 'der Build meldet einen fehlenden Import nicht');
    assert.equal(app.split('flashcards={subjectCards}').length - 1, 5, 'Willkommen, Dashboard, Karteikarten, Lücken, Session');
    assert.equal(app.split('flashcards={state.flashcards}').length - 1, 0);
    assert.match(app, /flashcardsCount={subjectCards\.length}/);
  });
  it('Speichern und Bewerten arbeiten weiter mit allen Karten', () => {
    assert.match(app, /flashcards: state\.flashcards,/);
    // Bewertet wird im Reducer über alle Karten (ratingJournal.js, Zuordnung in rateTarget.js), keine geht verloren.
    const all = [card('fremd', 1, 'Zelle', 'p-b'), card('alt', 1, 'Zelle', undefined, { concept: 'A' }), card('neu', 1, 'Zelle', 'p-a', { concept: 'B' })];
    let s = { ...initialState, activeProjectId: 'p-a', currentBlockId: 1, blocks: [{ id: 1, title: 'Zelle' }], flashcards: clone(all) };
    for (const concept of ['A', 'B']) s = appReducer(s, { type: 'RATE_CARD', round: 'r', concept, quality: 2, at: Date.now() });
    s = appReducer(s, { type: 'APPLY_ROUND', round: 'r', now: Date.now() });
    assert.deepEqual(s.flashcards.map((c) => [c.id, c.fsrs?.reps ?? 0]), [['fremd', 0], ['alt', 1], ['neu', 1]]);
    assert.deepEqual(s.flashcards[0], all[0]);
  });
});

describe('CS-05 „Meine Fächer“: wartende Karten je Fach, und der Hinweis zum Export', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  let vite, Screen;
  before(async () => {
    vite = await createServer({ configFile: false, root, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
    ({ default: Screen } = await vite.ssrLoadModule('/src/screens/ProjectsScreen.jsx'));
  });
  after(() => vite.close());
  const subjects = [{ ...PA, topic: 'Biologie' }, { ...PB, topic: 'Geschichte' }];
  const lines = (allCards) => renderToString(createElement(Screen, { projects: subjects, allCards, onLoad() {}, onNew() {}, onDelete() {} }))
    .replace(/<!-- -->/g, '').replace(/<[^>]+>/g, '\n').split('\n').filter((l) => /wartet|warten/.test(l));

  it('Fach mit fälligen Karten bekommt eine Zeile, ein Fach ohne keine', () => {
    assert.deepEqual(lines([card('1', 1, 'Zelle', 'p-a'), card('2', 2, 'Membran', 'p-a'), card('3', 1, 'Revolution', 'p-b', { status: 'review', fsrs: { due: at(20) } })]), ['2 Karten warten']);
    assert.deepEqual(lines([card('1', 1, 'Revolution', 'p-b')]), ['1 Karte wartet']);
    assert.deepEqual(lines([]), []);
  });
  it('alte Karten ohne Fach, gemeisterte und Karten fremder Nummern zählen nicht; nichts wird geändert', () => {
    const all = [card('alt', 1, 'Zelle'), card('fertig', 1, 'Zelle', 'p-a', { status: 'mastered' }), card('waise', 1, 'Weg', 'p-geloescht')];
    const before_ = JSON.stringify(all);
    assert.deepEqual(lines(all), []);
    assert.equal(JSON.stringify(all), before_);
  });
  it('App.jsx gibt der Fächer-Liste alle Karten; der Karteikarten-Bildschirm sagt, was der Export enthält', () => {
    assert.match(readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8'), /allCards={state\.flashcards}/);
    assert.match(readFileSync(new URL('../src/screens/FlashcardScreen.jsx', import.meta.url), 'utf8'), /Karten dieses Fachs und ältere Karten ohne Fach/);
  });
});

describe('CS-06 Fach löschen nimmt genau die Karten dieses Fachs mit', () => {
  const fsrs = { reps: 3, state: 2, due: at(5), stability: 3.2, difficulty: 5.1 };
  const cards = [
    card('a1', 1, 'Zelle', 'p-a', { fsrs }), card('a2', 2, 'Membran', 'p-a'),
    card('b1', 1, 'Revolution', 'p-b', { fsrs }),
    card('alt-a', 1, 'Zelle', undefined, { fsrs }), card('alt-b', 1, 'Revolution'),
    card('waise', 1, 'Weg', 'p-geloescht'), card('sync', 1, 'Zelle', 'p-a-sync'),
  ];
  const state = () => clone({ ...initialState, projects: [PA, PB], activeProjectId: 'p-b', blocks: PB.blocks, flashcards: cards });
  const del = (s, id) => appReducer(s, { type: 'DELETE_PROJECT', payload: id });
  const rest = (without) => JSON.stringify(cards.filter((c) => !without.includes(c.id)));

  it('anderes Fach gelöscht: nur dessen Karten fehlen, alle anderen byte-gleich, Arbeitsstand bleibt', () => {
    const s0 = state();
    const s = del(s0, 'p-a');
    assert.equal(JSON.stringify(s.flashcards), rest(['a1', 'a2']));
    assert.deepEqual(ids(s.projects), ['p-b']);
    assert.equal(s.blocks, s0.blocks);
    assert.equal(JSON.stringify(s0.flashcards), JSON.stringify(cards), 'Eingabe unverändert');
    assert.equal(JSON.stringify(del(s, 'p-a').flashcards), JSON.stringify(s.flashcards), 'zweimal ausführen ändert nichts');
  });
  it('aktives Fach gelöscht: dessen Karten fehlen, alte Karten ohne Fach bleiben', () => {
    const s = del(state(), 'p-b');
    assert.equal(JSON.stringify(s.flashcards), rest(['b1']));
    assert.deepEqual(s.blocks, []);
    assert.equal(s.activeProjectId, null);
  });
  it('Fach ohne Karten: keine Karte ändert sich', () => {
    const s = del({ ...state(), projects: [PA, PB, { id: 'p-leer', blocks: [] }] }, 'p-leer');
    assert.equal(JSON.stringify(s.flashcards), JSON.stringify(cards));
  });
  it('ohne Fach-Nummer im Auftrag: keine Karte wird entfernt', () => {
    for (const id of [undefined, null, '']) assert.equal(JSON.stringify(del(state(), id).flashcards), JSON.stringify(cards), String(id));
  });
});
