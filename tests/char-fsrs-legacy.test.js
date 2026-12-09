/**
 * Charakterisierungstests: FSRS-Altdaten und Randfälle (Testlücken-Lauf, 2026-12)
 *
 * ZWECK: Das HEUTIGE Verhalten festhalten – nicht, wie es sein sollte. Wer hier etwas ändert und einen Test
 * rot macht, ändert damit den Lernplan echter Nutzer. Dann bewusst entscheiden, nicht einfach den Test anpassen.
 * Stellen, die wie Fehler aussehen, sind mit „BEFUND" markiert. Sie werden hier NICHT behoben (Auftrag: nur melden).
 *
 *   CF-01  SM-2-Altkarte wird migriert (Stabilität, Schwierigkeit, Fälligkeit aus nextReview)
 *   CF-02  BEFUND: SM-2-Karte mit Wiederholungen, aber ohne easeFactor → Schwierigkeit NaN → Fallback, bei jeder Bewertung neu
 *   CF-03  Karte nach JSON-Rundlauf (Daten als Text) wird weiter korrekt berechnet
 *   CF-04  Kaputter fsrs-Block / ungültiger Zustand → Notfall-Plan (1/2/4/7 Tage), fsrs wird null
 *   CF-05  BEFUND: Karte mit unlesbarem Datum gilt nie als fällig
 *   CF-06  getDueCards / getUpcomingCards: mastered raus, Karten ohne Datum, Grenzen
 *   CF-07  getRetentionPercent: Rechenwege und Randwerte (BEFUND: retrievability null → 0 %)
 *   CF-08  Unbekannte Bewertung (7, undefined) wird wie „Mittel" behandelt
 */
