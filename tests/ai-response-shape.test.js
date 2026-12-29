/**
 * Nr. 15: Eine leere oder fehlerhafte KI-Antwort darf keinen Bildschirm zum Absturz bringen.
 * Der Client (src/api/lumo.js) prüft die Form jeder Antwort (src/utils/aiResponse.js). Bei Fehlern
 * wirft er die ruhige Standardmeldung, mit der jeder Bildschirm schon seinen Fehlerweg hat.
 *
 * Die „echte Datenform“ kommt aus den JSON-Schemas des Servers (server/prompts.js), nicht aus
 * handgeschriebenen Beispielen: ändert sich ein Schema, ändert sich auch die gültige Probe.
 *
 *   Route                     Stelle, die die Antwort benutzt
 *   /api/analyze              App.jsx:440 → Reducer ANALYSIS_SUCCESS (blocks.map)
 *   /api/explain-chat         ExplainChatPhase.jsx:36, :97 (data.reply)
 *   /api/understanding-hint   CheckUnderstandingPhase.jsx:54, CardLearningPhase.jsx:328 (data.hint)
 *   /api/evaluate-understanding  CheckUnderstandingPhase.jsx:35 (goodPoints.length, uncertainPoints.length)
 *   /api/generate-cards       CardLearningPhase.jsx:179 (data.cards), CardVisual.jsx (items, steps, markers)
 *   gespeicherte Karten       savedCards.js getReusableCards (laufen nicht durch lumoApi)
 *   /api/evaluate-card-answer CardLearningPhase.jsx:283, :459, :554, :2062 (result.feedback)
 *   /api/generate-lernzettel  LernzettelScreen.jsx:179, LernzettelInline.jsx:107 (points.map)
 *   /api/reexplain            CardLearningPhase.jsx:1688 (result.reply)
 *   /api/explain-term         CardLearningPhase.jsx:537 (result.explanation)
 *   /api/generate-concept-map ConceptMapScreen.jsx:15 → ConceptMap.jsx (nodes, edges.map)
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as schemas from '../server/prompts.js';
import { lumoApi } from '../src/api/lumo.js';
import { requestLernzettel } from '../src/utils/lernzettelRequest.js';
import { getReusableCards } from '../src/utils/savedCards.js';

const CALM = 'Hier ist gerade etwas schiefgelaufen. Lass es uns nochmal versuchen.';

/** Eine gültige Probe nach einem JSON-Schema (alle Felder gefüllt). */
function sample(schema, key = '') {
  if (schema.enum) return schema.enum[0];
  switch (schema.type) {
    case 'object': return Object.fromEntries(Object.entries(schema.properties || {}).map(([k, v]) => [k, sample(v, k)]));
    case 'array': return [sample(schema.items || { type: 'string' }, key)];
    case 'integer': case 'number': return 1;
    case 'boolean': return true;
    default: return `Text ${key}`.trim();
  }
}

/** Bei Knoten und Kanten müssen die Verweise zusammenpassen, sonst ist die Probe selbst nicht stimmig. */
const conceptMap = () => {
  const s = sample(schemas.conceptMapSchema);
  s.nodes = [{ id: 'a', label: 'A', isCenter: true }, { id: 'b', label: 'B', isCenter: false }];
  s.edges = [{ from: 'a', to: 'b', label: 'führt zu' }];
  return s;
};

/** Das Ergebnis der Analyse steckt in der Antwort auf eine Nachfrage; ein kaputtes wird zur Meldung, nie zum halben Fach. */
async function askAnalysis() {
  const plain = globalThis.fetch;
  globalThis.fetch = async (...a) => { const body = await (await plain(...a)).json(); return new Response(JSON.stringify({ data: { state: 'done', long: false, order: {}, result: { status: 200, body } } }), { status: 200 }); };
  try {
    const job = await lumoApi.askAnalysis('n');
    if (job.error) throw job.error;
    return job.data;
  } finally { globalThis.fetch = plain; }
}
const ROUTES = [
  { name: 'askAnalysis', schema: schemas.analyzeSchema, call: askAnalysis },
  { name: 'explainChat', schema: schemas.explainChatSchema, call: () => lumoApi.explainChat({}) },
  { name: 'getUnderstandingHint', schema: schemas.understandingHintSchema, call: () => lumoApi.getUnderstandingHint({}) },
  { name: 'evaluateUnderstanding', schema: schemas.evaluateUnderstandingSchema, call: () => lumoApi.evaluateUnderstanding({}) },
  { name: 'generateCards', schema: schemas.cardSchema, call: () => lumoApi.generateCards({}) },
  { name: 'evaluateCardAnswer', schema: schemas.evaluateCardAnswerSchema, call: () => lumoApi.evaluateCardAnswer({}) },
  { name: 'generateLernzettel', schema: schemas.lernzettelSchema, call: () => lumoApi.generateLernzettel({ cards: [] }) },
  { name: 'reexplain', schema: schemas.reexplainSchema, call: () => lumoApi.reexplain({}) },
  { name: 'explainTerm', schema: schemas.termExplainSchema, call: () => lumoApi.explainTerm({}) },
  { name: 'generateConceptMap', schema: schemas.conceptMapSchema, valid: conceptMap, call: () => lumoApi.generateConceptMap({ cards: [] }) },
];

