/**
 * Der echte Express-Server mit einer Wegwerf-Datenbank im Temp-Ordner. Die KI ist nachgestellt: Antworten hängen nur von
 * Marken im Text ab, der Tester erkennt daran, zu welchem Material etwas gehört. Jede Karteikarte trägt eine eigene
 * Marke (n<Aufruf>-<Nummer>). Kein Aufruf verlässt den Rechner.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import http from 'node:http';

/** Marken im Material: [[M3/2]] = Material 3 mit 2 Blöcken. Marken in Antworten: [[unsicher]] = Lücken. */
export const materialText = (m, blocks) => `[[M${m}/${blocks}]] ${Array.from({ length: 24 }, (_, i) => `Satz ${i} über das Thema M${m} für den Test.`).join(' ')}`;
export const conceptsOf = (m, block) => [`M${m}.${block}a`, `M${m}.${block}b`];

/** Belegstellen der nachgestellten Lernkarten (server/cardSources.js), reihum gültig, fehlend, ungültig und leer. Fest nach Block und Nummer, nicht gewürfelt: Bekannte Startwerte behalten ihren Ablauf. */
const sourcesOf = (block, i) => [{ question_sources: [1] }, {}, { question_sources: [99] }, { question_sources: [] }][(Number(block) * 2 + i) % 4];
/** Diese Frage muss auf der gespeicherten Karte stehen: die der KI, wenn die Belegstelle stimmt, sonst die Ersatzfrage. */
export const questionOf = (concept) => { if (concept === OVERVIEW.concept) return OVERVIEW.question; const [, block, letter] = /\.(\d+)([ab])$/.exec(concept) ?? []; return sourcesOf(block, letter === 'b' ? 1 : 0)?.question_sources?.[0] === 1 ? `Was ist ${concept}?` : `Erklär in eigenen Worten: ${concept}`; };

/** Blöcke mit ungerader Nummer beginnen mit der Überblickskarte: Die App zeigt sie als Einleitung über der ersten Lernkarte (overviewIntro.js). */
const OVERVIEW = { concept: 'Überblick', explanation: 'Darum geht es in diesem Block.', question: 'Worum geht es in diesem Block?', question_sources: [], model_answer: 'Darum geht es.', visual_type: 'none', keywords: [] };

function aiReply(schema, text, call) {
  const p = schema.properties;
  const [, m, b] = /M(\d+) Block (\d+)/.exec(text) ?? [];
  if (p.blocks) {
    const [, mat, n] = /\[\[M(\d+)\/(\d+)\]\]/.exec(text) ?? [null, 0, 1];
    const blocks = Array.from({ length: Number(n) }, (_, i) => ({ id: i + 1, title: `M${mat} Block ${i + 1}`, difficulty: 'mittel', estimatedMinutes: 5, content: `Inhalt M${mat} Block ${i + 1}`, subtopics: [`Teil ${i + 1}`] }));
    return { blocks, totalBlocks: blocks.length, recommendedOrder: blocks.map((x) => x.id), subject: 'biologie', subject_color: '#8FB8A8' };
  }
  if (p.cards) return { cards: [...(Number(b) % 2 ? [OVERVIEW] : []), ...conceptsOf(m, b).map((c, i) => ({ concept: c, explanation: `Erklärung zu ${c}.`, ...sourcesOf(b, i), question: `Was ist ${c}?`, model_answer: `Antwort zu ${c}.`, visual_type: 'none', keywords: [] }))] };
  if (p.flashcards) return { flashcards: conceptsOf(m, b).map((c, i) => ({ id: String(i + 1), concept: c, question: `Frage zu ${c}? (n${call}-${i})`, answer: `Antwort ${c}`, hint: 'Tipp', difficulty: 'mittel', aspect: 'verstehen' }))
    .concat({ id: '3', concept: conceptsOf(m, b)[0], question: `Anwendung zu ${conceptsOf(m, b)[0]}? (n${call}-9)`, answer: 'Antwort', hint: 'Tipp', difficulty: 'mittel', aspect: 'anwenden' }) };
  if (p.sampleAnswer) {
    const gaps = text.includes('[[unsicher]]');
    return { status: gaps ? 'unsicher' : 'sicher', goodPoints: ['Kern genannt.'], uncertainPoints: gaps ? conceptsOf(m, b).slice(0, 1) : [], misconceptions: [], summaryText: 'Zusammenfassung.', sampleAnswer: 'Beispiel.' };
  }
  if (p.verdict) return { unknownTerms: [], verdict: 'stimmt', isGood: true, feedback: 'Kern erklärt.', misconception: '' };
  if (p.points) return { title: 'Lernzettel', points: [{ keyword: 'A', explanation: 'B' }], merksatz: 'Merksatz.' };
  if (p.nodes) return { nodes: [{ id: 'a', label: 'A', isCenter: true }], edges: [] };
  if (p.hint) return { hint: 'Ein Hinweis.' };
  if (p.explanation) return { explanation: 'Erklärung.' };
  if (p.query) return { query: 'Thema' };
  return { reply: 'Eine Antwort.' };
}

