/**
 * Analyse als Auftrag, App (src/utils/analysisJob.js, 29.12.2026): echte App im nachgestellten Browser, echter Server, nur die KI ist nachgestellt.
 *
 *   AH-01  Genau ein KI-Aufruf pro Tipp, auch wenn die erste Antwort verloren geht
 *   AH-02  Sperren, Netzausfall, Neuladen, Tab zu: Das Ergebnis kommt an, einmal, im richtigen Fach, mit Thema, Ziel und Termin
 *   AH-03  Abbrechen nur mit „Zurück“ und Wortmarke, auch ohne Netz und noch vor der Startanfrage
 *   AH-04  Neustart des Servers, zu lange weg, KI-Fehler nach dem Neuladen: ruhig und ehrlich, nie ein Knopf, der nichts mehr senden kann
 *   AH-05  Der Merker ist nur die Nummer; nichts bleibt liegen, weder auf dem Gerät noch auf dem Server
 *   AH-06  Zwei Tabs und zwei Nutzer
 *   AH-07  Wartetexte: ehrlich nach Länge, Warteschlange und Verbindung
 *   AH-08  Hinweis im Formular bei langem Material, ohne Sperre
 *   AH-09  Reducer: In welchem Fach das Ergebnis landet
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createTester } from './random/run.js';
import { fileOf } from './random/browser.js';
import { appReducer, initialState } from '../src/state/appReducer.js';

const MARKER = 'lumo_analysis';
const READY = 'Alle Blöcke ansehen →'; const GO = 'Jetzt analysieren →'; const BACK = /^(← )?Zurück( zur Übersicht)?$/;
const WAITING = /Ich (schaue mir dein Material an|erkenne die Struktur|teile in Lernblöcke auf|schätze die Schwierigkeit ein|bin noch dabei) …/;
const LONG = /Langes Material kann ein bis drei Minuten dauern\. Du kannst das Handy weglegen/;
const words = (n, label = 'wort') => Array.from({ length: n }, (_, i) => `${label}${i}`).join(' ');
const pdf = (pages) => Buffer.from(`%PDF-1.4\n${Array.from({ length: pages }, (_, i) => `${i + 1} 0 obj\n<< /Type /Page >>\nendobj\n`).join('')}`);
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

describe('Analyse abholen', { concurrency: false }, () => {
  let tester; let real; let server; let lost = null; // lost(path): diese Anfrage kommt nie an
  before(async () => {
    tester = await createTester(); server = tester.server; real = server.request;
    server.request = (path, options) => (lost?.(path, options) ? Promise.resolve({ lost: true }) : real(path, options));
  });
  after(() => tester.stop());

  async function open() {
    lost = null;
    const { world, u } = await tester.open(); const s = () => u.front.screen; const doc = () => u.front.page.document;
    const tap = async (label, ms = 400) => { const b = s().find(label).at(-1); assert.ok(b, `Knopf „${label}“ fehlt: ${s().text().slice(-400)}`); s().press(b); await world.advance(ms); };
    const field = (test) => s().fields().filter(test).at(-1);
    const p = {
      world, u, tap, text: () => s().text(), has: (label) => s().has(label), advance: (ms) => world.advance(ms),
      inForm: () => / active/.test(doc().getElementById('ob-form')?.attrs.class ?? ''),
      files: () => doc().querySelectorAll('span').filter((e) => e.attrs.class === 'ob-file-name').map((e) => e.textContent),
      name: async (value) => { s().type(field((f) => /Neurobiologie/.test(f.label)), value); await world.advance(50); },
      write: async (value) => { s().type(field((x) => x.localName === 'textarea'), value); await world.advance(50); },
      add: async (...files) => { const f = field((x) => x.type === 'file'); f.value = 'C:\\fakepath\\x'; s().change(f, { files }); await world.advance(300); },
      /** Formular ausfüllen und absenden; die KI hängt, bis der Test sie loslässt. `ms`: so viel Zeit danach. */
      start: async (topic = 'Zellen', { material = `[[M7/2]] ${words(130)}`, ms = 1500 } = {}) => { server.ai.hold = true; if (topic) await p.name(topic); await p.write(material); await tap(GO); await tap('Jetzt loslegen →', ms); },
      saved: () => world.local() ?? {},
      topics: () => [p.saved().projectName, ...(p.saved().projects ?? []).map((x) => x.topic)].filter(Boolean),
      marker: () => world.store.get(MARKER) ?? u.front.session.get(MARKER) ?? null,
      sent: (path) => world.requests.filter((r) => r.path === path).length,
      reload: async (ms = 6000) => { u.front.load(); await world.advance(ms); },
    };
    return p;
  }
  /** `leaves`: Am Ende darf ein Auftrag liegen bleiben (verlorene Anfrage). */
  const run = (name, fn, { leaves = false } = {}) => it(name, async () => {
    const p = await open();
    try {
      await fn(p); server.ai.release(); await p.advance(90_000);
      assert.deepEqual(p.world.problems.map((x) => x.detail), []);
      if (!leaves) { assert.equal(p.marker(), null, 'der Merker bleibt liegen'); assert.equal(server.jobs(), 0, 'auf dem Server bleibt etwas liegen'); }
    } finally { lost = null; server.ai.release(); p.world.destroy(); }
  });
  const landed = (p, topic = 'Zellen') => { assert.ok(p.has(READY), p.text().slice(-300)); assert.deepEqual(p.saved().blocks.map((b) => b.title), ['M7 Block 1', 'M7 Block 2']); assert.equal(p.saved().projectName, topic); assert.equal(server.ai.calls, 1, 'KI-Aufrufe'); };
  /** Ein Fach mit einem Block, danach das leere Formular für ein zweites. */
  const firstSubject = async (p) => { await p.start('Altes Fach', { material: `[[M3/1]] ${words(130)}` }); server.ai.release(); await p.advance(8000); await p.tap(READY); await p.tap('Andere Fächer'); await p.tap('+ Neues Fach'); server.ai.calls = 0; };
  const waits = (p, why) => assert.match(p.text(), WAITING, why);

  describe('AH-01 ein KI-Aufruf pro Tipp', () => {
    run('ohne Störung', async (p) => { await p.start(); waits(p); server.ai.release(); await p.advance(8000); landed(p); assert.equal(p.sent('/api/analyze'), 1); });
    run('die erste Antwort geht verloren: nachfragen statt noch einmal senden', async (p) => {
      let first = true; const plain = server.request; // die Anfrage kommt an, ihre Antwort nicht
      server.request = async (path, o) => { const r = await plain(path, o); if (path === '/api/analyze' && first) { first = false; p.world.setOnline(false); } return r; };
      try { await p.start(); } finally { server.request = plain; }
      assert.equal(server.ai.calls, 1); await p.advance(8000); waits(p); assert.match(p.text(), /Gerade keine Verbindung\. Ich versuche es von allein weiter\./);
      p.world.setOnline(true); await p.advance(2000); server.ai.release(); await p.advance(8000); landed(p); assert.equal(p.sent('/api/analyze'), 1);
    });
    run('erste Antwort verloren, eine Minute ohne Netz, dann hakt es noch kurz: Lumo gibt nicht auf', async (p) => {
      const plain = server.request; // die Zeit ohne Netz zählte zu den zehn Störungen, nach denen Schluss ist
      server.request = async (path, o) => { const r = await plain(path, o); if (path === '/api/analyze') p.world.setOnline(false); return r; };
      try { await p.start(); await p.advance(60_000); } finally { server.request = plain; }
      p.world.net.mode = 'offline'; p.world.setOnline(true); await p.advance(5000); waits(p); p.world.net.mode = 'ok';
      server.ai.release(); await p.advance(8000); landed(p); assert.equal(p.sent('/api/analyze'), 1); assert.equal(server.ai.calls, 1);
    });
    run('die Startanfrage kommt nie an: noch einmal, mit derselben Nummer', async (p) => {
      const bodies = []; let first = true; const plain = server.request;
      server.request = (path, o) => { if (path === '/api/analyze') { bodies.push(JSON.parse(o.body)); if (first) { first = false; p.world.setOnline(false); return Promise.resolve({ status: 502, text: '<html>Bad Gateway</html>' }); } } return plain(path, o); };
      try {
        await p.start(); assert.equal(server.ai.calls, 0); p.world.setOnline(true); await p.advance(8000);
        assert.equal(bodies.length, 2); assert.equal(bodies[0].jobId, bodies[1].jobId); assert.match(bodies[0].jobId, /^[0-9a-f]{64}$/);
        server.ai.release(); await p.advance(8000); landed(p);
      } finally { server.request = plain; }
    });
    run('gar kein Netz: gleich zurück ins gefüllte Formular, wie bisher', async (p) => {
      p.world.setOnline(false); await p.start(); assert.ok(p.inForm()); assert.match(p.text(), /Du bist gerade offline/); assert.equal(server.ai.calls, 0); assert.equal(p.marker(), null);
      p.world.setOnline(true); await p.tap('Nochmal versuchen', 1500); server.ai.release(); await p.advance(8000); landed(p);
    });
    run('Server nie erreichbar: nicht ewig warten, solange er den Auftrag nie bestätigt hat', async (p) => {
      p.world.net.mode = 'offline'; await p.start(); waits(p); await p.advance(60_000);
      assert.ok(p.inForm(), p.text().slice(-300)); assert.match(p.text(), /Lumo kommt gerade nicht durch/); assert.ok(p.has('Nochmal versuchen')); assert.equal(server.ai.calls, 0); p.world.net.mode = 'ok';
    });
    run('das Nachfrage-Limit und Seiten eines Proxys beenden nichts', async (p) => {
      await p.start(); const plain = server.request; const answers = [{ status: 429, text: '{"error":"Gerade kommen sehr viele Anfragen."}' }, { status: 502, text: '<html>' }, { status: 200, text: '<html>' }, { status: 200, text: '{}' }]; let i = 0;
      server.request = (path, o) => (path === '/api/analysis/status' ? Promise.resolve(answers[i++ % 4]) : plain(path, o));
      try { await p.advance(60_000); assert.ok(i > 8); waits(p); } finally { server.request = plain; }
      server.ai.release(); await p.advance(8000); landed(p);
    });
  });

  describe('AH-02 das Ergebnis kommt an', () => {
    run('Handy gesperrt, zehn Minuten später entsperrt', async (p) => {
      await p.start(); server.ai.release(); await p.world.sleep(600_000); await p.advance(3000); landed(p); assert.equal(server.ai.aborted, 0);
    });
    run('eine Antwort kam an, wurde aber nie verarbeitet (eingefroren): Sie liegt noch da', async (p) => {
      await p.start(); server.ai.release(); const plain = server.request; let delivered = 0;
      server.request = async (path, o) => { const r = await plain(path, o); if (path === '/api/analysis/status' && /"done"/.test(r.text) && !delivered) { delivered += 1; return { lost: true }; } return r; };
      try { await p.advance(40_000); } finally { server.request = plain; }
      assert.equal(delivered, 1); landed(p);
    });
    run('Netz weg mitten in der Analyse, drei Minuten später wieder da', async (p) => {
      await p.start(); p.world.setOnline(false); server.ai.release(); await p.advance(180_000); waits(p); assert.match(p.text(), /Gerade keine Verbindung/);
      p.world.setOnline(true); await p.advance(1500); landed(p);
    });
    for (const [how, reload] of [['neu geladen', (p) => p.reload()], ['abgestürzt', async (p) => { p.u.front.load({ crash: true }); await p.advance(6000); }],
      ['Tab zu, eine Minute später neu geöffnet', async (p) => { p.u.front.close(); await p.advance(60_000); p.u.openTab(); await p.advance(6000); }]]) {
      run(`${how}: dieselbe Warteseite, dann das Ergebnis`, async (p) => {
        await p.start(); await reload(p); waits(p, p.text().slice(-300)); assert.ok(p.has(BACK), 'ein Ausweg'); assert.equal(server.ai.aborted, 0);
        server.ai.release(); await p.advance(8000); landed(p); assert.equal(p.saved().goalType, 'understand');
        assert.ok(!p.has('Neu analysieren'), 'das Material ist nicht mehr da');
        await p.reload(); assert.deepEqual(p.saved().blocks.map((b) => b.title), ['M7 Block 1', 'M7 Block 2']); assert.equal(p.sent('/api/analyze'), 1);
      });
    }
    run('zweimal neu geladen und dazwischen fertig geworden', async (p) => { await p.start(); await p.reload(2000); server.ai.release(); await p.reload(); landed(p); });
    run('neu geladen, bevor die Startanfrage beantwortet ist', async (p) => { await p.start('Zellen', { ms: 700 }); assert.equal(server.ai.calls, 1); await p.reload(); waits(p); server.ai.release(); await p.advance(8000); landed(p); });
    run('localStorage voll: Merker und Ergebnis überstehen das Neuladen', async (p) => {
      p.world.net.local = 'voll'; await p.start(); await p.reload(); waits(p); server.ai.release(); await p.advance(6000); landed(p); await p.reload(); assert.equal(p.saved().blocks.length, 2);
    });
    run('IndexedDB antwortet erst nach Sekunden: Es landet nichts im falschen Stand', async (p) => {
      await p.start(); p.world.net.idb = 'haengt'; server.ai.release(); await p.reload(3000); assert.match(p.text(), WAITING); assert.equal(p.saved().blocks?.length ?? 0, 0);
      p.world.net.idb = 'ok'; await p.advance(9000); landed(p);
    });
    run('Termin, Ziel und Sprint gehören zum Auftrag', async (p) => {
      server.ai.hold = true; await p.name('Zellen'); await p.write(`[[M7/2]] ${words(130)}`); await p.tap(GO); await p.tap(/Prüfungs- oder Abgabetermin/); await p.tap(/Prüfung$/);
      const date = new Date(p.world.now + 40 * 86_400_000).toISOString().slice(0, 10); const f = p.u.front.screen.fields().find((x) => x.type === 'date'); p.u.front.screen.type(f, date); await p.advance(50); await p.tap("Los geht's →", 1500);
      await p.reload(); server.ai.release(); await p.advance(8000); landed(p); assert.deepEqual([p.saved().goalType, p.saved().goalDate, p.saved().sprintMode], ['exam', date, false]);
    });
    run('ein zweites Fach: Das erste bleibt, wie es ist', async (p) => {
      await firstSubject(p);
      await p.start(); await p.reload(); waits(p); server.ai.release(); await p.advance(8000); landed(p);
      assert.deepEqual(p.saved().projects.map((x) => [x.topic, x.blocks.length]), [['Altes Fach', 1]]);
    });
    run('dasselbe Material absichtlich in einem zweiten Fach: auch nach dem Neuladen ein eigenes', async (p) => {
      const material = `[[M3/1]] ${words(130)}`; await firstSubject(p); await p.start('Zweites', { material }); await p.reload(); server.ai.release(); await p.advance(8000);
      assert.ok(p.has(READY)); assert.deepEqual([p.saved().projectName, p.saved().blocks.map((b) => b.title), p.saved().projects.map((x) => x.topic)], ['Zweites', ['M3 Block 1'], ['Altes Fach']]);
    });
    run('ohne eigenes Thema heißt das Fach auch nach dem Neuladen nach der Datei', async (p) => {
      server.ai.hold = true; await p.add(fileOf('Zellbiologie.txt', `[[M7/2]] ${words(130)}`)); await p.tap(GO); await p.tap('Jetzt loslegen →', 1500); await p.reload(); server.ai.release(); await p.advance(8000); landed(p, 'Zellbiologie');
    });
    run('schon gespeichert, nur der Merker blieb stehen: kein zweites Fach', async (p) => {
      lost = (path) => path === '/api/analysis/end'; await p.start(); const number = p.marker(); server.ai.release(); await p.advance(8000); landed(p); assert.equal(p.marker(), null);
      p.world.store.set(MARKER, number); await p.reload(); assert.match(p.text(), /Als Nächstes ?M7 Block 1/); assert.doesNotMatch(p.text(), WAITING); assert.equal(p.saved().blocks.length, 2); assert.equal(p.saved().projects.length, 0); assert.equal(p.marker(), null);
    }, { leaves: true });
  });

  describe('AH-03 abbrechen', () => {
    for (const [who, label] of [['„Zurück“', BACK], ['Wortmarke', 'lumo']]) {
      run(`${who} beendet den KI-Aufruf, das Formular bleibt gefüllt`, async (p) => {
        await p.start(); await p.tap(label, 1500); assert.equal(server.ai.aborted, 1); assert.ok(p.inForm()); assert.equal(p.marker(), null); assert.equal(server.jobs(), 0);
        server.ai.release(); await p.advance(30_000); assert.ok(p.inForm(), 'eine späte Antwort ändert nichts');
      });
    }
    run('gleich nach dem Tipp: Die Startanfrage kommt nach dem Abbruch an und startet nichts', async (p) => {
      const plain = server.request; let start; server.request = (path, o) => { if (path !== '/api/analyze') return plain(path, o); start = () => plain(path, o); return Promise.resolve({ lost: true }); };
      try { await p.start('Zellen', { ms: 700 }); await p.tap(BACK, 1500); await start(); } finally { server.request = plain; }
      assert.equal(server.ai.calls, 0); assert.equal(server.jobs(), 0);
    });
    run('ohne Netz: Der Aufruf endet, sobald es wieder da ist', async (p) => {
      await p.start(); p.world.setOnline(false); await p.tap(BACK, 5000); assert.ok(p.inForm()); assert.equal(server.ai.aborted, 0); p.world.setOnline(true); await p.advance(1500); assert.equal(server.ai.aborted, 1);
    });
    run('nach einem Neuladen: leeres Formular mit einem ehrlichen Satz', async (p) => {
      await p.start(); await p.reload(); await p.tap(BACK, 1500); assert.equal(server.ai.aborted, 1); assert.ok(p.inForm()); assert.deepEqual(p.files(), []);
      assert.match(p.text(), /Die Seite wurde neu geladen\. Dein Material speichere ich nicht auf dem Gerät\. Füge es bitte noch einmal hinzu\./);
    });
    it('beim Schließen, Verbergen oder Verlassen der Seite wird nichts abgebrochen', () => { for (const f of ['src/App.jsx', 'src/utils/analysisJob.js']) assert.doesNotMatch(read(f), /pagehide|beforeunload|sendBeacon/); });
  });

  describe('AH-04 nicht mehr da', () => {
    const GONE = /Diese Analyse ist leider nicht mehr da\. Dein Material steht noch hier, du kannst sie gleich noch einmal starten\./;
    const calm = (p) => p.u.front.page.document.querySelectorAll('div').filter((e) => /error-banner/.test(e.attrs.class ?? '')).every((e) => /error-banner--calm/.test(e.attrs.class));
    run('Neustart des Servers, Seite noch offen: nichts startet von selbst, das Material steht noch da', async (p) => {
      await p.start(); await server.restart(); await p.advance(6000); assert.match(p.text(), GONE); assert.ok(calm(p)); assert.ok(p.inForm()); assert.equal(server.ai.calls, 1, 'kein Aufruf ohne Tipp');
      server.ai.hold = false; await p.tap('Nochmal versuchen', 6000); assert.ok(p.has(READY)); assert.equal(server.ai.calls, 2);
    });
    run('Neustart des Servers und neu geladen: ehrlicher Hinweis, einmal', async (p) => {
      await p.start(); await server.restart(); await p.reload(9000); assert.match(p.text(), /Das Ergebnis deiner Analyse ist leider nicht mehr da, ich hebe es nur kurz auf\. Dein Material speichere ich nicht auf dem Gerät\./); assert.ok(p.inForm()); assert.ok(calm(p)); assert.ok(!p.has('Nochmal versuchen'));
      await p.reload(9000); assert.doesNotMatch(p.text(), /nicht mehr da/);
    });
    run('dasselbe mit Fächern: Der Hinweis steht auf der Startansicht', async (p) => {
      await firstSubject(p); await p.start(); await server.restart(); await p.reload(9000);
      assert.match(p.text(), /nicht mehr da, ich hebe es nur kurz auf/); assert.match(p.text(), /Altes Fach/); assert.equal(p.saved().projects.length, 1);
    });
    run('KI-Fehler nach dem Neuladen: Meldung und Satz zum Material, kein „Nochmal versuchen“ ins Leere', async (p) => {
      await p.start(); await p.reload(); server.ai.mode = 'fehler'; server.ai.release(); await p.advance(8000); assert.match(p.text(), /kleines Problem/); assert.match(p.text(), /Füge es bitte noch einmal hinzu/); assert.ok(p.inForm()); assert.ok(!p.has('Nochmal versuchen')); server.ai.mode = 'ok';
    });
    run('neu geladen, bevor die Startanfrage hinausging: keine Analyse im Verborgenen', async (p) => {
      const plain = server.request; let start; server.request = (path, o) => { if (path !== '/api/analyze') return plain(path, o); start = () => plain(path, o); return Promise.resolve({ lost: true }); };
      try { await p.start('Zellen', { ms: 700 }); await p.reload(9000); assert.match(p.text(), /nicht mehr da/); await start(); } finally { server.request = plain; }
      assert.equal(server.ai.calls, 0);
    });
  });

  describe('AH-05 nur die Nummer', () => {
    run('Merker und Gerätespeicher enthalten nie Material', async (p) => {
      const nowhere = (why) => { for (const map of [p.world.store, p.world.idb, p.u.front.session]) assert.doesNotMatch(JSON.stringify([...map]), /wort1|M7\/2/, why); };
      await p.start(); assert.match(p.marker(), /^[0-9a-f]{64}$/); nowhere('läuft'); await p.reload(); nowhere('neu geladen'); server.ai.release(); await p.advance(8000); landed(p); nowhere('fertig');
      assert.deepEqual([...p.world.store.keys(), ...p.u.front.session.keys()].filter((k) => /analys/.test(k)), []);
      for (const r of p.world.requests) assert.doesNotMatch(r.path, /[0-9a-f]{20}/, 'Nummer in der Adresse');
    });
    run('nach dem Ergebnis wird nicht weiter gefragt', async (p) => { await p.start(); server.ai.release(); await p.advance(6000); const n = p.sent('/api/analysis/status'); await p.advance(120_000); assert.equal(p.sent('/api/analysis/status'), n); assert.equal(p.sent('/api/analysis/end'), 1); });
    run('Abstand der Nachfragen: höchstens 20 je Minute', async (p) => { await p.start(); const n = p.sent('/api/analysis/status'); await p.advance(180_000); const more = p.sent('/api/analysis/status') - n; assert.ok(more >= 30 && more <= 60, String(more)); });
  });

  describe('AH-06 Tabs und Nutzer', () => {
    run('zweiter Tab: Er übernimmt die Warteseite, das Ergebnis kommt einmal', async (p) => {
      await p.start(); const [one] = p.world.tabs; p.u.openTab(); await p.advance(6000); waits(p); const n = p.sent('/api/analysis/status');
      await p.advance(30_000); assert.ok(p.sent('/api/analysis/status') - n <= 11, 'nur der aktive Tab fragt'); server.ai.release(); await p.advance(8000); landed(p);
      p.u.front = one; one.focus(); await p.tap('Hier weitermachen', 6000); assert.deepEqual(p.topics(), ['Zellen']); assert.equal(server.ai.calls, 1);
    });
    run('im zweiten Tab verlassen: Der erste merkt es, und sein Material steht noch da', async (p) => {
      await firstSubject(p); await p.start(); const [one] = p.world.tabs; p.u.openTab(); await p.advance(6000); waits(p); await p.tap(BACK, 1500); assert.equal(server.ai.aborted, 1); assert.equal(p.marker(), null);
      p.u.front = one; one.focus(); await p.tap('Hier weitermachen', 6000); assert.match(p.text(), /Diese Analyse ist leider nicht mehr da/); assert.ok(p.inForm()); assert.ok(p.has('Nochmal versuchen'));
    });
    it('zwei Nutzer: Jeder bekommt sein Fach', async () => {
      const a = await open(); await a.start('Fach A', { material: `[[M1/1]] ${words(130)}` }); const b = createSecond(a); const number = a.marker();
      const { status, text } = await real('/api/analyze', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jobId: b, topic: 'Fach B', materialText: `[[M2/1]] ${words(130)}` }) }); assert.equal(status, 202, text);
      server.ai.release(); await a.advance(8000); assert.deepEqual(a.saved().blocks.map((x) => x.title), ['M1 Block 1']);
      const theirs = JSON.parse((await real('/api/analysis/status', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jobId: b }) })).text); assert.equal(theirs.data.result.body.data.blocks[0].title, 'M2 Block 1'); assert.notEqual(number, b); a.world.destroy();
    });
    const createSecond = () => 'b'.repeat(64);
  });

  describe('AH-07 Wartetexte', () => {
    run('kurz: nie „Fast fertig“, nach 15 s und nach einer Minute ein ehrlicher Satz', async (p) => {
      await p.start(); const seen = []; for (let t = 0; t < 80; t += 1) { seen.push(p.text()); await p.advance(1000); }
      for (const t of seen) assert.doesNotMatch(t, /Fast fertig|bis zu einer Minute|ein bis drei Minuten/); assert.doesNotMatch(seen[5], /Ich arbeite noch daran/); assert.match(seen[20], /Ich arbeite noch daran, meist dauert es unter einer Minute\./);
      assert.match(seen[70], /Diesmal dauert es länger\. Du kannst das Handy weglegen/); assert.doesNotMatch(seen[70], /unter einer Minute/);
    });
    run('langer Text: von Anfang an, auch nach dem Neuladen', async (p) => { await p.start('Zellen', { material: words(1201) }); assert.match(p.text(), LONG); await p.advance(60_000); assert.match(p.text(), LONG); await p.reload(); assert.match(p.text(), LONG); });
    run('PDFs über 10 Seiten zusammen', async (p) => { await p.add(fileOf('a.pdf', pdf(6)), fileOf('b.pdf', Buffer.concat([pdf(5), Buffer.from('x')]))); await p.start('Zellen', { material: '' }); assert.match(p.text(), LONG); });
    run('Warteschlange: Andere sind davor', async (p) => {
      server.ai.hold = true; const others = ['1', '2', '3'].map((c) => c.repeat(64)); const post = (path, body) => real(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      for (const jobId of others) await post('/api/analyze', { jobId, topic: 'T', materialText: words(130) });
      await p.start('Zellen', { ms: 5000 }); assert.match(p.text(), /Gerade sind noch andere vor dir\. Deine Analyse startet von allein/); assert.equal(server.ai.calls, 3);
      await post('/api/analysis/end', { jobId: others[0] }); await p.advance(8000); assert.doesNotMatch(p.text(), /andere vor dir/); waits(p); for (const jobId of others) await post('/api/analysis/end', { jobId });
    });
  });

  describe('AH-08 Hinweis im Formular', () => {
    const HINT = 'Langes Material fasse ich zusammen. Wenn du jedes Detail brauchst, lade einzelne Kapitel hoch.';
    run('Text ab 1.201 Wörtern, auch aus Textfeld und TXT zusammen; keine Sperre', async (p) => {
      await p.write(words(1200)); assert.ok(!p.text().includes(HINT)); await p.write(words(1201)); assert.ok(p.text().includes(HINT)); await p.write(words(700)); assert.ok(!p.text().includes(HINT));
      await p.add(fileOf('a.txt', words(600, 'b'))); assert.ok(p.text().includes(HINT)); await p.start('Zellen', { material: words(700) }); waits(p);
    });
    run('PDFs ab 11 Seiten zusammen', async (p) => { await p.add(fileOf('a.pdf', pdf(10))); assert.ok(!p.text().includes(HINT)); await p.add(fileOf('b.pdf', pdf(1))); assert.ok(p.text().includes(HINT)); });
  });
});

