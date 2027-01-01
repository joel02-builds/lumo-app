/**
 * Analyse-Wartebildschirm: leiser Ausweg, und iOS-Hinweis mit Begründung
 *
 *   AN-01  Ausweg von Anfang an sichtbar (nicht an die Wartezeit gebunden), ruhiger Textlink
 *   AN-02  Verlassen: Reducer stellt Ziel, Datum und Sprint-Modus wieder her, legt keine Blöcke an
 *   AN-03  App: Anfrage wird beim Verlassen zuerst abgebrochen; späte Antwort ändert nichts
 *   AN-04  App → Server: Verlassen bricht den KI-Aufruf ab, der Block-Zähler bleibt bei 0
 *   AN-05  lumoApi.startAnalysis und askAnalysis reichen das Abbruch-Signal durch (kein Timeout-Text)
 *   IO-01  isIOSSafari: nur Safari auf iPhone/iPad, nicht Chrome/Firefox/Edge auf iOS
 *   IO-02  Hinweis-Text mit Begründung, nur iOS-Safari, einmal wegklickbar; seit Dez. 2026 Karte im
 *          Dashboard-Inhalt statt schwebender Leiste (kann weder Cookie-Banner noch Knöpfe verdecken)
 */
import { it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appReducer, initialState } from '../src/state/appReducer.js';
import { lumoApi } from '../src/api/lumo.js';
import { followAnalysis } from '../src/utils/analysisJob.js';
import { newAnalysisNumber } from '../src/utils/analysisMark.js';
import Anthropic from '@anthropic-ai/sdk';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const platform = await import('../src/utils/platform.js');

it('AN-01 Ausweg von Anfang an', () => {
  const s = read('src/screens/AnalyzingScreen.jsx');
  assert.match(s, /export default function AnalyzingScreen\(\{ blockCount, state = 'running', long = false, offline = false, size = 0, onLeave, leaveLabel = 'Zurück zur Übersicht' \}\)/);
  const at = s.indexOf('{onLeave && (');
  assert.ok(at > 0, 'Ausweg fehlt');
  const button = s.slice(at, s.indexOf(')}', at));
  assert.match(button, /<button type="button" className="text-link" onClick=\{onLeave\}/);
  assert.doesNotMatch(button, /slow|disabled|--red|--amber|Abbrechen/);
  assert.match(read('src/App.jsx'), /<AnalyzingScreen \{\.\.\.analysis\} onLeave=\{\(\) => handleLeaveAnalysis\(\)\} leaveLabel=\{state\.projects\.length > 0 && state\.blocks\.length > 0 \? 'Zurück zur Übersicht' : 'Zurück'\} \/>/);
});

it('AN-02 Verlassen stellt den alten Stand her, ohne Blöcke', () => {
  const blocks = [{ id: 1, title: 'alt', status: 'completed' }];
  const before = { ...initialState, blocks, goalType: 'exam', goalDate: '2027-01-10', sprintMode: false, projects: [] };
  const analyzing = appReducer(before, { type: 'START_ANALYSIS', goalType: 'understand', goalDate: null, sprintMode: true });
  assert.equal(analyzing.sprintMode, true);
  const prev = { goalType: 'exam', goalDate: '2027-01-10', sprintMode: false };
  const left = appReducer(analyzing, { type: 'ANALYSIS_CANCELLED', prev });
  assert.equal(left.sprintMode, false);
  assert.equal(left.goalType, 'exam');
  assert.equal(left.goalDate, '2027-01-10');
  assert.equal(left.blocks, blocks, 'keine neuen Blöcke');
  assert.equal(left.blocksAnalyzedTotal, before.blocksAnalyzedTotal);
  assert.equal(left.error, null);
  assert.equal(left.screen, 'onboarding');
  assert.deepEqual([left.onboardingStep, left.formFilled], [1, true], 'ins gefüllte Formular');
  const withProjects = appReducer({ ...analyzing, projects: [{ id: 'p' }] }, { type: 'ANALYSIS_CANCELLED', prev });
  assert.equal(withProjects.screen, 'projects');
  assert.equal(withProjects.formFilled, false);
  // zweimal ausgeführt: gleiches Ergebnis
  assert.deepEqual(appReducer(left, { type: 'ANALYSIS_CANCELLED', prev }), left);
});

