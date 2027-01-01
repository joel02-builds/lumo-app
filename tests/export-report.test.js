/**
 * „Fortschritt teilen“ auf der echten Datenform: Blöcke aus dem echten Reducer, Feldnamen wie
 * buildSnapshot in App.jsx (projectName, status). Vorher las der Bericht `topic` und `completed` und
 * zeigte darum immer 0 erledigt.
 */
import { it, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { appReducer, initialState } from '../src/state/appReducer.js';
import { exportProgressReport } from '../src/utils/projectExport.js';

const store = new Map();
before(() => {
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
});
after(() => { delete globalThis.localStorage; });

function report(saved) {
  let text = '';
  let title = '';
  store.set('lumo_project', JSON.stringify(saved));
  Object.defineProperty(navigator, 'share', { configurable: true, value: async (data) => { text = data.text; title = data.title; } });
  assert.equal(exportProgressReport().success, true);
  delete navigator.share;
  return { text, title };
}

/** Zwei Blöcke analysiert, der erste abgeschlossen – so wie die App es speichert. */
function saved(goalType = 'understand') {
  let s = appReducer({ ...initialState, topic: 'Biologie', goalType }, {
    type: 'ANALYSIS_SUCCESS',
    data: { subject: 'biologie', recommendedOrder: [1, 2], blocks: [{ id: 1, title: 'Zelle', difficulty: 'leicht' }, { id: 2, title: 'Zellkern', difficulty: 'leicht' }] },
  });
  s = appReducer(s, { type: 'START_BLOCK', blockId: 1 });
  s = appReducer(s, { type: 'BLOCK_FINISHED', blockId: 1, status: 'sicher', goodPoints: [], uncertainPoints: [] });
  return { projectName: s.topic, goalType: s.goalType, blocks: s.blocks, blocksAnalyzedTotal: 2 };
}

it('zählt den abgeschlossenen Block und nennt das Fach', () => {
  const data = saved();
  assert.equal(data.blocks[0].status, 'completed', 'Voraussetzung: echte Form');
  const { text, title } = report(data);
  assert.match(text, /Thema: {3}Biologie/);
  assert.match(text, / 50%/);
  assert.match(text, /1 von 2 Blöcken abgeschlossen/);
  assert.match(text, /✓ {2}Zelle$/m);
  assert.match(text, /○ {2}Zellkern$/m);
  assert.equal(title, 'Mein Lernfortschritt: Biologie');
});

it('nennt alle drei Ziele richtig', () => {
  assert.match(report(saved('exam')).text, /Ziel: {4}Prüfung bestehen/);
  assert.match(report(saved('homework')).text, /Ziel: {4}Hausarbeit schreiben/);
  assert.match(report(saved('understand')).text, /Ziel: {4}Thema verstehen/);
});

it('alte Felder gelten weiter', () => {
  const { text } = report({ topic: 'Alt', goalType: 'essay', blocks: [{ title: 'A', completed: true }, { title: 'B', completionCount: 2 }, { title: 'C' }] });
  assert.match(text, /Thema: {3}Alt/);
  assert.match(text, /Hausarbeit schreiben/);
  assert.match(text, /2 von 3 Blöcken abgeschlossen/);
});
