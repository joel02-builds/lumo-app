/**
 * Material hochladen (Prüfung vom 28.12.2026, Funde 1 bis 5): echte App im nachgestellten Browser gegen den echten Server, KI nachgestellt.
 *   MU-01  PDFs gehen genau einmal hinaus, und alles, was das Formular annimmt, bleibt unter dem 10-MB-Limit des Servers
 *   MU-02  Der Text entsteht erst beim Absenden: Textfeld und alle noch gelisteten TXT. Nichts fällt still weg, Entferntes geht nie mit
 *   MU-03  Höchstens 50 Seiten für alle PDFs zusammen, im Browser und auf dem Server
 *   MU-04  Leere TXT, Windows-Zeichensatz, Material ohne Inhalt: ruhige Meldung, kein KI-Aufruf
 *   MU-06  Material ohne lesbaren Lernstoff (leere Seiten): Die KI gibt eine leere Blockliste zurück, Lumo sagt es ruhig und erfindet nichts
 *   MU-05  „Zurück“ und jeder KI-Fehler führen ins gefüllte Formular; Neuladen während der Analyse sagt, was war; nichts davon wird gespeichert
 * „gerade viel los“ statt Tagespause: tests/ai-budget.test.js, AB-09 bis AB-11.
 */
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createTester } from './random/run.js';
import { fileOf } from './random/browser.js';

const MB = 1024 * 1024;
const BODY_LIMIT = 10 * MB; // express.json({ limit: '10mb' }) an /api/analyze
const GO = 'Jetzt analysieren →';
const READY = 'Alle Blöcke ansehen →';
const BACK = /^(← )?Zurück$/;
/** Ein PDF mit so vielen Seiten und (ungefähr) so vielen Bytes. Jedes hat einen anderen Inhalt. */
let made = 0;
const pdf = (pages, bytes = 0) => {
  const text = `%PDF-1.4\n% ${made += 1}\n${Array.from({ length: pages }, (_, i) => `${i + 1} 0 obj\n<< /Type /Page >>\nendobj\n`).join('')}`;
  return Buffer.concat([Buffer.from(text), Buffer.alloc(Math.max(0, Math.floor(bytes) - text.length), 'x')]);
};
const words = (label, n = 120) => Array.from({ length: n }, (_, i) => `${label}${i}`).join(' ');
/** Windows-1252, wie der Editor es als „ANSI“ speichert: „ü“ ist ein Byte, „–“ und „€“ auch. */
const windows = (text) => Buffer.from([...text].map((c) => ({ '€': 0x80, '„': 0x84, '“': 0x93, '–': 0x96 }[c] ?? c.charCodeAt(0))));

