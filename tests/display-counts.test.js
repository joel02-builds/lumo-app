/**
 * Zähler, Filter und Anzeigen in Karteikarten, Lernstand und Übersicht (Live-Befunde vom 22.12.2026).
 * Echte Ansichten; Karten und Blöcke werden nur gelesen.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const real = { document: globalThis.document, window: globalThis.window };
let vite, FlashcardScreen, DashboardScreen, WeakSpotsScreen, appReducer, initialState, mount, elements, textOf;
before(async () => {
  const stateful = fileURLToPath(new URL('./helpers/hooksStateful.js', import.meta.url));
  vite = await createServer({
    configFile: false, root, logLevel: 'silent', appType: 'custom',
    server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] },
    resolve: { alias: [{ find: /^react$/, replacement: stateful }] },
  });
  ({ mount, elements, textOf } = await vite.ssrLoadModule('/tests/helpers/hooksStateful.js'));
  ({ default: FlashcardScreen } = await vite.ssrLoadModule('/src/screens/FlashcardScreen.jsx'));
  ({ default: DashboardScreen } = await vite.ssrLoadModule('/src/screens/dashboard/DashboardScreen.jsx'));
  ({ default: WeakSpotsScreen } = await vite.ssrLoadModule('/src/screens/WeakSpotsScreen.jsx'));
  ({ appReducer, initialState } = await vite.ssrLoadModule('/src/state/appReducer.js'));
  globalThis.document = { addEventListener() {}, removeEventListener() {} };
  globalThis.window = {};
});
after(async () => { globalThis.document = real.document; if (real.window === undefined) delete globalThis.window; else globalThis.window = real.window; await vite.close(); });

const inDays = (n) => new Date(Date.now() + n * 86400000).toISOString();
const card = (id, extra = {}) => {
  const due = extra.due ?? '2020-01-01T00:00:00.000Z';
  return { id, concept: `B-${id}`, question: `Frage ${id}?`, answer: 'A.', hint: 'H.', difficulty: 'leicht', status: 'review', blockId: 1, blockTitle: 'B', subject: 'biologie', _algorithm: 'fsrs6', nextReview: due,
    fsrs: { due, stability: 5, difficulty: 5, elapsed_days: 1, scheduled_days: 3, learning_steps: 0, reps: 3, lapses: 0, state: 2, last_review: '2019-12-20T00:00:00.000Z' }, ...extra };
};
const all = (tree, type) => elements(tree).filter((e) => e.type === type);

/** Karteikarten-Ansicht am echten Reducer. */
function cardsScreen(cards, subjects) {
  const app = { state: { ...initialState, flashcards: cards }, updates: 0 };
  const view = mount(FlashcardScreen, () => ({
    flashcards: app.state.flashcards, subjects, onBack() {},
    onUpdateFlashcard: (id, updates) => { app.updates++; app.state = appReducer(app.state, { type: 'UPDATE_FLASHCARD', payload: { id, updates } }); },
    onRemoveFlashcard: (id) => { app.state = appReducer(app.state, { type: 'REMOVE_FLASHCARD', payload: id }); },
  }));
  const button = (start) => all(view.tree, 'button').find((b) => textOf(b).startsWith(start));
  const tile = (label) => Number(textOf(all(view.tree, 'button').find((b) => new RegExp(`^\\d+${label}$`).test(textOf(b)))).replace(label, ''));
  const tapTile = (label) => all(view.tree, 'button').find((b) => new RegExp(`^\\d+${label}$`).test(textOf(b))).props.onClick();
  const counter = () => all(view.tree, 'span').map(textOf).find((t) => /^\d+ \/ \d+$/.test(t));
  const current = () => elements(view.tree).find((e) => e.type?.name === 'FlashCard');
  const go = () => elements(view.tree).find((e) => e.type?.name === 'SubjectTransitionCard')?.props.onContinue();
  /** bewertet die angezeigte Karte: überschreibt nur, was FSRS auch setzt */
  const rate = (updates) => { go(); const c = current().props; c.onRate(c.card.id, updates); return c.card.id; };
  return { app, view, button, tile, tapTile, counter, current, go, rate, text: () => textOf(view.tree) };
}
const later = (days, extra = {}) => ({ nextReview: inDays(days), fsrs: { ...card('x').fsrs, due: inDays(days), last_review: inDays(0) }, retrievability: 1, ...extra });