describe('AH-09 in welchem Fach das Ergebnis landet', () => {
  const data = { subject: 'biologie', recommendedOrder: [1], blocks: [{ id: 1, title: 'Neu', content: 'X' }] };
  const order = { subject: '', topic: 'Bestellt', goalType: 'exam', goalDate: '2027-03-01', sprintMode: true, learningStyle: 'examples' };
  const land = (state, o = order) => { const s = { ...initialState, screen: 'analyzing', ...state }; const next = appReducer(s, { type: 'ANALYSIS_SUCCESS', data, order: o }); assert.equal(next.screen, 'material-confirmation'); assert.deepEqual(next.blocks.map((b) => b.title), ['Neu']); return next; };
  const old = (status) => [{ id: 1, title: 'Alt', content: 'Y', status, confidence: null }];
  it('leerer Arbeitsstand: neues Fach mit Thema und Ziel des Auftrags', () => { const s = land({}); assert.deepEqual([s.topic, s.goalType, s.goalDate, s.sprintMode, s.learningStyle], ['Bestellt', 'exam', '2027-03-01', true, 'examples']); assert.ok(s.activeProjectId); });
  it('das eigene Thema gilt, „Mein Material“ ist keins', () => { assert.equal(land({ topic: 'Eigenes' }).topic, 'Eigenes'); assert.equal(land({}, { ...order, topic: 'Mein Material' }).topic, 'Biologie'); });
  it('„Neu analysieren“: dasselbe Fach, dieselbe Nummer', () => { const s = land({ activeProjectId: 'a', blocks: old('not-started'), projects: [] }, { ...order, subject: 'a' }); assert.equal(s.activeProjectId, 'a'); assert.deepEqual(s.projects, []); });
  it('inzwischen ein anderes Fach offen, dort schon gelernt oder das bestellte gelöscht: eigenes neues Fach, nichts wird überschrieben', () => {
    for (const [state, o] of [[{ activeProjectId: 'b', blocks: old('completed'), topic: 'B' }, order], [{ activeProjectId: 'a', blocks: old('completed'), topic: 'A' }, { ...order, subject: 'a' }], [{ activeProjectId: 'b', blocks: old('not-started'), topic: 'B' }, { ...order, subject: 'a' }]]) {
      const s = land(state, o); assert.equal(s.projects.length, 1); assert.deepEqual([s.projects[0].topic, s.projects[0].blocks[0].title, s.projects[0].blocks[0].status], [state.topic, 'Alt', state.blocks[0].status]); assert.notEqual(s.activeProjectId, s.projects[0].id); assert.equal(s.topic, 'Bestellt');
    }
  });
  it('nichts abzuholen: dahin, wo ein normaler Start hinführt', () => {
    const gone = (state) => appReducer({ ...initialState, screen: 'analyzing', ...state }, { type: 'ANALYSIS_GONE' }).screen;
    assert.deepEqual([gone({}), gone({ projects: [{ id: 'a' }] }), gone({ blocks: old('completed') })], ['onboarding', 'projects', 'welcome-back']);
  });
});
