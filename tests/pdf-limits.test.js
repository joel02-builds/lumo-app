/**
 * PDF-Grenzen: Seiten zählen, Lesbarkeit, Budget nach Seiten, ruhige Meldungen
 *
 *   PL-01  Klartext-PDF: 1 / 50 / 51 Seiten werden genau gezählt, „/Pages“ zählt nicht
 *   PL-02  Komprimierte Objektströme (ab PDF 1.5) werden mitgezählt
 *   PL-03  Mehrfach gespeicherte Seiten (inkrementell) zählen einmal
 *   PL-04  Kopf, Vorspann, Verschlüsselung; „/Encrypt“ im Text ist kein Befund
 *   PL-05  Nicht entpackbare Ströme: Zahl unbekannt (null), kein Absturz; Zip-Bombe begrenzt
 *   PL-06  Route: 51 Seiten → 400 mit ruhigem Text, kein KI-Aufruf; 50 Seiten → 200
 *   PL-07  Route: Textdatei als PDF getarnt, verschlüsselt → 400 mit „kann ich nicht öffnen“
 *   PL-08  Budget rechnet nach Seiten (auch bei winziger Datei) und mit Festwert, wenn unbekannt
 *   PL-09  Browser-Vorprüfung: nie mehr Seiten als der Server, gleiche Grenze und Texte
 *   PL-10  Beide Abweisungen werden dem Analyse-Limit gutgeschrieben; Upload nutzt die Vorprüfung
 */