describe('Karteikarten: Kacheln, Zähler, Leerzustand', () => {
  it('zwei Fächer derselben Kategorie: zwei Chips mit ihren Namen, alte Karten in einem dritten', () => {
    const s = cardsScreen([card('a', { projectId: 'p1' }), card('b', { projectId: 'p1' }), card('c', { projectId: 'p2' }), card('d', { blockTitle: 'weg' })],
      [{ id: 'p1', name: 'Neuroanatomie', color: '#111111', blocks: [{ id: 1, title: 'X' }] }, { id: 'p2', name: 'Kardiologie', color: '#222222', blocks: [{ id: 1, title: 'Y' }] }]);
    for (const [name, n] of [['Neuroanatomie', 2], ['Kardiologie', 1], ['Biologie', 1]]) { const chip = () => s.button(name); assert.ok(chip(), name); chip().props.onClick(); assert.equal(s.tile('Alle'), n, name); chip().props.onClick(); }
    assert.equal(s.tile('Alle'), 4);
  });
  it('„Alle“ und der Zähler zählen dasselbe, gemeisterte eingeschlossen', () => {
    const s = cardsScreen([card('a'), card('b'), card('m', { status: 'mastered' })]);
    s.tapTile('Alle');
    assert.equal(s.tile('Alle'), 3); assert.equal(s.counter(), '1 / 3');
    for (const label of ['Fällig', 'Gemeistert']) { s.tapTile(label); assert.equal(s.counter(), `1 / ${s.tile(label)}`, label); }
  });
  it('Leerzustand: kein „1 / 0“', () => {
    const s = cardsScreen([card('a', { due: inDays(5) })]);
    assert.equal(s.tile('Fällig'), 0); assert.equal(s.counter(), undefined); assert.doesNotMatch(s.text(), /1 \/ 0/);
  });
});

describe('Karteikarten: Fach-Chip', () => {
  const cards = () => [card('b1'), card('b2', { due: inDays(5) }), card('b3', { status: 'mastered' }), card('c1', { subject: 'chemie' }), card('ohne', { subject: null })];
  const shownIds = (s) => { const ids = []; for (let i = 0; i < 9 && !/bewertet/.test(s.text()); i++) ids.push(s.rate({})); return ids.sort(); };

  it('filtert wirklich auf das Fach, Kacheln und Chip-Zahl zählen mit; nochmal tippen hebt auf', () => {
    const s = cardsScreen(cards()); const before_ = JSON.stringify(s.app.state.flashcards);
    assert.equal(textOf(s.button('Biologie')), 'Biologie(3)');
    s.button('Biologie').props.onClick();
    assert.equal(s.button('Biologie').props['aria-pressed'], true);
    assert.equal(s.counter(), '1 / 3');
    assert.deepEqual(['Fällig', 'Alle', 'Gemeistert'].map(s.tile), [1, 3, 1]);
    assert.ok(s.button('Chemie'), 'die anderen Chips bleiben erreichbar');
    s.button('Biologie').props.onClick();
    assert.equal(s.button('Biologie').props['aria-pressed'], false); assert.equal(s.counter(), '1 / 5');
    assert.equal(s.app.updates, 0); assert.equal(JSON.stringify(s.app.state.flashcards), before_, 'Filtern ändert keine Karte');
    s.button('Biologie').props.onClick();
    assert.deepEqual(shownIds(s), ['b1', 'b2', 'b3']);
  });
  it('letzte Karte des gewählten Fachs gelöscht: Der Filter gilt als aus, niemand hängt in einer leeren Liste', () => {
    const s = cardsScreen([card('b1'), card('b2'), card('c1', { subject: 'chemie' }), card('p1', { subject: 'physik' })]);
    s.button('Chemie').props.onClick(); assert.equal(s.counter(), '1 / 1');
    s.current().props.onRemove('c1');
    elements(s.view.tree).find((e) => e.type?.name === 'ConfirmDeleteCard').props.onConfirm();
    s.view.render(); // in der App zeichnet der neue Zustand von App.jsx neu
    assert.equal(s.counter(), '1 / 3');
  });
  it('offene Übergangskarte verschwindet beim Umschalten, der Zähler beginnt vorn', () => {
    const s = cardsScreen([card('b1'), card('c1', { subject: 'chemie' }), card('b2'), card('c2', { subject: 'chemie' })]);
    s.rate(later(3)); assert.match(textOf(elements(s.view.tree).find((e) => e.type?.name === 'SubjectTransitionCard') ? 'offen' : ''), /offen/);
    s.button('Biologie').props.onClick();
    assert.ok(!elements(s.view.tree).some((e) => e.type?.name === 'SubjectTransitionCard')); assert.match(s.counter(), /^1 \/ /);
  });
});

