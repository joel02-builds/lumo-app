/**
 * Späte KI-Antworten (Dez 2026): Kommt eine Antwort an, nachdem der Nutzer weitergegangen ist, darf sie nur dort
 * landen, wo gefragt wurde.
 *   SA-01…06  Kartenphase: Hinweis, neue Erklärung, Begriff und „Tiefer denken“ gehörten nach dem Weitergehen zur
 *             vorigen Karte, standen aber unter der nächsten. Echte Komponente, KI nachgestellt.
 *   SA-07     200 Zufallsläufe: Späte Antworten ändern weder Bewertungen noch Karteikarten (FSRS) noch Blöcke
 *   SA-08     Liste ALLER Aufrufe in src/api/lumo.js. Ein neuer Aufruf muss hier eingeordnet werden.
 */
import { describe, it, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

/**
 * Wohin geht die Antwort, und was schützt vor einem Wechsel in der Zwischenzeit?
 *   abbruch    Verlassen bricht die Anfrage ab (startCardRequest)
 *   fach       Die Antwort nennt das Fach vom Start des Aufrufs (projectId, projectGuard.js)
 *   karte      Die Antwort gilt nur, solange dieselbe Karte bzw. derselbe Begriff offen ist (CardLearningPhase)
 *   bildschirm Die Antwort steht nur im Zustand der Ansicht, die sie angefragt hat. Diese Ansicht verschwindet beim
 *              Wechsel und zeigt nie einen anderen Block; gespeichert wird erst durch einen Tipp des Nutzers.
 * `stellen` = wie oft der Aufruf in der Datei vorkommt. Eine neue Stelle muss genauso geprüft werden.
 */
const AUFRUFE = {
  // Analyse als Auftrag: Das Ergebnis nennt das Fach, für das bestellt wurde (order.subject, workForOrder in appReducer.js); Verlassen
  // beendet den Auftrag. Aufgerufen nur in utils/analysisJob.js, das die ganze lumoApi bekommt (tests/analysis-resume.test.js).
  startAnalysis: { schutz: 'fach', stellen: {} },
  askAnalysis: { schutz: 'fach', stellen: {} },
  endAnalysis: { schutz: 'fach', stellen: {} },
  generateCards: { schutz: 'abbruch', stellen: { 'hooks/useBlockCards.js': 1 } },
  generateFlashcards: { schutz: 'fach', stellen: { 'screens/session/BlockCompletePhase.jsx': 1 } },
  getUnderstandingHint: { schutz: 'karte', stellen: { 'screens/session/CardLearningPhase.jsx': 1, 'screens/session/CheckUnderstandingPhase.jsx': 1 } },
  reexplain: { schutz: 'karte', stellen: { 'screens/session/CardLearningPhase.jsx': 1 } },
  explainTerm: { schutz: 'karte', stellen: { 'screens/session/CardLearningPhase.jsx': 1 } },
  // Antwort, Wiederholungsrunde und „Tiefer denken“; bei den ersten beiden gibt es bis zur Antwort nur „Pause“.
  evaluateCardAnswer: { schutz: 'karte', stellen: { 'screens/session/CardLearningPhase.jsx': 3 } },
  evaluateUnderstanding: { schutz: 'bildschirm', stellen: { 'screens/session/CheckUnderstandingPhase.jsx': 1 } },
  explainChat: { schutz: 'bildschirm', stellen: { 'screens/session/ExplainChatPhase.jsx': 2 } },
  generateLernzettel: { schutz: 'bildschirm', stellen: { 'utils/lernzettelRequest.js': 1 } },
  generateConceptMap: { schutz: 'bildschirm', stellen: { 'screens/session/ConceptMapScreen.jsx': 1 } },
  getYoutubeVideos: { schutz: 'bildschirm', stellen: { 'components/YoutubePanel.jsx': 1 } },
};

const root = fileURLToPath(new URL('..', import.meta.url));
const real = { fetch: globalThis.fetch, setTimeout: globalThis.setTimeout, window: globalThis.window };
let vite, CardLearningPhase, lumoApi, findRateTarget, calculateNextReview, appReducer, initialState, mount, elements, textOf;
let held; const open = []; const pending = new Set();
before(async () => {
  const stateful = fileURLToPath(new URL('./helpers/hooksStateful.js', import.meta.url));
  vite = await createServer({
    configFile: false, root, logLevel: 'silent', appType: 'custom',
    server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] },
    resolve: { alias: [{ find: /^react$/, replacement: stateful }] },
  });
  ({ mount, elements, textOf } = await vite.ssrLoadModule('/tests/helpers/hooksStateful.js'));
  ({ default: CardLearningPhase } = await vite.ssrLoadModule('/src/screens/session/CardLearningPhase.jsx'));
  ({ lumoApi } = await vite.ssrLoadModule('/src/api/lumo.js'));
  ({ findRateTarget } = await vite.ssrLoadModule('/src/utils/rateTarget.js'));
  ({ calculateNextReview } = await vite.ssrLoadModule('/src/utils/fsrs.js'));
  ({ appReducer, initialState } = await vite.ssrLoadModule('/src/state/appReducer.js'));
  globalThis.window = {};
  globalThis.setTimeout = (fn, ms, ...rest) => (ms === 300 || ms === 600 ? setImmediate(fn) : real.setTimeout(fn, ms, ...rest));
});
after(async () => {
  globalThis.fetch = real.fetch; globalThis.setTimeout = real.setTimeout;
  if (real.window === undefined) delete globalThis.window; else globalThis.window = real.window;
  await vite.close();
});
const GOOD = { isGood: true, feedback: 'Kern erklärt.', misconception: '', unknownTerms: [] };
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
beforeEach(() => {
  held = [];
  // Die normale Karten-Bewertung antwortet sofort, alles andere bleibt offen, bis der Test antwortet.
  globalThis.fetch = (url, options) => {
    const body = JSON.parse(options.body);
    if (String(url).endsWith('/evaluate-card-answer') && !body.userAnswer.startsWith('Gedanke')) return Promise.resolve(reply({ data: GOOD }));
    return new Promise((done) => { const resolve = (r) => { pending.delete(resolve); done(r); }; pending.add(resolve); held.push({
      ok: async (data) => { resolve(reply({ data })); await settle(); },
      pause: async () => { resolve(reply({ error: 'Lumo macht für heute Pause. Morgen geht es weiter.' }, 503)); await settle(); },
      fail: async () => { resolve(reply({ error: 'x' }, 500)); await settle(); },
    }); });
  };
});
// Offene Anfragen beantworten, sonst hält ihr 60-Sekunden-Zeitgeber den Lauf offen.
afterEach(async () => { open.splice(0).forEach((v) => v.unmount()); [...pending].forEach((r) => r(reply({}, 500))); await settle(); });
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };

