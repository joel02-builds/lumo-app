/**
 * Charakterisierungstests: kleine Helfer mit Altdaten-Risiko (Testlücken-Lauf, 2026-12)
 *
 * ZWECK: Heutiges Verhalten festhalten. „BEFUND" = sieht aus wie ein Fehler, wird hier NICHT behoben.
 *
 *   CU-01  displayDifficulty / difficultyRank: alte Zahlen, Zahlen als Text, Grenzen, Müll
 *   CU-02  getReusableCards: wann werden gespeicherte Karten wiederverwendet (spart bezahlte KI-Aufrufe)?
 *   CU-03  getRecommendedBlock: Reihenfolge, fehlende ids, BEFUND: kaputter Eintrag in blocks
 *   CU-04  validate(): Randfälle der Anfrage-Prüfung (Listeneinträge, Typen, Grenzen)
 */
import { describe, it, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { displayDifficulty, difficultyRank, DIFFICULTY_LEVELS } from '../src/utils/cardDifficulty.js';
import { getReusableCards } from '../src/utils/savedCards.js';
import { getRecommendedBlock } from '../src/utils/blockProgress.js';
import {
  validate, INPUT_ERROR, ANALYZE_REQ, GENERATE_LERNZETTEL_REQ, GENERATE_FLASHCARDS_REQ, GENERATE_CARDS_REQ,
  EXPLAIN_CHAT_REQ, CLIENT_ERROR_REQ,
} from '../server/validation.js';

describe('CU-01 Anzeige-Schwierigkeit', () => {
  it('Texte der drei Stufen bleiben, wie sie sind', () => {
    for (const l of DIFFICULTY_LEVELS) assert.equal(displayDifficulty({ difficulty: l }), l);
  });

  it('alte FSRS-Zahlen: unter 4 leicht, 4 bis unter 7 mittel, ab 7 schwer (Grenzen genau)', () => {
    const lvl = (n) => displayDifficulty({ difficulty: n });
    assert.deepEqual([3.99, 4, 6.99, 7, 10, 1, 0, -2].map(lvl), ['leicht', 'mittel', 'mittel', 'schwer', 'schwer', 'leicht', 'leicht', 'leicht']);
    assert.equal(lvl(2.11810397), 'leicht', 'das Beispiel aus dem Fehlerbericht');
    assert.equal(lvl(4.93), 'mittel');
  });

  it('Zahl als Text: „4.93" → mittel, „7" → schwer; Text mit Zahl am Anfang („5 von 10") zählt als 5', () => {
    assert.equal(displayDifficulty({ difficulty: '4.93' }), 'mittel');
    assert.equal(displayDifficulty({ difficulty: '7' }), 'schwer');
    assert.equal(displayDifficulty({ difficulty: '5 von 10' }), 'mittel');
  });

  it('fehlt, null, NaN, Infinity, Text, Objekt, Array, keine Karte → „mittel"', () => {
    for (const v of [undefined, null, NaN, Infinity, -Infinity, 'x', '', {}, [], true]) assert.equal(displayDifficulty({ difficulty: v }), 'mittel', String(v));
    assert.equal(displayDifficulty(null), 'mittel');
    assert.equal(displayDifficulty(undefined), 'mittel');
    assert.equal(displayDifficulty({}), 'mittel');
  });

  it('BEFUND (klein): Ein Array mit einer Zahl wird wie diese Zahl gelesen ([8] → schwer)', () => {
    assert.equal(displayDifficulty({ difficulty: [8] }), 'schwer');
  });

  it('Sortierschlüssel: schwer 0, mittel 1, leicht 2; Altzahlen werden mit übersetzt', () => {
    assert.equal(difficultyRank({ difficulty: 'schwer' }), 0);
    assert.equal(difficultyRank({ difficulty: 5 }), 1);
    assert.equal(difficultyRank({ difficulty: 1 }), 2);
    const sorted = [{ id: 'a', difficulty: 'leicht' }, { id: 'b', difficulty: 9 }, { id: 'c' }].sort((x, y) => difficultyRank(x) - difficultyRank(y));
    assert.deepEqual(sorted.map((c) => c.id), ['b', 'c', 'a']);
  });

  it('liest, ändert nichts: Karte nach dem Aufruf unverändert', () => {
    const card = { id: 'a', difficulty: 4.93 };
    displayDifficulty(card); difficultyRank(card);
    assert.deepEqual(card, { id: 'a', difficulty: 4.93 });
  });
});

describe('CU-02 getReusableCards', () => {
  const card = (over = {}) => ({ concept: 'Membran', explanation: 'Sie trennt.', question: 'Was trennt?', ...over });

  it('vollständige Karten → dieselbe Liste (gleiches Objekt)', () => {
    const cards = [card(), card({ concept: 'ATP' })];
    assert.equal(getReusableCards({ cards }), cards);
  });

  it('kein Block, keine Karten, leere Liste, Nicht-Liste → null', () => {
    for (const b of [null, undefined, {}, { cards: [] }, { cards: 'x' }, { cards: {} }, { cards: null }]) assert.equal(getReusableCards(b), null);
  });

  it('eine unvollständige Karte macht die ganze Liste unbrauchbar → null (alle werden neu erzeugt = bezahlter KI-Aufruf)', () => {
    for (const bad of [card({ concept: '' }), card({ explanation: '   ' }), card({ question: undefined }), card({ concept: 5 }), null]) {
      assert.equal(getReusableCards({ cards: [card(), bad] }), null);
    }
  });

  it('Zusatzfelder und ältere Karten ohne neue Felder stören nicht (nur concept, explanation, question zählen)', () => {
    const cards = [card({ visual_type: 'list', keywords: [], why_question: null, pretest_question: null, extra: 1 })];
    assert.equal(getReusableCards({ cards }), cards);
  });
});

describe('CU-03 getRecommendedBlock', () => {
  const b = (id, status) => ({ id, status });

  it('„in Arbeit" hat Vorrang vor der Empfehlungsliste', () => {
    const blocks = [b(1, 'not-started'), b(2, 'in-progress'), b(3, 'not-started')];
    assert.equal(getRecommendedBlock(blocks, [1, 2, 3]).id, 2);
  });

  it('sonst der erste nicht gestartete Block in der empfohlenen Reihenfolge, erledigte werden übersprungen', () => {
    const blocks = [b(1, 'completed'), b(2, 'not-started'), b(3, 'not-started')];
    assert.equal(getRecommendedBlock(blocks, [3, 2, 1]).id, 3);
    assert.equal(getRecommendedBlock(blocks, [1, 2, 3]).id, 2);
  });

  it('unbekannte ids in der Reihenfolge werden übersprungen; nichts offen → undefined', () => {
    const blocks = [b(1, 'completed'), b(2, 'not-started')];
    assert.equal(getRecommendedBlock(blocks, [99, 2]).id, 2);
    assert.equal(getRecommendedBlock([b(1, 'completed')], [1]), undefined);
    assert.equal(getRecommendedBlock([], []), undefined);
  });

  it('BEFUND (klein): Blöcke, die in recommendedOrder fehlen, werden nie empfohlen (leere Reihenfolge → undefined, obwohl offen)', () => {
    assert.equal(getRecommendedBlock([b(1, 'not-started')], []), undefined);
  });

  it('Teil 5: ein null-Eintrag in blocks und eine fehlende recommendedOrder lassen die Funktion nicht mehr abstürzen', () => {
    assert.deepEqual(getRecommendedBlock([null, b(1, 'not-started')], [1]), b(1, 'not-started'));
    assert.equal(getRecommendedBlock([b(1, 'not-started')], undefined), undefined);
  });
});

describe('CU-04 validate()', () => {
  let warnings;
  beforeEach(() => { warnings = []; mock.method(console, 'warn', (...a) => warnings.push(a.join(' '))); });
  afterEach(() => mock.restoreAll());

  const ok = (schema, body) => validate(schema, body).ok;

  it('jeder Fehler gibt dieselbe ruhige Meldung zurück; die Einzelheit steht nur im Log (ohne den Wert)', () => {
    const r = validate(ANALYZE_REQ, { topic: 'x'.repeat(501) });
    assert.deepEqual(r, { ok: false, error: INPUT_ERROR });
    assert.match(warnings[0], /\[Validation\] "topic" ist zu lang \(max\. 500 Zeichen\)\./);
    assert.equal(warnings[0].includes('xxxx'), false);
  });

  it('Körper fehlt, null, Text, Zahl, Liste → Pflichtfeld fehlt', () => {
    for (const body of [undefined, null, 'text', 5, [], true]) assert.equal(ok(ANALYZE_REQ, body), false, String(body));
  });

  it('Pflichtfeld: null/undefined fehlen, aber Leerstring zählt als vorhanden und wird erst von nonEmpty abgelehnt', () => {
    assert.equal(ok(ANALYZE_REQ, { topic: null }), false);
    assert.equal(ok(ANALYZE_REQ, { topic: '' }), false);
    assert.equal(ok(ANALYZE_REQ, { topic: '   ' }), false, 'nur Leerzeichen');
    assert.equal(ok(ANALYZE_REQ, { topic: 'a' }), true);
  });

  it('Typ: Zahl/Objekt/Liste statt Text → abgelehnt; Länge zählt Zeichen (500 ok, 501 nicht)', () => {
    for (const t of [5, {}, [], true]) assert.equal(ok(ANALYZE_REQ, { topic: t }), false);
    assert.equal(ok(ANALYZE_REQ, { topic: 'x'.repeat(500) }), true);
    assert.equal(ok(ANALYZE_REQ, { topic: 'x'.repeat(501) }), false);
  });

  it('Zeichen, keine Bytes: 500 Emoji (je 2 UTF-16-Einheiten) gelten als 1000 Zeichen und werden abgelehnt', () => {
    assert.equal(ok(ANALYZE_REQ, { topic: '😀'.repeat(250) }), true, '250 Emoji = 500 Einheiten');
    assert.equal(ok(ANALYZE_REQ, { topic: '😀'.repeat(251) }), false);
  });

  it('unbekannte Zusatzfelder werden ignoriert (auch große)', () => {
    assert.equal(ok(ANALYZE_REQ, { topic: 'a', blub: 'x'.repeat(100000), __proto__: { a: 1 } }), true);
  });

  it('optionale Felder: fehlen/null ok, falscher Typ nicht', () => {
    const base = { blockTitle: 'T', blockContent: 'C' };
    assert.equal(ok(GENERATE_CARDS_REQ, base), true);
    assert.equal(ok(GENERATE_CARDS_REQ, { ...base, mood: null }), true);
    assert.equal(ok(GENERATE_CARDS_REQ, { ...base, mood: 5 }), false);
    assert.equal(ok(GENERATE_CARDS_REQ, { ...base, mood: 'm'.repeat(101) }), false);
    assert.equal(ok(EXPLAIN_CHAT_REQ, { ...base, depth: 'x'.repeat(100) }), true);
  });

  it('Kartenliste (cards): bis 10 Einträge; Länge je Eintrag = concept + explanation zusammen ≤ 2000', () => {
    const base = { blockTitle: 'T', blockContent: 'C' };
    const card = (n) => ({ concept: 'a'.repeat(n), explanation: 'b' });
    assert.equal(ok(GENERATE_LERNZETTEL_REQ, { ...base, cards: Array.from({ length: 10 }, () => card(10)) }), true);
    assert.equal(ok(GENERATE_LERNZETTEL_REQ, { ...base, cards: Array.from({ length: 11 }, () => card(10)) }), false);
    assert.equal(ok(GENERATE_LERNZETTEL_REQ, { ...base, cards: [card(1999)] }), true, '1999 + 1 = 2000');
    assert.equal(ok(GENERATE_LERNZETTEL_REQ, { ...base, cards: [card(2000)] }), false, '2000 + 1 = 2001');
    assert.equal(ok(GENERATE_LERNZETTEL_REQ, { ...base, cards: [] }), true);
  });

  it('Kartenliste: Eintrag muss ein Objekt sein; concept/explanation Text oder fehlend; andere Felder zählen nicht', () => {
    const base = { blockTitle: 'T', blockContent: 'C' };
    for (const bad of [null, 'text', 5, [], [{ concept: 'a' }]]) assert.equal(ok(GENERATE_LERNZETTEL_REQ, { ...base, cards: [bad] }), false, JSON.stringify(bad));
    assert.equal(ok(GENERATE_LERNZETTEL_REQ, { ...base, cards: [{ concept: 5 }] }), false);
    assert.equal(ok(GENERATE_LERNZETTEL_REQ, { ...base, cards: [{ concept: null, explanation: undefined }] }), true);
    assert.equal(ok(GENERATE_LERNZETTEL_REQ, { ...base, cards: [{}] }), true);
    assert.equal(ok(GENERATE_LERNZETTEL_REQ, { ...base, cards: [{ concept: 'a', visual_data: 'x'.repeat(50000) }] }), true,
      'BEFUND (klein): Zusatzfelder einer Karte zählen nicht zur Länge – der Server liest sie laut Kommentar aber nicht');
  });

  it('cards als Text oder Objekt → abgelehnt', () => {
    const base = { blockTitle: 'T', blockContent: 'C' };
    assert.equal(ok(GENERATE_LERNZETTEL_REQ, { ...base, cards: 'x' }), false);
    assert.equal(ok(GENERATE_LERNZETTEL_REQ, { ...base, cards: {} }), false);
  });

  it('uncertainConcepts: Texte bis 2000 Zeichen, max. 10; Zahl als Eintrag → abgelehnt', () => {
    const base = { blockTitle: 'T' };
    assert.equal(ok(GENERATE_FLASHCARDS_REQ, { ...base, uncertainConcepts: Array.from({ length: 10 }, () => 'a'.repeat(2000)) }), true);
    assert.equal(ok(GENERATE_FLASHCARDS_REQ, { ...base, uncertainConcepts: Array.from({ length: 11 }, () => 'a') }), false);
    assert.equal(ok(GENERATE_FLASHCARDS_REQ, { ...base, uncertainConcepts: ['a'.repeat(2001)] }), false);
    assert.equal(ok(GENERATE_FLASHCARDS_REQ, { ...base, uncertainConcepts: [5] }), false);
  });

  it('client-error: Typ und Meldung Pflicht, Screen optional', () => {
    assert.equal(ok(CLIENT_ERROR_REQ, { type: 'render', message: 'm' }), true);
    assert.equal(ok(CLIENT_ERROR_REQ, { type: 'render' }), false);
    assert.equal(ok(CLIENT_ERROR_REQ, { type: 'render', message: 'm', screen: 's'.repeat(41) }), false);
  });

  it('leeres Schema: immer ok (auch mit Müll); erster Fehler gewinnt (nur ein Log-Eintrag)', () => {
    assert.equal(validate({}, null).ok, true);
    validate(GENERATE_CARDS_REQ, {});
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /Pflichtfeld fehlt: "blockTitle"/);
  });
});
