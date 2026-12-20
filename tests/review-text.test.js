/**
 * Sitzungsende: Die Zeitangabe richtet sich nach den tatsächlichen Fälligkeiten der angezeigten Karten.
 * Neue Karten ohne FSRS sind sofort fällig (wie im Dashboard, isDueForReview). Keine Kartenzahl.
 *   RT-01  Regel: alle fällig, gemischt, keine fällig, gemastert, leer, kaputtes Datum
 *   RT-02  Die echte Ansicht (SessionSummaryScreen) mit Alt- und Neu-Karten
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { renderToString } from 'react-dom/server';
import { createElement } from 'react';
import { reviewNotice } from '../src/utils/reviewText.js';
import { getDueCards } from '../src/utils/fsrs.js';

const DAY = 86_400_000;
const at = (days) => new Date(Date.now() + days * DAY).toISOString();
/** Alt-Karte: bewertet, Termin in `days` Tagen. */
const alt = (days, extra = {}) => ({ id: 'a' + days, blockId: 1, status: 'review', fsrs: { due: at(days), reps: 3 }, nextReview: at(days), ...extra });
/** Neue Karte aus dem Block-Abschluss: ohne fsrs und nextReview. */
const neu = (n = 0) => ({ id: 'n' + n, blockId: 1, status: 'new', reviewCount: 0 });
const say = (cards) => { const n = reviewNotice(cards); return n && `${n.before} ${n.when}${n.after}`; };

describe('RT-01 Regel', () => {
  it('neue Karten ohne FSRS: liegen jetzt bereit (nie „in zwei Wochen“)', () => {
    assert.equal(say([neu(1), neu(2)]), 'Deine Karten liegen jetzt bereit, wann immer du magst.');
    assert.equal(say([neu(1)]), 'Deine Karte liegt jetzt bereit, wann immer du magst.');
  });

  it('der gemeldete Fall: 5 neue und 2 Alt-Karten mit Termin in zwei Wochen', () => {
    const cards = [alt(14), alt(15), neu(1), neu(2), neu(3), neu(4), neu(5)];
    assert.equal(say(cards), 'Ein Teil deiner Karten liegt jetzt schon bereit, der Rest kommt später wieder.');
    assert.equal(getDueCards(cards).length, 5, 'deckt sich mit der Zählung im Dashboard');
  });

  it('keine fällig: die früheste Fälligkeit zählt, nicht der Median', () => {
    assert.equal(say([alt(3), alt(20), alt(25)]), 'Die nächsten Karten kommen in 3 Tagen wieder.');
    assert.equal(say([alt(1)]), 'Deine Karte kommt morgen wieder.');
    assert.equal(say([alt(9)]), 'Deine Karte kommt in etwa einer Woche wieder.');
    assert.equal(say([alt(14)]), 'Deine Karte kommt in etwa zwei Wochen wieder.');
    assert.equal(say([alt(30)]), 'Deine Karte kommt in ein paar Wochen wieder.');
    assert.equal(say([alt(90)]), 'Deine Karte kommt in ein paar Monaten wieder.');
  });

  it('überfällige Alt-Karte: bereit; nur altes nextReview (SM-2) zählt auch', () => {
    assert.equal(say([alt(-3)]), 'Deine Karte liegt jetzt bereit, wann immer du magst.');
    assert.equal(say([{ id: 's', status: 'review', nextReview: at(5) }]), 'Deine Karte kommt in 5 Tagen wieder.');
  });

  it('gemasterte zählen nicht; ohne offene Karten oder bei kaputtem Datum kein Hinweis', () => {
    assert.equal(say([alt(5), alt(-1, { status: 'mastered' })]), 'Deine Karte kommt in 5 Tagen wieder.');
    for (const cards of [[], undefined, [null], [alt(2, { status: 'mastered' })], [{ status: 'review', nextReview: 'kaputt' }]]) {
      assert.equal(reviewNotice(cards), null);
    }
  });

  it('kein Hinweistext enthält eine Kartenzahl', () => {
    for (const cards of [[neu(1), neu(2), neu(3)], [neu(1), alt(9)], [alt(40), alt(60)]]) {
      assert.doesNotMatch(say(cards), /\d+ Karten?/);
    }
  });
});

describe('RT-02 die echte Ansicht', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  let vite, Screen;
  before(async () => {
    vite = await createServer({ configFile: false, root, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
    ({ default: Screen } = await vite.ssrLoadModule('/src/screens/session/SessionSummaryScreen.jsx'));
  });
  after(() => vite.close());

  const block = { id: 1, title: 'Zelle', status: 'completed', confidence: 'unsicher', subject: 'biologie' };
  const draw = (flashcards) => renderToString(createElement(Screen, {
    block, evaluation: { status: 'unsicher' }, allBlocks: [block], flashcards, onContinue() {}, onPause() {},
  })).replace(/<!-- -->/g, '').replace(/<[^>]+>/g, '');

  it('Alt- und Neu-Karten: „jetzt schon bereit“, keine „zwei Wochen“, Karten unverändert', () => {
    const cards = [alt(14), neu(1), neu(2)];
    const before_ = JSON.stringify(cards);
    const html = draw(cards);
    assert.match(html, /jetzt schon bereit/);
    assert.doesNotMatch(html, /zwei Wochen|\d Karten?\b/);
    assert.equal(JSON.stringify(cards), before_);
  });

  it('nur Alt-Karten in der Zukunft: Zeitangabe wie die früheste Fälligkeit', () => {
    assert.match(draw([alt(14), alt(20)]), /kommen in etwa zwei Wochen wieder/);
  });

  it('ohne Karten dieses Blocks: kein Hinweis', () => {
    assert.doesNotMatch(draw([{ ...neu(1), blockId: 2 }]), /bereit|wieder\./);
  });
});