import { it, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { inspectPdf, pdfTokenEstimate, MAX_PDF_PAGES, TOKENS_PER_PDF_PAGE, UNKNOWN_PDF_TOKENS, PDF_TOO_MANY_PAGES_TEXT, PDF_UNREADABLE_TEXT } from '../server/pdfPages.js';
import { inspectPdfLight, pdfProblemText, MAX_PDF_PAGES as CLIENT_MAX, PDF_TOO_MANY_PAGES_TEXT as CLIENT_MANY, PDF_UNREADABLE_TEXT as CLIENT_UNREADABLE } from '../src/utils/pdfPages.js';
import { fetchAnalysis } from './helpers/fetchAnalysis.js';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

// ── Selbst gebaute Test-PDFs (keine echten Dateien nötig) ─────────────────────
/** Klartext-PDF mit n Seiten. extra: Text, der vor dem Dokumentende angehängt wird. */
function plainPdf(n, { extra = '', prefix = '' } = {}) {
  let out = prefix + '%PDF-1.4\n';
  out += '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n';
  const kids = Array.from({ length: n }, (_, i) => `${i + 3} 0 R`).join(' ');
  out += `2 0 obj\n<< /Type /Pages /Kids [${kids}] /Count ${n} >>\nendobj\n`;
  for (let i = 0; i < n; i++) out += `${i + 3} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>\nendobj\n`;
  out += extra;
  out += `trailer\n<< /Root 1 0 R /Size ${n + 3} >>\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

/** PDF 1.5: Katalog, Seitenbaum und alle Seiten stecken in EINEM komprimierten Objektstrom. */
function objStmPdf(n, { corrupt = false } = {}) {
  const objs = [];
  objs.push({ id: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' });
  objs.push({ id: 2, body: `<< /Type /Pages /Kids [${Array.from({ length: n }, (_, i) => `${i + 3} 0 R`).join(' ')}] /Count ${n} >>` });
  for (let i = 0; i < n; i++) objs.push({ id: i + 3, body: '<< /Type /Page /Parent 2 0 R >>' });
  let table = '';
  let bodies = '';
  for (const o of objs) { table += `${o.id} ${bodies.length} `; bodies += o.body + '\n'; }
  const first = table.length;
  const data = corrupt ? Buffer.from('das ist kein zlib-Strom') : deflateSync(Buffer.from(table + bodies, 'latin1'));
  const head = Buffer.from(`%PDF-1.5\n${n + 3} 0 obj\n<< /Type /ObjStm /N ${objs.length} /First ${first} /Length ${data.length} /Filter /FlateDecode >>\nstream\n`, 'latin1');
  return Buffer.concat([head, data, Buffer.from('\nendstream\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n', 'latin1')]);
}

describe('Seiten zählen', () => {
  it('PL-01 Klartext genau, /Pages zählt nicht', () => {
    for (const n of [1, 3, 50, 51, 120]) {
      const r = inspectPdf(plainPdf(n));
      assert.deepEqual(r, { ok: true, reason: null, pages: n }, `${n} Seiten`);
    }
  });

  it('PL-02 Objektströme werden mitgezählt', () => {
    for (const n of [1, 10, 50, 51, 200]) assert.equal(inspectPdf(objStmPdf(n)).pages, n, `${n} Seiten im Objektstrom`);
  });

  it('PL-03 mehrfach gespeicherte Seiten zählen einmal', () => {
    // inkrementelle Speicherung: Seite 3 und 4 werden mit gleicher Objektnummer neu geschrieben
    const again = '3 0 obj\n<< /Type /Page /Parent 2 0 R /Rotate 90 >>\nendobj\n4 0 obj\n<< /Type /Page /Parent 2 0 R >>\nendobj\n';
    assert.equal(inspectPdf(plainPdf(10, { extra: again })).pages, 10);
  });

  it('PL-04 Kopf, Vorspann, Verschlüsselung', () => {
    assert.deepEqual(inspectPdf(Buffer.from('Das ist eine Textdatei, kein PDF. '.repeat(20))), { ok: false, reason: 'not_pdf', pages: null });
    assert.equal(inspectPdf(Buffer.alloc(0)).reason, 'not_pdf');
    assert.equal(inspectPdf('kein Buffer').reason, 'not_pdf');
    // Vorspann (Mail-Anhang o. ä.) vor „%PDF-“ ist nach Norm bis 1024 Bytes erlaubt
    assert.equal(inspectPdf(plainPdf(4, { prefix: 'x'.repeat(500) })).pages, 4);
    assert.equal(inspectPdf(plainPdf(4, { prefix: 'x'.repeat(2000) })).reason, 'not_pdf');
    // verschlüsselt: Verweis oder Wörterbuch
    assert.equal(inspectPdf(Buffer.from(plainPdf(4).toString('latin1').replace('/Size', '/Encrypt 9 0 R /Size'), 'latin1')).reason, 'encrypted');
    assert.equal(inspectPdf(Buffer.from(plainPdf(4).toString('latin1').replace('/Size', '/Encrypt << /Filter /Standard >> /Size'), 'latin1')).reason, 'encrypted');
    // der Begriff im Seitentext ist kein Befund
    assert.equal(inspectPdf(plainPdf(4, { extra: '(Mit /Encrypt schaltet man Passwörter ein)\n' })).ok, true);
  });

  it('PL-05 unbekannte Zahl und Zip-Bombe', () => {
    const broken = inspectPdf(objStmPdf(12, { corrupt: true }));
    assert.deepEqual(broken, { ok: true, reason: null, pages: null }, 'nicht entpackbar → unbekannt, nicht abgelehnt');
    // 100 MB Nullen komprimieren auf wenige KB; die Ausgabe wird auf 16 MB je Strom begrenzt
    const bomb = deflateSync(Buffer.alloc(100 * 1024 * 1024));
    const head = Buffer.from(`%PDF-1.5\n1 0 obj\n<< /Type /ObjStm /N 1 /First 4 /Length ${bomb.length} /Filter /FlateDecode >>\nstream\n`, 'latin1');
    const t0 = Date.now();
    const r = inspectPdf(Buffer.concat([head, bomb, Buffer.from('\nendstream\nendobj\n', 'latin1')]));
    assert.equal(r.ok, true);
    assert.equal(r.pages, null);
    assert.ok(Date.now() - t0 < 3000, 'Zip-Bombe bremst nicht aus');
  });

  it('PL-05b gängige Größen sind schnell', () => {
    const big = plainPdf(2000, { extra: 'x'.repeat(5 * 1024 * 1024) });
    const t0 = Date.now();
    assert.equal(inspectPdf(big).pages, 2000);
    assert.ok(Date.now() - t0 < 1500, `Zählung dauerte ${Date.now() - t0} ms`);
  });
});

// ── Route mit KI-Attrappe ─────────────────────────────────────────────────────
const MOCK_OK = { subject: 'x', totalBlocks: 1, recommendedOrder: [1], blocks: [{ id: 1, title: 'M', difficulty: 'leicht', estimatedMinutes: 5, content: 'X', subtopics: [] }] };
const mock = { calls: 0 };
let server, port, setBudget, createBudget;
before(async () => {
  process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || 'test-key-pdf-x001';
  const mod = await import('../server/index.js');
  const { createAiBudget } = await import('../server/aiBudget.js');
  createBudget = createAiBudget;
  setBudget = mod.__setAiBudgetForTesting;
  mod.__setClientForTesting({
    messages: {
      stream() {
        mock.calls++;
        return { async finalMessage() { return { stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 10 }, content: [{ type: 'text', text: JSON.stringify(MOCK_OK) }] }; } };
      },
    },
  });
  server = await new Promise((r) => { const s = mod.app.listen(0, '127.0.0.1', () => r(s)); });
  port = server.address().port;
});
after(() => new Promise((r) => server?.close(r)));

async function analyzePdf(buf, { name = 'skript.pdf', mediaType = 'application/pdf' } = {}) {
  const res = await fetchAnalysis(`http://127.0.0.1:${port}/api/analyze`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ topic: 'T', files: [{ name, base64: buf.toString('base64'), mediaType }] }),
  });
  return { status: res.status, json: await res.json() };
}