describe('Material hochladen', { concurrency: false }, () => {
  let tester; let sent; let real;
  before(async () => {
    tester = await createTester(); real = tester.server.request;
    tester.server.request = (path, options) => { // was wirklich hinausgeht
      if (path === '/api/analyze') sent.push({ bytes: Buffer.byteLength(options.body), ...JSON.parse(options.body) });
      return real(path, options);
    };
  });
  after(() => tester.stop());
  beforeEach(() => { sent = []; });

  /** Ein frischer Browser am Formular, dazu die Handgriffe. */
  async function open() {
    const { world, u } = await tester.open(); const s = () => u.front.screen; const doc = () => u.front.page.document;
    const tap = async (label, ms = 400) => { const b = s().find(label).at(-1); assert.ok(b, `Knopf „${label}“ fehlt: ${s().text().slice(-400)}`); s().press(b); await world.advance(ms); };
    const field = (test) => s().fields().filter(test).at(-1);
    return {
      world, u, tap,
      text: () => s().text(), has: (label) => s().has(label),
      /** Das Formular steht wirklich vorn (die Schritte des Einstiegs sind alle gleichzeitig im Dokument, nur einer ist „active“). */
      inForm: () => / active/.test(doc().getElementById('ob-form')?.attrs.class ?? ''),
      files: () => doc().querySelectorAll('span').filter((e) => e.attrs.class === 'ob-file-name').map((e) => e.textContent),
      typed: () => field((f) => f.localName === 'textarea')?.value ?? null,
      topic: () => field((f) => /Neurobiologie/.test(f.label))?.value ?? null,
      name: async (value) => { s().type(field((f) => /Neurobiologie/.test(f.label)), value); await world.advance(50); },
      write: async (value) => { const f = field((x) => x.localName === 'textarea'); assert.ok(f, 'Textfeld fehlt'); s().type(f, value); await world.advance(50); },
      add: async (...files) => { const f = field((x) => x.type === 'file'); f.value = 'C:\\fakepath\\x'; s().change(f, { files }); await world.advance(300); return f; },
      remove: async (name) => { const row = doc().querySelectorAll('div').find((e) => e.attrs.class === 'ob-file-item' && e.textContent.includes(name)); s().press(row.find((e) => e.localName === 'button')[0]); await world.advance(100); },
      /** Absenden bis zur Analyse; wartet auf die Antwort. */
      send: async (ms = 30000) => { await tap(GO); await tap('Jetzt loslegen →', ms); },
    };
  }
  const run = (name, fn) => it(name, async () => { const page = await open(); try { await fn(page); assert.deepEqual(page.world.problems.map((p) => p.detail), []); } finally { page.world.destroy(); } });

  describe('MU-01 jede Datei geht einmal hinaus und passt', () => {
    const LONG = 'Übung „äöü“ – '.repeat(4000); // 56.000 Zeichen, viele davon zwei oder drei Bytes
    for (const [name, files, typed] of [
      ['PDF mit 1 MB', [['a.pdf', pdf(3, MB)]]],
      ['PDF mit 3 MB', [['a.pdf', pdf(3, 3 * MB)]]],
      ['PDF mit 6,9 MB', [['a.pdf', pdf(3, 6.9 * MB)]]],
      ['drei PDFs, zusammen 6,9 MB', [['a.pdf', pdf(3, 2.3 * MB)], ['b.pdf', pdf(3, 2.3 * MB)], ['c.pdf', pdf(3, 2.3 * MB)]]],
      ['PDF, TXT und eingefügter Text bis an die Grenze', [['a.pdf', pdf(3, 6.9 * MB)], ['b.txt', LONG]], LONG],
      ['nur TXT, 6,9 MB', [['b.txt', 'ü'.repeat(6.9 * MB / 2)]]],
    ]) {
      run(name, async (p) => {
        if (typed) await p.write(typed);
        await p.add(...files.map(([n, content]) => fileOf(n, content)));
        assert.deepEqual(p.files(), files.map(([n]) => n));
        await p.send();
        assert.equal(sent.length, 1); assert.ok(sent[0].bytes < BODY_LIMIT, `${(sent[0].bytes / MB).toFixed(2)} MB`);
        assert.ok(p.has(READY), p.text().slice(-300));
        const pdfs = files.filter(([n]) => n.endsWith('.pdf'));
        assert.deepEqual((sent[0].files ?? []).map((f) => [f.name, f.mediaType, f.base64.length, f.text]), pdfs.map(([n, c]) => [n, 'application/pdf', c.toString('base64').length, undefined]));
        assert.doesNotMatch(sent[0].materialText ?? '', /%PDF/, 'PDF zusätzlich als Text');
      });
    }

    run('PDF ohne Dateityp vom Browser kommt trotzdem als PDF an', async (p) => {
      await p.add(fileOf('a.pdf', pdf(2), '')); await p.send();
      assert.equal(sent[0].files[0].mediaType, 'application/pdf'); assert.ok(p.has(READY));
    });
  });

  describe('MU-02 der Text entsteht beim Absenden', () => {
    run('zwei TXT nacheinander: beide gehen mit, mit ihren Namen', async (p) => {
      await p.add(fileOf('eins.txt', words('erstes'))); await p.add(fileOf('zwei.txt', words('zweites')));
      await p.send();
      for (const part of ['eins.txt', 'erstes119', 'zwei.txt', 'zweites119']) assert.ok(sent[0].materialText.includes(part), part);
      assert.equal(sent[0].files, undefined, 'TXT gehen nur als Text');
    });

    run('eine von zwei entfernt: Sie geht nicht mit', async (p) => {
      await p.add(fileOf('eins.txt', words('erstes')), fileOf('zwei.txt', words('zweites')));
      await p.remove('eins.txt'); assert.deepEqual(p.files(), ['zwei.txt']);
      await p.send();
      assert.equal(sent[0].materialText, words('zweites')); assert.doesNotMatch(JSON.stringify(sent[0]), /erstes|eins/);
    });

    run('alle entfernt: Es gibt nichts zu senden', async (p) => {
      await p.add(fileOf('eins.txt', words('erstes'))); await p.remove('eins.txt');
      assert.equal(p.typed(), ''); assert.ok(!p.has(GO), 'der Knopf ist noch aktiv');
    });

    run('eingefügter Text bleibt neben Dateien sichtbar und geht mit', async (p) => {
      await p.write(words('getippt')); await p.add(fileOf('eins.txt', words('erstes')), fileOf('a.pdf', pdf(1)));
      assert.equal(p.typed(), words('getippt'), 'der Text ist nicht mehr zu sehen');
      await p.send();
      for (const part of ['getippt119', 'erstes119']) assert.ok(sent[0].materialText.includes(part), part);
    });

    run('gleicher Name, anderer Inhalt: beide bleiben; dieselbe Datei noch einmal: Lumo sagt es', async (p) => {
      await p.add(fileOf('skript.txt', words('erstes'))); await p.add(fileOf('skript.txt', words('zweites')));
      assert.equal(p.files().length, 2);
      await p.add(fileOf('skript.txt', words('erstes')));
      assert.equal(p.files().length, 2); assert.match(p.text(), /„skript\.txt“ ist schon dabei\./);
      await p.send();
      for (const part of ['erstes119', 'zweites119']) assert.ok(sent[0].materialText.includes(part), part);
    });

    run('eine entfernte Datei lässt sich wieder hinzufügen', async (p) => {
      const field = await p.add(fileOf('eins.txt', words('erstes')));
      assert.equal(field.value, '', 'mit demselben Wert meldet der Browser keine neue Auswahl');
    });

    run('mehr als 32.000 Zeichen: vorher steht da, was fehlt', async (p) => {
      await p.add(fileOf('eins.txt', words('erstes', 2500)), fileOf('zwei.txt', words('zweites', 2500)));
      assert.match(p.text(), /ersten 32\.000 von 5\d\.\d{3} Zeichen/); assert.match(p.text(), /Nicht ganz dabei: zwei\.txt/);
      await p.remove('zwei.txt'); assert.doesNotMatch(p.text(), /ersten 32\.000/);
    });

    run('sechs Dateien: fünf bleiben, die sechste wird genannt', async (p) => {
      await p.add(...Array.from({ length: 6 }, (_, i) => fileOf(`t${i}.txt`, words(`w${i}`))));
      assert.equal(p.files().length, 5); assert.match(p.text(), /Mehr als 5 Dateien[^.]*\.[^.]*t5\.txt/);
    });

    run('eine von zwei Dateien geht nicht: Die andere bleibt, und die Meldung nennt den Namen', async (p) => {
      await p.add(fileOf('arbeit.docx', 'PK'), fileOf('eins.txt', words('erstes')));
      assert.deepEqual(p.files(), ['eins.txt']); assert.match(p.text(), /arbeit\.docx[\s\S]*DOCX/);
    });
  });

  describe('MU-03 50 Seiten für alle PDFs zusammen', () => {
    const TOTAL = /Deine PDFs haben zusammen mehr als 50 Seiten\. Nimm eine Datei weniger oder wähle einen Abschnitt\./;
    run('Browser: 30 + 30 Seiten', async (p) => {
      await p.add(fileOf('a.pdf', pdf(30))); await p.add(fileOf('b.pdf', pdf(30)));
      assert.deepEqual(p.files(), ['a.pdf']); assert.match(p.text(), TOTAL); assert.match(p.text(), /b\.pdf/);
      await p.remove('a.pdf'); await p.add(fileOf('b.pdf', pdf(30)), fileOf('c.pdf', pdf(20)));
      assert.deepEqual(p.files(), ['b.pdf', 'c.pdf']);
      await p.send(); assert.ok(p.has(READY));
    });
    it('Server: 30 + 21 abgelehnt, 30 + 20 angenommen', async () => {
      const post = async (...pages) => { const { status, text } = await real('/api/analyze', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ topic: 'T', files: pages.map((n, i) => ({ name: `${i}.pdf`, mediaType: 'application/pdf', base64: pdf(n).toString('base64') })) }) }); return { status, ...JSON.parse(text) }; };
      tester.server.ai.calls = 0;
      const over = await post(30, 21); assert.equal(over.status, 400); assert.match(over.error, TOTAL); assert.equal(tester.server.ai.calls, 0);
      assert.equal((await post(30, 20)).status, 200);
      assert.match((await post(51)).error, /^Dieses PDF hat mehr als 50 Seiten/);
    });
    it('gleicher Text auf beiden Seiten', async () => {
      const [a, b] = await Promise.all([import('../server/pdfPages.js'), import('../src/utils/pdfPages.js')]);
      assert.match(a.PDF_TOTAL_PAGES_TEXT ?? '', TOTAL); assert.equal(a.PDF_TOTAL_PAGES_TEXT, b.PDF_TOTAL_PAGES_TEXT);
    });
  });

  describe('MU-04 lesbar oder ruhig abgelehnt', () => {
    run('leere TXT', async (p) => {
      for (const content of ['', '  \r\n\t ', '\uFEFF', '--- * ---']) {
        await p.add(fileOf('leer.txt', content));
        assert.deepEqual(p.files(), [], JSON.stringify(content)); assert.match(p.text(), /„leer\.txt“ ist leer\./);
      }
      assert.ok(!p.has(GO));
    });
    run('die Meldung steht gleich unter dem Feld zum Hochladen, nicht unter dem Textfeld (dort war sie auf dem Handy nicht zu sehen)', async (p) => {
      const shown = []; Object.getPrototypeOf(p.world.tabs[0].page.document.body).scrollIntoView = function scrolled(o) { shown.push([this.textContent, o?.block]); };
      await p.add(fileOf('arbeit.docx', 'x')); const at = p.text().indexOf('DOCX-Dateien werden nicht');
      assert.equal(shown.length, 1); assert.match(shown[0][0], /^DOCX-Dateien werden nicht/); assert.equal(shown[0][1], 'nearest'); // mit offenem Cookie-Hinweis läge sie sonst darunter
      assert.ok(at > p.text().indexOf('50 PDF-Seiten') && at < p.text().indexOf('TEXT EINFÜGEN'), p.text().slice(-300));
    });
    run('Windows-Zeichensatz', async (p) => {
      const text = `${words('Größe')} „Übung“ – 5 €`;
      await p.add(fileOf('ansi.txt', windows(text))); await p.send();
      assert.equal(sent[0].materialText, text);
    });
    run('UTF-8 mit Vorspann und UTF-16 („Unicode“)', async (p) => {
      const text = `${words('Größe')} „Übung“ – 5 €`; const le = Buffer.from(`\uFEFF${text}`, 'utf16le');
      for (const content of [`\uFEFF${text}`, le, Buffer.from(le).swap16()]) {
        await p.add(fileOf('u.txt', content)); assert.deepEqual(p.files(), ['u.txt'], p.text().slice(-300)); await p.tap(GO); await p.tap(BACK); await p.remove('u.txt');
      }
      await p.add(fileOf('u.txt', le)); await p.send(); assert.equal(sent[0].materialText, text);
    });
    run('kein Text, nur so genannt', async (p) => {
      await p.add(fileOf('bild.txt', Buffer.from([0x50, 0x4b, 3, 4, 0, 0, 0, 0x41, 0xe4, 0, 1, 2])));
      assert.deepEqual(p.files(), []); assert.match(p.text(), /„bild\.txt“ kann ich nicht lesen\./);
    });
    it('Server: ohne lesbares Material keine KI, eine ruhige Meldung', async () => {
      const post = async (body) => { const { status, text } = await real('/api/analyze', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ topic: 'Photosynthese', goalType: 'understand', ...body }) }); return { status, ...JSON.parse(text) }; };
      tester.server.ai.calls = 0;
      const txt = { name: 'leer.txt', mediaType: 'text/plain', base64: '' };
      for (const body of [{}, { materialText: '' }, { materialText: ' \n\t ' }, { materialText: '--- . ---' }, { materialText: null, files: [] }, { files: [txt] }, { files: [{ ...txt, base64: 'TWF0ZXJpYWw=' }] }, { files: [{ name: 'a.pdf', mediaType: 'application/pdf', base64: '' }] }, { fileBase64: 'TWF0ZXJpYWw=', fileMediaType: 'text/plain' }]) {
        const { status, error } = await post(body);
        assert.equal(status, 400, JSON.stringify(body)); assert.equal(error, 'Ich habe noch nichts zum Lesen. Füge Text ein oder lade ein PDF oder eine Textdatei hoch.');
      }
      assert.equal(tester.server.ai.calls, 0, 'die KI wurde gefragt');
      for (const body of [{ materialText: 'Zellen haben eine Membran.' }, { materialText: '1 + 1 = 2' }, { files: [{ name: 'a.pdf', mediaType: 'application/pdf', base64: pdf(1).toString('base64') }] }]) assert.equal((await post(body)).status, 200, JSON.stringify(body).slice(0, 80));
    });
    it('Server: Die Ablehnung zählt nicht aufs Analyse-Limit, und kein Auftrag lässt das Thema genügen', () => {
      const src = readFileSync(new URL('../server/index.js', import.meta.url), 'utf8');
      assert.match(src, /refundAnalyzeAttempt\(req\);\r?\n\s*return res\.status\(400\)\.json\(\{ error: NO_MATERIAL_TEXT \}\)/);
      assert.doesNotMatch(src, /kein Material hochgeladen/);
    });
  });

  describe('MU-06 kein Lernstoff im Material', () => {
    const FILE_TEXT = 'In dieser Datei konnte ich keinen Lernstoff lesen. Probier eine andere Datei oder füge den Text direkt ein.';
    const TEXT_TEXT = 'Darin konnte ich keinen Lernstoff lesen. Füge einen anderen Text ein oder lade eine Datei hoch.';
    beforeEach(() => { tester.server.ai.calls = 0; tester.server.ai.mode = 'leer'; }); afterEach(() => { tester.server.ai.mode = 'ok'; });
    const post = async (body) => { const { status, text } = await real('/api/analyze', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ topic: 'Photosynthese', goalType: 'exam', ...body }) }); return { status, ...JSON.parse(text) }; };
    const blank = { files: [{ name: 'Photosynthese.pdf', mediaType: 'application/pdf', base64: pdf(2).toString('base64') }] };

    it('Server: eigene ruhige Meldung, genau ein KI-Aufruf', async () => {
      assert.deepEqual(await post(blank), { status: 422, error: FILE_TEXT }); assert.equal(tester.server.ai.calls, 1);
      assert.deepEqual(await post({ materialText: 'asdf jklö' }), { status: 422, error: TEXT_TEXT }); assert.equal(tester.server.ai.calls, 2);
    });
    it('Server: zählt nicht aufs Analyse-Limit und nicht auf den Blockzähler', () => {
      const src = readFileSync(new URL('../server/index.js', import.meta.url), 'utf8');
      const at = src.indexOf('noContentText(hasPdfFile)'); assert.ok(at > 0, 'die Meldung fehlt in der Route');
      assert.match(src.slice(0, at), /if \(answer\?\.blocks\?\.length === 0\) \{\r?\n\s*refundAnalyzeAttempt\(req\);[^}]*$/);
      assert.ok(at < src.indexOf('incrementBlocksAnalyzed(req.userId'), 'erst nach dem Zählen');
    });
    run('App: das Formular bleibt gefüllt, die Meldung ist ruhig und ohne „Nochmal versuchen“', async (p) => {
      tester.server.ai.mode = 'leer'; // open() stellt sie zurück
      await p.name('Photosynthese'); await p.add(fileOf('Photosynthese.pdf', pdf(2))); await p.send();
      assert.ok(p.inForm(), p.text().slice(-500)); assert.ok(p.text().includes(FILE_TEXT), p.text().slice(-400)); assert.deepEqual([p.topic(), p.files()], ['Photosynthese', ['Photosynthese.pdf']]);
      assert.ok(!p.has('Nochmal versuchen'), 'dieselbe Datei noch einmal kostet nur Geld'); assert.equal(sent.length, 1); assert.equal(tester.server.ai.calls, 1);
      const banner = p.u.front.page.document.querySelectorAll('div').find((e) => /error-banner/.test(e.attrs.class ?? '')); assert.match(banner.attrs.class, /error-banner--calm/);
      tester.server.ai.mode = 'ok'; await p.remove('Photosynthese.pdf'); assert.ok(!p.text().includes(FILE_TEXT)); await p.write(words('neu')); await p.send(); assert.ok(p.has(READY));
    });
    it('Prompt: Nur das Material zählt, sonst eine leere Liste', async () => {
      const { getAnalyzeSystem } = await import('../server/prompts.js');
      for (const s of [getAnalyzeSystem('exam'), getAnalyzeSystem('understand', true)]) {
        assert.doesNotMatch(s, /nur ein Thema genannt|genannte Thema|gesichertes Grundwissen|kein Material vor/);
        assert.match(s, /Thema, Titel und Dateiname sind nie Material/); assert.match(s, /leere Blockliste/); assert.match(s, /eingescannte[^\n]*lesbar/i);
      }
    });
  });

  describe('MU-05 nichts geht auf dem Rückweg verloren', () => {
    const TXT = words('erstes');
    const fill = async (p) => { await p.name('Mein Thema'); await p.write(words('getippt')); await p.add(fileOf('eins.txt', TXT), fileOf('a.pdf', pdf(2))); };
    const isFilled = (p, why) => { assert.ok(p.inForm(), `${why}: nicht im Formular, sondern: ${p.text().slice(0, 200)}`); assert.deepEqual([p.topic(), p.typed(), p.files()], ['Mein Thema', words('getippt'), ['eins.txt', 'a.pdf']], why); };
    /** Ein erstes Fach anlegen und in „Meine Fächer“ ein zweites beginnen. */
    const second = async (p) => { await p.name('Altes Fach'); await p.write(words('altes')); await p.send(); await p.tap(READY); await p.tap('Andere Fächer'); await p.tap('+ Neues Fach'); sent.length = 0; };

    for (const [who, prepare] of [['erstes Fach', async () => {}], ['zweites Fach', second]]) {
      run(`${who}: „Zurück“ aus der Zielwahl`, async (p) => {
        await prepare(p); await fill(p); await p.tap(GO); await p.tap(BACK); isFilled(p, who);
        await p.send(); assert.ok(p.has(READY)); assert.ok(sent[0].materialText.includes('getippt119') && sent[0].materialText.includes('erstes119')); assert.equal(sent[0].files.length, 1);
        assert.equal(sent[0].materialText.split('erstes119').length, 2, 'die TXT steht doppelt im Text');
      });
      run(`${who}: „Zurück“ während der Analyse`, async (p) => {
        await prepare(p); await fill(p); await p.send(60); await p.tap(BACK); isFilled(p, who);
        await p.world.advance(30000); assert.ok(p.inForm(), 'die späte Antwort ändert nichts mehr');
      });
      run(`${who}: KI-Fehler, Tagespause, neuer Versuch`, async (p) => {
        await prepare(p); await fill(p);
        for (const [mode, message] of [['fehler', /kleines Problem/], ['pause', /für heute Pause/]]) {
          tester.server.ai.mode = mode; await p.send(); isFilled(p, mode); assert.match(p.text(), message);
        }
        tester.server.ai.mode = 'fehler'; await p.send(); const before = sent.length;
        tester.server.ai.mode = 'ok'; await p.tap('Nochmal versuchen', 30000);
        assert.ok(p.has(READY)); assert.equal(sent.length, before + 1); assert.deepEqual(sent.at(-1), sent[0]);
      });
    }

    run('nach einem Fehler geändert: „Nochmal versuchen“ kann Entferntes nicht mehr senden', async (p) => {
      await fill(p); tester.server.ai.mode = 'fehler'; await p.send(); await p.remove('eins.txt');
      assert.ok(!p.has('Nochmal versuchen')); tester.server.ai.mode = 'ok'; await p.send();
      assert.doesNotMatch(JSON.stringify(sent.at(-1)), /erstes|eins\.txt/); assert.ok(p.has(READY));
    });

    run('„Zurück“ im Formular verwirft es: Das nächste neue Fach beginnt leer', async (p) => {
      await second(p); await fill(p); await p.tap(GO); await p.tap(BACK); await p.tap(BACK);
      await p.tap('+ Neues Fach'); assert.deepEqual([p.topic(), p.typed(), p.files()], ['', '', []]);
    });

    run('„Neu analysieren“ scheitert beim allerersten Fach: Der Weg zu den Blöcken bleibt', async (p) => {
      await fill(p); await p.send(); tester.server.ai.mode = 'fehler'; await p.tap('Neu analysieren', 30000); isFilled(p, 'Neu analysieren');
      await p.tap(BACK); assert.match(p.text(), /Mein Thema/); await p.tap('Weiter lernen →'); await p.tap(/^Alle Blöcke/); assert.match(p.text(), /M0 Block 1/);
    });

    run('Neuladen während der Analyse: ein ehrlicher Hinweis, einmal', async (p) => {
      const HINT = /neu geladen[\s\S]*Material/;
      await fill(p); await p.send(60); p.u.front.load(); await p.world.advance(3000);
      assert.match(p.text(), HINT); assert.ok(p.inForm(), 'direkt ins Formular'); assert.deepEqual(p.files(), []);
      p.u.front.load(); await p.world.advance(3000); assert.doesNotMatch(p.text(), HINT);
    });
    run('derselbe Hinweis, wenn es schon Fächer gibt', async (p) => {
      await second(p); await fill(p); await p.send(60); p.u.front.load(); await p.world.advance(3000);
      assert.match(p.text(), /neu geladen[\s\S]*Material/);
    });
    run('kein Hinweis nach fertiger, gescheiterter oder verlassener Analyse', async (p) => {
      const none = async (why) => { p.u.front.load(); await p.world.advance(3000); assert.doesNotMatch(p.text(), /neu geladen/, why); };
      await fill(p); await p.send(60); await p.tap(BACK); await none('verlassen');
      await fill(p); tester.server.ai.mode = 'fehler'; await p.send(); await none('gescheitert');
      tester.server.ai.mode = 'ok'; await fill(p); await p.send(); assert.ok(p.has(READY)); await none('fertig');
    });

    run('Dateien und Text liegen nie im Gerätespeicher', async (p) => {
      const nowhere = (why) => { for (const map of [p.world.store, p.world.idb, p.u.front.session]) assert.doesNotMatch(JSON.stringify([...map]), /erstes|getippt|JVBERi/, why); };
      await fill(p); await p.world.advance(1000); nowhere('Formular');
      await p.tap(GO, 1000); nowhere('Zielwahl'); await p.tap(BACK, 1000); nowhere('zurück');
      await p.send(60); await p.world.advance(400); nowhere('Analyse'); await p.world.advance(30000); await p.tap(READY, 1000); nowhere('fertig');
    });
  });
});
