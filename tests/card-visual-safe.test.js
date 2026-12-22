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
    comparison: [{ markers: [] }, { left_label: 'Links', right_label: 'Rechts', items: [] }, { items: ['', '  '] }],
    timeline: [{}, { items: [] }], cause_effect: [{}, { items: [] }], list: [{ title: 'Nur Titel' }, { items: [] }],
    process: [{}, { steps: [] }], analogy: [{ concept_label: 'Konzept', analogy_label: 'Bild' }],
    spectrum: [{ markers: [] }, { left_label: 'wenig', right_label: 'viel', markers: [] }, { markers: [{ position: 40 }] }],
  };
  for (const [type, list] of Object.entries(EMPTY)) {
    it(`${type} ohne Inhalt: kein Kasten`, () => {
      for (const visual_data of list) assert.equal(draw(safeVisual({ ...base, visual_type: type, visual_data })), '', JSON.stringify(visual_data));
    });
  }
  it('mit Inhalt bleibt jeder Typ sichtbar', () => {
    const FULL = {
      comparison: { items: ['x'] }, timeline: { items: ['x'] }, cause_effect: { items: ['x', 'y'] }, list: { items: ['x'] }, process: { steps: ['x'] },
      analogy: { analogy_description: 'x' }, spectrum: { markers: [{ label: 'x', position: 0 }] },
    };
    for (const [visual_type, visual_data] of Object.entries(FULL)) assert.match(draw(safeVisual({ ...base, visual_type, visual_data })), />x</, visual_type);
    assert.match(draw({ visual_type: 'spectrum', visual_data: { description: 'x', markers: [] } }), />x</);
  });
});