const learn = (c) => ({ concept: c, explanation: `Erklärung ${c} mit **Alpha** und **Beta**.`, question: `Warum ${c}?`, why_question: `Wieso ${c}?`, keywords: [], visual_type: 'none' });
function phase(concepts = ['A', 'B']) {
  const done = [];
  const view = mount(CardLearningPhase, { block: { id: 1, title: 'Zelle', content: 'Inhalt', subject: 'bio', cards: concepts.map(learn) }, onDone: (a, r) => done.push([a, r]), onExit() {} });
  open.push(view);
  const buttons = () => elements(view.tree).filter((e) => e.type === 'button');
  const s = {
    view, done, text: () => textOf(view.tree),
    has: (label) => buttons().some((b) => textOf(b) === label),
    tap(label) { const b = buttons().filter((x) => textOf(x) === label).pop(); assert.ok(b, `Knopf „${label}“ fehlt. Da: ${buttons().map(textOf).join(' | ')}`); assert.ok(!b.props.disabled, `„${label}“ ist gesperrt`); b.props.onClick(); },
    write(value) { elements(view.tree).filter((e) => e.type === 'textarea').pop().props.onChange({ target: { value } }); },
    explanation: () => elements(view.tree).find((e) => e.type?.name === 'HighlightedText').props,
    toAnswer() { s.tap('Hat es klick gemacht? ✓'); s.tap('Ja, verstanden'); },
    async toFeedback() { s.write('Meine Antwort.'); s.tap('Abschicken'); await settle(); },
    async rate(label = 'Gut') { s.tap(label); await settle(); },
    askHint() { s.tap('Ich brauche einen Hinweis'); },
    askAgain() { s.tap('Hat es klick gemacht? ✓'); s.tap('Nein, nochmal'); },
    askWhy(text) { s.tap('Nachdenken'); s.write(`Gedanke ${text}`); s.tap('Abschicken'); },
  };
  return s;
}

