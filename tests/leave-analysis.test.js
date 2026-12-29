/**
 * Material eines Fachs darf nie in ein anderes geraten (Dez 2026). Echte App.jsx, echter Reducer; geprüft wird,
 * was wirklich an /api/analyze ginge (fetch nachgestellt; das Ergebnis holt die App mit /api/analysis/status ab).
 *   LA-01  „Jetzt starten“ lässt die Datei im Arbeitsspeicher; „+ Neues Fach“ schickt sie trotzdem nicht mit
 *   LA-02  „Neu analysieren“ schickt das Material des aktuellen Fachs noch einmal
 *   LA-03  Schriftzug während der Analyse: Vorher lief sie weiter, und die späte Antwort legte die Blöcke unter
 *          das inzwischen geöffnete Fach. „Neu analysieren“ schickte dann das fremde PDF mit.
 */
import { it, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const NAMES = ['window', 'document', 'navigator', 'localStorage', 'fetch', 'setTimeout'];
const saved = {};
let vite, App, mount, elements, view, calls, store;
const tick = () => new Promise((r) => setTimeout(r, 5));
const set = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });

before(async () => {
  for (const n of NAMES) saved[n] = Object.getOwnPropertyDescriptor(globalThis, n);
  const target = { addEventListener() {}, removeEventListener() {} };
  set('window', { ...target, innerHeight: 800, matchMedia: () => ({ matches: false, ...target }), location: { reload() {} } });
  set('document', { ...target, visibilityState: 'visible', documentElement: { style: { setProperty() {} }, setAttribute() {}, removeAttribute() {} } });
  set('navigator', { onLine: true, userAgent: 'test' });
  set('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k), key: (i) => [...store.keys()][i] ?? null, get length() { return store.size; } });
  const real = globalThis.setTimeout; set('setTimeout', (fn, ms, ...a) => real(fn, ms === 3000 ? 0 : ms, ...a)); // ohne die Pause zwischen zwei Nachfragen (ASK_EVERY_MS)
  const reply = (data, status = 200) => new Response(JSON.stringify({ data }), { status, headers: { 'Content-Type': 'application/json' } });
  set('fetch', async (url, options) => {
    const path = String(url); if (!path.startsWith('/api/analy')) return new Response('{}', { status: 200 });
    const body = JSON.parse(options.body); const call = calls.find((c) => c.body.jobId === body.jobId);
    if (path === '/api/analyze') {
      const made = { body, ended: false }; made.done = new Promise((resolve) => { made.answer = resolve; }); calls.push(made);
      return reply({ jobId: body.jobId, state: 'accepted', long: false }, 202);
    }
    if (path === '/api/analysis/end') { call.ended = true; return reply({ ok: true }); }
    await Promise.race([call.done, new Promise((_, reject) => options.signal.addEventListener('abort', () => reject(new DOMException('abgebrochen', 'AbortError'))))]);
    const { topic, goalType, goalDate, sprintMode, learningStyle, subject = '' } = call.body;
    return reply({ state: 'done', long: false, order: { subject, topic, goalType, goalDate, sprintMode: Boolean(sprintMode), learningStyle: learningStyle ?? '' }, result: { status: 200, body: { data: {
      blocks: [{ id: 1, title: `Block ${topic}`, content: 'Inhalt', difficulty: 'leicht', estimatedMinutes: 8, subtopics: [] }], totalBlocks: 1, recommendedOrder: [1], subject: topic,
    } } } });
  });
  const hooks = fileURLToPath(new URL('./helpers/hooksApp.js', import.meta.url));
  vite = await createServer({
    configFile: false, root, logLevel: 'silent', appType: 'custom',
    server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] },
    resolve: { alias: [{ find: /^react$/, replacement: hooks }, { find: 'virtual:pwa-register/react', replacement: hooks }] },
  });
  store = new Map();
  ({ mount, elements } = await vite.ssrLoadModule('/tests/helpers/hooksStateful.js'));
  ({ default: App } = await vite.ssrLoadModule('/src/App.jsx'));
});
after(async () => {
  await vite.close();
  for (const n of NAMES) { if (saved[n]) Object.defineProperty(globalThis, n, saved[n]); else delete globalThis[n]; }
});
beforeEach(() => { store = new Map([['lumo_cookie_consent', 'declined']]); calls = []; view = mount(App, {}); });
// Offene Anfragen beantworten: Sonst wartet der Testlauf am Ende auf ihre Zeitgrenze
afterEach(async () => { for (const call of calls) call.answer(); await tick(); view.unmount(); });

