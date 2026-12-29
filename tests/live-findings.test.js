/**
 * Funde aus dem Live-Test vom 27.12.2026. Gerendert werden die echten Ansichten (Vite + react-dom, wie singular.test.js).
 *
 *   LF-01  „Willkommen zurück“ zeigt „Auch fällig“ auch für Karteikarten, die noch nie bewertet wurden,
 *          mit derselben Zahl wie die Übersicht; ohne Karteikarten bleibt die alte Faustregel
 *   LF-02  Das Onboarding verspricht nichts, was von den Quizantworten abhinge: Sie werden nirgends benutzt
 *   LF-03  Der Notiz-Knopf im Chat steht im Kopf und schwebt nicht mehr über Text und Knöpfen
 *   LF-05  Cookie-Hinweis: Beide Antworten sehen gleich aus, der Text ist unverändert
 *   LF-06  Prüfung vom 29.12.2026: Kachel mit fälligen Karten, offene Punkte unter dem Lernzettel, „Nächsten Block starten“,
 *          Sätze zu Nacht und Schlaf nur abends, „Weiter“ neben dem Cookie-Hinweis
 *   (LF-04, die Kartennummer nach dem Kartenteil, steht in session-flow.test.js)
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

import { appReducer, initialState } from '../src/state/appReducer.js';
import { createTester } from './random/run.js';

const root = fileURLToPath(new URL('..', import.meta.url));
let vite;
before(async () => {
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  vite = await createServer({ configFile: false, root, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
});
after(async () => { await vite.close(); delete globalThis.localStorage; });

const render = async (path, props) => {
  const { default: Component } = await vite.ssrLoadModule(path);
  return renderToStaticMarkup(React.createElement(Component, props)).replace(/<style[\s\S]*?<\/style>/g, '');
};
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const noop = () => {};

describe('LF-01 „Auch fällig“ bei neuen Karteikarten', () => {
  const block = (id, extra = {}) => ({ id, title: 'Titel ' + id, status: 'completed', confidence: 'sicher', completedAt: new Date().toISOString(), difficulty: 'leicht', cards: [], ...extra });
  const blocks = [block(1), block(2, { status: 'not-started', confidence: null, completedAt: null })];
  // Karten so, wie die App sie nach dem Abschluss eines Blocks anlegt: fällig, aber noch nie bewertet
  const state = appReducer({ ...initialState, activeProjectId: 'p', topic: 'T', blocks }, { type: 'ADD_FLASHCARDS', projectId: 'p', payload: [
    { id: 'neu-1', concept: 'A', question: 'Was ist A?', answer: 'a', difficulty: 'leicht', blockId: 1, blockTitle: 'Titel 1' },
    { id: 'neu-2', concept: 'B', question: 'Was ist B?', answer: 'b', difficulty: 'leicht', blockId: 1, blockTitle: 'Titel 1' },
  ] });
  const props = (cards) => ({ blocks, flashcards: cards, activeProjectId: 'p', recommendedOrder: [1, 2], subjectHistory: [], projects: [], blocksAnalyzedTotal: 2, flashcardsCount: cards.length,
    onStartBlock: noop, onGoToDashboard: noop, onNewProject: noop, onAskExamResult: noop, onViewWeakSpots: noop, onViewProjects: noop, onSettings: noop, onViewFlashcards: noop });
  const welcome = async (cards) => text(await render('/src/screens/WelcomeBackScreen.jsx', props(cards)));

  it('die Karten sind wirklich neu (keine Bewertung, keine FSRS-Zahlen)', () => {
    assert.equal(state.flashcards.length, 2);
    for (const c of state.flashcards) assert.ok(!(c.stability > 0) && !(c.fsrs?.reps > 0));
  });
  it('gleiche Zahl wie in der Übersicht', async () => {
    assert.match(await welcome(state.flashcards), /Auch fällig 2 Karten/);
    assert.match(text(await render('/src/screens/dashboard/DashboardScreen.jsx', props(state.flashcards))), /2 Karten( heute)? fällig/);
  });
  it('Karten vorhanden, aber keine fällig: nichts erfinden, auch nicht nach der alten Faustregel', async () => {
    const later = state.flashcards.map((c) => ({ ...c, nextReview: '2099-01-01T00:00:00.000Z', fsrs: { ...c.fsrs, due: '2099-01-01T00:00:00.000Z' } }));
    const old = [block(1, { confidence: 'grosse_luecken' }), blocks[1]];
    const t = text(await render('/src/screens/WelcomeBackScreen.jsx', { ...props(later), blocks: old }));
    assert.doesNotMatch(t, /Auch fällig/);
  });
  it('ohne Karteikarten gilt die Faustregel weiter', async () => {
    const t = text(await render('/src/screens/WelcomeBackScreen.jsx', { ...props([]), blocks: [block(1, { confidence: 'grosse_luecken' }), blocks[1]] }));
    assert.match(t, /Auch fällig/); assert.doesNotMatch(t, /Auch fällig \d/);
  });
});

describe('LF-02 Onboarding verspricht nur, was stimmt', () => {
  const source = readFileSync(new URL('../src/screens/onboarding/OnboardingScreen1.jsx', import.meta.url), 'utf8');
  it('keine Zusage, die von den Quizantworten abhinge', () => {
    for (const promise of ['auf diese Stärken', 'worauf es bei dir ankommt', 'Anti-Ablenkungsplan', '25-min', 'deinen Stil', 'deinem Stil', 'KI-Lernassistentin', 'Lumo hat alles, was es braucht', 'Super!']) {
      assert.ok(!source.includes(promise), promise);
    }
  });
  it('Fragen, Antworten und Ablauf sind unverändert', async () => {
    const t = text(await render('/src/screens/onboarding/OnboardingScreen1.jsx', { onNext: noop }));
    for (const part of ['Wie gehst du meistens an neuen Stoff ran?', 'Lesen &amp; markieren', 'Anderen erklären', 'Was macht dir beim Lernen am meisten zu schaffen?', 'Konzentration halten', 'Dinge behalten', 'Wähle mindestens eine Option', 'Das will ich', 'Jetzt starten']) {
      assert.ok(t.includes(part), part);
    }
  });
});

describe('LF-03 Notiz-Knopf im Chat', () => {
  it('steht im Kopf, vor „Pause“, und ist nicht über den Inhalt gelegt', async () => {
    const html = await render('/src/screens/session/ExplainChatPhase.jsx', { block: { id: 1, title: 'Zellmembran', content: 'Inhalt' }, projectId: 'p', depth: 'simple', onDone: noop, onExit: noop });
    const at = html.indexOf('aria-label="Notizen öffnen"');
    assert.ok(at > 0, 'Knopf da');
    assert.ok(at < html.indexOf('Pause') && html.indexOf('Pause') < html.indexOf('<textarea'), 'im Kopf, nicht über dem Eingabefeld');
    // Neben dem Knopf ist weniger Platz: Ein langes Wort im Titel muss umbrechen, sonst rutscht „Pause“ aus dem Bild.
    assert.match(html.slice(0, at), /<div style="min-width:0;overflow-wrap:anywhere;hyphens:auto">/);
    const css = readFileSync(new URL('../src/styles/app.css', import.meta.url), 'utf8');
    const rule = css.match(/\.notes-btn \{[^}]*\}/)?.[0];
    assert.ok(rule, '.notes-btn'); assert.doesNotMatch(rule, /position:\s*(fixed|absolute)/);
    assert.doesNotMatch(css, /\.notes-fab/);
  });
});

describe('LF-05 Cookie-Hinweis', () => {
  it('„Ja, gerne“ und „Nur lokal“ sind gleich gestaltet und gleich breit, der Text ist unverändert', async () => {
    const html = await render('/src/components/CookieConsent.jsx', { onAccept: noop, onDecline: noop });
    const style = (label) => html.match(new RegExp(`<button([^>]*)>${label}</button>`))?.[1];
    assert.ok(style('Ja, gerne')); assert.equal(style('Ja, gerne'), style('Nur lokal'));
    assert.match(html, /grid-template-columns:1fr 1fr/);
    assert.match(text(html), /Fortschritt speichern\? Anonymer Cookie: Unser Server sichert deinen Lernstand, nur für diesen Browser\. Ja, gerne Nur lokal Datenschutzerklärung/);
  });
});

describe('LF-06 Wege und Texte (Prüfung vom 29.12.2026)', { concurrency: false }, () => {
  let tester;
  before(async () => { tester = await createTester(); });
  after(() => tester.stop());
  const GO_ON = /^(Notiert, weiter|Weiter lernen) →$/;
  const DAY = Date.UTC(2027, 0, 11, 13); // 14 Uhr in Berlin
  /** Fach mit drei Blöcken; `done` davon sind mit Lücken abgeschlossen (je drei Karten). Es bleibt stehen, wo „pruefen“ aufhört: am Blockende. */
  async function open({ done = 1, at = DAY, ...step } = {}) {
    const { world, u } = await tester.open({ startAt: at }); const s = () => u.front.screen;
    const tap = async (label, ms = 1500) => { const b = s().find(label).at(-1); assert.ok(b, `Knopf „${label}“ fehlt: ${s().text().slice(-500)}`); s().press(b); await world.advance(ms); };
    await u.run({ op: 'fach', m: 1, n: 3, then: 'ansehen', ...step });
    for (let b = 0; b < done; b += 1) { await u.run({ op: 'pruefen', b, qs: [2, 2], unsicher: true }); await world.advance(8000); }
    return { world, u, s, tap, text: () => s().text(), toSummary: async () => { await tap(GO_ON, 9000); await tap(/^Weiter/, 1500); } };
  }
  const run = (name, options, fn) => it(name, async () => { const page = await open(options); try { await fn(page); assert.deepEqual(page.world.problems.map((p) => p.detail), []); } finally { page.world.destroy(); } });

  run('Fund 6: Die Kachel öffnet genau die Karten, die sie zählt', { done: 2 }, async ({ world, u, s, tap, text }) => {
    u.front.load(); await world.advance(4000);
    assert.match(text(), /Auch fällig6 Karten/); const calls = tester.server.ai.calls;
    await tap(/^M1 Block 2.*3 Karten/);
    assert.match(text(), /Karteikarten↓ Export/, text().slice(0, 300)); assert.match(text(), /1 \/ 3/); assert.match(text(), /M1 Block 2/); assert.doesNotMatch(text(), /M1\.1/);
    assert.equal(tester.server.ai.calls, calls, 'ein KI-Aufruf für die Wiederholung');
    await tap('Alle Karten zeigen'); assert.match(text(), /1 \/ 6/);
    // Der übliche Weg über die Übersicht zeigt danach wieder alle
    await tap(/^← ?/); await tap(/Karten? .*(fällig|warte)/); assert.match(text(), /1 \/ 6/); assert.ok(!s().has('Alle Karten zeigen'));
  });

  run('Fund 7b: „Das war bei dir noch offen“ unter dem Lernzettel, beim Kopieren und Herunterladen', {}, async ({ world, u, tap, text }) => {
    const copied = []; u.front.page.window.navigator.clipboard = { writeText: async (t) => { copied.push(t); } };
    const stored = world.local().blocks[0].uncertainPoints; assert.deepEqual(stored, ['M1.1a']);
    await tap(/Lernzettel anzeigen/, 9000); assert.match(text(), /Merksatz\..*Das war bei dir noch offen.*M1\.1a/);
    await tap(GO_ON, 9000); const calls = tester.server.ai.calls;
    assert.match(text(), /„Merksatz\.“.*Das war bei dir noch offen.*M1\.1a.*Kopieren/);
    await tap('Kopieren'); await tap('↓ Download');
    for (const t of [copied.at(-1), world.downloads.at(-1)]) assert.match(t, /Merksatz: Merksatz\.\n\nDas war bei dir noch offen:\n- M1\.1a$/);
    assert.equal(tester.server.ai.calls, calls);
  });
  run('Fund 7b: ohne offene Punkte erscheint nichts', { done: 0 }, async ({ world, u, tap, text }) => {
    await u.run({ op: 'pruefen', b: 0, qs: [2, 2], unsicher: false }); await world.advance(3000);
    const copied = []; u.front.page.window.navigator.clipboard = { writeText: async (t) => { copied.push(t); } };
    await tap(/Lernzettel anzeigen/, 9000); assert.doesNotMatch(text(), /noch offen/);
    await tap(GO_ON, 9000); assert.match(text(), /„Merksatz\.“/); assert.doesNotMatch(text(), /noch offen/);
    await tap('Kopieren'); assert.match(copied.at(-1), /Merksatz: Merksatz\.$/);
  });

  run('Fund 13: „Nächsten Block starten“ startet den Block, der darüber steht', {}, async ({ world, tap, text, toSummary }) => {
    await toSummary(); const [, next] = /Als Nächstes(M1 Block \d)/.exec(text()) ?? []; assert.equal(next, 'M1 Block 2', text());
    await tap(/^Nächsten Block starten/); assert.match(text(), /Überspringen – einfach starten/, text().slice(0, 300));
    const calls = tester.server.ai.calls; await tap('Überspringen – einfach starten', 9000);
    assert.deepEqual(world.local().blocks.map((b) => [b.title, b.status, (b.cards || []).length > 0]), [['M1 Block 1', 'completed', true], [next, 'in-progress', true], ['M1 Block 3', 'not-started', false]]);
    assert.equal(tester.server.ai.calls, calls + 1, 'ein Aufruf für einen Blockstart');
  });
  for (const [hour, isEvening] of [[9, false], [14, false], [17, false], [21, true], [2, true]]) {
    run(`Fund 13: ${hour} Uhr, Sätze zu Nacht und Schlaf ${isEvening ? 'ja' : 'nein'}`, { at: Date.UTC(2027, 0, 11, hour - 1) }, async ({ text, toSummary }) => {
      await toSummary(); assert.match(text(), /Als Nächstes/);
      assert.equal(/Schlaf|Nacht|Bildschirm|stille Teil/.test(text()), isEvening, text());
    });
  }
  for (const [hour, isEvening] of [[14, false], [21, true]]) {
    run(`Fund 13: letzter Sprint-Block um ${hour} Uhr`, { at: Date.UTC(2027, 0, 11, hour - 1), n: 1, date: '2027-01-12', sprint: true }, async ({ text }) => {
      assert.match(text(), /Sprint abgeschlossen/); assert.equal(/vor dem Schlafen/.test(text()), isEvening, text());
      if (!isEvening) assert.match(text(), /Lies sie heute noch einmal\./);
    });
  }

  it('Fund 15: „Weiter“ bleibt neben dem Cookie-Hinweis im Bild: Die Karte darüber gibt nach (gemessen bei 375 × 667)', () => {
    const css = readFileSync(new URL('../src/screens/onboarding/OnboardingScreen1.jsx', import.meta.url), 'utf8');
    assert.match(/#ob-s1 \{[^}]*\}/.exec(css)[0], /grid-template-rows: minmax\(0, 1fr\) auto;/);
    assert.match(/\.ob-s1-canvas \{[^}]*\}/.exec(css)[0], /overflow-y: auto;/);
    // Letzte Einstiegsseite: „Jetzt starten“ war unten 18 px abgeschnitten, und die Seite ließ sich nicht rollen
    assert.match(/#ob-s3 \{[^}]*\}/.exec(css)[0], /overflow-y: auto;/);
    assert.match(/\.ob-r-cta-wrap \{[^}]*\}/.exec(css)[0], /position: sticky; bottom: -32px;/);
  });
});
