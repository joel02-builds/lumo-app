/**
 * „Schneller anfangen“ (Dez 2026): Vom Tipp auf die Stimmung an entstehen die Karten, dazwischen liegt nur noch die Warteseite.
 *   SF-01 bis SF-08  Sitzung: genau ein Aufruf je Blockstart, was mitgeht, Verlassen, Fehler, gespeicherte Karten
 *   SF-10 bis SF-16  Warteseite: wann es von selbst weitergeht und wann nie, Atemübung, Texte
 *   SF-20 bis SF-25  Der Überblick als Einleitung über der ersten Lernkarte (nur Anzeige)
 *   SF-30 bis SF-36  die echte App im nachgestellten Browser mit echtem Server, KI nachgestellt (tests/random/)
 */
import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { createTester } from './random/run.js';
import { isCalmNotice } from '../src/utils/calmNotice.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const NAMES = ['window', 'document', 'localStorage', 'fetch'];
const real = Object.fromEntries(NAMES.map((n) => [n, Object.getOwnPropertyDescriptor(globalThis, n)]));
const set = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
const json = JSON.stringify;
const tick = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)); };
const learn = (concept, extra = {}) => ({ concept, explanation: `Erklärung ${concept}.`, question: `Was ist ${concept}?`, model_answer: `Antwort ${concept}.`, keywords: [], visual_type: 'none', ...extra });
const OVERVIEW = learn('Überblick', { explanation: 'Der **Rahmen** des Blocks.', question: 'Worum geht es in diesem Block?' });
const PAUSE = 'Lumo macht für heute Pause. Morgen geht es weiter.';

