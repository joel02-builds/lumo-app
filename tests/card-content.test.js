/**
 * Inhalte der Lernkarten (live gefunden am 23.12.2026)
 *
 *   KI-01  materialGuard: Ein Satz über ADHS ohne Gegenstück im Material entfällt, sofern ein Satz übrig bleibt
 *   KI-02  materialGuard: steht das Thema im Material (oder in den Worten des Nutzers), bleibt alles; ohne Material keine Prüfung
 *   KI-03  Route: Das Log nennt nur Zahlen; andere Routen vergleichen mit ihrem eigenen Stoff
 *   KI-04  „Hier die Antwort“ zeigt die Musterantwort; Karten von früher zeigen wie bisher die Erklärung
 *   KI-05  Bewertung: Musterantwort geht nur mit, wenn es sie gibt; ohne sie ist die Anfrage zeichengleich wie bisher
 *   KI-06  Prompts: Regeln in jedem Aufruf mit Lernstoff, Beispiele fehlerfrei
 *   KI-07  Speichern: alte Karten zeichengleich, neues Feld überlebt das Neuladen, Karteikarten und FSRS unberührt
 *   KI-09  Messskript: dieselben Anfragen wie die Routen, Kostengrenze und Abbruch
 *   KI-08  Formular: „Mindestens 100 Wörter nötig“ geht weg, sobald genug Text oder eine Datei da ist
 *
 * Keine API-Aufrufe, keine Kosten: echtes SDK, nur das Netz ist nachgestellt.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import Anthropic from '@anthropic-ai/sdk';
import { keepToMaterial, mentionsTopic, splitSentences, withoutTopic } from '../server/materialGuard.js';
import * as prompts from '../server/prompts.js';
import { answerBoxText, answerText } from '../src/utils/answerBox.js';
import { MAX_MODEL_ANSWER_CHARS, cardEvaluationPayload, whyEvaluationPayload } from '../src/utils/whyEvaluation.js';
import { validate, EVALUATE_CARD_ANSWER_REQ } from '../server/validation.js';
import { appReducer, createInitialState } from '../src/state/appReducer.js';
import { getReusableCards } from '../src/utils/savedCards.js';
import { fetchAnalysis } from './helpers/fetchAnalysis.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const LIVE = 'Das Arbeitsgedächtnis hält nur wenige Dinge gleichzeitig. Deshalb hilft es bei ADHS besonders, Ablenkungen zu reduzieren.';

describe('KI-01 Sätze über ADHS ohne Gegenstück im Material', () => {
  it('der gefundene Satz entfällt, der Rest bleibt wörtlich', () => {
    assert.deepEqual(withoutTopic(LIVE), { text: 'Das Arbeitsgedächtnis hält nur wenige Dinge gleichzeitig.', removed: 1, kept: 0 });
    assert.equal(withoutTopic('Neurodivergente Menschen kennen das. Reize\nkonkurrieren.').text, 'Reize\nkonkurrieren.');
    assert.equal(withoutTopic('Erster Satz. Bei AD(H)S ist das anders. Dritter Satz!').text, 'Erster Satz. Dritter Satz!');
  });
  it('erkennt die Schreibweisen, aber nichts anderes', () => {
    for (const t of ['ADHS', 'ADS', 'AD(H)S', 'ADHD', 'adhs', 'ADHS-Gehirn', 'Aufmerksamkeitsdefizit-Störung', 'neurodivergent', 'Neurodiversität', 'neurotypisch']) assert.ok(mentionsTopic(`Bei ${t} gilt das.`), t);
    for (const t of ['Google Ads', 'ads', 'ADSL', 'BADS', 'Neuronen', 'Neurologie', 'Aufmerksamkeit', '', null, 7]) assert.equal(mentionsTopic(t), false, String(t));
  });
  it('bleibt kein Satz übrig, bleibt der Text', () => {
    for (const t of ['Bei ADHS hilft Ruhe.', 'Bei ADHS hilft Ruhe. Neurodivergente brauchen Pausen.', 'ADHS']) assert.equal(withoutTopic(t).text, t);
    assert.deepEqual(withoutTopic('Warum hilft das bei ADHS? Erkläre es kurz.'), { text: 'Warum hilft das bei ADHS? Erkläre es kurz.', removed: 0, kept: 1 }, 'ohne die Frage wäre der Rest sinnlos');
  });
  it('Satzgrenzen: Abkürzungen, Ordnungszahlen, Zeilen; zusammengesetzt ist es wieder genau der Text', () => {
    const cases = [['Das gilt z. B. für Lernende. Danach nicht mehr.', 2], ['Im 19. Jahrhundert begann es. Dann endete es.', 2], ['Er kam, d. h. er ging. Ende.', 2], ['Eins\nZwei\n\nDrei', 3], ['„Warum?“ Das fragt sie.', 2], ['Ohne Punkt', 1], ['', 0]];
    for (const [text, n] of cases) { const parts = splitSentences(text); assert.equal(parts.length, n, text); assert.equal(parts.join(''), text); }
  });
  it('Zufall: Nichts wird umgeschrieben, nur ganze Sätze fehlen, und es bleibt immer etwas stehen', () => {
    let seed = 7; const r = (n) => (seed = (seed * 16807) % 2147483647) % n;
    const pool = ['Zellen teilen sich.', 'Bei ADHS ist das schwer.', 'Warum ist das so?', 'Das gilt z. B. für Hefe.', '**Osmose** wirkt.', 'Neurodivergente merken das.', 'Um 1789 begann es …'];
    for (let i = 0; i < 2000; i += 1) {
      const text = Array.from({ length: 1 + r(5) }, () => pool[r(pool.length)]).join([' ', '\n'][r(2)]);
      const out = withoutTopic(text); assert.ok(out.text.trim().length > 0, text);
      if (out.removed) { assert.equal(mentionsTopic(out.text), false, text); for (const s of splitSentences(out.text)) assert.ok(text.includes(s.trim()), text); } else assert.equal(out.text, text);
    }
  });
});

describe('KI-02 mit welchem Stoff verglichen wird', () => {
  const data = { cards: [{ concept: 'Arbeitsgedächtnis', explanation: LIVE, visual_data: { items: ['Reize', 'Bei ADHS. Mehr Reize.'] }, n: 3, x: null }] };
  it('ohne Gegenstück: in jedem Feld, die Eingabe bleibt unverändert', () => {
    const before = JSON.stringify(data); const { data: out, log } = keepToMaterial(data, ['Gedächtnis', 'Das Arbeitsgedächtnis ist begrenzt.']);
    assert.deepEqual(out.cards[0], { concept: 'Arbeitsgedächtnis', explanation: 'Das Arbeitsgedächtnis hält nur wenige Dinge gleichzeitig.', visual_data: { items: ['Reize', 'Mehr Reize.'] }, n: 3, x: null });
    assert.deepEqual(log, { off_material_removed: 2, off_material_kept: 0 }); assert.equal(JSON.stringify(data), before);
  });
  it('das Material handelt davon, oder der Server kennt es nicht: unverändert, dasselbe Objekt', () => {
    for (const material of [['Leben mit ADHS'], ['x', 'Neurodivergenz im Beruf'], null]) assert.deepEqual(keepToMaterial(data, material), { data, log: null });
    const clean = { a: 'Zellen teilen sich.' }; assert.equal(keepToMaterial(clean, ['Zelle']).data, clean);
  });
});

// ─── Routen mit nachgestelltem Netz ──────────────────────────────────────────
const sse = (type, data) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
let answer = {}; const sent = []; const lines = [];
function fakeFetch(_url, init) {
  sent.push(JSON.parse(init.body));
  return Promise.resolve(new Response([
    sse('message_start', { message: { id: 'm', type: 'message', role: 'assistant', model: 'x', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 5, output_tokens: 1 } } }),
    sse('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }),
    sse('content_block_delta', { index: 0, delta: { type: 'text_delta', text: JSON.stringify(answer) } }),
    sse('content_block_stop', { index: 0 }), sse('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 7 } }), sse('message_stop', {}),
  ].join(''), { status: 200, headers: { 'content-type': 'text/event-stream' } }));
}
const card = { concept: 'Arbeitsgedächtnis', explanation: 'Es hält **wenige** Dinge.', question: 'Warum stören Reize?' };

describe('Routen (Attrappe)', () => {
  let server; let port; const realLog = console.log;
  before(async () => {
    process.env.ANTHROPIC_API_KEY ||= 'test-key-card-content'; process.env.NODE_ENV = 'test';
    const { app, __setClientForTesting } = await import('../server/index.js');
    __setClientForTesting(new Anthropic({ apiKey: 'test-key', timeout: 55_000, maxRetries: 0, fetch: fakeFetch }));
    server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); }); port = server.address().port;
    console.log = (...args) => { if (args[0] === '[AI]') lines.push(args[1]); else realLog(...args); };
  });
  after(() => { console.log = realLog; server.closeAllConnections?.(); return new Promise((resolve) => server.close(resolve)); });
  const post = async (route, body) => {
    const res = await fetchAnalysis(`http://127.0.0.1:${port}/api/${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const json = await res.json(); return { status: res.status, data: json.data, log: lines.at(-1) && JSON.parse(lines.at(-1)), raw: lines.at(-1), content: JSON.stringify(sent.at(-1).messages) };
  };
  const cardsBody = (blockContent) => ({ blockTitle: 'Gedächtnis', blockContent, difficulty: 'mittel', goalType: 'exam', mood: 'okay' });

  it('KI-03 generate-cards: Satz weg, im Log nur Zahlen; mit ADHS im Material bleibt er', async () => {
    answer = { cards: [{ ...card, explanation: LIVE, model_answer: LIVE, visual_type: 'none', keywords: ['Reize'] }] };
    const { status, data, log, raw } = await post('generate-cards', cardsBody('Das Arbeitsgedächtnis ist begrenzt.'));
    assert.equal(status, 200); assert.equal(data.cards[0].model_answer, 'Das Arbeitsgedächtnis hält nur wenige Dinge gleichzeitig.');
    assert.deepEqual([log.off_material_removed, log.off_material_kept], [2, 0]); assert.doesNotMatch(raw, /ADHS|Arbeitsged|Ablenkung/);
    const same = await post('generate-cards', cardsBody('ADHS und Arbeitsgedächtnis'));
    assert.equal(same.data.cards[0].explanation, LIVE); assert.ok(!('off_material_removed' in same.log));
  });
  it('KI-03 Bewertung: Erwähnt der Nutzer es selbst, darf Lumo darauf eingehen', async () => {
    answer = { unknownTerms: [], verdict: 'teilweise', isGood: false, feedback: 'Die Reize hast du. Bei ADHS ist das stärker.', misconception: '' };
    assert.equal((await post('evaluate-card-answer', { ...card, userAnswer: 'Reize lenken ab.' })).data.feedback, 'Die Reize hast du.');
    assert.equal((await post('evaluate-card-answer', { ...card, userAnswer: 'Bei mir mit ADHS stören Reize.' })).data.feedback, answer.feedback);
  });
  it('KI-05 ohne Musterantwort ist die Anfrage zeichengleich wie bisher, mit ihr steht sie nach der Frage', async () => {
    answer = { unknownTerms: [], verdict: 'stimmt', isGood: true, feedback: 'Du hast das hergeleitet.', misconception: '' };
    const old = await post('evaluate-card-answer', cardEvaluationPayload(card, 'Reize.')); const { content } = await post('evaluate-card-answer', cardEvaluationPayload({ ...card, model_answer: 'Weil sie **Platz** belegen.' }, 'Reize.'));
    assert.doesNotMatch(old.content, /Musterantwort/); assert.match(content, /Frage: Warum stören Reize\?\\nMusterantwort: Weil sie Platz belegen\.\\nAntwort des Nutzers: Reize\./);
    assert.equal(content.replace('\\nMusterantwort: Weil sie Platz belegen.', ''), old.content);
  });
  it('KI-09 Das Messskript schickt dasselbe wie die Routen, bearbeitet genauso nach und ruft höchstens 9-mal auf', async () => {
    const { PLAN, MAX_CALLS, SETTING, requestFor, finish, pickBlock, count, run } = await import('../scripts/card-content-eval.mjs'); const { FACTS, BLOCKS } = await import('../scripts/card-content-texts.mjs');
    const n = (test) => PLAN.filter(test).length;
    assert.deepEqual([PLAN.length, MAX_CALLS, n((s) => s.kind === 'analyse'), n((s) => s.kind === 'karten'), ...['gesetz', 'gletscher', 'geschichte'].map((t) => n((s) => s.kind === 'karten' && s.text === t))], [9, 9, 4, 5, 2, 2, 1]);
    assert.deepEqual(Object.keys(FACTS).sort(), Object.keys(BLOCKS).sort()); for (const list of Object.values(FACTS)) assert.ok(list.length >= 14 && list.every(Boolean) && new Set(list).size === list.length);
    for (const { title, content } of Object.values(BLOCKS)) assert.equal(mentionsTopic(title + content), false);
    const same = (r) => { const s = sent.at(-1); assert.equal(s.system, r.system); assert.deepEqual(s.messages[0].content, r.content); assert.equal(s.max_tokens, r.maxTokens); assert.deepEqual(s.output_config.format.schema, r.schema); };
    // Je Antwort etwas zum Wegräumen: ADHS-Satz, Platzhalter-Block, falsche Belegstelle; eine Karte zu viel bleibt, die zweite nicht
    const made = [1, 2, 3, 4, 5, 6].map((i) => ({ ...card, concept: `K${i}`, explanation: LIVE, question_sources: i === 2 ? [99] : [1], model_answer: 'M', why_sources: [], why_question: 'Warum?', visual_type: 'none', keywords: [] }));
    const blocks = [{ id: 1, title: 'A', difficulty: 'leicht', estimatedMinutes: 5, content: 'Kurz.', subtopics: [] }, { id: 2, title: 'B', difficulty: 'mittel', estimatedMinutes: 5, content: 'Etwas mehr Stoff hier.', subtopics: [] }, { id: 3, title: 'C', difficulty: 'mittel', estimatedMinutes: 5, content: 'Platzhalter', subtopics: [] }];
    const replies = { analyse: { blocks, totalBlocks: 3, recommendedOrder: [1, 2, 3], subject: 'geschichte', subject_color: '#8FB8A8' }, karten: { cards: made } };
    for (const step of PLAN) {
      const block = step.kind === 'analyse' ? BLOCKS[step.text] : blocks[1]; answer = replies[step.kind];
      const [route, body] = step.kind === 'analyse' ? ['analyze', { topic: block.title, materialText: block.content, goalType: SETTING.goalType }] : ['generate-cards', { ...SETTING, blockTitle: block.title, blockContent: block.content, difficulty: block.difficulty }];
      const out = await post(route, body); assert.equal(out.status, 200, route); same(requestFor(step, block));
      const done = finish(step, block, JSON.parse(JSON.stringify(answer))).data; assert.deepEqual(out.data.blocks ?? out.data, done.blocks ?? done, route);
    }
    assert.deepEqual(['laengster', 'erster', 'laengster-uebriger'].map((p) => pickBlock(blocks, p).title), ['B', 'A', 'B']); assert.equal(pickBlock(blocks.slice(0, 1), 'laengster-uebriger'), null);
    // Ablauf mit Attrappe
    let calls = 0; const text = (v) => ({ stop_reason: 'end_turn', usage: { input_tokens: 4000, output_tokens: 1000 }, content: [{ type: 'text', text: typeof v === 'string' ? v : JSON.stringify(v) }] });
    const kindOf = (p) => (p.output_config.format.schema.properties.blocks ? 'analyse' : 'karten');
    const client = (reply) => ({ messages: { stream: (p) => { calls += 1; return { finalMessage: async () => reply(kindOf(p), calls, p) }; } } }); const good = (kind) => text(replies[kind]);
    const full = await run(client(good), { limit: 9 }); assert.equal(calls, 9); assert.equal(full.steps.filter((s) => s.rohtext).length, 9);
    assert.match(full.steps[4].block.content, /^Kurz\.$/, 'Kurzfassung aus der Analyse, erster Block');
    const counted = count(full.steps); assert.deepEqual(counted.karten[0], { lauf: 'Karten gesetz (erster)', geliefert: 6, gezeigt: 5, ersatzfragen: 1, warumGestrichen: 6 });
    assert.deepEqual([counted.N5.verloren, counted.analysen[2].bloecke, counted.analysen[2].woerterContent, counted.analysen[2].laengsterBlock], [5, 2, 5, 4]);
    calls = 0; const limited = await run(client(good), { limit: 0.2 }); assert.match(limited.aborted, /Kostengrenze/); assert.ok(limited.cost < 0.2);
    // Unlesbare Analyse: Rohtext bleibt, die Karten mit ihrer Kurzfassung entfallen, kein Aufruf wird wiederholt
    calls = 0; const odd = await run(client((kind, i) => (i === 3 ? text('{"blocks": [') : good(kind))), { limit: 9 }); assert.equal(calls, 7); assert.equal(odd.steps[2].rohtext, '{"blocks": [');
    assert.deepEqual(odd.steps.filter((s) => s.error).map((s) => [s.text, s.called]), [['gesetz', true], ['gesetz', false], ['gesetz', false]]);
    // Fehler der Schnittstelle: sofort Schluss; fortgesetzt wird nach dem misslungenen Aufruf
    calls = 0; const broken = await run(client((kind, i) => { if (i === 5) throw Object.assign(new Error('x'), { status: 400 }); return good(kind); }), { limit: 9 }); assert.equal(calls, 5); assert.match(broken.aborted, /HTTP 400/);
    const rest = await run(client(good), { limit: 9, before: broken }); assert.equal(calls, 9); assert.equal(rest.steps.length, 9); assert.ok(rest.cost > broken.cost);
  });
  it('jede Route mit Lernstoff nennt ihren Stoff, nur die YouTube-Suche nicht', () => {
    const calls = read('server/index.js').split('await askLumo({').slice(1).map((s) => s.slice(0, s.indexOf('});')));
    assert.ok(calls.length >= 11, String(calls.length));
    for (const c of calls) assert.equal(/\bmaterial[:,]/.test(c), !/youtube/i.test(c), c.slice(0, 120));
  });
});

describe('KI-04 / KI-05 im Client', () => {
  it('„Hier die Antwort“ zeigt die Musterantwort, sonst wie bisher die Erklärung', () => {
    const fresh = { ...card, model_answer: ' Weil sie **Platz** belegen. ' };
    for (const c of [{ isGood: false }, { isGood: null, evalFailed: true }]) { assert.equal(answerBoxText({ ...c, card: fresh }), 'Weil sie Platz belegen.'); assert.equal(answerBoxText({ ...c, card }), 'Es hält wenige Dinge.'); }
    assert.equal(answerBoxText({ isGood: true, card: fresh }), '');
    for (const model_answer of ['', '  ', '****', null, 7, undefined]) assert.equal(answerText({ ...card, model_answer }), 'Es hält wenige Dinge.');
    assert.match(read('src/screens/session/CardLearningPhase.jsx'), /\{answerText\(repeatCard\)\}/, 'auch in der Wiederholungsrunde');
  });
  it('Anfrage: alte Karte wie bisher, neue mit Musterantwort in der erlaubten Länge, die Warum-Frage immer ohne', () => {
    assert.equal(JSON.stringify(cardEvaluationPayload(card, 'A')), JSON.stringify({ concept: card.concept, explanation: card.explanation, question: card.question, userAnswer: 'A' }));
    const long = cardEvaluationPayload({ ...card, model_answer: 'x'.repeat(5000) }, 'A'); assert.equal(long.modelAnswer.length, MAX_MODEL_ANSWER_CHARS); assert.equal(validate(EVALUATE_CARD_ANSWER_REQ, long).ok, true);
    assert.equal(validate(EVALUATE_CARD_ANSWER_REQ, { ...long, modelAnswer: 'x'.repeat(MAX_MODEL_ANSWER_CHARS + 1) }).ok, false);
    assert.ok(!('modelAnswer' in whyEvaluationPayload({ ...card, model_answer: 'M', why_question: 'Warum?' }, 'A')));
  });
});

describe('KI-06 Prompts', () => {
  const all = Object.entries(prompts).filter(([k, v]) => typeof v === 'string' && /_SYSTEM$/.test(k)).concat(
    ['bad', 'okay', 'good'].flatMap((m) => ['exam', 'homework', 'understand'].map((g) => [`Karten ${m}/${g}`, prompts.getCardSystem(g, m, 'examples')])));
  it('die Regeln stehen in jedem Aufruf mit Lernstoff', () => {
    assert.ok(all.length >= 18); for (const [name, text] of all) assert.equal(text.includes(prompts.CONTENT_RULES), !/YOUTUBE/i.test(name), name);
    assert.match(prompts.CONTENT_RULES, /Erwähne ADHS oder Neurodivergenz nur, wenn das Material selbst davon handelt/);
  });
  it('ADHS steht nur dort, wo gesagt wird, für wen Lumo da ist und dass es nicht in den Stoff gehört', () => {
    for (const [name, text] of all) assert.ok((text.match(/ADHS|[Nn]eurodiver/g) || []).length <= 4, `${name}: ${text.match(/.*(ADHS|[Nn]eurodiver).*/g)?.join(' | ')}`);
  });
  it('bekannte Fehler kommen nicht wieder: fehlende Kommas, falsches Perfekt', () => {
    const src = read('server/prompts.js').replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(src, /hast (?:du )?drangeblieben|habe? drangeblieben/);
    assert.doesNotMatch(src, /[a-zäöüß](?<!nicht|sondern|und|oder) (?:weil|obwohl|sodass|sondern) /i, 'vor weil, obwohl, sodass und sondern steht ein Komma');
    assert.doesNotMatch(src, /(?:erkläre|zeigt|heißt|bedeutet|weiß|glaubst du) (?:dass|warum|wie|was|ob) /i);
  });
  it('Musterantwort: bei neuen Karten Pflicht, direkt nach der Frage', () => {
    const item = prompts.cardSchema.properties.cards.items; assert.ok(item.required.includes('model_answer')); assert.deepEqual(item.properties.model_answer, { type: 'string' });
    const keys = Object.keys(item.properties); assert.equal(keys.indexOf('model_answer'), keys.indexOf('question') + 1); assert.match(prompts.CARD_SYSTEM, /model_answer: Die Musterantwort auf genau die Frage/);
    assert.match(prompts.EVALUATE_CARD_ANSWER_SYSTEM, /Es fehlt noch, dass/);
  });
});

describe('KI-07 gespeicherte Karten', () => {
  const block = (cards) => ({ id: 1, title: 'B', content: 'x', status: 'in-progress', cards });
  const flash = { id: '1-1', concept: 'K', question: 'F?', answer: 'A', blockId: 1, blockTitle: 'B', status: 'review', lastReviewed: '2026-12-10T08:00:00.000Z', fsrs: { due: '2026-12-30T08:00:00.000Z', stability: 9.51234, difficulty: 4.1, reps: 3, lapses: 0, state: 2 } };
  const saved = (cards) => ({ projectName: 'Fach', activeProjectId: 'A', blocks: [block(cards)], recommendedOrder: [1], projects: [{ id: 'A', topic: 'Fach', blocks: [block(cards)], recommendedOrder: [1] }], flashcards: [flash], sessionsTotal: 1 });
  it('alte Karten bleiben zeichengleich, auch nach Speichern und Laden; das neue Feld überlebt', () => {
    for (const cards of [[card], [{ ...card, model_answer: 'Weil sie Platz belegen.' }]]) {
      const text = JSON.stringify(cards); let state = createInitialState(JSON.parse(JSON.stringify(saved(cards))));
      state = appReducer(state, { type: 'SAVE_CURRENT_PROJECT' }); state = appReducer(state, { type: 'LOAD_PROJECT', payload: 'A' });
      assert.equal(JSON.stringify(state.blocks[0].cards), text); assert.equal(JSON.stringify(state.projects[0].blocks[0].cards), text); assert.equal(JSON.stringify(getReusableCards(state.blocks[0])), text);
      assert.equal(JSON.stringify(state.flashcards), JSON.stringify([flash]));
    }
  });
  it('neue Karten speichern ändert keine Karteikarte', () => {
    const state = createInitialState(saved([card])); const next = appReducer(state, { type: 'SAVE_BLOCK_CARDS', payload: { blockId: 1, cards: [{ ...card, model_answer: 'M' }] } });
    assert.equal(next.blocks[0].cards[0].model_answer, 'M'); assert.equal(next.flashcards, state.flashcards);
  });
});

describe('KI-08 Hinweis „Mindestens 100 Wörter nötig“', () => {
  let vite; let view; let elements; let textOf; let sentForms;
  before(async () => {
    const { createServer } = await import('vite');
    vite = await createServer({ configFile: false, root, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] },
      resolve: { alias: [{ find: /^react$/, replacement: fileURLToPath(new URL('./helpers/hooksStateful.js', import.meta.url)) }] } });
    const helper = await vite.ssrLoadModule('/tests/helpers/hooksStateful.js'); ({ elements, textOf } = helper);
    const { default: Screen } = await vite.ssrLoadModule('/src/screens/onboarding/OnboardingScreen1.jsx');
    sentForms = []; view = helper.mount(Screen, { skipIntro: true, onNext: (f) => sentForms.push(f) });
  });
  after(() => vite.close());
  const notice = () => elements(view.tree).filter((e) => e.props?.className === 'ob-error').map(textOf).join('|');
  const type = (n) => elements(view.tree).find((e) => e.type === 'textarea').props.onChange({ target: { value: 'Wort '.repeat(n) } });
  const submit = () => elements(view.tree).find((e) => e.type === 'button' && textOf(e) === 'Jetzt analysieren →').props.onClick();

  it('erst nach dem Tippen auf den Knopf, zählt mit, geht bei 100 Wörtern weg und kommt bei weniger wieder', async () => {
    type(20); assert.equal(notice(), ''); await submit();
    assert.equal(notice(), 'Mindestens 100 Wörter nötig (aktuell: 20)');
    type(99); assert.equal(notice(), 'Mindestens 100 Wörter nötig (aktuell: 99)');
    type(100); assert.equal(notice(), ''); type(40); assert.match(notice(), /aktuell: 40/); assert.equal(sentForms.length, 0);
    type(120); await submit(); assert.equal(sentForms.length, 1); assert.equal(notice(), '');
  });
});
