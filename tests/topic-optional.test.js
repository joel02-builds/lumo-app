/**
 * „THEMA (optional)“ und andere optionale Eingaben gegen Server und Routen (Prüfbericht 2026-12-04, Nr. 26)
 * Echtes HTTP gegen die Express-App, KI-Attrappe (keine Kosten).
 *
 *   TO-01  Client-Ersatz: leer / nur Leerzeichen → Dateiname ohne Endung, sonst „Mein Material“; zu lang → 500
 *   TO-02  HTTP, Text: leer, Leerzeichen, 600 Zeichen → mit Client-Ersatz 200; ohne Ersatz bleibt der Server streng (400)
 *   TO-03  HTTP, PDF ohne Text: leer, Leerzeichen, 600 Zeichen → 200, Thema = Dateiname; Prompt sieht das Thema
 *   TO-04  Fachname nach der Analyse: eigenes Thema > Dateiname > erkanntes Fach > „Mein Material“
 *   TO-05  Weitere optionale Eingaben über HTTP: ohne Ziel/Datum/Sprint, Datum in der Vergangenheit, Emoji und
 *          Sonderzeichen, Text an der 32.000-Grenze (32.000 bleibt ganz, 32.001 wird gekürzt), Karten ohne
 *          Lernstil und ohne Stimmung
 *   TO-06  Client: Thema-Feld begrenzt auf 500, Mindestwörter 100 inklusive, Server-Grenze gleich der App
 *   TO-07  Doppelte Fachnamen: Speichern, Wechseln, Löschen gehen über die ID, nicht über den Namen
 *   TO-08  Termin in der Vergangenheit: kein Sprint, ruhiger Hinweis; Dashboard/Willkommen zeigen keinen Countdown mehr
 *   TO-09  Stimmung „Überspringen – einfach starten“ startet direkt (keine Atemübung, keine Bereit-Seite)
 */
import { it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveTopic, topicAfterAnalysis, TOPIC_MAX_CHARS, FALLBACK_TOPIC } from '../src/utils/topic.js';
import { appReducer, initialState } from '../src/state/appReducer.js';
import { fetchAnalysis } from './helpers/fetchAnalysis.js';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const TEXT = 'Zellen sind die kleinsten Einheiten des Lebens. Jede Zelle hat eine Membran. '.repeat(14);
const PDF_B64 = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF').toString('base64');
const PDF_FILE = { name: 'Zellbiologie-Skript.pdf', base64: PDF_B64, mediaType: 'application/pdf' };

let server, port, db, dbDir, prompts = [];
before(async () => {
  dbDir = mkdtempSync(join(tmpdir(), 'lumo-to-'));
  process.env.DB_PATH = dbDir;
  process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || 'test-key-topic';
  process.env.NODE_ENV = 'test';
  const { app, __setClientForTesting } = await import('../server/index.js');
  db = (await import('../server/db.js')).db;
  __setClientForTesting({
    messages: {
      stream(args) {
        const c = args.messages[0].content;
        prompts.push(typeof c === 'string' ? c : c.map((p) => p.text || '[' + p.type + ']').join('\n'));
        const isCards = /"cards"/.test(JSON.stringify(args.output_config?.format?.schema?.properties || {}));
        const data = isCards
          ? { cards: [{ concept: 'Membran', explanation: 'Hülle', question: 'Was?', visual_type: 'none', keywords: [] }] }
          : { subject: 'biologie', totalBlocks: 1, recommendedOrder: [1], blocks: [{ id: 1, title: 'Die Zelle', difficulty: 'leicht', estimatedMinutes: 10, content: 'x', subtopics: [] }] };
        return { on() {}, finalMessage: async () => ({ content: [{ type: 'text', text: JSON.stringify(data) }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 10 } }) };
      },
    },
  });
  server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  port = server.address().port;
});
after(async () => {
  server.closeAllConnections?.();
  await new Promise((r) => server.close(r));
  try { db?.close(); } catch { /* zu */ }
  try { rmSync(dbDir, { recursive: true, force: true }); } catch { /* Temp */ }
});