describe('Route', () => {
  it('PL-06 51 Seiten abgelehnt, 50 durchgelassen', async () => {
    setBudget(createBudget({ limitUsd: 1000 }));
    const before = mock.calls;
    const over = await analyzePdf(plainPdf(MAX_PDF_PAGES + 1));
    assert.equal(over.status, 400);
    assert.equal(over.json.error, 'Dieses PDF hat mehr als 50 Seiten. Wähle einen Abschnitt oder teile die Datei auf.');
    assert.equal(mock.calls, before, 'kein KI-Aufruf');
    const compressed = await analyzePdf(objStmPdf(MAX_PDF_PAGES + 1));
    assert.equal(compressed.status, 400, 'auch in Objektströmen');
    const ok = await analyzePdf(plainPdf(MAX_PDF_PAGES));
    assert.equal(ok.status, 200);
    assert.equal(mock.calls, before + 1);
  });

  it('PL-07 nicht lesbar: Textdatei, verschlüsselt', async () => {
    const before = mock.calls;
    const fake = await analyzePdf(Buffer.from('Nur Text, gar kein PDF.'.repeat(10)));
    assert.equal(fake.status, 400);
    assert.equal(fake.json.error, PDF_UNREADABLE_TEXT);
    const enc = await analyzePdf(Buffer.from(plainPdf(3).toString('latin1').replace('/Size', '/Encrypt 7 0 R /Size'), 'latin1'));
    assert.equal(enc.status, 400);
    assert.equal(enc.json.error, PDF_UNREADABLE_TEXT);
    assert.doesNotMatch(enc.json.error, /!|Fehler|ungültig/);
    assert.equal(mock.calls, before);
  });

  it('PL-08b Reservierung: 50 Seiten viel, 5 Seiten wenig, unbekannt vorsichtig', async () => {
    // Hier zählt die RESERVIERTE Summe vor dem Aufruf.
    const reserved = [];
    setBudget({ reserve(usd) { reserved.push(usd); return () => {}; }, snapshot: () => ({}) });
    const small = plainPdf(MAX_PDF_PAGES); // wenige KB, aber 50 Seiten
    assert.ok(small.length < 20_000, 'winzige Datei: die Bytes allein hätten fast nichts reserviert');
    assert.equal((await analyzePdf(small)).status, 200);
    assert.equal((await analyzePdf(plainPdf(5))).status, 200);
    assert.equal((await analyzePdf(objStmPdf(12, { corrupt: true }))).status, 200);
    const [fifty, five, unknown] = reserved;
    // 50 × 4.568 Token × 3 $/Mio. = 0,69 $ plus höchstens 8.000 Ausgabe-Token (0,12 $)
    assert.ok(fifty > 0.78 && fifty < 0.9, `50 Seiten: ${fifty}`);
    assert.ok(five > 0.18 && five < 0.25, `5 Seiten: ${five}`);
    // unbekannt: 150.000 Token (0,45 $) + 0,12 $
    assert.ok(unknown > 0.55 && unknown < 0.62, `unbekannt: ${unknown}`);
    setBudget(createBudget({ limitUsd: 1000 }));
  });
});

