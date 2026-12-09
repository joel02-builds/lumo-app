/**
 * Teil E: dreistufige Kartenbewertung (scripts/verdict-*.mjs, scripts/golden-set-teilweise.json) – ohne KI, ohne Kosten
 *
 *   VD-01  36 Fälle „teilweise“ + 12 „noch nicht ganz“, je Thema 9 bzw. 3, eindeutige IDs, ohne Überschneidung mit dem Fantasie-Set
 *   VD-02  Jeder „teilweise“-Fall nennt gültige Kernpunkte, aber nie alle; jede Anfrage besteht die Server-Validierung
 *   VD-03  Auswertung: Konfusionsmatrix, Genauigkeit, Konsistenz, isGood/verdict-Widerspruch
 *   VD-04  Der Runner läuft ohne --yes nur trocken
 */
import { it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { loadItems, levelOf, confusion, accuracy, consistency, isGoodMismatch, unknownTermsRate } from '../scripts/verdict-lib.mjs';
import { validate, EVALUATE_CARD_ANSWER_REQ } from '../server/validation.js';

const set = JSON.parse(readFileSync(new URL('../scripts/golden-set-teilweise.json', import.meta.url), 'utf8'));
const fantasy = JSON.parse(readFileSync(new URL('../scripts/golden-set-fantasy.json', import.meta.url), 'utf8'));

it('VD-01 Umfang', () => {
  const t = set.items.filter((i) => i.soll === 'teilweise');
  const n = set.items.filter((i) => i.soll === 'noch nicht ganz');
  assert.equal(t.length, 36);
  assert.equal(n.length, 12);
  assert.equal(fantasy.items.length, 104, 'die 104 bestehenden Fälle bleiben unverändert');
  for (const topic of ['syn', 'pho', 'mkt', 'imm']) {
    assert.equal(t.filter((i) => i.topic === topic).length, 9, topic);
    assert.equal(n.filter((i) => i.topic === topic).length, 3, topic);
  }
  const ids = [...set.items.map((i) => i.id), ...fantasy.items.map((i) => i.id)];
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(Object.keys(set.definitionen).join('|'), 'stimmt|teilweise|noch nicht ganz');
});

it('VD-02 Kernpunkte und Gültigkeit', () => {
  const warn = console.warn; console.warn = () => {};
  try {
    for (const i of set.items) {
      const kp = set.kernpunkte[i.topic];
      assert.ok(kp, i.id);
      if (i.soll === 'teilweise') {
        assert.ok(i.kern.length >= 1 && i.kern.length < kp.length, `${i.id}: Kernpunkte müssen teilweise getroffen sein`);
        assert.ok(i.kern.every((k) => Number.isInteger(k) && k >= 1 && k <= kp.length), i.id);
      }
      const base = fantasy.topics[i.topic];
      const body = { concept: base.concept, explanation: base.explanation, question: base.question, userAnswer: i.userAnswer };
      assert.equal(validate(EVALUATE_CARD_ANSWER_REQ, body).ok, true, i.id);
    }
  } finally { console.warn = warn; }
  const { newItems, oldItems } = loadItems({ kontrolle: 24 });
  assert.equal(newItems.length, 48);
  assert.equal(oldItems.length, 18 + 24);
  assert.ok(oldItems.filter((x) => x.kind === 'kontrolle').every((x) => x.soll === 'stimmt'));
});

it('VD-03 Auswertung', () => {
  const items = [{ id: 'a', soll: 'teilweise', kind: 'neu-teilweise' }, { id: 'b', soll: 'teilweise', kind: 'neu-teilweise' }, { id: 'c', soll: 'noch nicht ganz', kind: 'neu-noch-nicht-ganz' }];
  const row = (id, run, verdict, isGood = verdict === 'stimmt', unknownTerms = []) => ({ id, run, data: { verdict, isGood, unknownTerms } });
  const rows = [row('a', 1, 'teilweise'), row('a', 2, 'teilweise'), row('a', 3, 'teilweise'), row('b', 1, 'teilweise'), row('b', 2, 'noch_nicht_ganz'), row('b', 3, 'teilweise'), row('c', 1, 'noch_nicht_ganz'), row('c', 2, 'noch_nicht_ganz'), row('c', 3, 'noch_nicht_ganz')];
  const m = confusion('verdict', rows, items);
  assert.equal(m.teilweise.teilweise, 5);
  assert.equal(m.teilweise['noch nicht ganz'], 1);
  assert.equal(m['noch nicht ganz']['noch nicht ganz'], 3);
  const acc = accuracy(m);
  assert.equal(acc.n, 9); assert.equal(acc.richtig, 8); assert.equal(acc.anteil, 0.889);
  const c = consistency(rows, 3);
  assert.equal(c.faelle, 3); assert.equal(c.gleich, 2); assert.deepEqual(c.wechsler.map((w) => w.id), ['b']);
  assert.deepEqual(isGoodMismatch([row('a', 1, 'teilweise', true), row('a', 2, 'stimmt', true), row('a', 3, 'teilweise', false)]), { n: 3, abweichend: 1 });
  assert.equal(levelOf('base', { isGood: false }), 'nicht stimmt');
  assert.equal(levelOf('verdict', { verdict: 'vielleicht' }), 'ungültig');
  assert.deepEqual(unknownTermsRate([row('a', 1, 'teilweise', false, ['X']), row('b', 1, 'teilweise')], ['a', 'b']), { n: 2, gefuellt: 1 });
});

it('VD-04 Runner ohne --yes ist trocken', () => {
  const out = execFileSync(process.execPath, ['scripts/verdict-eval.mjs'], { cwd: new URL('..', import.meta.url), encoding: 'utf8', env: { ...process.env, ANTHROPIC_API_KEY: '' } });
  assert.match(out, /Neue Fälle 48/);
  assert.match(out, /Trockenlauf – nichts aufgerufen/);
});
