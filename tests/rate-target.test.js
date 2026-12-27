/**
 * Plan-Schritt 1 (docs/PLAN-KARTEN-IDENTITAET.md): Die Bewertung der Sitzung trifft nur eine eindeutig
 * passende Karteikarte. Gemockt, keine KI. Alte und neue Zuordnung stehen nebeneinander.
 */
import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { findRateTarget } from '../src/utils/rateTarget.js';
import { appReducer, initialState } from '../src/state/appReducer.js';
import { calculateNextReview } from '../src/utils/fsrs.js';

const BLOCK = { blockId: 1, blockTitle: 'Zellmembran', projectId: 'p-a' };
const card = (id, extra = {}) => ({
  id, concept: 'Lipiddoppelschicht', question: `F ${id}?`, answer: 'A.', hint: 'H.', status: 'review',
  blockId: 1, blockTitle: 'Zellmembran', projectId: 'p-a', aspect: 'verstehen',
  fsrs: { reps: 2, stability: 9.5, difficulty: 4.1, due: '2026-12-20T08:00:00.000Z' }, ...extra,
});
const hit = (cards, where = BLOCK, concept = 'Lipiddoppelschicht') => findRateTarget(cards, concept, where)?.id ?? null;

// So wurde bisher zugeordnet (App.jsx vor dieser Änderung).
const oldFind = (cards, concept) => {
  const lower = concept.toLowerCase().trim();
  return cards.find((c) => (c.concept || c.front || '').toLowerCase().trim() === lower);
};

describe('Fälle', () => {
  it('A: zwei Karten, ein Begriff, gleiches Fach: nur „verstehen“, in jeder Reihenfolge', () => {
    const v = card('v'); const a = card('a', { aspect: 'anwenden' });
    assert.equal(hit([v, a]), 'v');
    assert.equal(hit([a, v]), 'v');
  });
  it('A: nur eine „anwenden“-Karte: nichts', () => {
    assert.equal(hit([card('a', { aspect: 'anwenden' })]), null);
  });
  it('B: gleicher Begriff in zwei Fächern: nur das aktuelle Fach, in jeder Reihenfolge', () => {
    const a = card('a'); const b = card('b', { projectId: 'p-b' });
    assert.equal(hit([b, a]), 'a');
    assert.equal(hit([a, b]), 'a');
    assert.equal(hit([a, b], { ...BLOCK, projectId: 'p-b' }), 'b');
    assert.equal(hit([b], BLOCK), null, 'Karte nur im anderen Fach: nichts');
  });
  it('B: anderer Block gleichen Fachs wird nicht getroffen', () => {
    assert.equal(hit([card('x', { blockId: 2, blockTitle: 'Zellkern' })]), null);
  });
  it('C: alte Karte ohne Fach und Art: nur bei gleichem Block und Blocktitel', () => {
    const old = card('old', { projectId: undefined, aspect: undefined });
    assert.equal(hit([old]), 'old');
    assert.equal(hit([card('o2', { projectId: undefined, aspect: undefined, blockTitle: 'Anderer Titel' })]), null);
    assert.equal(hit([card('o3', { projectId: undefined, aspect: undefined, blockTitle: undefined })]), null);
  });
  it('C: alte und neue Karte zum selben Begriff: mehrdeutig, nichts', () => {
    const old = card('old', { projectId: undefined, aspect: undefined });
    assert.equal(hit([old, card('neu')]), null);
    assert.equal(hit([card('neu'), old]), null);
  });
  it('mehrere gleiche Karten: nichts', () => {
    assert.equal(hit([card('x'), card('y')]), null);
  });
  it('D: frisch erzeugte Karte kommt erst nach der Bewertung: der Bestand zur Bewertungszeit enthält sie nicht', () => {
    assert.equal(hit([]), null);
    assert.equal(hit([card('alt-anderer-begriff', { concept: 'Zellkern' })]), null);
    // Reihenfolge in der Sitzung: Bewertung am Ende der Kartenphase, Karten beim Abschluss danach.
    const s = readFileSync(new URL('../src/screens/session/SessionScreen.jsx', import.meta.url), 'utf8');
    assert.ok(s.indexOf('onSaveCardResults?.(answerResults') < s.indexOf('<BlockCompletePhase'));
  });
  it('gemeisterte Karte plus neue offene Karte: die offene', () => {
    assert.equal(hit([card('m', { status: 'mastered' }), card('o')]), 'o');
    assert.equal(hit([card('o'), card('m', { status: 'mastered' })]), 'o');
    assert.equal(hit([card('m', { status: 'mastered' })]), null);
  });
  it('Begriff: gleiche Normalisierung wie bisher (Groß/Klein, Rand), Karten mit „front“, leere Begriffe', () => {
    assert.equal(hit([card('x', { concept: '  LIPIDDOPPELSCHICHT ' })]), 'x');
    assert.equal(hit([card('f', { concept: undefined, front: 'Lipiddoppelschicht' })]), 'f');
    assert.equal(hit([card('x')], BLOCK, '   '), null);
    assert.equal(hit([card('x')], { projectId: 'p-a' }), null, 'ohne Block kein Ziel');
    assert.equal(hit([null, undefined, card('x')]), 'x');
  });
  it('ohne aktuelles Fach: nur alte Karten kommen in Frage', () => {
    const where = { blockId: 1, blockTitle: 'Zellmembran', projectId: undefined };
    assert.equal(hit([card('neu')], where), null);
    assert.equal(hit([card('alt', { projectId: undefined })], where), 'alt');
  });
});