let calls = 0;
async function withAnswer(data, fn) {
  const orig = globalThis.fetch;
  globalThis.fetch = async () => { calls += 1; return new Response(JSON.stringify({ data }), { status: 200, headers: { 'Content-Type': 'application/json' } }); };
  try { return await fn(); } finally { globalThis.fetch = orig; }
}
const rejects = (answer, call) => withAnswer(answer, async () => {
  await assert.rejects(call(), (err) => {
    assert.equal(err.message, CALM, 'ruhige Meldung statt technischem Text');
    return true;
  });
});

describe('gültige Antwort in echter Datenform kommt durch', () => {
  for (const r of ROUTES) {
    it(r.name, async () => {
      const valid = (r.valid || (() => sample(r.schema)))();
      const got = await withAnswer(valid, r.call);
      assert.ok(got && typeof got === 'object');
      for (const key of Object.keys(valid)) assert.ok(key in got, `Feld ${key} bleibt erhalten`);
    });
  }
});

describe('leere oder fehlende Antwort wird ruhig abgefangen', () => {
  for (const r of ROUTES) {
    for (const [label, answer] of [['fehlt (null)', null], ['leeres Objekt', {}], ['Text statt Objekt', 'Hallo'], ['Liste statt Objekt', []]]) {
      it(`${r.name}: ${label}`, () => rejects(answer, r.call));
    }
  }
});