export async function startServer() {
  const dir = mkdtempSync(join(tmpdir(), 'lumo-zufall-'));
  // Vor dem Import setzen: .env enthält einen echten Schlüssel und überschreibt Gesetztes nicht.
  Object.assign(process.env, { DB_PATH: dir, ANTHROPIC_API_KEY: 'test-key', NODE_ENV: 'test', DAILY_AI_BUDGET_USD: '100000', FREE_BLOCK_LIMIT: '100000' });
  const real = { log: console.log, warn: console.warn, error: console.error };
  const lines = [];
  const quiet = (...a) => { lines.push(a.map(String).join(' ')); if (lines.length > 200) lines.shift(); };
  Object.assign(console, { log: quiet, warn: quiet, error: quiet });
  const mod = await import('../../server/index.js');
  const { db } = await import('../../server/db.js');
  const { AiBudgetError } = await import('../../server/aiBudget.js');
  // mode: ok | fehler | pause | leer (kein Lernstoff im Material). hold: Analysen antworten erst mit release(). aborted: so viele wurden abgebrochen
  const ai = { mode: 'ok', calls: 0, hold: false, aborted: 0, held: new Set(), release() { ai.hold = false; for (const go of [...ai.held]) go(); } };
  const aborted = () => { ai.aborted += 1; throw Object.assign(new Error('abgebrochen'), { name: 'APIUserAbortError' }); };
  mod.__setClientForTesting({ messages: { stream(params, { signal } = {}) {
    ai.calls += 1; const call = ai.calls;
    return { finalMessage: async () => {
      if (ai.hold && params.output_config.format.schema.properties.blocks) {
        await new Promise((resolve) => { const go = () => { ai.held.delete(go); signal?.removeEventListener('abort', go); resolve(); }; ai.held.add(go); signal?.addEventListener('abort', go); });
        if (signal?.aborted) aborted();
      }
      if (ai.mode === 'fehler') throw Object.assign(new Error('nachgestellter Fehler'), { status: 500 });
      if (ai.mode === 'pause') throw new AiBudgetError('nachgestellte Tagespause');
      if (ai.mode === 'leer') return { content: [{ type: 'text', text: JSON.stringify({ blocks: [], totalBlocks: 0, recommendedOrder: [], subject: 'unbekannt' }) }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } };
      const reply = aiReply(params.output_config.format.schema, JSON.stringify(params.messages[0].content), call);
      return { content: [{ type: 'text', text: JSON.stringify(reply) }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } };
    } };
  } } });
  /** Bis jede Analyse fertig ist, die nicht absichtlich hängt: Was die nächste Nachfrage findet, darf nicht vom Rechner abhängen, sonst wäre kein Ablauf wiederholbar. */
  const analysed = async () => { while (mod.__getActiveAnalyzeCountForTesting() > ai.held.size) await new Promise((r) => setImmediate(r)); };
  const listener = mod.app.listen(0, '127.0.0.1');
  await new Promise((r) => listener.once('listening', r));
  const { port } = listener.address();
  const agent = new http.Agent({ keepAlive: true, maxSockets: 8 });
  return {
    ai, lines, db,
    say: (...a) => real.log(...a),
    /** Eine echte HTTP-Anfrage. `cookie` ist nur gesetzt, wenn der Server das Cookie ändert (null = gelöscht), `gives`: Er hat einen Wert dafür geschickt. */
    request: (path, { method, headers, body }) => new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, path, method, headers, agent }, (res) => {
        let text = ''; res.setEncoding('utf8'); res.on('data', (d) => { text += d; });
        res.on('end', async () => {
          if (path.startsWith('/api/analy')) await analysed();
          const values = (res.headers['set-cookie'] ?? []).filter((c) => c.startsWith('lumo_uid=')).map((c) => c.split(';')[0]);
          const value = values.at(-1); // wie im Browser: Das letzte gilt
          resolve({ status: res.statusCode, text, cookie: value === 'lumo_uid=' ? null : value, gives: values.some((v) => v !== 'lumo_uid=') });
        });
      });
      req.on('error', reject);
      if (body !== undefined) req.write(body);
      req.end();
    }),
    /** So viele Nutzer kennt der Server. */
    users: () => db.prepare('SELECT COUNT(*) AS n FROM users').get().n,
    /** Alle gespeicherten Stände (je Lauf gibt es nur einen Nutzer). */
    states: () => db.prepare('SELECT state_json FROM user_state').all().map((r) => JSON.parse(r.state_json)),
    /** Wie ein Neustart: Aufträge und Ergebnisse sind weg, die Datenbank bleibt. */
    restart: async () => { mod.__clearAnalyzeJobsForTesting(); await analysed(); },
    /** So viele Aufträge liegen noch im Arbeitsspeicher. */
    jobs: () => mod.__getAnalyzeJobCountForTesting(),
    wipe: () => { mod.__clearAnalyzeJobsForTesting(); db.exec('PRAGMA foreign_keys = OFF'); for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all()) if (/user|session|state/i.test(name)) db.exec(`DELETE FROM ${name}`); db.exec('PRAGMA foreign_keys = ON'); },
    async stop() { Object.assign(console, real); agent.destroy(); await new Promise((r) => { listener.close(r); listener.closeAllConnections?.(); }); db.close(); rmSync(dir, { recursive: true, force: true }); },
  };
}