describe('Karteikarten: Abschluss nennt nur Karten dieser Runde', () => {
  const mastered = (id) => card(id, { status: 'mastered' });
  it('gemeistert und wackelig zählen nur in der Runde', () => {
    const old = { status: 'review', due: inDays(9), retrievability: 0.2 };
    const s = cardsScreen([card('a'), mastered('m1'), mastered('m2'), card('w1', old), card('w2', old)]);
    s.rate(later(3));
    assert.match(s.text(), /1 Karte bewertet\./);
    assert.doesNotMatch(s.text(), /gemeistert/); assert.doesNotMatch(s.text(), /noch wackelig/);
  });
  // Kalendertage statt Stunden, damit der Test auch kurz vor Mitternacht stimmt
  const dayAt = (n, h, m = 0, sec = 0, ms = 0) => { const d = new Date(); d.setDate(d.getDate() + n); d.setHours(h, m, sec, ms); return d.toISOString(); };
  const at = (due) => ({ nextReview: due, retrievability: 1, fsrs: { ...card('x').fsrs, due, last_review: inDays(0) } });
  it('„morgen wieder fällig“ nur für Karten dieser Runde, die morgen dran sind; heute noch fällige eigens', () => {
    const s = cardsScreen(['a', 'b', 'c', 'd', 'e'].map((id) => card(id)).concat(card('fremd', { due: dayAt(1, 12) })));
    s.rate(at(dayAt(0, 23, 59, 59, 999))); s.rate(at(dayAt(1, 0))); s.rate(at(dayAt(1, 23, 59, 59, 999))); s.rate(at(dayAt(2, 0))); s.rate(at(dayAt(9, 12)));
    assert.match(s.text(), /2 Karten sind morgen wieder fällig\./); assert.match(s.text(), /1 Karte ist heute nochmal dran\./);
    assert.doesNotMatch(s.text(), /auf dem neuesten Stand/);
  });
  it('nur heute noch fällig: kein „morgen“ und kein „auf dem neuesten Stand“', () => {
    const s = cardsScreen([card('a')]); s.rate(at(dayAt(0, 23, 59, 59, 999)));
    assert.match(s.text(), /1 Karte ist heute nochmal dran\./); assert.doesNotMatch(s.text(), /morgen wieder|neuesten Stand/);
  });
  it('nichts bis morgen: „auf dem neuesten Stand“', () => {
    const t = cardsScreen([card('a'), card('fremd', { due: dayAt(1, 12) })]); t.rate(at(dayAt(9, 12)));
    assert.doesNotMatch(t.text(), /wieder fällig|nochmal dran/); assert.match(t.text(), /Alle Karten dieser Runde sind auf dem neuesten Stand/);
  });
  it('gemeistert in dieser Runde wird genannt', () => {
    const s = cardsScreen([card('a'), mastered('m1')]); s.rate(later(60, { status: 'mastered' }));
    assert.match(s.text(), /1 gemeistert\./);
  });
});

const block = (id, extra = {}) => ({ id, title: `Titel ${id}`, status: 'not-started', confidence: null, difficulty: 'leicht', ...extra });
const done = (id, extra = {}) => block(id, { status: 'completed', confidence: 'sicher', ...extra });

