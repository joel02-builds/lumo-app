/**
 * Kaputte Listen im gespeicherten Stand sperren niemanden aus (Gegenprüfung Fund 7, Sprint Datensicherheit Teil 6).
 * Ein einziges `null` in einer Liste, oder etwas anderes statt der Liste, brachte die Fehlerseite bei jedem Start. Neuladen
 * half nicht, und niemand kam mehr an seine Daten. Hier startet die echte App (tests/random/) mit solchen Ständen.
 *   KL-01  Start und „Andere Fächer“ gehen, alles Heile bleibt byte-gleich
 *   KL-02  auch wenn der kaputte Stand erst später dazukommt (Server, anderer Tab); heile Stände bleiben, wie sie sind
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createTester } from './random/run.js';
import { oldState, OLD_FORMS } from './random/old-data.js';
import { appReducer, createInitialState } from '../src/state/appReducer.js';

const BROKEN = {
  'null in den Fächern': (s) => ({ ...s, projects: [null, ...s.projects] }),
  'null in den Blöcken vorne': (s) => ({ ...s, blocks: [null, ...s.blocks] }),
  'null in den Blöcken eines Fachs': (s) => ({ ...s, projects: s.projects.map((p) => ({ ...p, blocks: [...p.blocks, null] })) }),
  'null in den Karten': (s) => ({ ...s, flashcards: [null, ...s.flashcards] }),
  'Zahl und Text zwischen den Karten': (s) => ({ ...s, flashcards: [5, ...s.flashcards, 'x'] }),
  'Fächer sind keine Liste': (s) => ({ ...s, projects: {} }),
  'Karten sind keine Liste': (s) => ({ ...s, flashcards: 'x' }),
  'Blöcke sind keine Liste': (s) => ({ ...s, blocks: 'x' }),
  'Blöcke eines Fachs sind keine Liste': (s) => ({ ...s, projects: [{ ...s.projects[0], blocks: 7 }, s.projects[1]] }),
  'Fach ohne Blöcke, keins ist offen': (s) => ({ ...s, blocks: [], activeProjectId: null, projects: [{ id: 'leer', topic: 'Leer' }, ...s.projects] }),
  'Fach ohne Nummer, Name und Blöcke': (s) => ({ ...s, projects: [...s.projects, {}, []] }),
  'null im Verlauf': (s) => ({ ...s, subjectHistory: [null, ...(s.subjectHistory || []), 3] }),
  'Reihenfolge und Verlauf sind keine Listen': (s) => ({ ...s, recommendedOrder: {}, subjectHistory: 5, projects: s.projects.map((p) => ({ ...p, recommendedOrder: 'x' })) }),
};
const good = () => oldState('zwei-faecher').state;
const text = (list) => (Array.isArray(list) ? list : []).filter((x) => x && typeof x === 'object').map((x) => JSON.stringify(x));

describe('Kaputte Listen', { concurrency: false }, () => {
  let tester;
  before(async () => { tester = await createTester(); });
  after(() => tester.stop());

  for (const [name, breakIt] of Object.entries(BROKEN)) for (const where of ['localStorage', 'IndexedDB']) {
    it(`KL-01 ${name} (${where})`, async () => {
      const { world, u } = await tester.open();
      try {
        const state = breakIt(good());
        u.front.unload({ crash: true });
        if (where === 'localStorage') world.store.set('lumo_project', JSON.stringify(state)); else { world.store.delete('lumo_project'); world.idb.set('lumo_v2', JSON.stringify(state)); }
        for (let start = 1; start <= 2; start += 1) {
          u.front.load(); await world.advance(4000);
          if (!u.front.screen.has('+ Neues Fach')) await u.run({ op: 'stoebern', knoepfe: ['lumo', 'Andere Fächer', 1500] });
          assert.ok(u.front.screen.has('+ Neues Fach'), `Start ${start}: ${u.front.screen.text().slice(0, 200)}`);
          assert.equal(await u.reach(), true, `Start ${start}: kein Weg zur Übersicht`);
          assert.deepEqual(world.problems.map((p) => p.detail), [], `Start ${start}`);
        }
        const now = world.local();
        for (const card of text(state.flashcards)) assert.ok(text(now.flashcards).includes(card), 'eine heile Karte fehlt oder ist verändert');
        const blocks = [now.blocks, ...now.projects.map((p) => p.blocks)].flatMap(text);
        for (const block of [state.blocks, ...(Array.isArray(state.projects) ? state.projects : []).map((p) => p?.blocks)].flatMap(text)) assert.ok(blocks.includes(block), 'ein heiler Block fehlt oder ist verändert');
      } finally { world.destroy(); }
    });
  }

  it('KL-02 später dazugekommen: Die Listen im Reducer sind immer heil; ein heiler Stand wird nicht angefasst', () => {
    const lists = (s) => [s.blocks, s.projects, s.flashcards, ...s.projects.map((p) => p.blocks)];
    for (const breakIt of Object.values(BROKEN)) for (const type of ['ADOPT_SNAPSHOT', 'APPLY_SERVER_STATE', 'HYDRATE_FROM_STORAGE']) for (const start of [good(), null]) {
      const next = appReducer(createInitialState(start), { type, payload: breakIt(good()) });
      for (const list of lists(next)) assert.ok(Array.isArray(list) && list.every((x) => x && typeof x === 'object'), type);
      for (const s of [next, ...next.projects.filter((p) => p.recommendedOrder !== undefined)]) assert.ok(Array.isArray(s.recommendedOrder), type); // ganz fehlen darf sie
      assert.ok(appReducer(next, { type: 'TRACK_SUBJECT', payload: 'bio' }).subjectHistory.some((s) => s.subject === 'bio'), 'ein Block lässt sich starten');
    }
    for (const form of OLD_FORMS) {
      const { state } = oldState(form); const next = createInitialState(state);
      for (const key of ['blocks', 'projects', 'flashcards', 'recommendedOrder', 'subjectHistory']) assert.equal(next[key], state[key], `${form}: ${key} ist noch dasselbe Objekt`);
    }
  });
});