import { describe, it, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import {
  needsMigration, migrateSM2ToFSRS, calculateNextReview, isDueForReview,
  getDueCards, getUpcomingCards, getRetentionPercent, qualityToRating,
} from '../src/utils/fsrs.js';

// Festes „Jetzt": ts-fsrs würfelt mit Fuzz, aber aus der Uhrzeit. Mit eingefrorener Uhr ist alles reproduzierbar.
const NOW = Date.parse('2026-12-01T10:00:00.000Z');
const DAY = 86400000;
beforeEach(() => mock.timers.enable({ apis: ['Date'], now: NOW }));
afterEach(() => mock.timers.reset());

/** Eine typische Karte aus der SM-2-Zeit (vor FSRS) */
const sm2Card = () => ({
  id: 'sm2-a', concept: 'ATP', difficulty: 'mittel', status: 'review',
  easeFactor: 2.0, interval: 6, repetitions: 3,
  nextReview: '2026-12-02T10:00:00.000Z', lastReview: '2026-11-26T10:00:00.000Z',
});

describe('CF-01 SM-2-Altkarte', () => {
  it('needsMigration: nur ohne fsrs-Block und mit SM-2-Feld', () => {
    assert.equal(needsMigration(sm2Card()), true);
    assert.equal(needsMigration({ id: 'x' }), false, 'ganz neue Karte: keine Migration');
    assert.equal(needsMigration({ easeFactor: 2.5 }), true);
    assert.equal(needsMigration({ interval: 0 }), true, 'auch Intervall 0 zählt als SM-2-Feld');
    assert.equal(needsMigration({ ...sm2Card(), fsrs: {} }), false, 'sobald ein fsrs-Block da ist (auch leer), nie wieder');
  });

  it('migrateSM2ToFSRS übernimmt Fälligkeit und Stand, lässt die Anzeige-Schwierigkeit unberührt', () => {
    const m = migrateSM2ToFSRS(sm2Card());
    assert.equal(m.difficulty, 'mittel', 'Anzeigestufe bleibt Text');
    assert.equal(m._algorithm, 'fsrs6');
    assert.equal(m._migratedFromSM2, true);
    assert.equal(m.fsrs.state, 2, 'Review');
    assert.equal(m.fsrs.reps, 3);
    assert.equal(m.fsrs.lapses, 0, 'Fehlversuche aus SM-2 sind nicht bekannt → 0');
    assert.equal(m.fsrs.stability, Math.max(1, 6 * 0.8));
    assert.equal(m.fsrs.due.toISOString(), '2026-12-02T10:00:00.000Z');
    assert.equal(m.fsrs.last_review.toISOString(), '2026-11-26T10:00:00.000Z');
    // easeFactor 2.0 → 6 - (0.7/1.2)*5 = 3.0833…
    assert.ok(Math.abs(m.fsrs.difficulty - (6 - ((2.0 - 1.3) / 1.2) * 5)) < 1e-9);
    assert.equal(m.easeFactor, 2.0, 'alte Felder bleiben erhalten (nichts wird gelöscht)');
  });

  it('Standard-easeFactor 2.5 ergibt FSRS-Schwierigkeit 1 (leichteste Stufe), 1.3 ergibt 6', () => {
    assert.equal(migrateSM2ToFSRS({ ...sm2Card(), easeFactor: 2.5 }).fsrs.difficulty, 1);
    assert.equal(migrateSM2ToFSRS({ ...sm2Card(), easeFactor: 1.3 }).fsrs.difficulty, 6);
    assert.equal(migrateSM2ToFSRS({ ...sm2Card(), easeFactor: 9 }).fsrs.difficulty, 1, 'nach unten bei 1 gedeckelt');
  });

  it('Wiederholungen 0 → leere FSRS-Karte, fällig sofort', () => {
    const m = migrateSM2ToFSRS({ id: 'n', repetitions: 0, interval: 1, easeFactor: 2.5 });
    assert.equal(m.fsrs.state, 0);
    assert.equal(m.fsrs.reps, 0);
    assert.equal(m._migratedFromSM2, undefined, 'bei Neukarten kein Migrations-Flag');
    assert.equal(m.fsrs.due.getTime(), NOW);
  });

  it('1 Wiederholung → Learning, 2 und mehr → Review', () => {
    assert.equal(migrateSM2ToFSRS({ ...sm2Card(), repetitions: 1 }).fsrs.state, 1);
    assert.equal(migrateSM2ToFSRS({ ...sm2Card(), repetitions: 2 }).fsrs.state, 2);
    assert.equal(migrateSM2ToFSRS({ ...sm2Card(), repetitions: 9 }).fsrs.state, 2);
  });

  it('fehlendes nextReview/lastReview: fällig jetzt, letzte Wiederholung = jetzt minus Intervall', () => {
    const m = migrateSM2ToFSRS({ id: 'o', repetitions: 3, interval: 10, easeFactor: 2.0 });
    assert.equal(m.fsrs.due.getTime(), NOW);
    assert.equal(m.fsrs.last_review.getTime(), NOW - 10 * DAY);
  });

  it('calculateNextReview auf SM-2-Karte läuft über die Migration und liefert FSRS-Werte', () => {
    const r = calculateNextReview(sm2Card(), 2);
    assert.equal(r._algorithm, 'fsrs6');
    assert.ok(r.fsrs && r.fsrs.reps === 4, 'aus 3 Wiederholungen wird 4');
    assert.ok(new Date(r.nextReview).getTime() > NOW);
    assert.equal('difficulty' in r, false, 'Anzeige-Schwierigkeit wird nie zurückgeschrieben');
  });
});

describe('CF-02 BEFUND: SM-2-Karte ohne easeFactor', () => {
  const broken = () => ({ id: 'b', concept: 'x', repetitions: 3, interval: 6 });

  it('Migration erzeugt Schwierigkeit NaN', () => {
    assert.equal(Number.isNaN(migrateSM2ToFSRS(broken()).fsrs.difficulty), true);
  });

  it('Bewertung fällt in den Notfall-Plan, fsrs bleibt null, nächste Bewertung wieder', () => {
    const first = calculateNextReview(broken(), 2);
    assert.equal(first._algorithm, 'fallback');
    assert.equal(first.fsrs, null);
    assert.equal(first.interval, 4);
    assert.equal(first._fallbackReason, 'Invalid time value');
    // So wie der Reducer es zusammenführt:
    const merged = { ...broken(), ...first };
    assert.equal(needsMigration(merged), true, 'SM-2-Felder sind noch da, fsrs ist null → wieder Migration');
    assert.equal(calculateNextReview(merged, 3)._algorithm, 'fallback', 'Dauerschleife: die Karte kommt nie in FSRS an');
  });
});

describe('CF-03 JSON-Rundlauf', () => {
  it('Karte, deren Daten als Text gespeichert wurden, wird normal weiterberechnet', () => {
    const first = calculateNextReview({ id: 'j', concept: 'x' }, 2);
    const stored = JSON.parse(JSON.stringify({ id: 'j', concept: 'x', ...first }));
    assert.equal(typeof stored.fsrs.due, 'string');
    mock.timers.setTime(NOW + 2 * DAY);
    const second = calculateNextReview(stored, 2);
    assert.equal(second._algorithm, 'fsrs6');
    assert.equal(second.fsrs.reps, 2);
    assert.ok(second.fsrs.stability >= stored.fsrs.stability, 'Stabilität sinkt bei „Mittel" nicht');
  });

  it('Ergebnis ist selbst wieder JSON-tauglich (nextReview/lastReview sind Texte)', () => {
    const r = calculateNextReview({ id: 'k' }, 3);
    assert.equal(typeof r.nextReview, 'string');
    assert.equal(r.lastReview, new Date(NOW).toISOString());
    assert.deepEqual(JSON.parse(JSON.stringify(r)).nextReview, r.nextReview);
  });
});

describe('CF-04 Kaputte FSRS-Daten → Notfall-Plan', () => {
  const days = { 0: 1, 1: 2, 2: 4, 3: 7 };

  it('ungültiger Zustand (state 99): 1/2/4/7 Tage je Bewertung, fsrs wird null', () => {
    const card = { id: 'z', status: 'review', fsrs: { ...migrateSM2ToFSRS(sm2Card()).fsrs, state: 99 } };
    for (const q of [0, 1, 2, 3]) {
      const r = calculateNextReview(card, q);
      assert.equal(r._algorithm, 'fallback');
      assert.equal(r.fsrs, null, 'BEFUND: Der bisherige fsrs-Block geht verloren (Reducer überschreibt mit null)');
      assert.equal(r.interval, days[q]);
      assert.equal(new Date(r.nextReview).getTime(), NOW + days[q] * DAY);
      assert.equal(r.status, 'review', 'bisheriger Status bleibt');
      assert.match(r._fallbackReason, /state may be invalid/);
    }
  });

  it('unbrauchbarer fsrs-Block ({foo:1}): Notfall-Plan, Status ohne Vorwert: ab „Mittel" learning, sonst new', () => {
    const lo = calculateNextReview({ id: 'q', fsrs: { foo: 1 } }, 0);
    const hi = calculateNextReview({ id: 'q', fsrs: { foo: 1 } }, 2);
    assert.equal(lo._algorithm, 'fallback');
    assert.equal(lo.status, 'new');
    assert.equal(hi.status, 'learning');
  });

  it('Notfall-Ergebnis hat KEIN lastReview und keine Stabilität', () => {
    const r = calculateNextReview({ id: 'q', fsrs: { foo: 1 } }, 2);
    assert.equal('lastReview' in r, false);
    assert.equal('stability' in r, false);
  });
});

describe('CF-05 BEFUND: Fälligkeit bei unlesbarem Datum', () => {
  it('Text statt Datum → „Invalid Date" → nie fällig', () => {
    assert.equal(isDueForReview({ nextReview: 'garbage' }), false);
    assert.equal(isDueForReview({ fsrs: { due: 'garbage' } }), false);
  });
  it('kein Datum überhaupt → sofort fällig (1970)', () => {
    assert.equal(isDueForReview({}), true);
  });
  it('fsrs.due hat Vorrang vor nextReview; Gleichstand zählt als fällig', () => {
    assert.equal(isDueForReview({ fsrs: { due: '2026-12-02T10:00:00.000Z' }, nextReview: '2020-01-01' }), false);
    assert.equal(isDueForReview({ fsrs: { due: '2026-12-01T10:00:00.000Z' } }), true);
  });
  it('fsrs: null (nach Notfall-Plan) → nextReview zählt', () => {
    assert.equal(isDueForReview({ fsrs: null, nextReview: '2026-12-05T10:00:00.000Z' }), false);
    assert.equal(isDueForReview({ fsrs: null, nextReview: '2026-11-30T10:00:00.000Z' }), true);
  });
});

describe('CF-06 Listen: fällig und demnächst', () => {
  const cards = [
    { id: 1, status: 'new', nextReview: '2026-12-01T09:00:00.000Z' },
    { id: 2, status: 'mastered', nextReview: '2026-11-01T09:00:00.000Z' },
    { id: 3, status: 'review', fsrs: { due: '2026-12-02T10:00:00.000Z' } },
    { id: 4, status: 'review' },
    { id: 5, status: 'learning', nextReview: 'garbage' },
    { id: 6, status: 'review', nextReview: '2026-12-05T10:00:00.000Z' },
  ];
  it('getDueCards: gemeisterte nie, Karte ohne Datum ja, unlesbares Datum nein', () => {
    assert.deepEqual(getDueCards(cards).map((c) => c.id), [1, 4]);
  });
  it('getUpcomingCards: Standard 7 Tage, mastered raus, Karte ohne Datum raus, bereits Fälliges zählt mit', () => {
    assert.deepEqual(getUpcomingCards(cards).map((c) => c.id), [1, 3, 6]);
    assert.deepEqual(getUpcomingCards(cards, 1).map((c) => c.id), [1, 3], 'Grenze: genau 1 Tag zählt noch');
    assert.deepEqual(getUpcomingCards(cards, 0).map((c) => c.id), [1]);
  });
  it('leere Liste → leere Liste', () => {
    assert.deepEqual(getDueCards([]), []);
    assert.deepEqual(getUpcomingCards([]), []);
  });
});

describe('CF-07 getRetentionPercent', () => {
  it('nimmt retrievability, wenn vorhanden (gerundet)', () => {
    assert.equal(getRetentionPercent({ retrievability: 0.834 }), 83);
    assert.equal(getRetentionPercent({ retrievability: 0 }), 0);
  });
  it('ohne Daten: 100 %', () => {
    assert.equal(getRetentionPercent({}), 100);
  });
  it('Heuristik: 0,9 hoch (Tage seit letzter Wiederholung / Stabilität)', () => {
    const c = { nextReview: '2026-12-01T10:00:00.000Z', lastReview: '2026-11-21T10:00:00.000Z', stability: 10 };
    assert.equal(getRetentionPercent(c), 90);
    assert.equal(getRetentionPercent({ ...c, stability: undefined, interval: 5 }), Math.round(Math.pow(0.9, 10 / 5) * 100));
  });
  it('BEFUND: retrievability null → 0 % statt Heuristik (null !== undefined)', () => {
    assert.equal(getRetentionPercent({ retrievability: null }), 0);
  });
});

describe('CF-08 Unbekannte Bewertungen', () => {
  it('qualityToRating: unbekannt → Good', () => {
    assert.equal(qualityToRating(7), qualityToRating(2));
    assert.equal(qualityToRating(undefined), qualityToRating(2));
    assert.equal(qualityToRating('2'), qualityToRating(2), 'Text „2" ist unbekannt → ebenfalls Good');
    assert.equal(qualityToRating(-1), qualityToRating(2));
  });
  it('calculateNextReview mit 7 / undefined liefert dasselbe wie 2', () => {
    const a = calculateNextReview({ id: 'g' }, 2);
    assert.deepEqual(calculateNextReview({ id: 'g' }, 7), a);
    assert.deepEqual(calculateNextReview({ id: 'g' }, undefined), a);
  });
});