describe('Lernstand', () => {
  const draw = (flashcards, blocks = [done(1)]) => textOf(mount(WeakSpotsScreen, { blocks, flashcards, onBack() {}, onStartBlock() {}, onViewFlashcards() {} }).tree);
  it('„Karteikarten warten“ nur für fällige Karten; der Weg zu den Karten bleibt', () => {
    assert.match(draw([card('a'), card('b'), card('c', { due: inDays(4) }), card('m', { status: 'mastered' })]), /2 Karteikarten warten/);
    const none = draw([card('c', { due: inDays(4) })]);
    assert.doesNotMatch(none, /wartet|warten/); assert.match(none, /Karteikarten ansehen/);
    assert.doesNotMatch(draw([]), /Karteikarte/);
  });
  it('offener Block mit Karten: „Offen“ ohne Prozentkreis; erledigte zeigen ihn weiter', () => {
    const cards = [{ concept: 'Membran' }, { concept: 'Kern' }];
    const rings = (b) => elements(mount(WeakSpotsScreen, { blocks: [b], flashcards: [], onBack() {}, onStartBlock() {}, onViewFlashcards() {} }).tree).filter((e) => e.type?.name === 'MasteryRing').slice(1).map((e) => e.props.percent);
    for (const status of ['not-started', 'in-progress']) assert.deepEqual(rings(block(1, { status, cards })), [], status);
    assert.match(draw([], [block(1, { status: 'in-progress', cards })]), /– Offen/);
    assert.deepEqual(rings(done(1, { cards, uncertainPoints: ['x'] })), [50]);
  });
  it('Prozentkreis zählt höchstens 2 offene Punkte, die Liste zeigt weiter alle', () => {
    const cards = ['K1', 'K2', 'K3', 'K4'].map((concept) => ({ concept })); const points = ['p1', 'p2', 'p3', 'p4'];
    const view = (uncertainPoints) => mount(WeakSpotsScreen, { blocks: [done(1, { cards, uncertainPoints, confidence: 'unsicher' })], flashcards: [], onBack() {}, onStartBlock() {}, onViewFlashcards() {} });
    const ring = (list) => elements(view(list).tree).filter((e) => e.type?.name === 'MasteryRing').at(-1).props.percent;
    assert.deepEqual([[], ['p1'], ['p1', 'p2'], points.slice(0, 3), points].map(ring), [100, 75, 50, 50, 50]);
    const v = view(points); assert.match(textOf(v.tree), /p1 · p2 \+2/);
    elements(v.tree).find((e) => e.type === 'button' && /^Wiederholen \(1\)/.test(textOf(e))).props.onClick();
    for (const x of points) assert.ok(textOf(v.tree).includes(x), x);
  });
});

