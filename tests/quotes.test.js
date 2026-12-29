/**
 * Anführungszeichen: kein Text bricht an einem Zitat ab (live gefunden am 28.12.2026, server/quotes.js)
 *
 *   AZ-01  Eingabe: jede Schreibweise wird »…«, Maße bleiben Maße, Apostrophe bleiben Apostrophe
 *   AZ-02  Eingabe: immer ausgewogen, auch bei fehlerhaftem Material (1.000 zufällige Texte)
 *   AZ-03  Ausgabe: »…« wird „…“, ein zweites Mal ändert nichts
 *   AZ-04  Abbruch erkennen (die Texte aus dem Live-Test) und den angebrochenen Satz weglassen
 *   AZ-05  Kein Prompt enthält ein anderes doppeltes Zeichen als » und «, in allen Fassungen
 *   AZ-06  Jede Route: Das Modell bekommt nur »…«, der Nutzer sieht nur „…“
 *   AZ-07  Jede Route: Bricht ein Text ab, genau ein zweiter Versuch, und der gute Text kommt an
 *   AZ-08  Zweimal abgebrochen: Analyse ruhige Meldung, sonst ohne den angebrochenen Satz; auch wenn der zweite Aufruf scheitert
 *   AZ-09  PDF mit fehlerhaften Zeichen: keine Schleife, keine Fehlermeldung
 *   AZ-10  Im Log nur eine Zahl
 *   AZ-12  Das Messskript zählt richtig
 *   AZ-11  Alte Karten werden weiter als gleich erkannt; Satzteilung und ADHS-Prüfung kommen mit allen Zeichen zurecht
 *
 * Keine API-Aufrufe, keine Kosten: echtes SDK, nur das Netz ist nachgestellt.
 */
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import Anthropic from '@anthropic-ai/sdk';
import { cutAt, forModel, fromModel, withoutCut } from '../server/quotes.js';
import * as prompts from '../server/prompts.js';
import { keepToMaterial, splitSentences } from '../server/materialGuard.js';
import { sentencesOf } from '../server/cardSources.js';
import { normalizeQuestion } from '../src/utils/cardLimits.js';
import { findRateTarget } from '../src/utils/rateTarget.js';
import { fetchAnalysis } from './helpers/fetchAnalysis.js';

