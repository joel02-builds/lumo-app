/**
 * Funde aus dem Live-Test vom 28.12.2026 (Teil 2; die Zitate stehen in quotes.test.js, die Schlussrunde in session-flow.test.js).
 *   LG-01  Bewertung: Fehlvorstellungen stehen im Schema vor den Lücken, Gutes nur aus der Erklärung des Nutzers
 *   LG-02  Abschlusserklärung zeigt den Blocktitel; Mikrofon-Knöpfe haben einen Namen; „unterstrichene Begriffe“
 *   LG-03  Startbildschirm: kein Satz mehr, der nur an der Uhrzeit hängt
 *   LG-04  „Neues Fach“ in Übersicht und Startbildschirm: direkt zum Formular, das Fach ist gesichert, „Zurück“ führt dahin, woher man kam
 *   LG-06  Zitate in der Oberfläche schließen mit “
 *   LG-05  „Zurück“, wenn es das Fach nicht mehr gibt, wenn schon Blöcke da sind, und aus der Zielwahl
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createTester } from './random/run.js';
import { oldState } from './random/old-data.js';
import { appReducer, createInitialState, SCREENS } from '../src/state/appReducer.js';
import { EVALUATE_UNDERSTANDING_SYSTEM, evaluateUnderstandingSchema } from '../server/prompts.js';

const source = (name) => readFileSync(new URL(`../src/screens/${name}.jsx`, import.meta.url), 'utf8');

it('LG-01 erst Fehlvorstellungen, dann nur die übrigen Lücken', () => {
  for (const keys of [Object.keys(evaluateUnderstandingSchema.properties), evaluateUnderstandingSchema.required]) assert.ok(keys.indexOf('misconceptions') < keys.indexOf('uncertainPoints'), keys.join());
  assert.ok(EVALUATE_UNDERSTANDING_SYSTEM.indexOf('FEHLVORSTELLUNGEN') < EVALUATE_UNDERSTANDING_SYSTEM.lastIndexOf('uncertainPoints'));
  assert.match(EVALUATE_UNDERSTANDING_SYSTEM, /was der Nutzer in seiner Erklärung wirklich geschrieben hat/);
});

it('LG-02 Titel, Mikrofon, unterstrichene Begriffe', () => {
  assert.match(source('session/CheckUnderstandingPhase'), /\{block\.title\}[\s\S]{0,200}Stell dir vor, du erklärst es/);
  for (const name of ['session/CheckUnderstandingPhase', 'session/ExplainChatPhase', 'session/CardLearningPhase']) {
    const buttons = source(name).split('<button').slice(1).map((b) => b.slice(0, b.indexOf('</button>'))).filter((b) => b.includes('name="mic"'));
    for (const b of buttons) assert.match(b, /aria-label=/, name);
    if (name !== 'session/CardLearningPhase') assert.equal(buttons.length, 1, name);
  }
  assert.match(source('session/CardLearningPhase'), /Tippe auf unterstrichene Begriffe/); assert.doesNotMatch(source('session/CardLearningPhase'), /goldene Begriffe/);
});

it('LG-06 kein Text der Oberfläche schließt ein Zitat mit einem geraden "', () => {
  const files = readdirSync(new URL('../src', import.meta.url), { recursive: true }).filter((f) => /\.jsx?$/.test(f));
  assert.ok(files.length > 60);
  for (const file of files) for (const line of readFileSync(new URL(`../src/${file.replaceAll('\\', '/')}`, import.meta.url), 'utf8').split('\n')) {
    if (!/^\s*(\/\/|\*|\/\*|\{\/\*)/.test(line)) assert.doesNotMatch(line.replace(/\/\/.*$/, ''), /„[^“”"]*"/, file);
  }
});

describe('„Neues Fach“ aus einem offenen Fach', { concurrency: false }, () => {
  let tester;
  before(async () => { tester = await createTester(); });
  after(() => tester.stop());
  const subjectOf = (s) => ({ id: s.activeProjectId, name: s.projectName, blocks: s.blocks, color: s.subjectColor, goal: s.goalType, date: s.goalDate, style: s.learningStyle, history: s.subjectHistory, material: s.materialName });

  it('LG-03/04 echte App: Formular, Zurück, gleiche Ansicht, nichts verändert; danach entsteht wirklich ein zweites Fach', async () => {
    const { world, u } = await tester.open();
    try {
      u.front.unload({ crash: true }); world.store.set('lumo_project', JSON.stringify(oldState('zwei-faecher').state)); u.front.load(); await world.advance(4000);
      const { screen } = u.front; const before = world.local(); const cards = JSON.stringify(before.flashcards);
      assert.ok(screen.has('Neues Fach')); // Startbildschirm
      for (let hour = 0; hour < 24; hour += 1) { await world.advance(36e5); assert.doesNotMatch(screen.text(), /fokussiertesten|Aufwachen|Spät abends/); }
      for (const [button, back] of [['Neues Fach', 'Alle Blöcke'], ['Neues Fach starten', 'Andere Fächer']]) {
        if (button === 'Neues Fach starten') await u.run({ op: 'stoebern', knoepfe: ['Alle Blöcke'] });
        await u.run({ op: 'stoebern', knoepfe: [button, 1000] });
        assert.match(screen.text(), /Jetzt analysieren/, button);
        const kept = world.local().projects.find((p) => p.id === before.activeProjectId);
        assert.deepEqual(kept.blocks, before.blocks, `${button}: vor dem Formular gesichert`); assert.equal(JSON.stringify(world.local().flashcards), cards);
        await u.run({ op: 'stoebern', knoepfe: ['Zurück', 1000] });
        assert.ok(screen.has(back), `${button}: ${screen.text().slice(0, 120)}`); assert.deepEqual(subjectOf(world.local()), subjectOf(before), button);
        assert.equal(JSON.stringify(world.local().flashcards), cards);
      }
      assert.deepEqual(world.problems.map((p) => p.detail), []);
    } finally { world.destroy(); }
  });

  it('LG-05 Fach inzwischen weg, neue Blöcke schon da, Zielwahl, „+ Neues Fach“ in der Liste', () => {
    const start = createInitialState(oldState('zwei-faecher').state); const id = start.activeProjectId;
    const form = (from) => appReducer(appReducer({ ...start, screen: from }, { type: 'SAVE_CURRENT_PROJECT' }), { type: 'START_NEW_PROJECT', from });
    const back = { type: 'BACK_TO_STEP2' };
    for (const from of [SCREENS.DASHBOARD, SCREENS.WELCOME_BACK]) {
      const s = appReducer(form(from), back); assert.equal(s.screen, from); assert.equal(s.activeProjectId, id); assert.deepEqual(s.blocks, start.blocks); assert.equal(s.formOrigin, null);
    }
    // aus der Zielwahl führt „Zurück“ erst ins gefüllte Formular, von dort ins alte Fach; der Schriftzug geht direkt. Das Material bleibt nicht am alten Fach
    const goal = appReducer(form(SCREENS.WELCOME_BACK), { type: 'SET_MATERIAL', topic: 'Neu', materialText: 'fremd', files: [{ name: 'x.pdf' }] });
    const filled = appReducer(goal, back); assert.deepEqual([filled.screen, filled.onboardingStep, filled.formFilled, filled.topic, filled.materialText, filled.files], [SCREENS.ONBOARDING, 1, true, 'Neu', 'fremd', goal.files]);
    for (const [from, action, screen] of [[filled, back, SCREENS.WELCOME_BACK], [goal, { type: 'RETURN_TO_DASHBOARD' }, SCREENS.DASHBOARD]]) {
      const s = appReducer(from, action); assert.equal(s.formFilled, false); assert.equal(s.screen, screen); assert.equal(s.topic, start.topic); assert.equal(s.materialText, ''); assert.deepEqual(s.files, []); assert.deepEqual(s.blocks, start.blocks);
    }
    const gone = appReducer(appReducer(form(SCREENS.DASHBOARD), { type: 'DELETE_PROJECT', payload: id }), back);
    assert.equal(gone.screen, SCREENS.PROJECTS); assert.notEqual(gone.activeProjectId, id);
    const list = appReducer(appReducer(appReducer(start, { type: 'SAVE_CURRENT_PROJECT' }), { type: 'START_NEW_PROJECT' }), back);
    assert.equal(list.screen, SCREENS.PROJECTS); assert.ok(list.projects.some((p) => p.id === id));
    const made = appReducer(goal, { type: 'ANALYSIS_SUCCESS', data: { blocks: [{ id: 1, title: 'N' }], recommendedOrder: [1], subject: 'bio' } });
    const left = appReducer(appReducer(made, { type: 'ANALYSIS_ERROR', message: 'x' }), back); // „Neu analysieren“ gescheitert, dann aus dem Formular zurück
    assert.equal(left.screen, SCREENS.PROJECTS); for (const topic of ['Neu', start.topic]) assert.ok(left.projects.some((p) => p.topic === topic), topic);
  });
});