describe('Kartenphase: Die Antwort gehört zur Karte, auf der gefragt wurde', () => {
  it('SA-01 Hinweis zu Karte A erscheint nicht bei Karte B, auch nicht als Fehlertext', async () => {
    for (const late of [(h) => h.ok({ hint: 'HINWEIS-A' }), (h) => h.fail(), (h) => h.pause()]) {
      const s = phase(); held.length = 0;
      s.toAnswer(); s.askHint(); await s.toFeedback(); await s.rate();
      s.toAnswer(); s.askHint(); await late(held[0]);
      assert.doesNotMatch(s.text(), /HINWEIS-A|die eine Sache|Pause\. Morgen/);
      assert.match(s.text(), /Lumo denkt …/, 'die eigene Anfrage von Karte B läuft weiter');
      await held[1].ok({ hint: 'HINWEIS-B' });
      assert.match(s.text(), /HINWEIS-B/);
    }
  });
  it('SA-02 Neue Erklärung zu Karte A ersetzt nicht die Erklärung von Karte B', async () => {
    for (const late of [(h) => h.ok({ reply: 'NEU-A' }), (h) => h.fail(), (h) => h.pause()]) {
      const s = phase(); held.length = 0;
      s.askAgain(); s.toAnswer(); await s.toFeedback(); await s.rate();
      s.askAgain(); await late(held[0]); // Karte B lädt selbst: Platzhalter statt Erklärung
      assert.ok(!elements(s.view.tree).some((e) => e.type?.name === 'HighlightedText'), 'der Platzhalter von Karte B bleibt');
      assert.doesNotMatch(s.text(), /Pause\. Morgen/);
      s.tap('Hat es klick gemacht? ✓'); assert.ok(s.has('Lumo denkt …'), 'die eigene Anfrage von Karte B läuft weiter');
      await held[1].ok({ reply: 'NEU-B' });
      assert.equal(s.explanation().text, 'NEU-B');
      // ohne eigene Anfrage auf Karte B
      const t = phase(); held.length = 0;
      t.askAgain(); t.toAnswer(); await t.toFeedback(); await t.rate(); await late(held[0]);
      assert.match(t.explanation().text, /^Erklärung B/); assert.doesNotMatch(t.text(), /Pause\. Morgen/);
    }
  });
  it('SA-03 Zwei Begriffe kurz nacheinander: Unter dem zweiten steht nie die Erklärung des ersten', async () => {
    for (const late of [(h) => h.ok({ explanation: 'zu Alpha' }), (h) => h.fail(), (h) => h.pause()]) {
      const s = phase(); held.length = 0;
      s.explanation().onTermClick('Alpha'); s.explanation().onTermClick('Beta');
      await late(held[0]);
      assert.match(s.text(), /Lumo erklärt …/); // Beta lädt noch
      await held[1].ok({ explanation: 'zu Beta' });
      assert.match(s.text(), /zu Beta/); assert.doesNotMatch(s.text(), /zu Alpha/);
      // umgekehrte Reihenfolge
      const t = phase(); held.length = 0;
      t.explanation().onTermClick('Alpha'); t.explanation().onTermClick('Beta');
      await held[1].ok({ explanation: 'zu Beta' }); await late(held[0]);
      assert.match(t.text(), /zu Beta/); assert.doesNotMatch(t.text(), /zu Alpha|gerade nicht erklären|Pause\. Morgen/);
    }
  });
  it('SA-04 „Tiefer denken“ zu Karte A erscheint nicht bei Karte B, die Frage von Karte B bleibt bedienbar', async () => {
    for (const late of [(h) => h.ok({ ...GOOD, feedback: 'TIEFER-A' }), (h) => h.fail(), (h) => h.pause()]) {
      const s = phase(); held.length = 0;
      s.toAnswer(); await s.toFeedback(); s.askWhy('A'); await s.rate();
      s.toAnswer(); await s.toFeedback(); s.askWhy('B'); await late(held[0]);
      assert.doesNotMatch(s.text(), /TIEFER-A|gerade nicht möglich|Pause\. Morgen/);
      assert.match(s.text(), /Lumo liest …/);
      await held[1].ok({ ...GOOD, feedback: 'TIEFER-B' });
      assert.match(s.text(), /TIEFER-B/);
    }
  });
  it('SA-05 Auf derselben Karte kommt jede Antwort weiter an, auch nach „Nochmal“', async () => {
    const s = phase();
    s.askAgain(); await held.pop().ok({ reply: 'NEU-A' }); assert.equal(s.explanation().text, 'NEU-A');
    s.toAnswer(); s.askHint(); await s.toFeedback(); await s.rate('Nochmal');
    await held.pop().ok({ hint: 'HINWEIS-A' }); assert.match(s.text(), /HINWEIS-A/);
    await s.toFeedback(); s.askWhy('A'); await held.pop().ok({ ...GOOD, feedback: 'TIEFER-A' }); assert.match(s.text(), /TIEFER-A/);
    // auch die Pausen-Meldung des Tagesbudgets
    const PAUSE = /Pause\. Morgen/;
    const a = phase(); a.askAgain(); await held.pop().pause(); assert.match(a.text(), PAUSE);
    const b = phase(); b.explanation().onTermClick('Alpha'); await held.pop().pause(); assert.match(b.text(), PAUSE);
    const c = phase(); c.toAnswer(); c.askHint(); await held.pop().pause(); assert.match(c.text(), PAUSE);
    const d = phase(); d.toAnswer(); await d.toFeedback(); d.askWhy('A'); await held.pop().pause(); assert.match(d.text(), PAUSE);
  });
  it('SA-06 Während eine Antwort bewertet wird, führt auf der Karte nichts weiter als „Pause“', () => {
    const s = phase(); s.toAnswer(); s.write('Gedanke, der hängt'); s.tap('Abschicken');
    assert.ok(!s.has('Gut') && !s.has('Weiter →') && !s.has('Abschicken')); assert.ok(s.has('Pause'));
  });
});