describe('Übersicht', () => {
  const dash = (blocks, extra = {}) => mount(DashboardScreen, { blocks, recommendedOrder: blocks.map((b) => b.id), flashcards: [], projects: [], blocksAnalyzedTotal: 6, flashcardsCount: 0, onStartBlock() {}, onNewProject() {}, onViewFlashcards() {}, ...extra });
  const fill = (view) => elements(view.tree).find((e) => e.props?.role === 'progressbar').props.children.flat().find((e) => e?.props?.style?.width?.endsWith?.('%')).props.style;

  it('Balken-Füllung ist gültiges CSS: mit und ohne gewählte Fachfarbe, auch bei 100 %', () => {
    for (const [blocks, want] of [[[done(1), block(2)], 'var(--gold)'], [[done(1, { subject_color: '#4CAF82' }), block(2)], '#4CAF82'], [[done(1)], 'var(--green)']]) {
      const s = fill(dash(blocks));
      assert.equal(s.background, want);
      assert.doesNotMatch(JSON.stringify(s), /var\([^)]*\)[0-9a-f]/i, 'an eine Variable lässt sich keine Deckkraft anhängen');
    }
  });
  it('„Karten warten“ nur bei fälligen Karten; der Weg zu den Karten bleibt', () => {
    const show = (flashcards) => textOf(dash([block(1)], { flashcards, flashcardsCount: flashcards.length }).tree);
    const none = show([card('a', { due: inDays(4) }), card('b', { due: inDays(9) })]);
    assert.doesNotMatch(none, /Karten? wart/); assert.match(none, /Karteikarten ansehen/); assert.match(none, /Gerade ist keine fällig\./);
    const some = show([card('a'), card('b', { due: inDays(9) })]);
    assert.match(some, /1 Karte heute fällig/); assert.doesNotMatch(some, /keine fällig/);
  });
  it('keine Farbe mit angehängter Deckkraft an einer Variablen: Übersicht (mit Termin) und Bewertungsknöpfe', () => {
    const bad = /var\(--[^)]*\)[0-9a-f]{2}/i; const styles = (tree) => JSON.stringify(elements(tree).map((e) => e.props?.style).filter(Boolean));
    const inCal = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    for (const n of [2, 5, 20]) for (const extra of [{}, { subject_color: '#4CAF82' }]) {
      const s = styles(dash([block(1, extra)], { goalType: 'exam', goalDate: inCal(n), onSetSubjectColor() {} }).tree);
      assert.doesNotMatch(s, bad, `${n} Tage`); assert.match(s, /"position":"fixed"/);
    }
    const s = cardsScreen([card('a')]); const { type, props } = s.current();
    const one = mount(type, props); const flip = elements(one.tree).find((e) => /Tippe zum Aufdecken/.test(textOf(e)) && e.props?.onClick); flip.props.onClick();
    assert.match(textOf(one.tree), /Keine Ahnung/); assert.doesNotMatch(styles(one.tree), bad); assert.match(styles(one.tree), /1px solid color-mix\(/);
    // Wächter: Eine Farbe, die eine Variable sein kann, bekommt nirgends eine Hex-Endung
    const walk = (dir) => readdirSync(dir).flatMap((f) => { const p = `${dir}/${f}`; return statSync(p).isDirectory() ? walk(p) : p.endsWith('.jsx') ? [p] : []; });
    for (const f of walk(`${root}src`)) {
      const src = readFileSync(f, 'utf8');
      for (const [, name] of src.matchAll(/const (\w+) = [^;\n]*'var\(--/g)) assert.ok(!new RegExp(`\\$\\{${name}\\}[0-9a-fA-F]{2}\\b`).test(src), `${f}: ${name}`);
    }
  });
  it('Name des aktiven Fachs steht sichtbar da; ohne Namen steht nichts', () => {
    const view = dash([block(1)], { topic: 'Zellbiologie' });
    const name = elements(view.tree).find((e) => e.type?.name === 'SubjectName'); // zeigt ihn als Knopf (tests/subject-name.test.js)
    assert.equal(name.props.name, 'Zellbiologie');
    for (const topic of ['', null, undefined]) assert.doesNotMatch(textOf(dash([block(1)], { topic }).tree), /undefined|null/);
    assert.match(readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8'), /<DashboardScreen[\s\S]*?topic=\{subjects\[0\]\.name\}[\s\S]*?\/>/);
  });
  it('„Überblick“ zählt nicht als gelerntes Konzept – Übersicht und Lernstand; gespeicherte Karten bleiben', () => {
    const cards = [{ concept: 'Überblick' }, { concept: 'Membran' }, { concept: 'Kern' }, null]; const blocks = [done(1, { cards }), block(2)];
    const before_ = JSON.stringify(blocks); const view = dash(blocks);
    assert.match(textOf(view.tree), /2Konzepte gemeistert/);
    elements(view.tree).find((e) => e.props?.['aria-controls'] === 'block-detail-1').props.onClick();
    const t = textOf(view.tree); assert.match(t, /Gelernte KonzepteMembranKern/); assert.doesNotMatch(t, /Überblick/);
    const only = dash([done(1, { cards: [{ concept: 'Überblick' }] })]);
    elements(only.tree).find((e) => e.props?.['aria-controls'] === 'block-detail-1').props.onClick();
    assert.doesNotMatch(textOf(only.tree), /Gelernte Konzepte|gemeistert/);
    const weak = mount(WeakSpotsScreen, { blocks: [done(1, { cards, uncertainPoints: ['x'] })], flashcards: [], onBack() {}, onStartBlock() {}, onViewFlashcards() {} });
    const ring = elements(weak.tree).filter((e) => e.type?.name === 'MasteryRing').at(-1);
    assert.equal(ring.props.percent, 50, '1 von 2 Konzepten offen');
    assert.equal(JSON.stringify(blocks), before_);
  });
});

describe('Texte', () => {
  const walk = (dir) => readdirSync(dir).flatMap((n) => { const p = `${dir}/${n}`; return statSync(p).isDirectory() ? walk(p) : /\.jsx?$/.test(n) && !/\.test\.js$/.test(n) ? [p] : []; });
  // Kommentare entfernen, Zeilenumbrüche im Text glätten
  const ui = () => walk(`${root}src`).map((f) => [f, readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '').replace(/\s+/g, ' ')]);
  it('Kommas vor Nebensätzen, die live gefehlt haben – überall', () => {
    const missing = /dir vor du|jemandem der|einfach was|Schreib was|Sag mir was|mir was noch|gesehen wie|genau (was|wo) |mehr wert als es|dir an was|[Ss]chön dass|zurück wenn|Karteikarten wenn|siehst du während|Sache die du|Wirksamste was|Tippe um|so viel du magst/;
    for (const [f, s] of ui()) assert.doesNotMatch(s, missing, f);
  });
  it('kein langer Gedankenstrich in sichtbaren Texten', () => {
    for (const [f, s] of ui()) assert.doesNotMatch(s.replace(/console\.\w+\([^)]*\)|new Error\([^)]*\)|`No scheduling[^`]*`/g, ''), /—/, f);
  });
  it('einzelne Formulierungen', () => {
    const joined = ui().map(([, s]) => s).join('\n');
    assert.doesNotMatch(joined, /Zurück zum Dashboard|Button aktiv|stärkt das Gedächtnis stärker/);
    assert.doesNotMatch(joined, /Als nächstes|niedrigem Retention|hast drangeblieben|stärkt das Langzeitgedächtnis|festigt Wissen besser|am meisten\./);
    assert.match(joined, /Du bist drangeblieben\./); assert.doesNotMatch(readFileSync(`${root}server/prompts.js`, 'utf8'), /hast drangeblieben/);
    assert.match(joined, /Zurück zur Übersicht/); assert.match(joined, /Themen werden gemischt – das kann beim Behalten helfen\./);
    assert.match(joined, /Stell dir vor, du erklärst es deinem besten Freund\./); assert.match(joined, /schreib einfach, was du weißt/); assert.match(joined, /Sag mir, was du dir wünschst/);
  });
});

describe('FSRS-Beleg', () => {
  it('200 zufällige Stände: Filtern und Umschalten ändern keine Karte, Zähler = Kachel, Bewerten ändert nur die gezeigte', () => {
    const rng = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647; let filtered = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const r = rng(seed); const pick = (v) => v[Math.floor(r() * v.length)];
      const cards = Array.from({ length: 2 + Math.floor(r() * 8) }, (_, i) => card(`k${i}`, {
        subject: pick(['biologie', 'chemie', 'physik', null]), status: pick(['new', 'learning', 'review', 'mastered']), projectId: pick([undefined, 'p-a']),
        due: inDays(Math.floor(r() * 9) - 5), difficulty: pick(['leicht', 'schwer', 4.5]),
      }));
      const s = cardsScreen(cards); const before_ = JSON.stringify(s.app.state.flashcards);
      for (let i = 0; i < 6; i++) {
        const chips = all(s.view.tree, 'button').filter((b) => b.props['aria-pressed'] !== undefined && /\(\d+\)$/.test(textOf(b)));
        if (chips.length && r() < 0.5) { pick(chips).props.onClick(); filtered++; if (r() < 0.8) assert.equal(s.counter(), s.tile('Alle') ? `1 / ${s.tile('Alle')}` : undefined, `Startwert ${seed}`); }
        else { const label = pick(['Fällig', 'Alle', 'Gemeistert']); s.tapTile(label); assert.equal(s.counter(), s.tile(label) ? `1 / ${s.tile(label)}` : undefined, `Startwert ${seed} ${label}`); }
      }
      assert.equal(s.app.updates, 0); assert.equal(JSON.stringify(s.app.state.flashcards), before_, `Startwert ${seed}`);
      if (!s.current()) continue;
      const id = s.rate(later(2));
      s.app.state.flashcards.forEach((c, i) => assert.equal(JSON.stringify(c) === JSON.stringify(cards[i]), c.id !== id, `Startwert ${seed} ${c.id}`));
    }
    assert.ok(filtered > 100);
  });
});