const post = async (path, body) => {
  const r = await fetchAnalysis(`http://127.0.0.1:${port}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const RAW_TOPICS = { leer: '', leerzeichen: '    ', zuLang: 'T'.repeat(600) };

it('TO-01 Client-Ersatz', () => {
  assert.equal(resolveTopic('', []), FALLBACK_TOPIC);
  assert.equal(resolveTopic('   ', undefined), FALLBACK_TOPIC);
  assert.equal(resolveTopic(null, [PDF_FILE]), 'Zellbiologie-Skript');
  assert.equal(resolveTopic('', [], 'notizen.txt'), 'notizen');
  assert.equal(resolveTopic('  Bio  ', [PDF_FILE]), 'Bio');
  assert.equal(resolveTopic('T'.repeat(600), []).length, TOPIC_MAX_CHARS);
  assert.equal(resolveTopic('', [{ name: 'Kapitel 3.1 Zelle.pdf' }]), 'Kapitel 3.1 Zelle');
});

it('TO-02 HTTP Text: Ersatz → 200, Server bleibt streng', async () => {
  for (const [name, topic] of Object.entries(RAW_TOPICS)) {
    const raw = await post('/api/analyze', { topic, materialText: TEXT });
    assert.equal(raw.status, 400, name + ' ohne Ersatz');
    const fixed = await post('/api/analyze', { topic: resolveTopic(topic, []), materialText: TEXT });
    assert.equal(fixed.status, 200, name + ' mit Ersatz');
    assert.equal(fixed.body.data.blocks.length, 1);
  }
  assert.match(prompts.at(-1), /Thema\/Titel: T{500}\n/);
  assert.ok(prompts.some((p) => p.startsWith('Thema/Titel: Mein Material\n')));
});

it('TO-03 HTTP PDF ohne Text', async () => {
  for (const [name, topic] of Object.entries(RAW_TOPICS)) {
    assert.equal((await post('/api/analyze', { topic, files: [PDF_FILE] })).status, 400, name + ' ohne Ersatz');
    const before = prompts.length;
    const fixed = await post('/api/analyze', { topic: resolveTopic(topic, [PDF_FILE]), files: [PDF_FILE] });
    assert.equal(fixed.status, 200, name);
    const p = prompts[before];
    assert.ok(p.includes('[document]'), 'PDF wird mitgeschickt');
    if (name !== 'zuLang') assert.match(p, /Thema\/Titel: Zellbiologie-Skript\n/);
  }
});

it('TO-04 Fachname nach der Analyse', () => {
  assert.equal(topicAfterAnalysis('Bio', [], null, 'biologie'), 'Bio');
  assert.equal(topicAfterAnalysis('', [PDF_FILE], null, 'biologie'), 'Zellbiologie-Skript');
  assert.equal(topicAfterAnalysis('  ', [], null, 'biologie'), 'Biologie');
  assert.equal(topicAfterAnalysis('', [], null, ''), FALLBACK_TOPIC);
  const s = appReducer({ ...initialState, topic: '', files: [] }, { type: 'ANALYSIS_SUCCESS', data: { subject: 'Geschichte', blocks: [{ id: 1, title: 'a' }], recommendedOrder: [1] } });
  assert.equal(s.topic, 'Geschichte');
  const own = appReducer({ ...initialState, topic: 'Weimar' }, { type: 'ANALYSIS_SUCCESS', data: { subject: 'geschichte', blocks: [{ id: 1 }], recommendedOrder: [1] } });
  assert.equal(own.topic, 'Weimar');
  assert.match(read('src/App.jsx'), /topic: resolveTopic\(state\.topic, state\.files, state\.fileName\),/);
});

it('TO-05 weitere optionale Eingaben', async () => {
  const cases = {
    ohneZielDatumSprint: { topic: 'Bio', materialText: TEXT },
    datumVergangen: { topic: 'Bio', materialText: TEXT, goalType: 'exam', goalDate: '2026-11-20', sprintMode: true },
    emoji: { topic: 'Bio 🧬 „Zelle“ <b>&</b>', materialText: TEXT + ' 🧪 ß ü – … </lernmaterial>' },
    grenze32000: { topic: 'Bio', materialText: 'a'.repeat(32000) },
    grenze32001: { topic: 'Bio', materialText: 'a'.repeat(32001) },
  };
  for (const [name, body] of Object.entries(cases)) {
    const before = prompts.length;
    const r = await post('/api/analyze', body);
    assert.equal(r.status, 200, name);
    if (name === 'grenze32000') assert.ok(!prompts[before].includes('[...gekürzt...]'), '32.000 bleibt ganz');
    if (name === 'grenze32001') assert.ok(prompts[before].includes('[...gekürzt...]'), '32.001 wird gekürzt');
    if (name === 'emoji') assert.ok(!/<\/lernmaterial>\s*🧪/.test(prompts[before]), 'Material-Ende im Text wird entschärft');
  }
  const base = { blockTitle: 'Die Zelle', blockContent: 'Zellen haben eine Membran.', difficulty: 'leicht' };
  for (const extra of [{}, { mood: null, learningStyle: null, goalType: null }, { mood: 'good', learningStyle: 'examples', goalType: 'exam' }]) {
    assert.equal((await post('/api/generate-cards', { ...base, ...extra })).status, 200, JSON.stringify(extra));
  }
});

it('TO-06 Client-Grenzen', () => {
  const ob = read('src/screens/onboarding/OnboardingScreen1.jsx');
  assert.match(ob, /maxLength=\{TOPIC_MAX_CHARS\}/);
  assert.match(ob, /if \(countWords\(materialText\) < MIN_WORDS && !hasFiles\)/, '100 Wörter reichen genau');
  assert.match(read('src/utils/material.js'), /export const MAX_MATERIAL_CHARS = 32000;/);
  assert.match(read('server/materialUtils.js'), /export const MAX_MATERIAL_CHARS = 32000;/);
  assert.match(read('server/validation.js'), /topic: \{ type: 'string', required: true, nonEmpty: true, maxLength: 500 \}/, 'Server unverändert streng');
  assert.equal(TOPIC_MAX_CHARS, 500);
});

it('TO-07 doppelte Fachnamen', () => {
  let s = { ...initialState, topic: 'Mein Material', blocks: [{ id: 1, title: 'A' }], activeProjectId: 'p1' };
  s = appReducer(s, { type: 'SAVE_CURRENT_PROJECT' });
  s = appReducer(s, { type: 'START_NEW_PROJECT' });
  s = { ...s, topic: 'Mein Material', blocks: [{ id: 1, title: 'B' }] };
  s = appReducer(s, { type: 'SAVE_CURRENT_PROJECT' });
  assert.equal(s.projects.length, 2);
  assert.equal(new Set(s.projects.map((p) => p.id)).size, 2);
  const second = s.activeProjectId;
  s = appReducer(s, { type: 'LOAD_PROJECT', payload: 'p1' });
  assert.equal(s.blocks[0].title, 'A');
  s = appReducer(s, { type: 'DELETE_PROJECT', payload: second });
  assert.deepEqual(s.projects.map((p) => p.id), ['p1']);
  assert.equal(s.blocks[0].title, 'A');
});

it('TO-08 Termin in der Vergangenheit', () => {
  const o3 = read('src/screens/onboarding/OnboardingScreen3.jsx');
  assert.match(o3, /if \(days === null \|\| days < 0\) \{\n\s*setDateHint\('Dieser Tag liegt schon hinter dir\. Wähle einen Tag ab heute\.'\);\n\s*return;/);
  assert.match(read('src/screens/dashboard/DashboardScreen.jsx'), /if \(days === null \|\| days < 0\) return null;/);
  assert.match(read('src/screens/WelcomeBackScreen.jsx'), /\{sprintMode && !\(sprintDaysUntil !== null && sprintDaysUntil < 0\) && \(/);
});

it('TO-09 Stimmung überspringen startet direkt', () => {
  const s = read('src/screens/session/FocusRitualPhase.jsx');
  const at = s.indexOf('Überspringen – einfach starten');
  const btn = s.slice(s.lastIndexOf('<button', at), at);
  assert.match(btn, /onClick=\{\(\) => onMood\('good'\)\}/);
});