it('AN-03 App: erst abbrechen, dann wechseln; späte Antwort ignoriert', async () => {
  const app = read('src/App.jsx');
  assert.match(app, /const \{ cancel \} = followAnalysis\(\{[\s\S]*?\}\);\n\s*analysisRef\.current = \{ jobId, cancel, prev, resumed \};/);
  assert.match(app, /const handleLeaveAnalysis = useCallback\(\(toOverview = false\) => \{\n\s*const \{ jobId, cancel, prev, resumed \} = analysisRef\.current;\n\s*cancel\(\);\n\s*forgetAnalysis\(jobId\);\n\s*const left = \{ type: 'ANALYSIS_CANCELLED', prev, toOverview \};\n[^\n]*\n\s*dispatch\(left\);/);
  assert.match(app, /dispatch\(\{ type: 'ANALYSIS_ERROR', message: err\.message \}\)/);
  // späte Antwort nach dem Verlassen: kein ANALYSIS_SUCCESS
  for (const payload of [{ topic: 'T' }, null]) { // während die Startanfrage, dann während eine Nachfrage läuft
    const events = []; const ended = []; let resolve; const late = () => new Promise((r) => { resolve = r; });
    const { cancel } = followAnalysis({
      jobId: 'n', payload, api: { startAnalysis: late, askAnalysis: late, endAnalysis: async (id) => { ended.push(id); } },
      onDone: () => events.push('done'), onError: () => events.push('error'), onGone: () => events.push('gone'), onProgress: () => events.push('progress'),
    });
    await sleep(5); cancel(); cancel();
    resolve(payload ? { state: 'accepted', long: false } : { state: 'done', data: { blocks: [{ id: 1 }] }, order: {} });
    await sleep(5);
    assert.deepEqual(events, []); assert.deepEqual(ended, ['n'], 'der Server erfährt es genau einmal');
  }
});

let server, port, db, dbDir, signals = [];
before(async () => {
  globalThis.window = new EventTarget(); globalThis.document = Object.assign(new EventTarget(), { visibilityState: 'visible' }); // analysisJob.js achtet auf „wieder wach“
  dbDir = mkdtempSync(join(tmpdir(), 'lumo-an-'));
  process.env.DB_PATH = dbDir;
  process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || 'test-key-analysis-exit';
  process.env.NODE_ENV = 'test';
  const { app, __setClientForTesting } = await import('../server/index.js');
  db = (await import('../server/db.js')).db;
  __setClientForTesting({
    messages: {
      stream(_args, options) {
        signals.push(options?.signal);
        return { finalMessage: () => new Promise((_res, reject) => {
          options.signal.addEventListener('abort', () => reject(new Anthropic.APIUserAbortError()), { once: true });
          setTimeout(() => reject(new Error('nie abgebrochen')), 3000).unref();
        }) };
      },
    },
  });
  server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  port = server.address().port;
});
after(async () => {
  delete globalThis.window; delete globalThis.document;
  server.closeAllConnections?.();
  await new Promise((r) => server.close(r));
  try { db?.close(); } catch { /* schon zu */ }
  try { rmSync(dbDir, { recursive: true, force: true }); } catch { /* Temp */ }
});

it('AN-04 App → Server: Abbruch ohne Block-Zählung', async () => {
  const first = await fetch(`http://127.0.0.1:${port}/api/state`);
  const cookie = first.headers.get('set-cookie').split(';')[0];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (path, init) => realFetch(`http://127.0.0.1:${port}${path}`, { ...init, headers: { ...init.headers, Cookie: cookie } });
  const log = console.log;
  console.log = () => {};
  try {
    const events = [];
    const { cancel } = followAnalysis({
      jobId: newAnalysisNumber(), payload: { topic: 'Test', materialText: 'Kurzer Text' }, api: lumoApi,
      onDone: () => events.push('success'), onError: (e) => events.push(e.message), onGone: () => events.push('gone'),
    });
    for (let i = 0; i < 100 && signals.length === 0; i++) await sleep(10);
    assert.equal(signals.length, 1);
    cancel();
    for (let i = 0; i < 100 && !signals[0].aborted; i++) await sleep(10);
    assert.equal(signals[0].aborted, true, 'KI-Aufruf läuft weiter');
    await sleep(50);
    assert.deepEqual(events, []);
  } finally {
    globalThis.fetch = realFetch;
    console.log = log;
  }
  const state = await (await fetch(`http://127.0.0.1:${port}/api/state`, { headers: { Cookie: cookie } })).json();
  assert.equal(state.state?.blocksAnalyzedTotal ?? 0, 0);
});

it('AN-05 startAnalysis und askAnalysis reichen das Signal durch', async () => {
  const orig = globalThis.fetch;
  globalThis.fetch = (_p, init) => new Promise((_r, reject) => init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
  try {
    for (const [name, arg] of [['startAnalysis', { topic: 'x' }], ['askAnalysis', 'n']]) {
      const ctrl = new AbortController();
      const p = lumoApi[name](arg, { signal: ctrl.signal });
      ctrl.abort();
      await assert.rejects(p, (err) => err.name === 'AbortError', name);
    }
  } finally { globalThis.fetch = orig; }
});

it('IO-01 nur iOS-Safari', () => {
  assert.ok(platform.isIOSSafari, 'isIOSSafari fehlt');
  const iphone = (extra = '') => `Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ${extra}Mobile/15E148 Safari/604.1`;
  assert.equal(platform.isIOSSafari({ userAgent: iphone('Version/17.5 ') }), true);
  for (const other of ['CriOS/126.0 ', 'FxiOS/127.0 ', 'EdgiOS/126.0 ', 'OPiOS/5.0 ', 'GSA/300.0 ']) {
    assert.equal(platform.isIOSSafari({ userAgent: iphone(other) }), false, other);
  }
  assert.equal(platform.isIOSSafari({ userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/126 Mobile Safari/537.36' }), false);
  assert.equal(platform.isIOSSafari({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.5 Safari/605.1.15', platform: 'MacIntel', maxTouchPoints: 5 }), true, 'iPad');
});

it('IO-02 Hinweis mit Begründung', () => {
  const s = read('src/components/InstallBanner.jsx');
  assert.ok(s.includes('Auf dem iPhone bleibt dein Lernstand sicherer, wenn du Lumo zum Home-Bildschirm hinzufügst.'));
  assert.match(s, /if \(isIOSSafari\(\)\) \{/);
  assert.match(s, /className="install-card"/);
  assert.match(read('src/screens/dashboard/DashboardScreen.jsx'), /<InstallBanner \/>/);
  assert.match(s, /localStorage\.setItem\(DISMISSED_KEY, '1'\)/);
  assert.doesNotMatch(s, /In 3 Sekunden/);
});