describe('Budget-Schätzung', () => {
  it('PL-08 Festwerte und Seitenrechnung', async () => {
    const { estimateInputTokens } = await import('../server/aiBudget.js');
    assert.equal(pdfTokenEstimate(50), 50 * TOKENS_PER_PDF_PAGE);
    assert.equal(pdfTokenEstimate(null), UNKNOWN_PDF_TOKENS);
    assert.equal(pdfTokenEstimate(0), UNKNOWN_PDF_TOKENS);
    const tiny = [{ type: 'document', source: { data: 'a'.repeat(1000) } }];
    const byBytes = estimateInputTokens({ userContent: tiny });
    const byPages = estimateInputTokens({ userContent: tiny, knownFileTokens: pdfTokenEstimate(50) });
    assert.ok(byPages - byBytes > 200_000 && byBytes < 100, `${byBytes} → ${byPages}`);
    assert.equal(estimateInputTokens({ userContent: tiny, knownFileTokens: null }), byBytes, 'ohne Angabe wie bisher');
  });
});

describe('Browser', () => {
  it('PL-09 nie mehr Seiten als der Server; gleiche Grenze und Texte', () => {
    assert.equal(CLIENT_MAX, MAX_PDF_PAGES);
    assert.equal(CLIENT_MANY, PDF_TOO_MANY_PAGES_TEXT);
    assert.equal(CLIENT_UNREADABLE, PDF_UNREADABLE_TEXT);
    for (const buf of [plainPdf(7), plainPdf(51), objStmPdf(60), objStmPdf(5, { corrupt: true })]) {
      const server = inspectPdf(buf).pages;
      const client = inspectPdfLight(new Uint8Array(buf)).pages;
      assert.ok(client === null || client <= server, `Browser ${client} > Server ${server}`);
    }
    assert.equal(inspectPdfLight(new Uint8Array(plainPdf(51))).pages, 51);
    assert.equal(pdfProblemText(new Uint8Array(plainPdf(51))), PDF_TOO_MANY_PAGES_TEXT);
    assert.equal(pdfProblemText(new Uint8Array(plainPdf(50))), null);
    assert.equal(pdfProblemText(new Uint8Array(objStmPdf(60))), null, 'im Browser nicht sicher zählbar: der Server entscheidet');
    assert.equal(pdfProblemText(new Uint8Array(Buffer.from('kein PDF, nur Text'))), PDF_UNREADABLE_TEXT);
  });

  it('PL-10 Gutschrift im Analyse-Limit, Upload nutzt die Vorprüfung', () => {
    const src = read('server/index.js');
    assert.match(src, /if \(!pdf\.ok\) \{\n\s*refundAnalyzeAttempt\(req\);/);
    assert.match(src, /pdf\.pages > MAX_PDF_PAGES\) \{\n\s*refundAnalyzeAttempt\(req\);/);
    const ui = read('src/screens/onboarding/OnboardingScreen1.jsx');
    assert.match(src, /pdfPageSum > MAX_PDF_PAGES\) \{\n\s*refundAnalyzeAttempt\(req\);/);
    assert.match(ui, /const problem = pdfProblemText\(bytes, pdf\);\n\s*if \(problem\) return \{ problem \};/);
  });
});