// Handler wie in App.jsx, mit alter oder neuer Zuordnung; Rest (Qualität, FSRS, Reducer) unverändert.
function rate(cards, results, pick) {
  let state = { ...initialState, flashcards: cards };
  const updates = [];
  for (const [concept, q] of Object.entries(results)) {
    const c = pick(state.flashcards, concept);
    if (!c) continue;
    const quality = typeof q === 'number' ? Math.max(0, Math.min(3, Math.round(q))) : (q ? 2 : 0);
    updates.push({ id: c.id, updates: calculateNextReview(c, quality) });
  }
  if (updates.length) state = appReducer(state, { type: 'UPDATE_FLASHCARDS_BATCH', payload: updates });
  return JSON.stringify(state.flashcards);
}
const newPick = (cards, concept) => findRateTarget(cards, concept, BLOCK);

describe('Regression und Zufall', () => {
  it('Ziel dasselbe wie früher: das Ergebnis ist byte-gleich (Qualität, FSRS, Reducer)', () => {
    mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-22T10:00:00.000Z') });
    try {
      const cards = [card('a'), card('b', { concept: 'Zellkern', status: 'new', fsrs: undefined })];
      for (const q of [0, 1, 2, 3, true, false, 2.6]) {
        assert.equal(rate(cards, { Lipiddoppelschicht: q, zellkern: q }, newPick), rate(cards, { Lipiddoppelschicht: q, zellkern: q }, oldFind));
      }
    } finally { mock.timers.reset(); }
  });
  it('200 Zufallsstände: genau ein Kandidat und gleiches Ziel wie früher → byte-gleich; jede nicht bewertete Karte byte-gleich', () => {
    mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-22T10:00:00.000Z') });
    let same = 0, changed = 0, none = 0;
    try {
      const rng = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      for (let seed = 1; seed <= 200; seed++) {
        const r = rng(seed); const pick = (v) => v[Math.floor(r() * v.length)];
        const cards = Array.from({ length: 2 + Math.floor(r() * 4) }, (_, i) => card(`k${i}`, {
          concept: pick(['Lipiddoppelschicht', 'lipiddoppelschicht ', 'LIPIDDOPPELSCHICHT', 'Zellkern']), projectId: pick(['p-a', 'p-a', 'p-b', undefined]),
          aspect: pick([undefined, 'verstehen', 'anwenden']), status: pick(['new', 'learning', 'review', 'mastered']),
          blockId: pick([1, 1, 1, 2]), blockTitle: pick(['Zellmembran', 'Zellmembran', 'Zellmembran', 'Anderer']),
          fsrs: { reps: Math.floor(r() * 9), stability: r() * 40, difficulty: 1 + r() * 9, due: '2026-12-1' + Math.floor(r() * 9) + 'T08:00:00.000Z' },
        }));
        const results = { Lipiddoppelschicht: pick([0, 1, 2, 3]) };
        const before_ = JSON.stringify(cards);
        const o = oldFind(cards, 'Lipiddoppelschicht'); const n = findRateTarget(cards, 'Lipiddoppelschicht', BLOCK);
        const after = JSON.parse(rate(cards, results, newPick));
        assert.equal(JSON.stringify(cards), before_, 'Eingabe unverändert');
        for (const c of after) if (c.id !== n?.id) assert.equal(JSON.stringify(c), JSON.stringify(cards.find((x) => x.id === c.id)), `Startwert ${seed}`);
        if (!n) none++;
        else if (n === o) { same++; assert.equal(rate(cards, results, newPick), rate(cards, results, oldFind), `Startwert ${seed}`); }
        else changed++;
      }
    } finally { mock.timers.reset(); }
    assert.ok(same > 10 && changed > 5 && none > 10, `Verteilung ${same}/${changed}/${none}`);
  });
});

describe('Verdrahtung', () => {
  // Bis Dezember 2026 stand die Rechnung in App.jsx und war nur als Quelltext prüfbar. Jetzt prüft dieser Test das Verhalten.
  it('der Reducer nutzt findRateTarget mit Fach und Block; Qualität und FSRS unverändert', () => {
    mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-22T10:00:00.000Z') });
    try {
      const cards = [card('fremdes-fach', { projectId: 'p-b' }), card('anderer-block', { blockId: 2, blockTitle: 'Zellkern' }), card('anwenden', { aspect: 'anwenden' }),
        card('alt-anderer-titel', { projectId: undefined, blockTitle: 'Anderer' }), card('m', { status: 'mastered' }), card('ziel'), card('kern', { concept: 'Zellkern', status: 'new', fsrs: undefined })];
      for (const q of [0, 1, 2, 3, 2.6]) {
        let s = { ...initialState, activeProjectId: 'p-a', currentBlockId: 1, blocks: [{ id: 1, title: 'Zellmembran' }], flashcards: cards };
        for (const concept of ['Lipiddoppelschicht', 'zellkern']) s = appReducer(s, { type: 'RATE_CARD', round: 'r', concept, quality: q, at: Date.now() });
        s = appReducer(s, { type: 'APPLY_ROUND', round: 'r', now: Date.now() });
        assert.equal(JSON.stringify(s.flashcards), rate(cards, { Lipiddoppelschicht: q, zellkern: q }, newPick), `Qualität ${q}`);
        assert.deepEqual(s.flashcards.filter((c, i) => c !== cards[i]).map((c) => c.id), ['ziel', 'kern']);
      }
    } finally { mock.timers.reset(); }
    const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
    assert.doesNotMatch(app, /findRateTarget|calculateNextReview|\.flashcards\.find\(/, 'keine zweite Zuordnung in App.jsx');
  });
});