describe('Unbeteiligtes bleibt gleich', () => {
  it('SA-07 200 Zufallsläufe: Mit späten Antworten sind Bewertungen, Karteikarten und Blöcke byte-gleich', async () => {
    let seed = 20261222; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    const now = new Date('2026-12-22T10:00:00Z'); const RealDate = Date;
    const flash = (concept, i) => ({ id: `k${i}`, concept, question: `${concept}?`, answer: 'x', blockId: 1, blockTitle: 'Zelle', projectId: 'p', aspect: i % 3 ? 'verstehen' : 'anwenden', status: 'review', difficulty: rnd(2) ? 'leicht' : 5.3,
      fsrs: { due: '2026-12-01T00:00:00.000Z', stability: 1 + rnd(30), difficulty: 1 + rnd(9), elapsed_days: 1, scheduled_days: 3, learning_steps: 0, reps: rnd(9), lapses: rnd(3), state: 2, last_review: '2026-11-20T00:00:00.000Z' } });
    async function run(ratings, asks, state) {
      const s = phase(['A', 'B', 'C']); held.length = 0;
      for (let i = 0; i < 3; i++) {
        if (asks?.[i] & 1) s.explanation().onTermClick('Alpha');
        if (asks?.[i] & 2) s.askAgain();
        s.toAnswer();
        if (asks?.[i] & 4) s.askHint();
        await s.toFeedback();
        if (asks?.[i] & 8) s.askWhy('x');
        s.tap(ratings[i]); await settle();
        for (const h of held.splice(0)) await (rnd(2) ? h.ok({ hint: 'SPÄT', reply: 'SPÄT', explanation: 'SPÄT', ...GOOD, feedback: 'SPÄT' }) : h.fail());
        assert.doesNotMatch(s.text(), /SPÄT/);
      }
      if (s.has('Lieber überspringen')) s.tap('Lieber überspringen');
      assert.equal(s.done.length, 1);
      const updates = Object.entries(s.done[0][0]).flatMap(([concept, q]) => {
        const c = findRateTarget(state.flashcards, concept, { blockId: 1, blockTitle: 'Zelle', projectId: 'p' });
        return c ? [{ id: c.id, updates: calculateNextReview(c, q) }] : [];
      });
      const next = updates.length ? appReducer(state, { type: 'UPDATE_FLASHCARDS_BATCH', payload: updates }) : state;
      return JSON.stringify([s.done, next.flashcards, next.blocks, next.projects]);
    }
    globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now.getTime(); } };
    try {
      for (let n = 0; n < 200; n++) {
        const state = { ...initialState, activeProjectId: 'p', blocks: [{ id: 1, title: 'Zelle', status: 'in-progress' }], projects: [{ id: 'q', blocks: [] }], flashcards: ['A', 'B', 'C', 'D', 'A'].map(flash) };
        const ratings = [0, 1, 2].map(() => ['Schwer', 'Gut', 'Leicht'][rnd(3)]);
        const asks = [0, 1, 2].map(() => 1 + rnd(15));
        assert.equal(await run(ratings, asks, state), await run(ratings, null, state), `Lauf ${n}`);
        open.splice(0).forEach((v) => v.unmount());
      }
    } finally { globalThis.Date = RealDate; }
  });
});