describe('Bausteine', () => {
  let vite, SessionScreen, WarmupPhase, CardLearningPhase, OverviewIntro, mount, elements, textOf;
  let calls, listeners, store; const open = [];
  before(async () => {
    vite = await createServer({
      configFile: false, root, logLevel: 'silent', appType: 'custom',
      server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] },
      resolve: { alias: [{ find: /^react$/, replacement: fileURLToPath(new URL('./helpers/hooksStateful.js', import.meta.url)) }] },
    });
    ({ mount, elements, textOf } = await vite.ssrLoadModule('/tests/helpers/hooksStateful.js'));
    const load = async (p) => (await vite.ssrLoadModule(`/src/screens/session/${p}.jsx`)).default;
    [SessionScreen, WarmupPhase, CardLearningPhase, OverviewIntro] = await Promise.all(['SessionScreen', 'WarmupPhase', 'CardLearningPhase', 'OverviewIntro'].map(load));
  });
  after(async () => { await vite.close(); for (const n of NAMES) if (real[n]) Object.defineProperty(globalThis, n, real[n]); else delete globalThis[n]; });
  beforeEach(() => {
    calls = []; listeners = []; store = new Map();
    set('window', {});
    set('document', { visibilityState: 'visible',
      addEventListener: (type, fn) => listeners.push([type, fn]), removeEventListener: (type, fn) => { listeners = listeners.filter((l) => l[0] !== type || l[1] !== fn); } });
    set('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k), key: (i) => [...store.keys()][i] ?? null, get length() { return store.size; } });
    // Jede Anfrage bleibt offen, bis der Test antwortet.
    set('fetch', (url, options) => new Promise((resolve, reject) => {
      options.signal?.addEventListener('abort', () => reject(new DOMException('abgebrochen', 'AbortError')));
      const send = (body, status = 200) => async () => { resolve(new Response(json(body), { status, headers: { 'Content-Type': 'application/json' } })); await tick(); };
      calls.push({ url: String(url), body: JSON.parse(options.body), signal: options.signal,
        ok: send({ data: { cards: [OVERVIEW, learn('A'), learn('B')] } }), fail: send({ error: 'x' }, 500), pause: send({ error: PAUSE }, 503), busy: send({ error: 'Gerade ist viel los.', retryAfter: 5 }, 429) });
    }));
  });
  afterEach(() => { open.splice(0).forEach((v) => v.unmount()); mock.timers.reset(); });
  const fire = (type) => listeners.filter((l) => l[0] === type).forEach((l) => l[1]({ type }));
  const show = (Component, props) => { const v = mount(Component, props); open.push(v); return v; };
  const button = (v, label) => elements(v.tree).find((e) => (e.type === 'button' || e.type?.name === 'Button') && textOf(e).startsWith(label));

  describe('Sitzung', () => {
    const block = { id: 1, title: 'Zelle', subject: 'Biologie', content: 'Inhalt der Zelle', difficulty: 'mittel', status: 'in-progress' };
    function session(extra = {}, props = {}) {
      const log = []; const theBlock = { ...block, ...extra };
      const view = show(SessionScreen, { block: theBlock, blocks: [theBlock], flashcards: [], goalType: 'exam', learningStyle: 'analogies', activeProjectId: 'p',
        onSaveCards: (cards) => log.push(['karten', cards]), onPause: () => log.push(['weg', calls.at(-1)?.signal.aborted]), onRecordCompletion() {}, onLeaveCards() {}, ...props });
      const child = (name) => elements(view.tree).find((e) => e.type?.name === name)?.props;
      return { view, child, log, phase: () => ['FocusRitualPhase', 'WarmupPhase', 'CardLearningPhase', 'CheckUnderstandingPhase'].find(child) };
    }
    it('SF-01 vor dem Tipp auf die Stimmung wird nichts angefragt, danach genau einmal, mit Stimmung, Ziel und Lernstil', async () => {
      for (const [mood, sent] of [['focused', 'good'], ['good', 'good'], ['stressed', 'okay'], ['tired', 'bad'], ['overwhelmed', 'bad']]) {
        calls = []; const s = session(); await tick();
        assert.equal(calls.length, 0); assert.equal(s.phase(), 'FocusRitualPhase');
        s.child('FocusRitualPhase').onMood(mood); await tick();
        assert.equal(s.phase(), 'WarmupPhase'); assert.equal(calls.length, 1); assert.match(calls[0].url, /\/api\/generate-cards$/);
        assert.deepEqual(calls[0].body, { blockTitle: 'Zelle', blockContent: 'Inhalt der Zelle', difficulty: 'mittel', goalType: 'exam', mood: sent, learningStyle: 'analogies' });
      }
    });
    it('SF-02 Doppeltipp auf die Stimmung: ein Aufruf, die erste Stimmung gilt', async () => {
      const s = session(); const { onMood } = s.child('FocusRitualPhase');
      onMood('tired'); onMood('focused'); await tick();
      assert.equal(calls.length, 1); assert.equal(calls[0].body.mood, 'bad'); assert.equal(s.child('WarmupPhase').mood, 'tired');
    });
    it('SF-03 die Karten werden sofort gesichert, der Wechsel zu den Karten löst keinen zweiten Aufruf aus', async () => {
      const s = session(); s.child('FocusRitualPhase').onMood('good');
      assert.equal(s.child('WarmupPhase').status, 'loading');
      await calls[0].ok();
      assert.equal(s.child('WarmupPhase').status, 'ready'); assert.equal(s.phase(), 'WarmupPhase', 'niemand wird weggerissen');
      assert.deepEqual(s.log.map(([what, cards]) => [what, cards.map((c) => c.concept)]), [['karten', ['Überblick', 'A', 'B']]], 'einmal, unverändert, mit Überblick');
      s.child('WarmupPhase').onStart(); await tick();
      assert.equal(s.phase(), 'CardLearningPhase'); assert.equal(s.child('CardLearningPhase').cards.length, 3); assert.equal(calls.length, 1); assert.equal(s.log.length, 1);
    });
    it('SF-04 „Zurück“ bricht erst ab und wechselt dann; eine späte Antwort speichert nichts', async () => {
      const s = session(); s.child('FocusRitualPhase').onMood('good'); await tick();
      s.child('WarmupPhase').onBack();
      assert.deepEqual(s.log, [['weg', true]], 'beim Wechsel ist schon abgebrochen');
      await calls[0].ok(); assert.equal(s.log.length, 1);
      // Jedes andere Verlassen (Schriftzug, anderes Fach) baut die Ansicht ab
      const t = session(); t.child('FocusRitualPhase').onMood('good'); await tick();
      t.view.unmount(); assert.equal(calls[1].signal.aborted, true); await calls[1].ok(); assert.deepEqual(t.log, []);
    });
    it('SF-05 gespeicherte Karten: kein Aufruf, keine Warteseite, nichts wird neu gespeichert', async () => {
      const cards = [OVERVIEW, learn('A')]; const s = session({ cards });
      s.child('FocusRitualPhase').onMood('tired'); await tick();
      assert.equal(s.phase(), 'CardLearningPhase'); assert.equal(s.child('CardLearningPhase').cards, cards); assert.equal(s.child('CardLearningPhase').mood, 'bad');
      assert.equal(calls.length, 0); assert.deepEqual(s.log, []);
    });
    it('SF-06 Wiedereinstieg nach der Pause beginnt bei der Abschlussfrage; ohne brauchbare Karten führt „Karten nochmal ansehen“ zur Stimmung', async () => {
      const s = session({ cardsDone: true, cards: [learn('A')] }); assert.equal(s.phase(), 'CheckUnderstandingPhase');
      s.child('CheckUnderstandingPhase').onReviewCards(); await tick(); assert.equal(s.phase(), 'CardLearningPhase'); assert.equal(calls.length, 0);
      const t = session({ cardsDone: true, cards: [{ concept: 'kaputt' }] });
      t.child('CheckUnderstandingPhase').onReviewCards(); await tick();
      assert.equal(t.phase(), 'FocusRitualPhase', 'kein bezahlter Aufruf ohne Tipp auf die Stimmung'); assert.equal(calls.length, 0);
      t.child('FocusRitualPhase').onMood('good'); await tick(); assert.equal(calls.length, 1);
    });
    it('SF-07 Fehler, Tagespause und 429 stehen ruhig auf der Warteseite, der Block geht nicht weiter', async () => {
      for (const [kind, text, wait] of [['fail', /./, 0], ['pause', new RegExp(PAUSE.replace('.', '\\.')), 0], ['busy', /viel los/, 5]]) {
        calls = []; const s = session(); s.child('FocusRitualPhase').onMood('good'); await tick(); await calls[0][kind]();
        const page = s.child('WarmupPhase'); assert.equal(page.status, 'error', kind); assert.match(page.error, text); assert.equal(page.retryWait, wait); assert.deepEqual(s.log, []);
      }
    });
    it('SF-08 „Nochmal versuchen“: je Fehler genau ein neuer Aufruf mit denselben Angaben, auch bei Doppeltipp', async () => {
      const s = session(); s.child('FocusRitualPhase').onMood('stressed'); await tick(); await calls[0].fail();
      const { onRetry } = s.child('WarmupPhase'); onRetry(); onRetry(); await tick();
      assert.equal(calls.length, 2); assert.deepEqual(calls[1].body, calls[0].body); assert.equal(s.child('WarmupPhase').status, 'loading');
      await calls[1].ok(); assert.equal(s.child('WarmupPhase').status, 'ready');
      s.child('WarmupPhase').onRetry(); await tick(); assert.equal(calls.length, 2, 'die Karten sind da');
    });
  });

  describe('Warteseite', () => {
    function page(props = {}) {
      mock.timers.enable({ apis: ['setTimeout'] });
      const p = { block: { id: 2, title: 'Zelle' }, allBlocks: [], mood: 'tired', status: 'loading', error: '', onRetry() {}, onStart: () => { p.started += 1; }, onBack() {}, started: 0, ...props };
      const v = show(WarmupPhase, () => p);
      const field = () => elements(v.tree).find((e) => e.type === 'textarea');
      return { v, p, field, go: () => button(v, "Los geht's →"), text: () => textOf(v.tree), to(status, more) { Object.assign(p, { status }, more); v.render(); }, wait: (ms) => mock.timers.tick(ms) };
    }
    it('SF-10 Satz zur Stimmung, freiwillige Frage, ehrlicher Wartesatz; der Hauptknopf ist erst mit den Karten aktiv', () => {
      const s = page();
      for (const t of ['Passt. Dann heute kurz und einfach.', 'Was fällt dir spontan zu „Zelle“ ein?', 'Wenn du magst', 'Deine Karten entstehen gerade.', 'Kurz durchatmen']) assert.ok(s.text().includes(t), t);
      assert.doesNotMatch(s.text(), /alles vorbereitet|Vorwissen ist aktiviert/);
      assert.equal(s.go().props.disabled, true);
      s.wait(60000); assert.match(s.text(), /Das dauert gerade etwas länger/);
      s.to('ready'); assert.match(s.text(), /Deine Karten sind da\./); assert.equal(s.go().props.disabled, false);
      s.go().props.onClick(); assert.equal(s.p.started, 1);
    });
    it('SF-11 unberührt geht es kurz nach den Karten von selbst weiter, genau einmal, nie vorher', () => {
      const s = page(); s.wait(120000); assert.equal(s.p.started, 0);
      s.to('ready'); s.wait(2400); assert.equal(s.p.started, 0); s.wait(200); assert.equal(s.p.started, 1); s.wait(60000); assert.equal(s.p.started, 1);
    });
    it('SF-12 Tippen, Fokus im Feld, ein Tipp irgendwo, Scrollen, eine Taste: nie mehr von selbst, auch lange danach nicht', () => {
      for (const act of [(s) => s.field().props.onChange({ target: { value: 'x' } }), ...['focusin', 'pointerdown', 'wheel', 'keydown', 'input'].map((type) => () => fire(type))]) {
        for (const when of ['vorher', 'nachher']) {
          const s = page(); if (when === 'vorher') act(s); s.to('ready'); s.wait(1000); if (when === 'nachher') act(s);
          s.wait(600000); assert.equal(s.p.started, 0, `${act} ${when}`); assert.equal(s.go().props.disabled, false);
          s.v.unmount(); open.length = 0; mock.timers.reset();
        }
      }
    });
    it('SF-13 App im Hintergrund: erst weiter, wenn wieder jemand hinsieht', () => {
      const s = page(); document.visibilityState = 'hidden'; s.to('ready'); s.wait(600000); assert.equal(s.p.started, 0);
      document.visibilityState = 'visible'; fire('visibilitychange'); s.wait(2000); assert.equal(s.p.started, 0); s.wait(600); assert.equal(s.p.started, 1);
    });
    it('SF-14 „Kurz durchatmen“ und zurück: Text und Frage bleiben, danach entscheidet der Mensch', () => {
      const s = page({ block: { id: 2, title: 'Ein Titel, der länger als dreißig Zeichen ist' } }); const question = /Was (fällt|glaubst)[^?]*\?/.exec(s.text())[0];
      s.field().props.onChange({ target: { value: 'Kraftwerke' } }); button(s.v, 'Kurz durchatmen').props.onClick();
      assert.equal(s.field(), undefined); s.to('ready'); s.wait(60000); assert.equal(s.p.started, 0);
      const breath = elements(s.v.tree).find((e) => e.type?.name === 'BreathPrimer'); const back = elements(s.v.tree).find((e) => e.type?.name === 'SessionBackButton');
      assert.equal(breath.props.onDone, back.props.onClick, 'von selbst oder mit einem Tipp'); breath.props.onDone();
      assert.equal(s.field().props.value, 'Kraftwerke'); assert.ok(s.text().includes(question)); s.wait(60000); assert.equal(s.p.started, 0);
    });
    it('SF-14b der Hauptknopf haftet unten, über dem Cookie-Hinweis: mit Banner und langem Titel läge er sonst außerhalb', () => {
      const s = page(); const box = elements(s.v.tree).find((e) => e.props?.style?.position === 'sticky'); assert.match(textOf(box), /Los geht's/); assert.match(box.props.style.bottom, /--cookie-banner-h/);
    });
    it('SF-15 Lücken vom letzten Mal: eine Zeile, der jetzige Block zuerst; ohne Lücken nichts', () => {
      const allBlocks = [{ id: 1, title: 'Membran', confidence: 'unsicher' }, { id: 2, title: 'Zelle', confidence: 'grosse_luecken' }, { id: 3, title: 'Kern', confidence: 'sicher' }];
      assert.match(page({ allBlocks }).text(), /Letztes Mal noch offen:Zelle\+ 1/); mock.timers.reset();
      assert.doesNotMatch(page({ allBlocks: [allBlocks[2], null] }).text(), /Letztes Mal/);
    });
    it('SF-16 Fehler: Meldung mit neuem Versuch, der getippte Text bleibt; bei kurzer Wartezeit erst danach', () => {
      let again = 0; const s = page({ onRetry: () => { again += 1; } }); s.field().props.onChange({ target: { value: 'Kraftwerke' } });
      const banner = () => elements(s.v.tree).find((e) => e.type?.name === 'ErrorBanner')?.props;
      s.to('error', { error: PAUSE }); assert.equal(banner().message, PAUSE); banner().onRetry(); assert.equal(again, 1); assert.equal(s.go(), undefined);
      s.to('error', { error: 'Viel los.', retryWait: 4 }); assert.equal(banner().onRetry, undefined); assert.match(banner().message, /noch 4 s/);
      assert.equal(isCalmNotice('Gerade lernen viele gleichzeitig. Warte ein paar Sekunden, dann geht es weiter. (noch 4 s)'), true, 'auch mit Zähler im ruhigen Ton');
      s.to('loading', { retryWait: 0 }); assert.equal(banner(), undefined); assert.equal(s.field().props.value, 'Kraftwerke');
    });
  });

  describe('Überblick als Einleitung', () => {
    function cards(list, props = {}) {
      const progress = []; const done = []; const block = { id: 1, title: 'Zelle', content: 'Inhalt', subject: 'bio', cards: list };
      const view = show(CardLearningPhase, { block, projectId: 'p', onDone: (a) => done.push(a), onExit() {}, onCardProgress: (...a) => progress.push(a), ...props });
      return { view, progress, done, block, intro: () => elements(view.tree).find((e) => e.type?.name === 'OverviewIntro')?.props, text: () => textOf(view.tree),
        explanation: () => elements(view.tree).find((e) => e.type?.name === 'HighlightedText')?.props.text, tap: (label) => { const b = button(view, label); assert.ok(b, `${label}: ${textOf(view.tree)}`); b.props.onClick(); } };
    }
    it('SF-20 steht über der ersten Lernkarte, zählt nicht mit, und die gespeicherte Liste bleibt byte-gleich', async () => {
      const list = [OVERVIEW, learn('A'), learn('B')]; const before_ = json(list); const s = cards(list);
      assert.equal(s.intro().text, OVERVIEW.explanation); assert.equal(s.explanation(), 'Erklärung A.'); assert.deepEqual(s.progress.at(-1), [1, 2]);
      assert.doesNotMatch(s.text(), /Verstanden, weiter/); assert.equal(json(s.block.cards), before_);
    });
    it('SF-21 die Vermutungsfrage kommt auch bei der ersten Lernkarte, die Einleitung steht darüber und danach nicht mehr', () => {
      const s = cards([OVERVIEW, learn('A', { pretest_question: 'Was vermutest du?' }), learn('B')]);
      assert.match(s.text(), /Was vermutest du\?/); assert.equal(s.intro().text, OVERVIEW.explanation);
      const field = elements(s.view.tree).find((e) => e.type === 'textarea' || e.type === 'input'); assert.equal(field.props.autoFocus, false, 'die Tastatur schöbe die Einleitung weg');
      s.tap('Ich habe keine Ahnung'); assert.equal(s.explanation(), 'Erklärung A.'); assert.equal(s.intro().text, '');
    });
    it('SF-21b der Hauptknopf haftet unten, solange die Einleitung da ist, sonst nicht (längster gemessener Überblick: Knopf lag bei 667 px Höhe außerhalb)', () => {
      const sticky = (s, label) => button(s.view, label).props.style.position;
      const s = cards([OVERVIEW, learn('A', { pretest_question: 'Was vermutest du?' }), learn('B')]); assert.equal(sticky(s, 'Ich habe keine Ahnung'), 'sticky');
      s.tap('Ich habe keine Ahnung'); assert.equal(sticky(s, 'Hat es klick'), undefined);
      const t = cards([OVERVIEW, learn('A'), learn('B')]); assert.equal(sticky(t, 'Hat es klick'), 'sticky'); t.tap('Hat es klick');
      assert.ok(elements(t.view.tree).some((e) => e.props?.style?.position === 'sticky' && /Ja, verstanden/.test(textOf(e))), 'auch die nächste Frage bleibt im Bild');
      assert.equal(sticky(cards([learn('A'), learn('B')]), 'Hat es klick'), undefined);
    });
    it('SF-22 Bewertungen: der Überblick bekommt nie eine, die anderen genau ihre', async () => {
      set('fetch', async () => new Response(json({ data: { isGood: true, verdict: 'stimmt', feedback: 'Kern.', misconception: '', unknownTerms: [] } }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
      const rated = []; const s = cards([OVERVIEW, learn('A'), learn('B')], { onRate: (...a) => rated.push(a) });
      for (const label of ['Gut', 'Leicht']) {
        s.tap('Hat es klick'); s.tap('Ja, verstanden'); elements(s.view.tree).filter((e) => e.type === 'textarea').at(-1).props.onChange({ target: { value: 'Antwort' } });
        s.tap('Abschicken'); await tick(); s.tap(label); await new Promise((r) => setTimeout(r, 700));
      }
      assert.deepEqual(s.done, [{ A: 2, B: 3 }]); assert.doesNotMatch(json(rated), /Überblick/); assert.deepEqual(s.progress.filter(([n]) => n).at(-1), [2, 2]);
      assert.equal(s.intro(), undefined);
    });
    it('SF-23 ohne Überblick vorn oder mit dem Überblick allein bleibt alles wie bisher', () => {
      const plain = cards([learn('A'), OVERVIEW, learn('B')]); assert.equal(plain.intro(), undefined); assert.deepEqual(plain.progress.at(-1), [1, 3]);
      const alone = cards([OVERVIEW]); assert.equal(alone.intro(), undefined); assert.equal(alone.explanation(), OVERVIEW.explanation); assert.match(alone.text(), /Verstanden, weiter/);
    });
    it('SF-24 eine Notiz zum Überblick bleibt erreichbar und änderbar, unter ihrem eigenen Schlüssel', () => {
      const KEY = 'lumo_note_fach_p_1_Überblick'; store.set(KEY, 'Meine alte Notiz'); store.set('lumo_note_fach_p_1_A', 'Notiz zu A');
      const v = show(OverviewIntro, { card: OVERVIEW, text: '', projectId: 'p', blockId: 1 }); // auch nach der Vermutungsfrage, wenn der Text weg ist
      button(v, 'Deine Notiz zum Überblick').props.onClick();
      const field = () => elements(v.tree).find((e) => e.type === 'textarea'); assert.equal(field().props.value, 'Meine alte Notiz');
      field().props.onChange({ target: { value: 'Neu' } }); assert.equal(store.get(KEY), 'Neu'); assert.equal(store.get('lumo_note_fach_p_1_A'), 'Notiz zu A');
      field().props.onChange({ target: { value: '' } }); assert.ok(field(), 'das Feld verschwindet nicht beim Leeren');
    });
    it('SF-25 ohne Notiz kein Notizfeld, ohne Text und Notiz gar nichts', () => {
      const v = show(OverviewIntro, { card: OVERVIEW, text: 'Text', projectId: 'p', blockId: 1 }); assert.equal(button(v, 'Deine Notiz'), undefined);
      assert.equal(show(OverviewIntro, { card: OVERVIEW, text: '', projectId: 'p', blockId: 1 }).tree, null);
    });
  });
});

describe('Echte App', { concurrency: false }, () => {
  const SKIP = 'Überspringen – einfach starten', GO = "Los geht's →", BACK = 'Zurück zur Übersicht';
  let tester, world, u, asked, seed = 0, realRequest;
  before(async () => {
    tester = await createTester(); realRequest = tester.server.request;
    tester.server.request = (path, options) => { if (path === '/api/generate-cards') asked.push(JSON.parse(options.body)); return realRequest(path, options); };
  });
  after(() => tester.stop());
  beforeEach(async () => { asked = []; ({ world, u } = await tester.open()); });
  afterEach(() => { const strays = world.problems.splice(0); world.destroy(); assert.deepEqual(strays, []); });
  const run = (op, params = {}) => u.run({ op, seed: ++seed, ...params });
  const project = () => JSON.parse(world.store.get('lumo_project'));
  const text = () => u.front.screen.text();
  const tap = async (label, ms = 400) => { const b = u.front.screen.find(label).at(-1); assert.ok(b, `„${label}“ fehlt: ${text()}`); u.front.screen.press(b); await world.advance(ms); };
  /** Aus der Übersicht bis zur Stimmungsfrage. */
  const toMood = async (n = 1) => { if (u.front.screen.has('Alle Blöcke')) await tap('Alle Blöcke'); await tap(new RegExp(`^M\\d+ Block ${n}`)); await tap(/^(Jetzt starten →|Nochmal lernen|Block starten)$/); assert.match(text(), /Wie startest du gerade\?/); };
  const cardsIn = () => { const p = project(); return [p, ...(p.projects ?? [])].flatMap((x) => (x.blocks ?? []).flatMap((b) => (b.cards ?? []).map((c) => c.concept))); };

  it('SF-30 zwei Bildschirme bis zur ersten Lernkarte: Stimmung, Warteseite; unberührt reicht ein Tipp', async () => {
    await run('fach', { m: 1, n: 1, then: 'ansehen' }); await world.advance(10000); assert.equal(asked.length, 0, 'nichts von der Übersicht aus');
    await toMood(); await world.advance(20000); assert.equal(asked.length, 0, 'nichts vor dem Tipp auf die Stimmung');
    await tap(SKIP, 50); assert.match(text(), /Deine Karten entstehen gerade/);
    await world.advance(20000);
    assert.equal(asked.length, 1); assert.match(text(), /Überblick: Darum geht es in diesem Block\..*Erklärung zu M1\.1a/); assert.match(text(), /Karte 1 von 2/);
    assert.deepEqual(project().blocks[0].cards.map((c) => c.concept), ['Überblick', 'M1.1a', 'M1.1b'], 'gespeichert bleibt die ganze Liste');
  });
  it('SF-31 wer tippt, bleibt auf der Seite, bis er selbst weitergeht', async () => {
    await run('fach', { m: 1, n: 1, then: 'ansehen' }); await toMood(); await tap(/Müde/, 100);
    const field = u.front.screen.fields().find((f) => f.localName === 'textarea'); u.front.screen.type(field, 'Das fällt mir ein');
    await world.advance(60000); assert.match(text(), /Deine Karten sind da/); assert.equal(u.front.screen.fields().find((f) => f.localName === 'textarea').value, 'Das fällt mir ein');
    await tap(GO); assert.match(text(), /Erklärung zu M1\.1a/); assert.equal(asked.length, 1); assert.equal(asked[0].mood, 'bad');
    assert.doesNotMatch([...world.store.values()].join(' '), /Das fällt mir ein/, 'wie zugesagt nicht gespeichert');
  });
  it('SF-32 Fach A, Block 1 verlassen und Fach B, Block 1 öffnen: Die Antwort für A landet nirgends', async () => {
    await run('fach', { m: 1, n: 1, then: 'ansehen' }); await run('fach', { m: 2, n: 1, then: 'ansehen' });
    for (const wait of [60, 300, 550]) { // früher als jede Antwort (browser.js: mindestens 600 ms)
      await toMood(); await tap(SKIP, wait); await tap(BACK, 100); assert.match(text(), /M2 Block 1/);
      await run('wechseln', { i: 0 }); await world.advance(30000); assert.deepEqual(cardsIn(), []);
      const other = numberOfOpen(); await toMood(); await tap(SKIP, 100); await world.advance(30000);
      const own = cardsIn(); assert.ok(own.length === 3 && own.slice(1).every((c) => c.startsWith(`M${other}.`)), String(own));
      await tap(/^Pause/); // aufräumen für die nächste Runde: Karten wieder vergessen
      await reset();
    }
  });
  const numberOfOpen = () => Number(/M(\d)/.exec(project().projectName)[1]);
  const reset = async () => { world.destroy(); ({ world, u } = await tester.open()); await run('fach', { m: 1, n: 1, then: 'ansehen' }); await run('fach', { m: 2, n: 1, then: 'ansehen' }); };
  it('SF-33 Neuladen auf der Warteseite: vor der Antwort beginnt der Block neu, danach sind die Karten schon da', async () => {
    await run('fach', { m: 1, n: 1, then: 'ansehen' }); await toMood(); await tap(SKIP, 50);
    await run('neuladen'); await world.advance(3000); assert.deepEqual(cardsIn(), []); await run('lernen', { b: 0 });
    assert.match(text(), /Erklärung zu M1\.1a/); assert.ok(asked.length <= 2, 'höchstens die abgebrochene Anfrage und eine neue');
    await run('fach', { m: 2, n: 1, then: 'ansehen' }); await toMood(); await tap(SKIP, 50);
    u.front.screen.type(u.front.screen.fields().find((f) => f.localName === 'textarea'), 'x'); await world.advance(20000); assert.match(text(), /Deine Karten sind da/);
    const n = asked.length; await run('neuladen'); await world.advance(3000); await run('lernen', { b: 0 });
    assert.match(text(), /Erklärung zu M2\.1a/); assert.equal(asked.length, n, 'kein zweiter bezahlter Aufruf');
  });
  // Bei der Tagespause steht wie bisher kein „Nochmal versuchen“ da: Vor morgen bringt es nichts (calmNotice.js, offersRetry).
  it('SF-34 Fehler, danach „Nochmal versuchen“; Tagespause mit ruhigem Satz und Ausweg', async () => {
    await run('fach', { m: 1, n: 1, then: 'ansehen' });
    for (const mode of ['pause', 'fehler']) {
      asked = []; await run('ki', { mode }); await toMood(); await tap(SKIP, 20000);
      if (mode === 'pause') assert.match(text(), /Lumo macht für heute Pause\. Morgen geht es weiter\./);
      assert.equal(asked.length, 1); assert.deepEqual(cardsIn(), []); assert.match(text(), /zum Warmwerden/);
      if (mode === 'pause') { assert.ok(!u.front.screen.has(/^Nochmal versuchen/)); await tap('Zur Übersicht'); continue; }
      await run('ki', { mode: 'ok' }); await tap(/^Nochmal versuchen/, 20000); assert.equal(asked.length, 2); assert.deepEqual(asked[1], asked[0]); assert.match(text(), /Deine Karten sind da|Erklärung zu M1\.1a/);
    }
  });
  it('SF-35 Pause in den Karten, danach: Stimmung, dann gleich die erste Karte, ohne Aufruf', async () => {
    await run('fach', { m: 1, n: 1, then: 'ansehen' }); await run('karte', { b: 0, q: 2 }); await run('pause'); const n = asked.length;
    await toMood(); await tap(SKIP, 50); assert.match(text(), /Überblick: Darum.*Erklärung zu M1\.1a/); await world.advance(20000); assert.equal(asked.length, n);
  });
  it('SF-36 Fortschritt in Worten: genau die Hälfte heißt „die Hälfte“, erst darüber „über die Hälfte“', async () => {
    await run('fach', { m: 1, n: 2, then: 'ansehen' }); await run('pruefen', { b: 0, qs: [2, 2] }); await world.advance(20000);
    await run('neuladen'); await world.advance(3000); await tap('Alle Blöcke'); assert.match(text(), /1 von 2 – die Hälfte geschafft\./);
    world.destroy(); ({ world, u } = await tester.open());
    await run('fach', { m: 1, n: 3, then: 'ansehen' }); await run('pruefen', { b: 0, qs: [2, 2] }); await run('neuladen'); await run('pruefen', { b: 1, qs: [2, 2] }); await world.advance(20000);
    await run('neuladen'); await world.advance(3000); await tap('Alle Blöcke'); assert.match(text(), /2 von 3 – über die Hälfte geschafft\./);
  });
});