/** Props einer Ansicht, wie App.jsx sie gerade zeichnet; undefined, wenn sie nicht zu sehen ist. */
const screen = (name) => elements(view.tree).find((e) => typeof e.type === 'function' && (e.type.name === name || e.type.path?.endsWith(`/${name}.jsx`)))?.props;
const pdf = (name) => ({ name, base64: `inhalt-${name}`, mediaType: 'application/pdf', text: '' });
async function analyze(topic, material) {
  screen('OnboardingScreen1').onNext({ topic, materialText: '', files: [], ...material });
  screen('OnboardingScreen3').onConfirm({ goalType: 'understand', goalDate: '' });
  await tick();
}
async function chemistry() { // Fach 1 mit PDF, dann „Jetzt starten“ und zurück zur Übersicht
  await analyze('Chemie', { files: [pdf('chemie.pdf')] });
  calls[0].answer(); await tick();
  screen('MaterialConfirmationScreen').onStartBlock(1);
  screen('SessionScreen').onPause();
}
const newSubject = () => { screen('DashboardScreen').onViewProjects(); screen('ProjectsScreen').onNew(); };

it('LA-01 „Jetzt starten“ mit PDF, dann „+ Neues Fach“ nur mit Text: Die alte Datei geht nicht mit', async () => {
  await chemistry();
  assert.doesNotMatch(JSON.stringify([...store]), /inhalt-chemie/, 'Dateiinhalt wird nie gespeichert');
  newSubject();
  await analyze('', { materialText: 'Text über Zellen' });
  assert.equal(calls.length, 2);
  assert.doesNotMatch(JSON.stringify(calls[1].body), /chemie/i);
  assert.equal(calls[1].body.materialText, 'Text über Zellen');
});

it('LA-02 „Neu analysieren“ schickt das Material des aktuellen Fachs noch einmal', async () => {
  await chemistry(); newSubject();
  await analyze('Physik', { files: [pdf('physik.pdf')] });
  calls[1].answer(); await tick();
  screen('MaterialConfirmationScreen').onReanalyze(); await tick();
  assert.deepEqual(calls[2].body.files, calls[1].body.files);
  calls[2].answer(); await tick();
  assert.equal(screen('MaterialConfirmationScreen').blocks[0].title, 'Block Physik');
});

it('LA-03 Schriftzug während der Analyse bricht sie ab; das geöffnete Fach behält seine Blöcke', async () => {
  await chemistry(); newSubject();
  await analyze('Physik', { files: [pdf('physik.pdf')] });
  screen('LumoWordmark').onClick();
  await tick(); assert.equal(calls[1].ended, true, 'der KI-Aufruf läuft weiter');
  const projects = screen('ProjectsScreen');
  assert.ok(projects, 'wie der sichtbare Ausweg: zurück zu den Fächern');
  projects.onLoad(projects.projects[0].id);
  calls[1].answer(); await tick();
  assert.equal(screen('MaterialConfirmationScreen'), undefined, 'die späte Antwort öffnet nichts');
  assert.deepEqual(screen('WelcomeBackScreen').blocks.map((b) => b.title), ['Block Chemie']);
});

it('LA-03b ohne gespeichertes Fach führt der Schriftzug zurück ins gefüllte Formular, das Material bleibt', async () => {
  await analyze('Physik', { files: [pdf('physik.pdf')] });
  screen('LumoWordmark').onClick();
  await tick(); assert.equal(calls[0].ended, true);
  const { topic, materialText, files } = screen('OnboardingScreen1').initial;
  await analyze(topic, { materialText, files });
  assert.notEqual(calls[1].body.jobId, calls[0].body.jobId, 'ein neuer Tipp ist ein neuer Auftrag');
  assert.deepEqual({ ...calls[1].body, jobId: 0 }, { ...calls[0].body, jobId: 0 });
});

it('LA-03c sonst führt der Schriftzug wie bisher zur Übersicht', async () => {
  await chemistry();
  screen('DashboardScreen').onSettings();
  screen('LumoWordmark').onClick();
  assert.ok(screen('DashboardScreen'));
});
