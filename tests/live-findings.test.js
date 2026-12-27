/**
 * Funde aus dem Live-Test vom 27.12.2026. Gerendert werden die echten Ansichten (Vite + react-dom, wie singular.test.js).
 *
 *   LF-01  „Willkommen zurück“ zeigt „Auch fällig“ auch für Karteikarten, die noch nie bewertet wurden,
 *          mit derselben Zahl wie die Übersicht; ohne Karteikarten bleibt die alte Faustregel
 *   LF-02  Das Onboarding verspricht nichts, was von den Quizantworten abhinge: Sie werden nirgends benutzt
 *   LF-03  Der Notiz-Knopf im Chat steht im Kopf und schwebt nicht mehr über Text und Knöpfen
 *   LF-05  Cookie-Hinweis: Beide Antworten sehen gleich aus, der Text ist unverändert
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
