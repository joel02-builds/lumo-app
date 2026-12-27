/**
 * Vorlesen und Diktieren in Browsern, denen die Schnittstelle fehlt (z. B. Web-Ansichten in anderen Apps auf Android).
 * Vorher: Ohne speechSynthesis stürzten die Karteikarten beim Wechsel zur nächsten Karte ab („Etwas ist schiefgelaufen“).
 * Jetzt: Es stürzt nichts ab, und der Knopf „Vorlesen“ ist überall weg. Die echte App läuft im nachgebauten Browser.
 */
import { after, afterEach, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createTester } from './random/run.js';

/** Eine Sprachausgabe, die mitschreibt. */
const voice = () => {
  const said = []; let stops = 0;
  return { said, stops: () => stops, speechSynthesis: { cancel() { stops += 1; }, speak(u) { said.push(u.text); u.onstart?.(); }, getVoices: () => [{ lang: 'de-DE' }] },
    SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } } };
};
const working = () => { const { said, stops, ...api } = voice(); return api; };
const MISSING = { 'ganz ohne Schnittstelle': {}, 'Schnittstelle leer': { speechSynthesis: undefined, SpeechSynthesisUtterance: undefined },
  'nur die Hälfte (kein SpeechSynthesisUtterance)': { speechSynthesis: working().speechSynthesis }, 'nur die Hälfte (kein speechSynthesis)': { SpeechSynthesisUtterance: working().SpeechSynthesisUtterance } };

describe('Vorlesen und Diktieren', { concurrency: false }, () => {
  let tester, world, u;
  before(async () => { tester = await createTester(); });
  after(() => tester.stop());
  afterEach(() => { const { problems } = world; world.destroy(); assert.deepEqual(problems, []); });

  let seed = 0;
  const run = (op, params = {}) => u.run({ op, seed: ++seed, ...params });
  const screen = () => u.front.screen;
  const tap = async (want, ms = 400) => { const button = screen().find(want).at(-1); assert.ok(button, `Knopf „${want}“ fehlt`); screen().press(button); await world.advance(ms); };
  // Nur zählen, nie ganze Knöpfe vergleichen: assert druckte im Fehlerfall die ganze Seite aus.
  const readers = () => screen().buttons().filter((b) => /Vorlesen|Stopp/.test(`${b.label} ${b.attrs.title ?? ''} ${b.textContent}`));
  const calm = () => { assert.deepEqual(world.problems, []); assert.doesNotMatch(screen().text(), /schiefgelaufen/); };
  const open = async (speech) => { ({ world, u } = await tester.open({ speech })); };
  /** Ein Block ist geschafft, seine Karteikarten sind fällig und offen auf dem Bildschirm. */
  const flashcards = async () => {
    await run('fach', { m: 1, n: 1, then: 'ansehen' }); await run('pruefen', { b: 0, qs: [2, 2], unsicher: true }); await world.advance(20000); u.sync(); await run('tage', { n: 5 });
    await run('karteikarten', { n: 0, q: 2 }); assert.match(screen().text(), /Karteikarten↓ Export/);
  };

  for (const [name, speech] of Object.entries(MISSING)) {
    it(`SP-01 Karteikarten, ${name}: kein Knopf, kein Absturz, jede Bewertung zählt`, async () => {
      await open(speech); await flashcards();
      assert.equal(readers().length, 0); calm();
      await run('karteikarten', { n: 1, q: 2 }); calm(); assert.equal(readers().length, 0); // die nächste Karte: Die vorige räumt auf
      await tap('lumo'); calm();
      assert.equal(JSON.parse(world.store.get('lumo_project')).flashcards.reduce((n, c) => n + (c.fsrs?.reps ?? 0), 0), 1);
    });
    it(`SP-02 Lernkarten, ${name}: im Menü fehlt nur „Vorlesen“, die Runde läuft weiter`, async () => {
      await open(speech); await run('fach', { m: 1, n: 1, then: 'starten' }); await run('lernen', { b: 0 });
      await tap('Mehr Optionen'); assert.equal(readers().length, 0); assert.ok(screen().has(/^Notiz hinzufügen/)); await tap('Mehr Optionen');
      await run('pruefen', { b: 0, qs: [2, 2], unsicher: false }); calm();
      assert.equal(JSON.parse(world.store.get('lumo_project')).blocks[0].status, 'completed');
    });
  }

  it('SP-03 mit Schnittstelle: Beide Stellen lesen vor, ein zweiter Tipp und die nächste Karte beenden es', async () => {
    const speech = voice(); await open(speech); await flashcards();
    assert.equal(readers().length, 1); screen().press(readers()[0]); await world.advance(100);
    assert.equal(speech.said.length, 1); assert.match(speech.said[0], /^Frage: /);
    const before = speech.stops(); screen().press(readers()[0]); await world.advance(100);
    assert.equal(speech.said.length, 1, 'zweiter Tipp: Stopp'); assert.ok(speech.stops() > before);
    const next = speech.stops(); await run('karteikarten', { n: 1, q: 2 }); assert.ok(speech.stops() > next, 'die nächste Karte beendet die Ausgabe'); calm();

    await run('fach', { m: 2, n: 1, then: 'starten' }); await run('lernen', { b: 0 });
    await tap('Mehr Optionen'); await tap(/^Vorlesen/); assert.equal(speech.said.length, 2); calm();
    await tap('Mehr Optionen'); assert.match(readers()[0].textContent, /Stoppen/); await tap(/^Stoppen/); await tap('Mehr Optionen'); assert.match(readers()[0].textContent, /Vorlesen/); calm();
  });

  it('SP-05 Spracheingabe: Ohne Schnittstelle kein Mikrofon-Knopf und kein Absturz, mit ihr einer an beiden Stellen', async () => {
    const mic = () => screen().buttons().filter((b) => /einsprechen|Aufnahme/.test(`${b.label} ${b.attrs.title ?? ''}`)).length;
    for (const [speech, count] of [[{}, 0], [{ SpeechRecognition: undefined, webkitSpeechRecognition: undefined }, 0], [{ webkitSpeechRecognition: class { start() {} stop() {} } }, 1]]) {
      if (world) world.destroy();
      await open(speech); await run('fach', { m: 1, n: 1, then: 'starten' });
      await run('fragen', { b: 0, weiter: true }); assert.equal(mic(), count, 'frei nachfragen'); calm();
      await run('neuladen'); await run('karte', { b: 0, q: 2 }); await run('karte', { b: 0, q: 2 }); await run('lernen', { b: 0 });
      for (let i = 0; i < 40 && !(screen().has('Pause machen') && !screen().has('Pause')); i++) { await run('karte', { b: 0, q: 2 }); await run('lernen', { b: 0 }); }
      assert.equal(mic(), count, 'Abschlussfrage'); calm();
    }
  });

  it('SP-04 Browser ohne Stimmenliste: liest trotzdem vor', async () => {
    const speech = voice(); speech.speechSynthesis.getVoices = () => undefined; await open(speech); await flashcards();
    screen().press(readers()[0]); await world.advance(100); assert.equal(speech.said.length, 1); calm();
  });
});
