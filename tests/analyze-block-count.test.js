/**
 * Blockzahl passend zur Textlänge (Dez 2026): Prompt-Text und Messskript, ohne echte KI.
 * Ob sich das Modell daran hält, zeigt nur die Messung (docs/MESSUNG-2026-12-22.md).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as prompts from '../server/prompts.js';
import { PLAN, MODEL, run, judge, missingCore, userContent } from '../scripts/analyze-blocks-eval.mjs';
import { TEXTS } from '../scripts/analyze-blocks-texts.mjs';

describe('Prompt', () => {
  const s = prompts.getAnalyzeSystem('exam');
  it('Umfang zählt mit, die alten Gegenanweisungen sind weg', () => {
    assert.match(s, /Sehr kurzer Text[^\n]*100–200 Wörter[^\n]*2–3 Blöcke/); assert.match(s, /nicht für PDF-Dateien und nicht, wenn nur ein Thema genannt ist/);
    assert.match(s, /Zusammenfassen heißt nicht weglassen/); assert.match(s, /estimatedMinutes richtet sich/);
    assert.doesNotMatch(s, /nicht nach Textlänge|Niemals nach Wortanzahl|Ein kurzes, dichtes Paper/);
    assert.match(s, /maximal 6/); assert.match(s, /mehr als 25 Minuten/); assert.match(prompts.getAnalyzeSystem('exam', true), /MAXIMAL 4 Blöcke/);
  });
  it('keine Anzahl im Schema', () => { assert.doesNotMatch(JSON.stringify(prompts.analyzeSchema), /minItems|maxItems|minimum|maximum/); });
});

describe('Messskript', () => {
  const words = (t) => t.text.trim().split(/\s+/).length;
  const answer = (n, minutes = 8, content = null) => ({ blocks: Array.from({ length: n }, (_, i) => ({ id: i + 1, title: `T${i}`, difficulty: 'leicht', estimatedMinutes: minutes, content: content ?? Object.values(TEXTS).map((t) => t.text).join(' '), subtopics: ['a'] })), totalBlocks: n, recommendedOrder: [1], subject: 'bio' });
  const client = (reply, usage = { input_tokens: 2000, output_tokens: 1000 }) => { const calls = []; return { calls, messages: { stream: (p) => { calls.push(p); return { finalMessage: async () => { const d = reply(calls.length); if (d instanceof Error) throw d; return { stop_reason: 'end_turn', usage, content: [{ type: 'text', text: JSON.stringify(d) }] }; } }; } } }; };

  it('Texte haben die verlangte Länge und enthalten ihre Kerninhalte', () => {
    for (const [name, min, max] of [['kurz', 115, 145], ['mittel', 560, 640], ['lang', 2350, 2650]]) {
      const n = words(TEXTS[name]); assert.ok(n >= min && n <= max, `${name}: ${n}`);
      assert.deepEqual(missingCore([{ title: '', content: TEXTS[name].text }], TEXTS[name].core), []);
    }
  });
  it('8 Aufrufe wie verlangt, Modell und Nutzertext wie die Route', async () => {
    const count = (t, v) => PLAN.filter((p) => p[0] === t && p[1] === v).length;
    assert.deepEqual([PLAN.length, count('kurz', 'neu'), count('mittel', 'alt'), count('mittel', 'neu'), count('lang', 'alt'), count('lang', 'neu')], [8, 3, 1, 2, 1, 1]);
    const src = readFileSync(new URL('../server/index.js', import.meta.url), 'utf8');
    assert.ok(src.includes(`const MODEL = '${MODEL}'`)); assert.ok(src.includes('Der Nutzer lernt für eine Prüfung$')); assert.ok(src.includes('Thema/Titel: ${topic'));
    assert.match(userContent(TEXTS.kurz)[0].text, /^Thema\/Titel: Herz und Kreislauf\nDer Nutzer lernt für eine Prüfung\.\n\n<lernmaterial>\nDas Herz/);
    const c = client(() => answer(3)); const old = { getAnalyzeSystem: () => 'ALT' }; const out = await run(c, old);
    assert.equal(c.calls.length, 8); assert.deepEqual(c.calls.map((p) => p.system === 'ALT'), PLAN.map((p) => p[1] === 'alt'));
    assert.deepEqual(judge(out.results), { B1: true, B2: true, B3: true, B4: true });
  });
  it('bleibt auch im teuersten Fall unter der Grenze und bricht beim ersten Fehler ab', async () => {
    let c; c = client(() => answer(3)); const real = c.messages.stream;
    c.messages.stream = (p) => { const s = real(p); return { finalMessage: async () => ({ ...(await s.finalMessage()), usage: { input_tokens: 5000, output_tokens: p.max_tokens } }) }; };
    const dear = await run(c, prompts, { limit: 0.3 }); assert.match(dear.aborted, /Kostengrenze/); assert.ok(dear.cost <= 0.3, String(dear.cost));
    c = client((n) => (n === 2 ? Object.assign(new Error('x'), { status: 529 }) : answer(3)));
    const failed = await run(c, prompts); assert.equal(c.calls.length, 2); assert.match(failed.aborted, /Fehlerklasse overloaded/); assert.equal(judge(failed.results).B1, null);
  });
  it('Kriterien erkennen Verstöße, der Platzhalter wird an der rohen Antwort gezählt', async () => {
    const bad = await run(client((n) => (n === 1 ? answer(4) : n === 4 ? answer(6) : n === 5 ? answer(4) : n === 6 ? answer(3, 8, 'Nur Preis.') : n === 7 ? { ...answer(2), blocks: [...answer(2).blocks, { ...answer(1).blocks[0], content: 'Platzhalter' }] } : answer(3))), prompts);
    assert.deepEqual(judge(bad.results), { B1: false, B2: false, B3: false, B4: false });
    const slow = await run(client(() => answer(3, 11)), prompts); assert.equal(judge(slow.results).B1, false, '33 Minuten');
  });
});
