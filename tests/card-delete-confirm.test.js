/**
 * Karte löschen: erst Rückfrage, dann löschen (CLAUDE.md §6, destruktive Aktionen).
 * Echte Ansicht und echter Reducer; der App-Handler (markReplace + REMOVE_FLASHCARD) ist nachgestellt,
 * sein Quelltext wird mitgeprüft.
 */
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
let vite, FlashcardScreen, ConfirmDeleteCard, appReducer, initialState, mount, elements, textOf;
before(async () => {
  const stateful = fileURLToPath(new URL('./helpers/hooksStateful.js', import.meta.url));
  vite = await createServer({
    configFile: false, root, logLevel: 'silent', appType: 'custom',
    server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] },
    resolve: { alias: [{ find: /^react$/, replacement: stateful }] },
  });
  ({ mount, elements, textOf } = await vite.ssrLoadModule('/tests/helpers/hooksStateful.js'));
  ({ default: FlashcardScreen } = await vite.ssrLoadModule('/src/screens/FlashcardScreen.jsx'));
  ({ default: ConfirmDeleteCard } = await vite.ssrLoadModule('/src/components/ConfirmDeleteCard.jsx'));
  ({ appReducer, initialState } = await vite.ssrLoadModule('/src/state/appReducer.js'));
});

// Der Dialog hört auf document: kleine Attrappe mit Auslöser.
const listeners = new Set();
const realDocument = globalThis.document;
globalThis.document = {
  addEventListener: (t, fn) => { if (t === 'keydown') listeners.add(fn); },
  removeEventListener: (t, fn) => { if (t === 'keydown') listeners.delete(fn); },
};
const press = (key) => [...listeners].forEach((fn) => fn({ key }));
after(async () => { globalThis.document = realDocument; await vite.close(); });

const card = (id, extra = {}) => ({
  id, concept: `Begriff ${id}`, question: `Frage ${id}?`, answer: 'A.', hint: 'H.', status: 'review', blockId: 1, blockTitle: 'B',
  subject: 'Bio', projectId: 'p-a', fsrs: { reps: 3, stability: 12.5, difficulty: 4.2, due: '2020-01-01T00:00:00.000Z' }, _algorithm: 'fsrs6', ...extra,
});

let replaceCalls, removeCalls;
beforeEach(() => { listeners.clear(); replaceCalls = 0; removeCalls = 0; });

/** Ansicht mit dem Handler aus App.jsx: markReplace, dann REMOVE_FLASHCARD. */
function screen(cards) {
  const app = { state: { ...initialState, flashcards: cards } };
  const view = mount(FlashcardScreen, () => ({
    flashcards: app.state.flashcards, onUpdateFlashcard() {}, onBack() {},
    onRemoveFlashcard: (id) => { removeCalls++; replaceCalls++; app.state = appReducer(app.state, { type: 'REMOVE_FLASHCARD', payload: id }); },
  }));
  const cardEl = () => elements(view.tree).find((e) => e.type?.name === 'FlashCard');
  const dialog = () => elements(view.tree).find((e) => e.type === ConfirmDeleteCard);
  return { app, view, cardEl, dialog, snapshot: () => JSON.stringify(app.state.flashcards) };
}

describe('✕ fragt erst nach', () => {
  it('✕ allein löscht nichts und öffnet den Dialog', () => {
    const cards = [card('a'), card('b'), card('c')];
    const s = screen(cards); const before_ = s.snapshot();
    assert.equal(s.dialog(), undefined);
    s.cardEl().props.onRemove(s.cardEl().props.card.id);
    assert.ok(s.dialog());
    assert.equal(removeCalls, 0);
    assert.equal(s.snapshot(), before_);
  });
  it('Abbrechen, Escape und Tippen außerhalb: Karte bleibt, Zustand byte-gleich', () => {
    // Alle drei Wege rufen im Dialog onCancel auf (Tests unter „Dialog“); hier: onCancel schließt, ohne zu löschen.
    const s = screen([card('a'), card('b'), card('c')]); const before_ = s.snapshot();
    for (let i = 0; i < 3; i++) {
      s.cardEl().props.onRemove(s.cardEl().props.card.id);
      assert.ok(s.dialog());
      s.dialog().props.onCancel();
      assert.equal(s.dialog(), undefined);
      assert.equal(s.snapshot(), before_);
    }
    assert.equal(removeCalls, 0);
  });
  it('„Löschen“ entfernt genau diese Karte, alle anderen byte-gleich, Löschweg (markReplace) einmal', () => {
    const cards = [card('a'), card('b', { projectId: 'p-b' }), card('c', { projectId: undefined })];
    const s = screen(cards);
    const shown = s.cardEl().props.card.id;
    s.cardEl().props.onRemove(shown);
    s.dialog().props.onConfirm();
    assert.equal(removeCalls, 1); assert.equal(replaceCalls, 1);
    assert.deepEqual(s.app.state.flashcards.map((c) => c.id), cards.map((c) => c.id).filter((id) => id !== shown));
    for (const c of s.app.state.flashcards) assert.equal(JSON.stringify(c), JSON.stringify(cards.find((x) => x.id === c.id)));
    assert.equal(s.dialog(), undefined);
  });
  it('Karte aus anderem Fach und Karte ohne projectId bleiben, wenn eine dritte gelöscht wird', () => {
    const cards = [card('a'), card('b', { projectId: 'p-b' }), card('c', { projectId: undefined })];
    const s = screen(cards);
    s.cardEl().props.onRemove('a');
    s.dialog().props.onConfirm();
    assert.deepEqual(s.app.state.flashcards.map((c) => c.id), ['b', 'c']);
  });
  it('Doppeltippen auf „Löschen“ löscht nicht zwei Karten', () => {
    const s = screen([card('a'), card('b'), card('c')]);
    s.cardEl().props.onRemove('a');
    const confirm = s.dialog().props.onConfirm;
    confirm(); confirm(); // zweiter Aufruf mit alter Referenz: derselbe Eintrag, es verschwindet keine zweite Karte
    assert.deepEqual(s.app.state.flashcards.map((c) => c.id), ['b', 'c']);
    // Der Dialog selbst sperrt den zweiten Tipp schon vor dem Neuzeichnen.
    const d = mountDialog(); const btn = buttons(d.tree).find((b) => textOf(b) === 'Löschen');
    btn.props.onClick(); btn.props.onClick();
    assert.equal(d.confirmed, 1);
  });
  it('alte Karte ohne Fach (projectId fehlt) wird wie jede andere gelöscht', () => {
    const s = screen([card('a', { projectId: undefined }), card('b')]);
    s.cardEl().props.onRemove('a'); s.dialog().props.onConfirm();
    assert.deepEqual(s.app.state.flashcards.map((c) => c.id), ['b']);
  });
});

