/**
 * Nr. 15, Bilder auf Karten: CardVisual.jsx wird wirklich gezeichnet (react-dom/server, ohne DOM),
 * einmal mit den rohen fehlerhaften Bild-Daten (stürzt ab) und einmal nach safeVisual (zeichnet).
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { renderToString } from 'react-dom/server';
import { createElement } from 'react';

const root = fileURLToPath(new URL('..', import.meta.url));
let vite, CardVisual, safeVisual;
before(async () => {
  vite = await createServer({ configFile: false, root, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
  ({ default: CardVisual } = await vite.ssrLoadModule('/src/components/CardVisual.jsx'));
  ({ safeVisual } = await vite.ssrLoadModule('/src/utils/aiResponse.js'));
});
after(() => vite.close());

const draw = (c) => renderToString(createElement(CardVisual, { visual_type: c.visual_type, visual_data: c.visual_data, subjectColor: '#D4A843' }));
const base = { concept: 'a', explanation: 'b', question: 'c' };
const CASES = {
  'Spektrum mit leerem Eintrag': { ...base, visual_type: 'spectrum', visual_data: { markers: [null, { label: 'x', position: 40 }] } },
  'Spektrum mit Text statt Liste': { ...base, visual_type: 'spectrum', visual_data: { markers: 'viel' } },
  'Vergleich mit Text statt Liste': { ...base, visual_type: 'comparison', visual_data: { items: 'ein Text' } },
  'Ablauf mit Objekten als Schritten': { ...base, visual_type: 'process', visual_data: { steps: [{ a: 1 }, 'Schritt 1'] } },
  'Zeitleiste mit Objekt als Eintrag': { ...base, visual_type: 'timeline', visual_data: { items: [{ a: 1 }, 'Früher'] } },
};

describe('Bilder auf Karten', () => {
  for (const [name, card] of Object.entries(CASES)) {
    it(`${name}: roh stürzt ab, nach safeVisual wird gezeichnet`, () => {
      assert.throws(() => draw(card), undefined, 'Vorbedingung: ohne Absicherung bricht das Zeichnen ab');
      assert.doesNotThrow(() => draw(safeVisual(card)));
    });
  }
  it('gültige Bild-Daten zeichnen wie vorher', () => {
    const ok = { ...base, visual_type: 'list', visual_data: { title: 'T', items: ['a', 'b'] } };
    assert.equal(draw(safeVisual(ok)), draw(ok));
  });
  // Live 22.12.2026: "comparison" nur mit leeren markers – es stand ein Kasten mit „A“ und „B“ ohne Inhalt da.
  const EMPTY = {
    comparison: [{ markers: [] }, { left_label: 'Links', right_label: 'Rechts', items: [] }, { items: ['', '  '] },
      // Fehlt eine Seite, gibt es keinen Vergleich, auch nicht mit items daneben
      { left_label: 'L', right_label: 'R', left_items: ['x'] }, { left_items: [], right_items: ['x'] }, { left_items: ['x'], right_items: ['', 7] }, { items: ['a', 'b'], left_items: ['x'] }],
    timeline: [{}, { items: [] }], cause_effect: [{}, { items: [] }], list: [{ title: 'Nur Titel' }, { items: [] }],
    process: [{}, { steps: [] }], analogy: [{ concept_label: 'Konzept', analogy_label: 'Bild' }],
    spectrum: [{ markers: [] }, { left_label: 'wenig', right_label: 'viel', markers: [] }, { markers: [{ position: 40 }] }],
  };
  for (const [type, list] of Object.entries(EMPTY)) {
    it(`${type} ohne Inhalt: kein Kasten`, () => {
      for (const visual_data of list) assert.equal(draw(safeVisual({ ...base, visual_type: type, visual_data })), '', JSON.stringify(visual_data));
    });
  }
  const p = (html) => [...html.matchAll(/<p[^>]*>(.*?)<\/p>/g)].map((m) => m[1].replace(/<!-- -->/g, ''));
  it('Vergleich mit Punkten je Seite: links nur links, rechts nur rechts, höchstens 3 je Seite', () => {
    const visual_data = { left_label: 'Alpen', right_label: 'Antarktis', left_items: ['meist 10 bis 20 Jahre'], right_items: ['mehr als 100 Jahre', 'stellenweise mehr als 1000', 'r3', 'r4'], markers: [] };
    const c = safeVisual({ ...base, visual_type: 'comparison', visual_data });
    assert.deepEqual(p(draw(c)), ['Alpen', '•\u00a0meist 10 bis 20 Jahre', 'Antarktis', '•\u00a0mehr als 100 Jahre', '•\u00a0stellenweise mehr als 1000', '•\u00a0r3']);
    assert.equal(visual_data.right_items.length, 4, 'die Eingabe bleibt unberührt');
    assert.throws(() => draw({ visual_type: 'comparison', visual_data: { left_items: 'Text', right_items: ['x'] } }), undefined, 'Vorbedingung: roh bricht das Zeichnen ab');
    assert.equal(draw(safeVisual({ ...base, visual_type: 'comparison', visual_data: { left_items: 'Text', right_items: ['x'] } })), '');
  });
  it('Vergleich auf alten Karten (items): Aufteilung wie bisher, dieselbe Karte', () => {
    for (const [items, want] of [[['a', 'b', 'c'], ['A', '• a', '• b', 'B', '• c']], [['a', 'b'], ['A', '• a', 'B', '• b']], [['a'], ['A', '• a', 'B']]]) {
      const old = { ...base, visual_type: 'comparison', visual_data: { items } };
      assert.equal(safeVisual(old), old); assert.deepEqual(p(draw(old)), want);
    }
  });
  it('mit Inhalt bleibt jeder Typ sichtbar', () => {
    const FULL = {
      comparison: { items: ['x'] }, timeline: { items: ['x'] }, cause_effect: { items: ['x', 'y'] }, list: { items: ['x'] }, process: { steps: ['x'] },
      analogy: { analogy_description: 'x' }, spectrum: { markers: [{ label: 'x', position: 0 }] },
    };
    for (const [visual_type, visual_data] of Object.entries(FULL)) assert.match(draw(safeVisual({ ...base, visual_type, visual_data })), />x</, visual_type);
    assert.match(draw({ visual_type: 'spectrum', visual_data: { description: 'x', markers: [] } }), />x</);
  });
});

describe('Felder der Bilder im KI-Schema', () => {
  // Das Modell schreibt optionale Felder in der Reihenfolge des Schemas und kann nicht zurück. Was der Prompt je Typ verlangt,
  // muss darum in derselben Reihenfolge im Schema stehen, sonst bleibt ein Feld immer leer (so war es bei comparison mit items).
  it('jeder Typ: Reihenfolge im Prompt = Reihenfolge im Schema', async () => {
    const { cardSchema, CARD_SYSTEM } = await import('../server/prompts.js');
    const card = cardSchema.properties.cards.items.properties; const order = Object.keys(card.visual_data.properties); const seen = {};
    for (const [, type, line] of CARD_SYSTEM.matchAll(/- visual_type: '(\w+)'(.*)/g)) {
      const named = line.match(/visual_data: \{(.*)\}/)?.[1] ?? '';
      seen[type] = [...named.replace(/\[[^\]]*\]|'[^']*'/g, '').matchAll(/\w+/g)].map((m) => m[0]);
      const at = seen[type].map((f) => order.indexOf(f));
      assert.ok(at.every((x, i) => x >= 0 && (i === 0 || x > at[i - 1])), `${type}: ${seen[type]}`);
    }
    assert.deepEqual(Object.keys(seen).sort(), [...card.visual_type.enum].sort());
    assert.deepEqual(seen.comparison, ['left_label', 'right_label', 'left_items', 'right_items']);
  });
});
