/**
 * Vollständige Kurzfassung (Dez 2026) – ohne Netz, ohne KI-Kosten. Ob sich das Modell daran hält, zeigt nur die Messung.
 * ───────────────────────────────────────────────────────────────────────
 *   VK-01  Analyse: content ist eine Stoffsammlung, die 3-Sätze-Grenze der Persona gilt dort nicht, keine eigenen Begriffserklärungen
 *   VK-02  Kein Prompt verlangt Aussagen über Prüfungen oder Wichtigkeit, bei keinem Ziel und auch nicht im Sprint
 *   VK-03  Sprint bleibt kurz, Einschränkungen und „nur Stoff“ gelten auch dort
 *   VK-04  Inhaltsregeln: Einschränkungen, Zeitspannen, Wertungen, Halbsatz für Fachbegriffe
 *   VK-05  Karten: Verbindungen und Zeitstrahl nur, wenn der Block sie nennt
 *   VK-06  Bewertung am Blockende: falsch Genanntes ist keine Lücke, bleibt aber zum Wiederholen da (Karteikarte, Lernstand)
 *   VK-07  Der ganze Blockinhalt erreicht den Karteikarten-Aufruf
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as prompts from '../server/prompts.js';
import { flashcardUserContent, MAX_CONTEXT_CHARS } from '../server/flashcardPrompt.js';
import { openPoints } from '../src/utils/openPoints.js';
import { appReducer, createInitialState } from '../src/state/appReducer.js';

const GOALS = ['exam', 'homework', 'understand'];
const analyses = GOALS.flatMap((g) => [false, true].map((s) => [`Analyse ${g}${s ? ' Sprint' : ''}`, prompts.getAnalyzeSystem(g, s)]));
const all = [...analyses, ...GOALS.flatMap((g) => ['bad', 'okay', 'good'].map((m) => [`Karten ${g}/${m}`, prompts.getCardSystem(g, m, 'connections')])), ...GOALS.map((g) => [`Lernzettel ${g}`, prompts.getLernzettelSystem(g)]),
  ...Object.entries(prompts).filter(([k, v]) => typeof v === 'string' && /_SYSTEM/.test(k))];

describe('Vollständige Kurzfassung', () => {
  it('VK-01 content: vollständig, eigene Regeln, Begriffe nur wie im Material', () => {
    for (const [name, text] of analyses) {
      assert.match(text, /jede Kernaussage des Materials zu diesem Block, mit allem, was zu ihr gehört: Bedingungen, Ausnahmen, Zahlen/, name);
      assert.match(text, /auch nicht die Grenze von 3 Sätzen/, name); assert.match(text, /Höchstens etwa 150 Wörter je Block/, name);
      assert.match(text, /nie eine Bedingung, eine Ausnahme oder einen Zwischenschritt/, name); assert.match(text, /bleibt er hier ohne Erklärung stehen/, name);
      assert.doesNotMatch(text, /2-6 Sätze|kompakten Zusammenfassung|Erkläre breiter/, name);
    }
  });
  it('VK-02 keine Prüfungshinweise und keine Aufforderung dazu', () => {
    for (const [name, text] of all) assert.doesNotMatch(text, /[Pp]rüfungsrelevan|klausurrelevan|abprüfbar|Was kommt in Prüfungen|geprüft werden könnte|markiere, was|Betone/, name);
    for (const [name, text] of all) if (!/YOUTUBE/.test(name)) assert.match(text, /Was in Prüfungen drankommt oder besonders wichtig ist, weißt du nicht/, name);
  });
  it('VK-03 Sprint', () => {
    for (const g of GOALS) {
      const text = prompts.getAnalyzeSystem(g, true); assert.match(text, /nur die 3-4 wichtigsten Kernaussagen/); assert.match(text, /gelten im Sprint nicht/);
      assert.match(text, /Jede davon steht mit ihrer Bedingung, ihrer Ausnahme und ihrer Zahl da/); assert.match(text, /Auch im Sprint steht in 'content' nur Stoff/);
      assert.doesNotMatch(prompts.getAnalyzeSystem(g), /SPRINT|Sprint/);
    }
  });
  it('VK-04 Inhaltsregeln', () => {
    const r = prompts.CONTENT_RULES;
    assert.match(r, /Aus »wenig« wird nicht »kein«, aus »meist« nicht »immer«/); assert.match(r, /Zeitspannen behalten ihren Anfang und ihr Ende/); assert.match(r, /Keine Wertungen/);
    assert.match(r, /in einem Halbsatz sagen, was das Wort bedeutet: nur die gesicherte, übliche Bedeutung, sonst nichts/); assert.doesNotMatch(prompts.LUMO_PERSONA, /Ursache → Wirkung/);
  });
  it('VK-05 Karten', () => {
    assert.match(prompts.CARD_SYSTEM, /nur, wenn der Block genau diese Verbindung nennt/); assert.match(prompts.CARD_SYSTEM, /der Block sie für jeden Eintrag eindeutig nennt/);
    assert.match(prompts.CARD_SYSTEM, /Kein Nachsatz, der einordnet oder bewertet/);
  });
  it('VK-06 falsch Genanntes: keine Lücke, aber noch offen', () => {
    const text = prompts.EVALUATE_UNDERSTANDING_SYSTEM; assert.match(text, /dann fehlt es nicht: Es gehört allein in misconceptions/); assert.match(text, /Derselbe Punkt steht nie in beiden Listen/);
    assert.match(prompts.FLASHCARD_SYSTEM, /Die falsche Annahme steht nicht auf der Karte/);
    assert.deepEqual(openPoints({ uncertainPoints: ['A'], misconceptions: ['B'] }), ['A', 'B']);
    for (const old of [{ uncertainPoints: ['A'] }, { uncertainPoints: ['A'], misconceptions: null }]) assert.deepEqual(openPoints(old), ['A'], 'ohne das Feld wie bisher');
    for (const none of [null, undefined, {}]) assert.deepEqual(openPoints(none), []);
    const state = createInitialState({ blocks: [{ id: 1, title: 'B', content: 'x', status: 'in-progress' }], recommendedOrder: [1] });
    const done = appReducer(state, { type: 'BLOCK_FINISHED', blockId: 1, status: 'grosse_luecken', goodPoints: [], uncertainPoints: [], misconceptions: ['Du hast X angenommen. Tatsächlich ist es Y.'] });
    assert.deepEqual(done.blocks[0].uncertainPoints, ['Du hast X angenommen. Tatsächlich ist es Y.']); assert.ok(!('misconceptions' in done.blocks[0]), 'kein neues gespeichertes Feld');
  });
  it('VK-07 Karteikarten bekommen den ganzen Block', () => {
    const content = `${'Ein Satz mit ungefähr sechs Wörtern. '.repeat(40)}Letzte Bedingung.`; assert.ok(content.length > 1200 && content.length < MAX_CONTEXT_CHARS);
    assert.ok(flashcardUserContent({ blockTitle: 'T', uncertainConcepts: ['L'], blockContent: content }).endsWith('Letzte Bedingung.'));
    assert.equal(flashcardUserContent({ blockTitle: 'T', uncertainConcepts: ['L'], blockContent: 'kurz' }), 'Block: T\nNoch unsichere Konzepte:\n1. L\nKontext: kurz', 'kurze Blöcke wie bisher');
  });
});