describe('Einzelne Felder fehlen oder sind leer', () => {
  const v = (route) => (route.valid || (() => sample(route.schema)))();
  const by = (name) => ROUTES.find((r) => r.name === name);

  it('Lernzettel ohne Punkte, mit leerer Punkteliste, mit unvollständigem Punkt', async () => {
    const base = v(by('generateLernzettel'));
    for (const bad of [{ title: 'T', merksatz: 'M' }, { ...base, points: [] }, { ...base, points: [{ keyword: 'nur Stichwort' }] }, { ...base, points: null }]) {
      await rejects(bad, by('generateLernzettel').call);
    }
  });

  it('Lernzettel ohne Titel oder Merksatz bleibt brauchbar (Standardwerte)', async () => {
    const base = v(by('generateLernzettel'));
    const got = await withAnswer({ points: base.points }, by('generateLernzettel').call);
    assert.equal(got.title, '');
    assert.equal(got.merksatz, '');
  });

  it('Zusammenfassung: unbekannter Status ist Fehler, fehlende Listen werden leer (nichts erfunden)', async () => {
    const base = v(by('evaluateUnderstanding'));
    await rejects({ ...base, status: 'super' }, by('evaluateUnderstanding').call);
    await rejects({ ...base, status: undefined }, by('evaluateUnderstanding').call);
    const got = await withAnswer({ status: 'unsicher' }, by('evaluateUnderstanding').call);
    assert.deepEqual([got.goodPoints, got.uncertainPoints, got.misconceptions, got.summaryText], [[], [], [], '']);
  });

  it('Karten: leere Liste und Karten ohne Pflichtfelder sind Fehler, gültige bleiben', async () => {
    const base = v(by('generateCards'));
    await rejects({ cards: [] }, by('generateCards').call);
    await rejects({ cards: [{ concept: 'nur Begriff' }, null] }, by('generateCards').call);
    const got = await withAnswer({ cards: [{ concept: 'nur Begriff' }, base.cards[0]] }, by('generateCards').call);
    assert.equal(got.cards.length, 1);
  });

  it('Begriff, Hinweis, Antwort, Erklärung: leerer Text ist Fehler', async () => {
    await rejects({ explanation: '  ' }, by('explainTerm').call);
    await rejects({ hint: '' }, by('getUnderstandingHint').call);
    await rejects({ reply: 3 }, by('reexplain').call);
    await rejects({ reply: null }, by('explainChat').call);
  });

  it('Bewertung einer Karte ohne Rückmeldung ist Fehler, nie „gut“', async () => {
    await rejects({ isGood: true, verdict: 'stimmt', unknownTerms: [], misconception: '' }, by('evaluateCardAnswer').call);
  });

  it('Bewertung einer Karte ohne gültiges Urteil ist Fehler (sonst stünde still „noch nicht ganz“)', async () => {
    const base = v(by('evaluateCardAnswer'));
    await rejects({ feedback: 'Nur Text.' }, by('evaluateCardAnswer').call);
    await rejects({ ...base, verdict: 'super', isGood: 'ja' }, by('evaluateCardAnswer').call);
    // Eines von beiden reicht, so wie cardVerdict.js es liest.
    await withAnswer({ feedback: 'ok', isGood: true }, by('evaluateCardAnswer').call);
    await withAnswer({ feedback: 'ok', verdict: 'teilweise' }, by('evaluateCardAnswer').call);
  });

  it('Bild-Daten einer Karte: falsche Typen fallen weg, die Karte bleibt', async () => {
    const card = v(by('generateCards')).cards[0];
    const broken = [
      { ...card, visual_type: 'comparison', visual_data: { items: 'ein Text', left_label: 'A' } },
      { ...card, visual_type: 'spectrum', visual_data: { markers: [null, { label: 'x', position: 40 }, 'y'] } },
      { ...card, visual_type: 'process', visual_data: { steps: [{ a: 1 }, 'Schritt 1', null] } },
      { ...card, visual_type: 'list', visual_data: 'Text statt Objekt' },
    ];
    const got = await withAnswer({ cards: broken }, by('generateCards').call);
    assert.equal(got.cards.length, 4);
    assert.deepEqual(got.cards[0].visual_data.items, []);
    assert.equal(got.cards[0].visual_data.left_label, 'A');
    assert.deepEqual(got.cards[1].visual_data.markers, [{ label: 'x', position: 40 }]);
    assert.deepEqual(got.cards[2].visual_data.steps, ['Schritt 1']);
    assert.equal(got.cards[3].visual_type, 'none');
  });

  it('Bild-Daten in Ordnung: dieselbe Karte, nichts kopiert', async () => {
    const good = v(by('generateCards'));
    const same = { ...good.cards[0], visual_type: 'list', visual_data: { items: ['a', 'b'], title: 'T' } };
    const got = await withAnswer({ cards: [same] }, by('generateCards').call);
    assert.deepEqual(got.cards[0], same);
  });

  it('gespeicherte Karten: Bild-Daten werden abgesichert, vollständige Karten bleiben dieselbe Liste', () => {
    const card = { concept: 'a', explanation: 'b', question: 'c' };
    const clean = [{ ...card, visual_type: 'list', visual_data: { items: ['x'] } }, card];
    assert.equal(getReusableCards({ cards: clean }), clean, 'nichts zu ändern: gleiche Liste');
    const stored = [{ ...card, visual_type: 'spectrum', visual_data: { markers: [null] } }];
    const got = getReusableCards({ cards: stored });
    assert.deepEqual(got[0].visual_data.markers, []);
    assert.deepEqual(stored[0].visual_data.markers, [null], 'der Speicherstand selbst bleibt unberührt');
    assert.equal(getReusableCards({ cards: [{ concept: 'a' }] }), null, 'unvollständige Karten: neu erzeugen');
  });

  it('Zusammenhangskarte: ohne Knoten Fehler, Kanten zu unbekannten Knoten fallen weg', async () => {
    await rejects({ nodes: [], edges: [] }, by('generateConceptMap').call);
    await rejects({ edges: [] }, by('generateConceptMap').call);
    const got = await withAnswer({ nodes: conceptMap().nodes, edges: [{ from: 'a', to: 'zzz', label: 'x' }, ...conceptMap().edges] }, by('generateConceptMap').call);
    assert.equal(got.edges.length, 1);
    const noEdges = await withAnswer({ nodes: conceptMap().nodes }, by('generateConceptMap').call);
    assert.deepEqual(noEdges.edges, []);
  });

  it('Analyse ohne Blöcke oder mit Blöcken ohne Titel/Inhalt ist Fehler', async () => {
    const base = v(by('askAnalysis'));
    await rejects({ ...base, blocks: [] }, by('askAnalysis').call);
    await rejects({ ...base, blocks: undefined }, by('askAnalysis').call);
    await rejects({ ...base, blocks: [{ id: 1 }] }, by('askAnalysis').call);
  });
});

describe('Lernzettel-Speicher merkt sich keine fehlerhafte Antwort', () => {
  it('nach einer leeren Antwort gibt es beim nächsten Versuch eine neue Anfrage', async () => {
    const payload = { blockTitle: 'Zellen', blockContent: 'x', cards: [], goalType: 'understand' };
    const before = calls;
    await assert.rejects(withAnswer({}, () => requestLernzettel(payload)));
    const good = sample(schemas.lernzettelSchema);
    const got = await withAnswer(good, () => requestLernzettel(payload));
    assert.equal(calls - before, 2);
    assert.ok(got.points.length > 0);
  });
});
