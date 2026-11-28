/**
 * Lernzettel: gleiche Eingabe → eine KI-Anfrage
 *
 * Ursache der Doppelanfrage: "▸ Lernzettel anzeigen" (LernzettelInline) und der Lernzettel-Screen
 * danach riefen die API unabhängig voneinander auf, jedes erneute Aufklappen ebenfalls.
 *
 *   LZ-01  gleichzeitige und spätere Aufrufe mit gleicher Eingabe → 1 Anfrage, gleiches Ergebnis
 *   LZ-02  andere Eingabe → eigene Anfrage
 *   LZ-03  Fehler oder leere Antwort wird nicht gemerkt → neuer Versuch möglich
 *   LZ-04  beide Aufrufer nutzen den gemeinsamen Weg und schicken goalType mit
 */
import { it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const mod = await import('../src/utils/lernzettelRequest.js').catch(() => ({}));
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const base = (title) => ({ blockTitle: title, blockContent: 'Inhalt', cards: [{ concept: 'a' }], goalType: 'understand' });

function counter(result) {
  const f = async () => { f.calls++; return typeof result === 'function' ? result(f.calls) : result; };
  f.calls = 0;
  return f;
}

it('LZ-01 gleiche Eingabe → eine Anfrage', async () => {
  assert.ok(mod.requestLernzettel, 'src/utils/lernzettelRequest.js fehlt');
  const f = counter({ title: 'Z' });
  const [a, b] = await Promise.all([mod.requestLernzettel(base('LZ1'), f), mod.requestLernzettel(base('LZ1'), f)]);
  const c = await mod.requestLernzettel(base('LZ1'), f);
  assert.equal(f.calls, 1);
  assert.equal(a, b);
  assert.equal(b, c);
});

it('LZ-02 andere Eingabe → eigene Anfrage', async () => {
  const f = counter({ title: 'Z' });
  await mod.requestLernzettel(base('LZ2'), f);
  await mod.requestLernzettel({ ...base('LZ2'), goalType: 'exam' }, f);
  await mod.requestLernzettel({ ...base('LZ2'), cards: [{ concept: 'b' }] }, f);
  assert.equal(f.calls, 3);
});

it('LZ-03 Fehler und leere Antwort werden nicht gemerkt', async () => {
  const f = counter((n) => { if (n === 1) throw new Error('weg'); if (n === 2) return null; return { title: 'ok' }; });
  await assert.rejects(mod.requestLernzettel(base('LZ3'), f), /weg/);
  assert.equal(await mod.requestLernzettel(base('LZ3'), f), null);
  assert.deepEqual(await mod.requestLernzettel(base('LZ3'), f), { title: 'ok' });
  assert.equal(f.calls, 3);
});

it('LZ-04 beide Aufrufer nutzen den gemeinsamen Weg', () => {
  for (const file of ['src/components/LernzettelInline.jsx', 'src/screens/session/LernzettelScreen.jsx']) {
    const s = read(file);
    assert.match(s, /requestLernzettel\(\{[\s\S]*?goalType,?[\s\S]*?\}\)/, file);
    assert.doesNotMatch(s, /lumoApi\.generateLernzettel/, file);
  }
  assert.match(read('src/screens/session/BlockCompletePhase.jsx'), /<LernzettelInline block=\{block\} cards=\{cards\} goalType=\{goalType\}/);
  assert.match(read('src/screens/session/SessionScreen.jsx'), /<BlockCompletePhase[\s\S]*?goalType=\{goalType\}[\s\S]*?\/>/);
});