function mountDialog() {
  const d = { cancelled: 0, confirmed: 0 };
  const view = mount(ConfirmDeleteCard, { onCancel: () => { d.cancelled++; }, onConfirm: () => { d.confirmed++; } });
  d.view = view; d.tree = view.tree;
  return d;
}
const buttons = (tree) => elements(tree).filter((e) => e.type === 'button');

describe('Dialog', () => {
  it('Titel, Text, Fokus auf „Abbrechen“, Semantik', () => {
    const d = mountDialog(); const t = textOf(d.tree);
    assert.match(t, /Karte löschen\?/);
    assert.match(t, /Diese Karte und ihr Lernverlauf werden dauerhaft gelöscht\. Das lässt sich nicht rückgängig machen\./);
    assert.equal(d.tree.props.role, 'dialog'); assert.equal(d.tree.props['aria-modal'], 'true');
    const [cancel, del] = buttons(d.tree);
    assert.equal(textOf(cancel), 'Abbrechen'); assert.equal(cancel.props.autoFocus, true);
    assert.equal(textOf(del), 'Löschen'); assert.ok(!del.props.autoFocus);
  });
  it('Escape schließt, andere Tasten nicht; Hörer wird beim Schließen abgemeldet', () => {
    const d = mountDialog();
    press('Enter'); assert.equal(d.cancelled, 0);
    press('Escape'); assert.equal(d.cancelled, 1); assert.equal(d.confirmed, 0);
    d.view.unmount(); assert.equal(listeners.size, 0);
  });
  it('Tippen außerhalb schließt, Tippen im Fenster nicht', () => {
    const d = mountDialog();
    let stopped = false;
    const inner = elements(d.tree.props.children).find((e) => e.type === 'div');
    inner.props.onClick({ stopPropagation: () => { stopped = true; } });
    assert.ok(stopped); assert.equal(d.cancelled, 0);
    d.tree.props.onClick(); assert.equal(d.cancelled, 1);
  });
  it('kein Rot, keine festen Goldtöne', () => {
    const src = readFileSync(new URL('../src/components/ConfirmDeleteCard.jsx', import.meta.url), 'utf8');
    assert.doesNotMatch(src, /red|#D4A843|rgba\(212/i);
  });
});

describe('Verdrahtung', () => {
  const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  it('✕ hat ein Label und ruft nicht mehr direkt die Löschfunktion', () => {
    const s = read('src/screens/FlashcardScreen.jsx');
    assert.match(s, /aria-label="Karte löschen"/);
    assert.match(s, /onRemove=\{setConfirmRemoveId\}/);
    assert.equal((s.match(/onRemoveFlashcard\(/g) || []).length, 1, 'nur der bestätigte Weg');
  });
  it('App-Handler unverändert: markReplace vor REMOVE_FLASHCARD', () => {
    assert.match(read('src/App.jsx'), /onRemoveFlashcard=\{\(id\) => \{ syncRef\.current\.markReplace\(\); dispatch\(\{ type: 'REMOVE_FLASHCARD', payload: id \}\); \}\}/);
  });
});

describe('FSRS-Beleg', () => {
  it('200 zufällige Stände: nach „Löschen“ ist jede andere Karte byte-gleich, vor „Löschen“ alles unverändert', () => {
    const rng = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let deleted = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const r = rng(seed); const pick = (v) => v[Math.floor(r() * v.length)];
      const cards = Array.from({ length: 1 + Math.floor(r() * 7) }, (_, i) => card(`k${i}`, {
        projectId: pick([undefined, 'p-a', 'p-b']), status: pick(['new', 'learning', 'review']),
        fsrs: { reps: Math.floor(r() * 9), stability: r() * 40, difficulty: 1 + r() * 9, due: '2021-05-0' + (1 + Math.floor(r() * 8)) + 'T08:00:00.000Z' },
      }));
      const s = screen(cards); const before_ = s.snapshot();
      const victim = pick(cards).id;
      s.cardEl().props.onRemove(victim);
      assert.equal(s.snapshot(), before_, `Startwert ${seed}: Dialog offen, nichts gelöscht`);
      s.dialog().props.onConfirm(); deleted++;
      assert.equal(s.app.state.flashcards.length, cards.length - 1);
      for (const c of s.app.state.flashcards) assert.equal(JSON.stringify(c), JSON.stringify(cards.find((x) => x.id === c.id)), `Startwert ${seed}`);
      assert.ok(!s.app.state.flashcards.some((c) => c.id === victim));
    }
    assert.equal(deleted, 200); assert.equal(removeCalls, 200);
  });
});
