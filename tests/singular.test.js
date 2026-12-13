/**
 * Einzahl bei 1 – je Fundstelle. Wo möglich wird die echte Komponente gerendert (Vite + react-dom,
 * beides schon vorhanden); zwei Ansichten entstehen erst durch Klicks, dort prüfen wir den Satz selbst
 * und dass die Komponente ihn benutzt.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

import { blocksOf, dueTomorrowText } from '../src/utils/countTexts.js';
import { exportProgressReport } from '../src/utils/projectExport.js';

const root = fileURLToPath(new URL('..', import.meta.url));
let vite; const store = new Map();
before(async () => {
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  vite = await createServer({ configFile: false, root, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
});
after(async () => { await vite.close(); delete globalThis.localStorage; });

const render = async (path, props) => {
  const { default: Component } = await vite.ssrLoadModule(path);
  return renderToStaticMarkup(React.createElement(Component, props)).replace(/<style[\s\S]*?<\/style>/g, '');
};
/** Sichtbarer Text, Tags entfernt. */
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const noop = () => {};
const past = '2020-01-01T00:00:00.000Z';
const block = (id, extra = {}) => ({ id, title: 'Titel ' + id, status: 'completed', confidence: 'sicher', difficulty: 'leicht', cards: [{ id: 'k', concept: 'K' }], ...extra });
const card = (id, blockId = 1) => ({ id, concept: 'K' + id, question: 'F?', blockId, difficulty: 'leicht', status: 'review', stability: 3, nextReview: past, fsrs: { reps: 2, state: 2, stability: 3, difficulty: 5, due: past, last_review: past } });

const dashboard = (blocks, flashcards, extra = {}) => render('/src/screens/dashboard/DashboardScreen.jsx', {
  blocks, recommendedOrder: blocks.map((b) => b.id), flashcards, projects: [], blocksAnalyzedTotal: blocks.length, flashcardsCount: flashcards.length,
  onStartBlock: noop, onNewProject: noop, onViewWeakSpots: noop, onViewProjects: noop, onSettings: noop, onViewFlashcards: noop, ...extra,
});

describe('Übersicht (Dashboard)', () => {
  it('bei 1: Konzept, Block, Karte – auch in den Vorlese-Texten und im Fertig-Satz', async () => {
    const html = await dashboard([block(1)], [card('a')]);
    const t = text(html);
    assert.match(t, /1 Konzept gemeistert/);
    assert.match(t, /1 Block verstanden/);
    assert.match(t, /1 Karte fällig/);
    assert.match(html, /aria-label="1 Karteikarte fällig – jetzt wiederholen"/);
    assert.match(html, /aria-label="1 von 1 Block abgeschlossen"/);
    assert.doesNotMatch(t, /1 Blöcke|Alle 1 |1 Konzepte|1 Karten /);
    assert.match(t, /Dein Block ist durchgearbeitet\. Stark\./);
  });
  it('bei 2 bleibt die Mehrzahl', async () => {
    const html = await dashboard([block(1), block(2)], [card('a'), card('b')]);
    const t = text(html);
    assert.match(t, /2 Konzepte gemeistert/);
    assert.match(t, /2 Blöcke verstanden/);
    assert.match(t, /2 Karten fällig/);
    assert.match(html, /aria-label="2 Karteikarten fällig – jetzt wiederholen"/);
    assert.match(t, /Alle 2 Blöcke durchgearbeitet\. Stark\./);
  });
  it('„Über alle Fächer“ steht über den Kacheln, ohne Kacheln nicht', async () => {
    assert.match(text(await dashboard([block(1)], [])), /Über alle Fächer 1 Konzept gemeistert 1 Block verstanden/);
    assert.doesNotMatch(text(await dashboard([block(1, { status: 'not-started', confidence: null })], [])), /Über alle Fächer/);
  });
});

describe('Weitere Ansichten', () => {
  it('Meine Fächer: 1/1 Block, 1/2 Blöcke', async () => {
    const projects = [{ id: 'a', topic: 'A', blocks: [block(1)] }, { id: 'b', topic: 'B', blocks: [block(1), block(2, { status: 'not-started' })] }];
    const t = text(await render('/src/screens/ProjectsScreen.jsx', { projects, onLoad: noop, onNew: noop, onDelete: noop }));
    assert.match(t, /1\/1 Block(?!e)/);
    assert.match(t, /1\/2 Blöcke/);
  });

  it('Sitzungs-Ende: 1 von 1 Block', async () => {
    const t = text(await render('/src/screens/session/SessionSummaryScreen.jsx', { block: block(1), evaluation: null, onContinue: noop, onPause: noop, allBlocks: [block(1)], flashcards: [], sessionMinutes: 3 }));
    assert.match(t, /1 von 1 Block geschafft/);
  });

  const welcome = (blocks, flashcards) => render('/src/screens/WelcomeBackScreen.jsx', {
    blocks, flashcards, recommendedOrder: blocks.map((b) => b.id), subjectHistory: [],
    onStartBlock: noop, onGoToDashboard: noop, onNewProject: noop, onAskExamResult: noop,
  });
  it('Willkommen zurück: ein einziger Block', async () => {
    const t = text(await welcome([block(1)], []));
    assert.match(t, /Du hast deinen Block gemeistert\./);
    assert.doesNotMatch(t, /alle 1 Blöcke/);
  });
  it('Willkommen zurück: „1 Karte“ bei „Auch fällig“', async () => {
    const t = text(await welcome([block(1), block(2, { status: 'not-started', confidence: null })], [card('a')]));
    assert.match(t, /Auch fällig 1 Karte(?!n)/);
  });
});

describe('Ansichten hinter Klicks', () => {
  const source = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
  it('Ankommen (FocusRitual): „X von 1 Block“', () => {
    assert.equal(blocksOf(1, 1), '1 von 1 Block');
    assert.equal(blocksOf(1, 3), '1 von 3 Blöcken');
    assert.match(source('src/screens/session/FocusRitualPhase.jsx'), /`Du hast \$\{blocksOf\(completedCount, totalCount\)\} geschafft\.`/);
  });
  it('Karteikarten-Ende: „1 Karte ist morgen wieder fällig.“', () => {
    assert.equal(dueTomorrowText(1), '1 Karte ist morgen wieder fällig.');
    assert.equal(dueTomorrowText(2), '2 Karten sind morgen wieder fällig.');
    assert.match(source('src/screens/FlashcardScreen.jsx'), /dueTomorrowText\(dueCards\.length\)/);
  });
});

describe('Export „Fortschritt teilen“', () => {
  const share = async (blocks, analysed) => {
    let out = '';
    store.set('lumo_project', JSON.stringify({ topic: 'T', blocks, blocksAnalyzedTotal: analysed }));
    Object.defineProperty(navigator, 'share', { configurable: true, value: async ({ text: body }) => { out = body; } });
    assert.equal(exportProgressReport().success, true);
    delete navigator.share;
    return out;
  };
  it('bei 1: „von 1 Block“ und „1 Block insgesamt“', async () => {
    const out = await share([block(1, { completed: true })], 1);
    assert.match(out, /1 von 1 Block abgeschlossen/);
    assert.match(out, /1 Block insgesamt analysiert/);
  });
  it('bei 2 die Mehrzahl', async () => {
    const out = await share([block(1), block(2)], 2);
    assert.match(out, /von 2 Blöcken abgeschlossen/);
    assert.match(out, /2 Blöcke insgesamt analysiert/);
  });
});