const OTHER = /["„“”‟]/; // alles außer » und «
const back = (text) => fromModel({ text }).data.text;

describe('Anführungszeichen: Umwandlung', () => {
  it('AZ-01 jede Schreibweise', () => {
    for (const [from, to] of [
      ['Die Beziehungsebene liegt „unter Wasser“, die Sachebene darüber.', 'Die Beziehungsebene liegt »unter Wasser«, die Sachebene darüber.'],
      ['Er sagt "Hallo Welt", und "geht".', 'Er sagt »Hallo Welt«, und »geht«.'],
      ['Er sagt “Hallo” und ”hej”.', 'Er sagt »Hallo« und »hej«.'],
      ['Er sagt «Ja» und »Nein«.', 'Er sagt »Ja« und »Nein«.'],
      ['Das „Vier-Ohren"-Modell', 'Das »Vier-Ohren«-Modell'],
      [",,Wort'' und ``Wort''", '»Wort« und »Wort«'],
      ['„Satz eins.\nSatz zwei.“ Ende', '»Satz eins.\nSatz zwei.« Ende'],
      ['Er: „Sie sagte: ‚Komm her‘, dann ging sie.“', 'Er: »Sie sagte: ›Komm her‹, dann ging sie.«'],
      ['Er: "Sie sagte: "Komm her", dann ging sie."', 'Er: »Sie sagte: ›Komm her‹, dann ging sie.«'],
      ['Er sagt « oui » und geht.', 'Er sagt » oui « und geht.'],
      ['**"fett"** und ("Klammer")', '**»fett«** und (»Klammer«)'],
      ['"...und dann"', '»...und dann«'],
      // einzelne Zeichen ohne Partner fallen weg, die übrigen Zitate bleiben
      ['Ein „ allein. Dann "Eisberg".', 'Ein allein. Dann »Eisberg«.'],
      ['„Ohne Ende.\n\nNächster Absatz mit „Zitat“.', 'Ohne Ende.\n\nNächster Absatz mit »Zitat«.'],
      ['Der Block endet mit „unter Wasser', 'Der Block endet mit unter Wasser'],
      // Maße
      ['Ein 24" Monitor, 5\' 30" lang, 48° 8\' 14".', 'Ein 24″ Monitor, 5\' 30″ lang, 48° 8\' 14″.'],
      ['"Ein 24" Monitor" steht da.', '»Ein 24″ Monitor« steht da.'],
      ['Die "Agenda 2030" gilt, „Artikel 5" auch.', 'Die »Agenda 2030« gilt, »Artikel 5« auch.'],
      // Apostrophe
      ["Hans' Buch geht's gut, so ist’s.", "Hans' Buch geht's gut, so ist’s."],
      ["Er nennt es 'Eisberg'.", 'Er nennt es ›Eisberg‹.'],
      ["print('x')", "print('x')"],
      ['Ohne alles.', 'Ohne alles.'], ['', ''],
    ]) assert.equal(forModel(from), to);
    // Liste aus PDF und Text: nur der Text ändert sich
    const file = { type: 'document', source: { type: 'base64', data: 'A"B' } };
    assert.deepEqual(forModel([file, { type: 'text', text: '„a“' }]), [file, { type: 'text', text: '»a«' }]);
  });

  it('AZ-02 immer ausgewogen, auch bei kaputtem Material', () => {
    let seed = 7; const next = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    const bits = ['„', '“', '”', '"', '«', '»', '‚', '‘', '’', "'", ' ', ' ', '\n', '\n\n', 'Wort', 'er', '. ', ', ', '24', '(', ')', '-'];
    for (let i = 0; i < 1000; i += 1) {
      const text = Array.from({ length: 4 + next(24) }, () => bits[next(bits.length)]).join('');
      const out = forModel(text);
      assert.doesNotMatch(out, OTHER, JSON.stringify(text));
      let depth = 0;
      for (const c of out) { if (c === '»') depth += 1; if (c === '«') depth -= 1; assert.ok(depth >= 0 && depth <= 1, JSON.stringify([text, out])); }
      assert.equal(depth, 0, JSON.stringify([text, out]));
      const words = (t) => t.replace(/[^\p{L}\p{N}]/gu, '');
      assert.equal(words(out), words(text), 'kein Wort geht verloren');
      // Gibt das Modell genau diesen Text wieder, gilt er nie als abgebrochen (nur ein Leerzeichen am Ende täte das)
      assert.equal(cutAt(out.trim()).at, -1, JSON.stringify([text, out]));
    }
  });

  it('AZ-03 Ausgabe: wieder „…“, und ein zweites Mal ändert nichts', () => {
    for (const text of ['Er sagt „Hallo“ und ‚nein‘.', 'Er: „Sie sagte: ‚Komm her‘, dann ging sie.“', 'Ein 24″ Monitor', 'Das „Vier-Ohren“-Modell', "geht's"]) {
      assert.equal(back(forModel(text)), text); assert.equal(back(text), text);
    }
    assert.equal(back('Das Modell schreibt „so" und »so«.'), 'Das Modell schreibt „so“ und „so“.');
    const card = { concept: '»Eisberg«', keywords: ['»a«', ''], visual_data: { markers: [{ label: '»x«', position: 5 }] }, n: null, ok: true };
    assert.deepEqual(fromModel(card), { data: { concept: '„Eisberg“', keywords: ['„a“', ''], visual_data: { markers: [{ label: '„x“', position: 5 }] }, n: null, ok: true }, cut: 0, sure: 0 });
  });

  it('AZ-04 Abbruch erkennen und den angebrochenen Satz weglassen', () => {
    for (const [text, rest] of [
      ['Kommunikation hat zwei Ebenen. Die Beziehungsebene liegt „unter Wasser', 'Kommunikation hat zwei Ebenen.'],
      ['Hast du schon mal gehört, dass man eine Krankheit „durchmachen', ''],
      ['Satz eins. Er nennt es »Eisberg', 'Satz eins.'], ['Er rief »Halt!', ''],
      ['Satz eins. Man nennt das ', 'Satz eins.'], ['Satz eins. Das Modell (', 'Satz eins.'],
      ['Er sagt „ja“. Sie sagt ‚nein', 'Er sagt „ja“.'], ['Er sagte: »Gut.« Dann kam »das', 'Er sagte: „Gut.“'],
    ]) { assert.notEqual(cutAt(text).at, -1, text); assert.equal(back(text), rest); }
    for (const text of ['Alles »gut«.', 'Monitor 24″', '- Punkt eins\n- Punkt zwei', 'Ohne Punkt am Ende', 'Begriff ', "Hans' ", 'Er sagt ‚ja‘', '']) assert.equal(cutAt(text).at, -1, text);
    // Leerraum am Ende: Das Modell wollte weiterschreiben, und ein gerades " hat das Feld beendet
    for (const [text, rest] of [['Satz eins. Das Wort »Weib« ', 'Satz eins.'], ['Satz eins. Die Ebene (oben) ', 'Satz eins.'], ['Satz eins. Das ist **wichtig** ', 'Satz eins.']]) {
      assert.deepEqual([cutAt(text).at, cutAt(text).sure], [text.length, true], text); assert.equal(back(text), rest);
    }
    // Nach einem ganzen Satz oder einer neuen Zeile kann es harmlos sein: einmal neu fragen, den Text aber behalten
    for (const text of ['Wörter werden abgewertet. ', 'Er sagte: »Gut.« ', 'Was meinst du? ', '- Punkt eins\n- Punkt zwei\n']) {
      assert.deepEqual([cutAt(text).at, cutAt(text).sure], [text.length, false], text); assert.equal(back(text).trim(), back(text.trim()), text);
    }
    assert.equal(withoutCut('Am 19. Jahrhundert, z. B. »das', 27), '', 'eine Abkürzung ist kein Satzende');
    assert.deepEqual(fromModel({ points: ['Ganz.', 'Das »Halbe'] }).data, { points: ['Ganz.'] }, 'ein leerer Punkt fällt aus der Liste');
  });

  it('AZ-05 kein Prompt macht andere Zeichen vor', () => {
    const all = Object.entries(prompts).filter(([, v]) => typeof v === 'string');
    assert.ok(all.length >= 14);
    for (const goal of ['exam', 'homework', 'understand']) {
      for (const sprint of [true, false]) all.push([`analyze ${goal}`, prompts.getAnalyzeSystem(goal, sprint)]);
      for (const mood of ['good', 'okay', 'bad']) for (const style of ['examples', 'connections', 'stepbystep', 'analogies']) all.push(['cards', prompts.getCardSystem(goal, mood, style)]);
      all.push(['lernzettel', prompts.getLernzettelSystem(goal)]);
    }
    for (const depth of ['simple', 'detailed']) for (const level of ['leicht', 'mittel', 'schwer']) all.push(['chat', prompts.getExplainChatSystem(depth, level)]);
    for (const [name, text] of all) {
      assert.doesNotMatch(text, OTHER, name);
      assert.equal(text.split('»').length, text.split('«').length, `${name}: ausgewogen`);
      if (/_SYSTEM|analyze|cards|lernzettel|chat/.test(name)) assert.match(text, /nur diese beiden Zeichen: » am Anfang und « am Ende/, name);
    }
  });
});

const CONTENT = 'Kommunikation hat laut „Eisbergmodell“ zwei Ebenen. Die Beziehungsebene liegt "unter Wasser", die Sachebene darüber.';
const GOOD_TEXT = 'Watzlawick sagt: »Man kann nicht nicht kommunizieren.« Das gilt immer.';
const CUT_TEXT = 'Ein ganzer Satz steht hier. Die Beziehungsebene liegt „unter Wasser';
const SHOWN = 'Watzlawick sagt: „Man kann nicht nicht kommunizieren.“ Das gilt immer.';
const REST = 'Ein ganzer Satz steht hier.';
const block = { blockTitle: 'Das „Eisbergmodell"', blockContent: CONTENT };
// Route → Anfrage, Antwort des Modells mit einem Text t, dieser Text in der Antwort an den Client
const ROUTES = {
  'analyze': [{ topic: 'Kommunikation', materialText: CONTENT, goalType: 'exam' }, (t) => ({ blocks: [{ id: 1, title: 'A', difficulty: 'mittel', estimatedMinutes: 5, content: t, subtopics: ['»x«'] }], totalBlocks: 1, recommendedOrder: [1], subject: 'psychologie' }), (d) => d.blocks[0].content],
  'explain-chat': [{ ...block, difficulty: 'mittel', depth: 'simple', history: [{ role: 'user', text: 'Was heißt "unter Wasser"?' }] }, (t) => ({ reply: t }), (d) => d.reply],
  'understanding-hint': [block, (t) => ({ hint: t }), (d) => d.hint],
  'evaluate-understanding': [{ ...block, userExplanation: 'Die "Beziehung" ist „oben“.' }, (t) => ({ status: 'unsicher', goodPoints: [t], misconceptions: [], uncertainPoints: [], summaryText: 'Gut.', sampleAnswer: 'Ja.' }), (d) => d.goodPoints[0]],
  'generate-cards': [{ ...block, difficulty: 'mittel', goalType: 'exam', mood: 'okay' }, (t) => ({ cards: [{ concept: 'Ebenen', explanation: t, question_sources: [1], question: 'Welche?', model_answer: 'Zwei.', visual_type: 'none', keywords: [] }] }), (d) => d.cards[0].explanation],
  'evaluate-card-answer': [{ concept: '„Ebenen“', explanation: CONTENT, question: 'Was?', modelAnswer: '"Zwei"', userAnswer: '“Zwei”' }, (t) => ({ unknownTerms: [], verdict: 'teilweise', isGood: false, feedback: t, misconception: '' }), (d) => d.feedback],
  'generate-lernzettel': [{ ...block, cards: [{ concept: '"a"', explanation: '„b“' }], goalType: 'exam' }, (t) => ({ title: 'T', points: [{ keyword: 'K', explanation: t }], merksatz: 'M.' }), (d) => d.points[0].explanation],
  'reexplain': [{ concept: '„a“', originalExplanation: CONTENT, blockTitle: 'T' }, (t) => ({ reply: t }), (d) => d.reply],
  'explain-term': [{ term: '"Ebene"', blockTitle: 'T', blockContext: CONTENT }, (t) => ({ explanation: t }), (d) => d.explanation],
  'generate-concept-map': [{ ...block, cards: [{ concept: '"a"', explanation: 'b' }] }, (t) => ({ nodes: [{ id: '1', label: t, isCenter: true }], edges: [] }), (d) => d.nodes[0].label],
  'generate-flashcards': [{ ...block, uncertainConcepts: ['Die „Ebene" fehlt'], existingCards: [] }, (t) => ({ flashcards: [{ id: '1', concept: 'E', question: 'Was?', answer: t, hint: 'H.', difficulty: 'leicht', aspect: 'verstehen' }] }), (d) => d.flashcards[0].answer],
};

const sse = (type, data) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
let replies = []; let sent = []; const lines = []; const errors = [];
function fakeFetch(_url, init) {
  const reply = replies[Math.min(sent.length, replies.length - 1)]; sent.push(JSON.parse(init.body));
  if (reply === 529) return Promise.resolve(new Response(JSON.stringify({ type: 'error', error: { type: 'overloaded_error', message: 'x' } }), { status: 529, headers: { 'content-type': 'application/json' } }));
  return Promise.resolve(new Response([
    sse('message_start', { message: { id: 'm', type: 'message', role: 'assistant', model: 'x', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 5, output_tokens: 1 } } }),
    sse('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }), sse('content_block_delta', { index: 0, delta: { type: 'text_delta', text: JSON.stringify(reply) } }),
    sse('content_block_stop', { index: 0 }), sse('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 7 } }), sse('message_stop', {}),
  ].join(''), { status: 200, headers: { 'content-type': 'text/event-stream' } }));
}

describe('Anführungszeichen: alle Routen', () => {
  let server; let port; const real = { log: console.log, error: console.error };
  before(async () => {
    process.env.ANTHROPIC_API_KEY ||= 'test-key-quotes'; process.env.NODE_ENV = 'test';
    const { app, __setClientForTesting } = await import('../server/index.js');
    __setClientForTesting(new Anthropic({ apiKey: 'test-key', timeout: 55_000, maxRetries: 0, fetch: fakeFetch }));
    server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); }); port = server.address().port;
    console.log = (...args) => { if (args[0] === '[AI]') lines.push(args[1]); else real.log(...args); }; console.error = (...args) => errors.push(JSON.stringify(args));
  });
  after(() => { Object.assign(console, real); server.closeAllConnections?.(); return new Promise((resolve) => server.close(resolve)); });
  beforeEach(() => { sent = []; lines.length = 0; errors.length = 0; });
  const post = async (route, body, ...list) => {
    replies = list; sent = [];
    const res = await fetchAnalysis(`http://127.0.0.1:${port}/api/${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: res.status, ...(await res.json()) };
  };

  it('AZ-06 hinaus nur »…«, zurück nur „…“', async () => {
    for (const [route, [body, answer, shown]] of Object.entries(ROUTES)) {
      const out = await post(route, body, answer(GOOD_TEXT));
      assert.equal(out.status, 200, route); assert.equal(shown(out.data), SHOWN, route); assert.equal(sent.length, 1, route);
      const [{ content }] = sent[0].messages; const text = typeof content === 'string' ? content : content.map((c) => c.text).join('');
      assert.doesNotMatch(text, OTHER, route); assert.match(text, /»/, route); assert.doesNotMatch(sent[0].system, OTHER, route);
    }
    assert.equal(Object.keys(ROUTES).length, 11, 'neue Route? Hier eintragen');
  });

  it('AZ-07 abgebrochen: genau ein zweiter Versuch', async () => {
    for (const [route, [body, answer, shown]] of Object.entries(ROUTES)) {
      for (const cut of [CUT_TEXT, 'Man nennt das Bild auch ']) {
        const out = await post(route, body, answer(cut), answer(GOOD_TEXT));
        assert.equal(out.status, 200, route); assert.equal(shown(out.data), SHOWN, route); assert.equal(sent.length, 2, route);
      }
    }
  });

  it('AZ-08 zweimal abgebrochen, oder der zweite Aufruf scheitert', async () => {
    for (const [route, [body, answer, shown]] of Object.entries(ROUTES)) {
      for (const second of [answer(CUT_TEXT), 529]) {
        const out = await post(route, body, answer(CUT_TEXT), second, answer(GOOD_TEXT));
        assert.equal(sent.length, 2, `${route}: nie ein dritter Aufruf`);
        if (route === 'analyze') { assert.equal(out.status, 500); assert.ok(out.error); assert.ok(!out.data); assert.doesNotMatch(JSON.stringify(out), /Wasser|ganzer Satz/); }
        else { assert.equal(out.status, 200, route); assert.equal(shown(out.data), REST, route); }
      }
    }
    // Frage einer Lernkarte abgebrochen und kein ganzer Satz davor: Die Ersatzfrage greift, die Karte bleibt
    const [body] = ROUTES['generate-cards']; const card = { concept: 'Ebenen', explanation: 'Es gibt zwei.', question_sources: [1], question: 'Was bedeutet »unter', model_answer: 'Zwei.', visual_type: 'none', keywords: [] };
    const out = await post('generate-cards', body, { cards: [card] });
    assert.equal(out.data.cards[0].question, 'Erklär in eigenen Worten: Ebenen');
  });

  it('AZ-09 PDF mit fehlerhaften Zeichen: höchstens ein zweiter Versuch, keine Fehlermeldung', async () => {
    const pdf = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Page>>endobj\n%%EOF').toString('base64');
    const body = { topic: 'T', goalType: 'exam', files: [{ name: 'a.pdf', base64: pdf, mediaType: 'application/pdf' }] };
    const [, answer, shown] = ROUTES.analyze;
    const middle = await post('analyze', body, answer('Er sagte: »Ja. Danach ging er. Mehr steht nicht da.'));
    assert.equal(middle.status, 200, JSON.stringify(middle)); assert.equal(shown(middle.data), 'Er sagte: Ja. Danach ging er. Mehr steht nicht da.'); assert.equal(sent.length, 1);
    const end = await post('analyze', body, answer('Danach ging er. Er sagte: »Ja.'));
    assert.equal(end.status, 200); assert.equal(shown(end.data), 'Danach ging er. Er sagte: Ja.'); assert.equal(sent.length, 2, 'kann ein Abbruch sein, also einmal neu fragen');
    assert.equal((await post('analyze', body, answer('Danach ging er. Er nannte es »unter'))).status, 500, 'sicher abgebrochen: kein halber Lernstoff');
  });

  it('AZ-10 im Log nur eine Zahl', async () => {
    const [body, answer] = ROUTES.analyze;
    await post('analyze', body, answer(CUT_TEXT));
    const [first, second] = lines.map((l) => JSON.parse(l));
    assert.deepEqual([lines.length, first.klass, first.broken_quotes, second.klass, second.broken_quotes], [2, 'parse', 1, 'parse', 1]);
    assert.doesNotMatch(lines.join('') + errors.join(''), /Wasser|ganzer Satz|Beziehung/);
    lines.length = 0; await post('analyze', body, answer(GOOD_TEXT)); assert.ok(!('broken_quotes' in JSON.parse(lines[0])));
  });
});

describe('Anführungszeichen: Vergleiche und Sätze', () => {
  it('AZ-11 alte Karten gelten weiter als gleich', () => {
    const spellings = ['Was heißt „unter Wasser“?', 'Was heißt "unter Wasser"?', 'Was heißt »unter Wasser«?', 'Was heißt “unter Wasser”?', 'Was heißt ‚unter Wasser‘?'];
    assert.equal(new Set(spellings.map(normalizeQuestion)).size, 1);
    const old = (concept) => ({ id: '1-0', concept, blockId: 1, blockTitle: 'T', projectId: 'p', status: 'review' });
    for (const concept of ['„Eisberg“-Modell', '"Eisberg"-Modell', '»Eisberg«-modell', 'Eisberg-Modell']) {
      assert.equal(findRateTarget([old(concept)], '„Eisberg“-Modell', { blockId: 1, blockTitle: 'T', projectId: 'p' })?.concept, concept);
    }
    assert.equal(findRateTarget([old('Eisberg')], 'Eisberg-Modell', { blockId: 1, blockTitle: 'T', projectId: 'p' }), null);
  });
  it('AZ-11 Satzteilung und ADHS-Prüfung', () => {
    for (const [a, z] of ['„“', '""', '»«', '‚‘', '›‹', '“”', '‘’'].map((p) => [...p])) {
      const text = `Er sagte: ${a}Gut.${z} Dann ging er. ${a}Z. B. so.${z} Ende.`;
      assert.deepEqual(sentencesOf(text), [`Er sagte: ${a}Gut.${z}`, 'Dann ging er.', `${a}Z. B. so.${z}`, 'Ende.'], a + z);
      assert.equal(splitSentences(text).join(''), text);
      assert.equal(keepToMaterial({ t: `Das heißt ${a}Fokus.${z} Bei ${a}ADHS${z} hilft das. Ende.` }, ['Fokus']).data.t, `Das heißt ${a}Fokus.${z} Ende.`);
    }
  });
});

describe('Messskript scripts/quotes-eval.mjs', () => {
  it('AZ-12 zählt abgebrochene Texte und falsche Zeichen, und höchstens zwölf Aufrufe', async () => {
    const { brokenIn, wrongMarks, PLAN, MAX_CALLS } = await import('../scripts/quotes-eval.mjs');
    assert.deepEqual(brokenIn({ a: ['Ganz »gut«.', 'Liegt »unter Wasser'], b: { c: 'Man nennt das ' } }).map(([p]) => p), ['a.1', 'b.c']);
    for (const bad of ['ein "gerades"', 'ein „offenes', 'ein zu“ viel', '»so«', '„so”', '‚so']) assert.equal(wrongMarks({ t: bad }).length, 1, bad);
    for (const good of ['„So ‚nicht‘ gemeint“ ist es.', "geht's", 'geht’s', 'Hans’ Buch', '24″']) assert.equal(wrongMarks({ t: good }).length, 0, good);
    assert.ok(PLAN.length <= MAX_CALLS && MAX_CALLS === 12);
  });
});
