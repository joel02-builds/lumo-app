/**
 * Zufallstester (tests/random/): die echte App in einem nachgestellten Browser gegen den echten Server, KI nachgestellt.
 * Hier läuft der kurze Teil mit festen Startwerten. Der lange Lauf ist ein eigener Befehl: npm run test:random
 *
 *   ZT-01 Gezielte Abläufe: Offene Fehler werden noch gefunden, behobene kommen nicht zurück (tests/random/cases.js).
 *   ZT-02 Zufällige Abläufe verletzen nur Regeln, zu denen ein offener Fall bekannt ist.
 *   ZT-03 Selbsttest: Zu jeder Regel gibt es einen absichtlich eingebauten Fehler, bei dem sie anschlägt.
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createTester, show } from './random/run.js';
import { AIMED_FROM, ANALYSIS_FROM, BOTH_FROM, CLOCK_FROM, MATERIAL_FROM, randomSteps, RENAME_FROM, STORAGE_FROM, WAIT_FROM } from './random/steps.js';
import { CASES, FAULTS } from './random/cases.js';
import { RULES } from './random/rules.js';

// Feste Startwerte 1 bis 200, dazu 60 aus der gezielten Reihe, 60 mit falscher Geräteuhr und 60, in denen die Gerätespeicher
// ausfallen, nacheinander oder zugleich, 30 rund um die Warteseite, 30 mit Fächern aus mehreren Dateien 40 mit gestörten Analysen und 40 mit umbenannten Fächern (steps.js); mit den gezielten Abläufen auch auf dem CI-Rechner in gut einer Minute
const seeds = (from, n) => Array.from({ length: n }, (_, i) => from + 1 + i);
const SEEDS = [...seeds(0, 200), ...seeds(AIMED_FROM, 60), ...seeds(CLOCK_FROM, 40), ...seeds(CLOCK_FROM + AIMED_FROM, 20), ...seeds(STORAGE_FROM, 40), ...seeds(BOTH_FROM, 20), ...seeds(WAIT_FROM, 30), ...seeds(MATERIAL_FROM, 30), ...seeds(RENAME_FROM, 40), ...seeds(ANALYSIS_FROM, 40)];
const text = (found) => found.map((v) => `${v.rule} (Schritt ${v.at}): ${v.detail}`).join('\n');

describe('Zufallstester', { concurrency: false }, () => {
  let tester;
  before(async () => { tester = await createTester(); });
  after(() => tester.stop());

  describe('ZT-01 gezielte Abläufe', () => {
    for (const { rule, name, steps, open } of CASES) {
      it(`${open ? 'noch offen' : 'behoben'}: ${name}`, async () => {
        const found = await tester.run(steps);
        if (open) assert.ok(found.some((v) => v.rule === rule), `Der Tester findet „${rule}“ nicht mehr. Behoben? Dann in cases.js „open: false“ setzen.\n${text(found)}`);
        else assert.deepEqual(found.filter((v) => v.rule === rule), [], text(found));
      });
    }
  });

  it(`ZT-02 ${SEEDS.length} zufällige Abläufe: keine unbekannte Regelverletzung`, async () => {
    const known = new Set(CASES.filter((c) => c.open).flatMap((c) => [c.rule, ...(c.also ?? [])]));
    for (const seed of SEEDS) {
      const steps = randomSteps(seed); const found = (await tester.run(steps)).filter((v) => !known.has(v.rule));
      if (found.length) assert.fail(`Startwert ${seed}:\n${text(found)}\nKürzester Ablauf: ${show(await tester.shrink(steps, found[0].rule))}`);
    }
    // Hat der Lauf wirklich etwas getan? Sonst wäre „nichts gefunden“ wertlos.
    for (const op of ['fach', 'pruefen', 'karte', 'karteikarten', 'karteLoeschen', 'fachLoeschen', 'wechseln', 'neuladen', 'tab', 'notiz', 'backup', 'einwilligung', 'uhr', 'speicher', 'material', 'analyse', 'umbenennen']) assert.ok(tester.did[op] > 0, `Schritt „${op}“ kam nie vor`);
    assert.ok(tester.answers[200] > 100, 'Der Abgleich mit dem Server lief nicht');
  });

  describe('ZT-03 Selbsttest', () => {
    it('jede Regel kommt vor', () => assert.deepEqual([...new Set(FAULTS.flatMap((f) => f.rules))].sort(), [...RULES].sort()));
    for (const { rules, patch, server = (real) => real, steps } of FAULTS) {
      it(`eingebauter Fehler wird gefunden: ${rules.join(', ')}`, async () => {
        const broken = await createTester({ patch, server: server(tester.server) });
        const found = await broken.run(steps); const hit = new Set(found.map((v) => v.rule));
        assert.deepEqual(rules.filter((r) => !hit.has(r)), [], `nicht gefunden, dafür:\n${text(found)}`);
      });
    }
  });
});
