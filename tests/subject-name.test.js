/**
 * Fachname, Farbpunkt und ehrlicher Hinweis (Funde aus dem ersten Test auf einem Handy, 1.1.2027)
 *   FN-01  Der Name des Nutzers steht überall, wo ein Fach gemeint ist; die Kategorie der KI ist nur der letzte Ersatz
 *   FN-02  Karteikarten stehen nach Fach beisammen: zwei Fächer derselben Kategorie getrennt, alte Karten bleiben sichtbar
 *   FN-03  Umbenennen: mit einem Tipp, leer geht nicht, zu lang wird gekürzt; gespeicherte Kategorien und Karten bleiben byte-gleich
 *   FN-04  Umbenennen trennt, verdoppelt und holt nichts zurück: Server, zweiter Tab, Löschmarken, alte Fächer ohne Nummer, falsche Uhr
 *   FN-05  … Backup und laufende Analyse
 *   FN-06  Farbpunkt: eine Auswahl, erst nach dem Antippen; zu nach der Wahl, mit Escape und beim Tipp daneben
 *   FN-07  Der Hinweis steht einmal auf der Ergebnisseite und einmal unter der Bewertung, sonst nirgends
 * Zufällige Abläufe mit Umbenennen: tests/random/steps.js ab Startwert 9.000.001, Regel „name“.
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { appReducer, createInitialState, initialState } from '../src/state/appReducer.js';
import { cardGroups } from '../src/utils/cardsOfSubject.js';
import { addMark, legacyId } from '../src/utils/deletions.js';
import { mergeStates } from '../src/utils/stateMerge.js';
import { cleanName, NAME_MAX_CHARS, subjectsForDisplay } from '../src/utils/subjectNames.js';
import { resolveSnapshots } from '../src/utils/tabSync.js';
import { createTester } from './random/run.js';
import { CONSENT } from './random/browser.js';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const appSource = read('src/App.jsx'); const from = appSource.indexOf('function buildSnapshot');
const buildSnapshot = new Function(`${appSource.slice(from, appSource.indexOf('\n}\n', from) + 2)}; return buildSnapshot;`)();
const wire = (v) => JSON.parse(JSON.stringify(v));
const act = (snapshot, ...actions) => wire(buildSnapshot(actions.reduce(appReducer, createInitialState(structuredClone(snapshot)))));
const rename = (name) => ({ type: 'RENAME_SUBJECT', name });

const block = (id, title, more = {}) => ({ id, title, content: `Inhalt ${title}`, status: 'not-started', subject: 'medizin', ...more });
const card = (id, more = {}) => ({ id, concept: `Begriff ${id}`, question: `${id}?`, answer: 'A', status: 'new', subject: 'medizin', subjectColor: '#8FB8A8', blockId: 1, blockTitle: 'Zelle', ...more });
const A = [block(1, 'Zelle')]; const B = [block(1, 'Herz')];
const project = (id, topic, blocks, more) => ({ id, topic, subject: 'medizin', goalType: 'understand', blocks, recommendedOrder: [1], savedAt: '2026-12-01T10:00:00.000Z', ...more });
const base = (more) => ({ ...wire(buildSnapshot(initialState)), projectName: 'Neuroanatomie', blocks: A, recommendedOrder: [1], activeProjectId: 'a', sessionsTotal: 1,
  projects: [project('a', 'Neuroanatomie', A), project('b', 'Kardiologie', B)], flashcards: [card('1', { projectId: 'a' }), card('2', { projectId: 'b', blockTitle: 'Herz' }), card('3')], ...more });
const names = (s) => Object.fromEntries([...(s.projects ?? []).map((p) => [p.id, p.topic]), [s.activeProjectId, s.projectName]]);
const merged = (a, b) => [mergeStates(structuredClone(a), structuredClone(b)), mergeStates(structuredClone(b), structuredClone(a))].map(wire);

describe('FN-01 welcher Name gilt', () => {
  const shown = (more) => subjectsForDisplay({ ...createInitialState(base()), ...more }).map((s) => s.name);
  it('Thema, sonst Dateiname, sonst Kategorie', () => {
    assert.deepEqual(shown({}), ['Neuroanatomie', 'Kardiologie']);
    assert.equal(shown({ topic: '', fileName: 'Hirnnerven.pdf', projects: [] })[0], 'Hirnnerven'); assert.equal(shown({ topic: '', fileName: '', projects: [] })[0], 'Medizin');
  });
  it('keine Ansicht zeigt die Kategorie als Fach', () => {
    const walk = (dir) => readdirSync(new URL(`../${dir}`, import.meta.url), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : /\.jsx$/.test(e.name) ? [`${dir}/${e.name}`] : []));
    for (const file of [...walk('src/screens'), ...walk('src/components')]) assert.doesNotMatch(read(file).replace(/\/\*[\s\S]*?\*\//g, ''), /subjectLabel\(|SUBJECT_LABELS|\{[^{}]*(card|block|b|currentBlock)\??\.subject\s*(\|\|[^{}]*)?\}(?!\))/, file);
  });
});

describe('FN-02 Karten nach Fach', () => {
  const subjects = subjectsForDisplay(createInitialState(base())); const of = cardGroups(subjects);
  it('gleiche Kategorie, zwei Fächer: zwei Gruppen mit den Namen des Nutzers', () => {
    const [one, two] = [of(card('1', { projectId: 'a' })), of(card('2', { projectId: 'b', blockTitle: 'Herz' }))];
    assert.deepEqual([one.name, two.name], ['Neuroanatomie', 'Kardiologie']); assert.notEqual(one.key, two.key);
    const twins = cardGroups(subjectsForDisplay(createInitialState(base({ projectName: 'Anatomie', projects: [project('a', 'Anatomie', A), project('b', 'Anatomie', B)] }))));
    assert.notEqual(twins(card('1', { projectId: 'a' })).key, twins(card('2', { projectId: 'b' })).key, 'auch bei gleichem Namen');
  });
  it('alte Karten ohne Fach: über den Block oder unter ihrer Kategorie, nie weg', () => {
    assert.equal(of(card('3')).name, 'Neuroanatomie'); assert.equal(of(card('4', { blockTitle: 'Herz' })).name, 'Kardiologie');
    assert.equal(of(card('5', { blockTitle: 'Niere' })).name, 'Medizin'); assert.equal(of(card('6', { blockTitle: 'Niere', subject: undefined })).name, 'Ältere Karten');
    const own = cardGroups(subjectsForDisplay(createInitialState(base({ projectName: 'Medizin' })))); assert.equal(own(card('5', { blockTitle: 'Niere' })).name, 'Medizin (ältere Karten)');
    for (const odd of [{}, null, { projectId: 'weg' }]) assert.ok(of(odd).name);
  });
});

describe('FN-03 umbenennen', () => {
  it('nur Name und Zeit ändern sich', () => {
    const before = act(base()); const after = act(base(), rename('Hirn')); const { renamedAt } = after;
    assert.ok(Math.abs(Date.now() - renamedAt) < 60_000); assert.ok(!('renamedAt' in before), 'ohne Umbenennen gibt es kein neues Feld');
    assert.deepEqual(after, { ...before, projectName: 'Hirn', renamedAt, projects: [{ ...before.projects[0], topic: 'Hirn', renamedAt }, before.projects[1]] });
    assert.equal(JSON.stringify(after.flashcards), JSON.stringify(base().flashcards)); assert.equal(JSON.stringify(after.blocks), JSON.stringify(A));
  });
  it('leer ändert nichts, Langes wird gekürzt, ohne ein Zeichen zu zerteilen', () => {
    for (const empty of ['', '   ', '\n\t', null, undefined]) assert.deepEqual(act(base(), rename(empty)), act(base()));
    assert.equal(cleanName(' Hirn \n und  Herz '), 'Hirn und Herz'); assert.equal([...cleanName('🧠'.repeat(200))].length, NAME_MAX_CHARS); assert.doesNotMatch(cleanName('🧠'.repeat(200)), /[\ud800-\udbff](?![\udc00-\udfff])/);
  });
  it('bleibt beim Fachwechsel, das andere Fach behält seinen', () => {
    const s = act(base(), rename('Hirn'), { type: 'SAVE_CURRENT_PROJECT' }, { type: 'LOAD_PROJECT', payload: 'b' }); assert.deepEqual(names(s), { a: 'Hirn', b: 'Kardiologie' }); assert.ok(!s.renamedAt);
    assert.deepEqual(names(act(s, rename('Herz'), { type: 'SAVE_CURRENT_PROJECT' }, { type: 'LOAD_PROJECT', payload: 'a' })), { a: 'Hirn', b: 'Herz' });
  });
});

describe('FN-04 zwei Stände', () => {
  const old = base(); const renamed = act(old, rename('Hirn'));
  const learned = { ...old, blocks: [block(1, 'Zelle', { status: 'completed', completedAt: '2026-12-20T08:00:00.000Z' })], sessionsTotal: 5, projects: [project('a', 'Neuroanatomie', [block(1, 'Zelle', { status: 'completed', completedAt: '2026-12-20T08:00:00.000Z' })]), old.projects[1]] };
  it('Server: Der neue Name bleibt, auch wenn der alte Stand weiter gelernt hat; nichts doppelt', () => {
    for (const other of [old, learned]) for (const s of merged(renamed, other)) { assert.deepEqual(names(s), { a: 'Hirn', b: 'Kardiologie' }); assert.equal(s.projects.length, 2); assert.equal(s.flashcards.length, 3); }
    for (const s of merged(renamed, learned)) assert.equal(s.blocks[0].status, 'completed', 'das Gelernte bleibt');
  });
  it('zweimal umbenannt: Der letzte Name gilt, auch wenn die Uhr zurückgestellt wurde', () => {
    const ahead = { ...renamed, renamedAt: Date.now() + 9e9, projects: renamed.projects.map((p) => (p.id === 'a' ? { ...p, renamedAt: Date.now() + 9e9 } : p)) };
    for (const s of merged(ahead, act(ahead, rename('Gehirn')))) assert.equal(names(s).a, 'Gehirn');
  });
  it('das umbenannte Fach ist auf der anderen Seite nicht das offene', () => {
    const other = act(learned, { type: 'SAVE_CURRENT_PROJECT' }, { type: 'LOAD_PROJECT', payload: 'b' });
    for (const s of merged(renamed, other)) { assert.deepEqual(names(s), { a: 'Hirn', b: 'Kardiologie' }); assert.equal(s.projects.length, 2); }
  });
  it('zweiter Tab mit älterem Namen, der weiter ist: Name und Fortschritt bleiben beide', () => {
    for (const [mine, theirs] of [[renamed, learned], [learned, renamed]]) {
      const s = wire(resolveSnapshots(structuredClone(mine), structuredClone(theirs))); assert.equal(names(s).a, 'Hirn'); assert.equal(s.blocks[0].status, 'completed');
    }
  });
  it('gelöscht bleibt gelöscht, egal wo es noch umbenannt wurde', () => {
    const gone = act(old, { type: 'DELETE_PROJECT', payload: 'a' });
    for (const s of merged(gone, renamed)) { assert.ok(!s.projects.some((p) => p.id === 'a')); assert.notEqual(s.projectName, 'Hirn'); assert.ok(!s.flashcards.some((c) => c.projectId === 'a')); }
  });
  it('altes Fach ohne Nummer: Nach dem Umbenennen ist es noch dasselbe, auch für eine Löschmarke', () => {
    const bare = base({ activeProjectId: undefined, projects: [] }); const id = legacyId(bare); const now = act(bare, rename('Hirn'));
    assert.equal(now.activeProjectId, id); for (const s of merged(now, bare)) { assert.equal(s.projectName, 'Hirn'); assert.ok(s.projects.every((p) => p.id === id), JSON.stringify(s.projects.map((p) => p.id))); }
    const marked = { ...base({ activeProjectId: undefined, projects: [], blocks: [], projectName: '' }), deletions: addMark({ deletions: undefined }, 'subjects', id)?.deletions ?? { subjects: { [id]: Date.now() + 1000 }, cards: {} } };
    for (const s of merged(now, marked)) assert.ok(!s.blocks.length && !s.projects.length, 'kommt nicht zurück');
  });
  it('altes Fach ohne Nummer, hier umbenannt und ein anderes offen: Die andere Seite kennt nur den alten Namen, es steht trotzdem einmal da', () => {
    const bare = base({ activeProjectId: undefined, projects: [project('b', 'Kardiologie', B)] }); const id = legacyId(bare);
    const away = act(bare, rename('Hirn'), { type: 'SAVE_CURRENT_PROJECT' }, { type: 'LOAD_PROJECT', payload: 'b' }); assert.equal(away.activeProjectId, 'b');
    for (const s of merged(away, bare)) { const all = { ...names(s), ...(s.activeProjectId && { [s.activeProjectId]: s.projectName }) }; assert.deepEqual(all, { [id]: 'Hirn', b: 'Kardiologie' }); assert.ok(s.activeProjectId); }
  });
  it('gleiche Nummer, aber anderes Material: kein fremder Name', () => {
    for (const s of merged(renamed, base({ blocks: B, projectName: 'Anderes', projects: [project('a', 'Anderes', B)] }))) for (const p of [...s.projects, { topic: s.projectName, blocks: s.blocks }]) assert.equal(p.topic === 'Hirn', p.blocks[0].title === 'Zelle');
  });
});

describe('in der App', { concurrency: false }, () => {
  let tester; before(async () => { tester = await createTester(); }); after(() => tester.stop());
  const HINT = 'Ich kann Fehler machen oder etwas übersehen. Im Zweifel gilt dein Skript.'; const GRADE_HINT = 'Meine Einschätzung kann danebenliegen. Im Zweifel gilt dein Skript.';
  async function open() {
    const { world, u } = await tester.open(); const s = () => u.front.screen; const saved = () => world.local();
    const p = {
      world, u, s, saved, text: () => s().text(), has: (l) => s().has(l), step: (op, more) => u.run({ op, seed: 1, ...more }),
      tap: async (l, ms = 300) => { const b = s().find(l).at(-1); assert.ok(b, `„${l}“ fehlt: ${s().text().slice(-300)}`); s().press(b); await world.advance(ms); return b; },
      field: () => s().fields().find((f) => f.label === 'Name des Fachs'),
      rename: async (name, key = 'Enter') => { await p.tap(/^Fach umbenennen: /, 50); s().type(p.field(), name); await world.advance(20); const event = key ? { type: 'keydown', key } : { type: 'focusout' }; p.field().dispatchEvent(event); assert.equal(event.defaultPrevented, Boolean(key), 'dieselbe Taste darf nicht auch noch den Namen drücken, der den Fokus bekommt'); await world.advance(300); },
      name: () => s().find(/^Fach umbenennen: /).at(-1)?.label.replace('Fach umbenennen: ', ''),
      key: async (key) => { u.front.page.document.dispatchEvent({ type: 'keydown', key }); await world.advance(50); },
    };
    return p;
  }
  const run = (name, fn) => it(name, async () => { const p = await open(); try { await fn(p); assert.deepEqual(p.world.problems.map((x) => x.detail), []); } finally { tester.server.ai.release(); p.world.destroy(); } });

  run('FN-03b Ergebnisseite und Übersicht: ein Tipp, Enter, Verlassen, Escape, leer', async (p) => {
    await p.step('fach', { m: 1, n: 2, then: 'nichts' });
    assert.equal(p.name(), 'Fach M1 #1.'); assert.ok(p.text().includes(HINT)); await p.rename('Neuroanatomie'); assert.equal(p.name(), 'Neuroanatomie'); assert.equal(p.saved().projectName, 'Neuroanatomie');
    await p.tap('lumo'); assert.equal(p.name(), 'Neuroanatomie'); await p.rename('Hirn', null); assert.equal(p.name(), 'Hirn');
    await p.rename('Quatsch', 'Escape'); assert.equal(p.name(), 'Hirn'); await p.rename('   '); assert.equal(p.name(), 'Hirn'); assert.match(p.text(), /Ganz ohne Namen geht es nicht\. Der alte bleibt\./);
    await p.rename('x'.repeat(300)); assert.equal(p.name(), 'x'.repeat(NAME_MAX_CHARS)); assert.equal(p.saved().blocks[0].subject ?? 'biologie', 'biologie');
  });
  run('FN-02b in der App: Übersicht, „Meine Fächer“ und Karteikarten nennen den Namen, nirgends „Biologie“', async (p) => {
    await p.step('fach', { m: 1, n: 1, then: 'ansehen' }); await p.step('pruefen', { b: 0, qs: [2, 2], unsicher: true }); await p.world.advance(20000);
    await p.step('stoebern', { knoepfe: ['lumo'] }); assert.doesNotMatch(p.text(), /Biologie/i);
    await p.tap(/Karten? .*(fällig|warte)/); assert.doesNotMatch(p.text(), /Biologie/i); assert.match(p.text(), /Fach M1 #1\./);
    await p.step('fach', { m: 2, n: 1, then: 'nichts' }); assert.doesNotMatch(p.text(), /Biologie/i); await p.step('stoebern', { knoepfe: ['lumo', 'Andere Fächer'] }); assert.match(p.text(), /Fach M1 #1\..*Fach M2 #2\./); assert.doesNotMatch(p.text(), /Biologie/i);
  });
  run('FN-05 Backup: eingespielt gilt der Name von damals, das Fach steht einmal da', async (p) => {
    p.world.store.set(CONSENT, 'accepted'); await p.step('fach', { m: 1, n: 1, then: 'ansehen' }); await p.step('umbenennen', { name: 'Name 1' }); await p.step('backup');
    await p.step('umbenennen', { name: 'Name 2' }); await p.world.advance(6000); await p.step('importieren', { form: 'neu' }); await p.world.advance(20000);
    await p.step('stoebern', { knoepfe: ['lumo'] }); assert.equal(p.saved().projectName, 'Name 1 #1.'); assert.ok((p.saved().projects ?? []).length <= 1);
    assert.equal(tester.server.states()[0].projectName, 'Name 1 #1.', 'auch auf dem Server');
  });
  it('FN-05c „Neu analysieren“ läuft, das Fach heißt inzwischen anders (von einem anderen Gerät): Der neue Name bleibt', () => {
    const now = { ...createInitialState(act(base(), rename('Hirn'))), screen: 'analyzing' }; const order = { subject: 'a', topic: 'Neuroanatomie', goalType: 'understand', goalDate: '', sprintMode: false, learningStyle: 'examples' };
    const s = appReducer(now, { type: 'ANALYSIS_SUCCESS', data: { subject: 'medizin', recommendedOrder: [1], blocks: [{ id: 1, title: 'Neu', content: 'X' }] }, order });
    assert.deepEqual([s.topic, s.activeProjectId, s.renamedAt], ['Hirn', 'a', now.renamedAt]);
  });
  run('FN-05b umbenannt, dann läuft eine Analyse für ein anderes Fach: Jedes behält seinen Namen', async (p) => {
    await p.step('fach', { m: 1, n: 1, then: 'ansehen' }); await p.step('umbenennen', { name: 'Name 1' }); const { activeProjectId: id } = p.saved();
    await p.step('analyse', { m: 2, n: 1, stoer: [['warten', 2500], ['neuladen', 2500], ['fertig', 9000]] }); await p.world.advance(20000);
    const all = [...p.saved().projects.filter((x) => x.id !== p.saved().activeProjectId), { id: p.saved().activeProjectId, topic: p.saved().projectName, blocks: p.saved().blocks }];
    assert.equal(all.length, 2); assert.equal(all.find((x) => x.id === id).topic, 'Name 1 #1.'); assert.equal(all.find((x) => x.id === id).blocks[0].title, 'M1 Block 1');
  });

  run('FN-06 Farbpunkt auf beiden Seiten', async (p) => {
    const swatches = () => p.s().find(/^Fachfarbe (?!ändern)/); const dot = 'Fachfarbe ändern';
    await p.step('fach', { m: 2, n: 1, then: 'nichts' });
    for (const page of ['Ergebnisseite', 'Übersicht']) {
      if (page === 'Übersicht') await p.step('stoebern', { knoepfe: ['lumo'] }); assert.equal(p.s().has('Blöcke anpassen'), page === 'Ergebnisseite'); assert.equal(p.s().find(dot).length, 1, page); assert.equal(swatches().length, 0, 'zu Beginn geschlossen');
      await p.tap(dot); assert.ok(swatches().length >= 8); await p.key('Escape'); assert.equal(swatches().length, 0, 'Escape');
      await p.tap(dot); const beside = p.u.front.page.document.querySelectorAll('div').find((e) => e.attrs['data-testid'] === 'farbwahl-daneben'); p.s().press(beside); await p.world.advance(50); assert.equal(swatches().length, 0, 'Tipp daneben');
      await p.tap(dot); const other = swatches().find((b) => b.attrs['aria-pressed'] !== 'true'); const { label } = other; p.s().press(other); await p.world.advance(300); assert.equal(swatches().length, 0, 'nach der Wahl');
      await p.tap(dot); assert.deepEqual(swatches().filter((b) => b.attrs['aria-pressed'] === 'true').map((b) => b.label), [label]); await p.tap(dot); assert.equal(swatches().length, 0);
    }
    for (const f of ['src/screens/MaterialConfirmationScreen.jsx', 'src/screens/dashboard/DashboardScreen.jsx']) { assert.match(read(f), /<SubjectColorPicker /, f); assert.doesNotMatch(read(f), /pickerColors/, f); }
  });

  for (const way of ['Alle Blöcke ansehen →', 'lumo']) run(`FN-06b die auf der Ergebnisseite gewählte Farbe bleibt (weiter über „${way}“)`, async (p) => {
    await p.step('fach', { m: 2, n: 1, then: 'nichts' }); await p.tap('Fachfarbe ändern'); await p.tap('Fachfarbe Violett');
    await p.tap(way); await p.world.advance(1500); assert.equal(p.s().has('Blöcke anpassen'), false);
    await p.tap('Fachfarbe ändern'); assert.deepEqual(p.s().find(/^Fachfarbe (?!ändern)/).filter((b) => b.attrs['aria-pressed'] === 'true').map((b) => b.label), ['Fachfarbe Violett']);
    assert.deepEqual([...new Set(p.saved().blocks.map((b) => b.subject_color))], ['#9B6DFF']); assert.equal(p.saved().subjectColor, '#9B6DFF');
  });
  run('FN-06c beim Anpassen der Blöcke die Farbe wählen: Der geänderte Titel bleibt stehen', async (p) => {
    await p.step('fach', { m: 2, n: 1, then: 'nichts' }); await p.tap('Blöcke anpassen');
    const titles = () => p.u.front.page.document.querySelectorAll('input').filter((e) => e.attrs.type !== 'file'); const before = titles()[0].value; const k = Object.keys(titles()[0]).find((x) => x.startsWith('__reactProps')); titles()[0][k].onChange({ target: { value: 'Mein Titel' } }); await p.world.advance(50);
    assert.notEqual(before, 'Mein Titel'); assert.equal(titles()[0].value, 'Mein Titel'); await p.tap('Fachfarbe ändern'); await p.tap('Fachfarbe Violett'); assert.equal(titles()[0].value, 'Mein Titel');
  });

  it('FN-07 der Hinweis steht genau zweimal im Quelltext, unter der Bewertung und auf der Ergebnisseite', () => {
    const walk = (dir) => readdirSync(new URL(`../${dir}`, import.meta.url), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : /\.jsx?$/.test(e.name) ? [`${dir}/${e.name}`] : []));
    const where = (t) => walk('src').flatMap((f) => Array(read(f).split(t).length - 1).fill(f));
    assert.deepEqual(where(HINT), ['src/screens/MaterialConfirmationScreen.jsx']); assert.deepEqual(where(GRADE_HINT), ['src/screens/session/CheckUnderstandingPhase.jsx']); assert.equal(where('Im Zweifel gilt dein Skript').length, 2);
  });
  run('FN-07b beim Lernen: nicht auf den Karten, aber unter der Bewertung', async (p) => {
    await p.step('fach', { m: 1, n: 1, then: 'ansehen' }); await p.step('karte', { b: 0, q: 2 }); assert.doesNotMatch(p.text(), /Im Zweifel gilt/);
    let seen = false; const { advance } = p.world; p.world.advance = async (ms) => { await advance(ms); seen ||= p.text().includes(GRADE_HINT); };
    await p.step('pruefen', { b: 0, qs: [2, 2], unsicher: true }); assert.ok(seen, p.text().slice(-300));
  });
});