describe('SA-08 Alle Aufrufe sind eingeordnet', () => {
  it('src/api/lumo.js und die Liste oben nennen dieselben Aufrufe', () => {
    assert.deepEqual(Object.keys(lumoApi).sort(), Object.keys(AUFRUFE).sort(),
      'Neuer Aufruf? Prüfen: Wohin geht die Antwort, wenn der Nutzer inzwischen Fach, Block oder Karte gewechselt hat? Dann oben eintragen.');
    for (const [name, { schutz }] of Object.entries(AUFRUFE)) assert.ok(['abbruch', 'fach', 'karte', 'bildschirm'].includes(schutz), name);
  });
  it('jede Aufrufstelle in src/ ist bekannt', () => {
    const found = {};
    for (const entry of readdirSync(`${root}/src`, { recursive: true })) {
      const file = String(entry).replaceAll('\\', '/');
      if (!/\.jsx?$/.test(file) || file === 'api/lumo.js') continue;
      for (const [, name] of readFileSync(`${root}/src/${file}`, 'utf8').matchAll(/lumoApi\.(\w+)/g)) {
        (found[name] ||= {})[file] = (found[name][file] || 0) + 1;
      }
    }
    assert.deepEqual(found, Object.fromEntries(Object.entries(AUFRUFE).filter(([, a]) => Object.keys(a.stellen).length).map(([name, a]) => [name, a.stellen])));
    for (const entry of readdirSync(`${root}/src`, { recursive: true })) {
      const file = String(entry).replaceAll('\\', '/');
      if (/\.jsx?$/.test(file) && !['api/lumo.js', 'utils/analysisJob.js'].includes(file)) assert.doesNotMatch(readFileSync(`${root}/src/${file}`, 'utf8'), /\.(start|ask|end)Analysis\b/, file);
    }
  });
});
