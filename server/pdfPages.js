/**
 * PDF prüfen und Seiten zählen – ohne Abhängigkeit
 * ─────────────────────────────────────────────────────────────────────────────
 * Warum: Die Dateigröße allein begrenzt ein PDF schlecht. Bytes sind ein schlechter Ersatz für
 * Seiten: ein Text-PDF mit 7 MB hat über 600 Seiten, ein Scan mit 7 MB nur 30. Ein 200-Seiten-PDF
 * kann bis zu 2,9 $ kosten und damit fast das ganze Tagesbudget (3 $) in einem Aufruf aufbrauchen
 * (docs/PDF-LIMITS-ANALYSE.md). Anthropic verlangt außerdem „Standard PDF (no passwords/encryption)“
 * (platform.claude.com/docs/en/build-with-claude/pdf-support, gelesen 2026-12-09).
 *
 * Methode (Näherung, keine PDF-Bibliothek):
 *   1. Kopf: Das Dokument muss mit „%PDF-“ beginnen (die PDF-Norm erlaubt Vorspann bis zu 1024 Bytes).
 *   2. Verschlüsselung: ein „/Encrypt“-Eintrag im Dokument → nicht lesbar für Lumo (siehe unten).
 *   3. Seiten: Jede Seite ist ein Objekt „/Type /Page“ (nicht „/Pages“, das ist der Seitenbaum).
 *      Gezählt werden die verschiedenen Objektnummern. Moderne PDFs (ab Version 1.5) packen viele
 *      Objekte in komprimierte „Objektströme“ (/Type /ObjStm, FlateDecode); diese werden mit dem in
 *      Node eingebauten zlib entpackt (Ausgabe je Strom und insgesamt begrenzt, gegen Zip-Bomben).
 *      Mehrfach gespeicherte Seiten (inkrementelle Speicherungen) zählen einmal.
 *   4. Findet die Zählung gar keine Seite (z. B. weil alle Objekte in nicht entpackbaren Strömen
 *      liegen), ist die Zahl UNBEKANNT (null). Dann wird nicht nach Seiten abgelehnt; es bleiben das
 *      Größenlimit (src/utils/material.js) und eine vorsichtige Budget-Reservierung (UNKNOWN_PDF_TOKENS).
 *
 * Grenzen der Methode (bewusst so, siehe PR):
 *   • Es ist eine Zählung, kein Parser: kaputte oder absichtlich gebaute Dateien können eine falsche
 *     Zahl liefern. Das Tagesbudget und die Byte-Grenze bleiben als zweites Netz.
 *   • Verschlüsselte PDFs werden abgelehnt, auch solche, die sich ohne Passwort öffnen lassen
 *     (nur Besitzer-Passwort): Sie lassen sich ohne Verschlüsselung neu speichern („Als PDF drucken“).
 *   • Ob Anthropic ein PDF akzeptiert, das hier durchgeht, prüft diese Funktion nicht.
 */
import { inflateSync, constants } from 'node:zlib';

export const MAX_PDF_PAGES = 50;
/** Token-Obergrenze je Seite: 3.000 Text + 1.568 Bild (Anthropic-Doku: 1.500–3.000 Text, höchstens 1.568 Bild). */
export const TOKENS_PER_PDF_PAGE = 4568;
/** Reservierung, wenn die Seitenzahl nicht ermittelt werden konnte (entspricht ca. 33 Seiten). */
export const UNKNOWN_PDF_TOKENS = 150_000;

const MAX_INFLATED_PER_STREAM = 16 * 1024 * 1024;
const MAX_INFLATED_TOTAL = 48 * 1024 * 1024;
const HEADER_WINDOW = 1024;

export const PDF_TOO_MANY_PAGES_TEXT = `Dieses PDF hat mehr als ${MAX_PDF_PAGES} Seiten. Wähle einen Abschnitt oder teile die Datei auf.`;
/** Alle PDFs zusammen. */
export const PDF_TOTAL_PAGES_TEXT = `Deine PDFs haben zusammen mehr als ${MAX_PDF_PAGES} Seiten. Nimm eine Datei weniger oder wähle einen Abschnitt.`;
export const PDF_UNREADABLE_TEXT = 'Dieses PDF kann ich nicht öffnen. Wenn es mit einem Passwort geschützt ist, speichere es ohne Passwort neu oder füge den Text direkt ein.';

const PAGE_RE = /\/Type\s*\/Page(?![A-Za-z])/g;
const OBJ_RE = /(\d+)\s+(\d+)\s+obj\b/g;

/** Objektnummer der Definition („12 0 obj“), in der die Position liegt; null, wenn keine davor steht. */
function objectIdAt(headers, pos) {
  let lo = 0;
  let hi = headers.length - 1;
  let found = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (headers[mid].pos <= pos) { found = headers[mid].id; lo = mid + 1; } else hi = mid - 1;
  }
  return found;
}

/** Zählt die verschiedenen Seitenobjekte in einem Text; „ids“ sammelt Schlüssel, damit mehrere Texte zusammenpassen. */
function collectPages(text, ids, prefix = '') {
  const headers = [];
  for (const m of text.matchAll(OBJ_RE)) headers.push({ pos: m.index, id: prefix + m[1] });
  for (const m of text.matchAll(PAGE_RE)) {
    const id = objectIdAt(headers, m.index);
    ids.add(id ?? `${prefix}@${m.index}`);
  }
}

/** Entpackte Objektströme, einer nach dem anderen (zusammen können es 48 MB sein): { text, objects: [Objektnummern] }. Nicht entpackbare werden übersprungen. */
function* readObjectStreams(latin1, buffer, onLarge) {
  let budget = MAX_INFLATED_TOTAL;
  let from = 0;
  while (budget > 0) {
    const kw = latin1.indexOf('stream', from);
    if (kw === -1) break;
    from = kw + 6;
    if (latin1.slice(Math.max(0, kw - 3), kw) === 'end') continue; // „endstream“
    // Wörterbuch des Stroms: höchstens 400 Zeichen davor
    const dict = latin1.slice(Math.max(0, kw - 400), kw);
    const dictStart = dict.lastIndexOf(' obj');
    const d = dictStart === -1 ? dict : dict.slice(dictStart);
    if (!/\/Type\s*\/ObjStm/.test(d) || !/\/FlateDecode/.test(d)) continue;
    let start = kw + 6;
    if (latin1[start] === '\r') start++;
    if (latin1[start] === '\n') start++;
    const end = latin1.indexOf('endstream', start);
    if (end === -1) continue;
    let found = null;
    try {
      const inflated = inflateSync(buffer.subarray(start, end), { maxOutputLength: Math.min(MAX_INFLATED_PER_STREAM, budget), finishFlush: constants.Z_SYNC_FLUSH });
      budget -= inflated.length;
      const text = inflated.toString('latin1');
      const first = Number(d.match(/\/First\s+(\d+)/)?.[1]);
      const n = Number(d.match(/\/N\s+(\d+)/)?.[1]);
      const nums = [];
      if (Number.isFinite(first) && Number.isFinite(n)) {
        const pairs = text.slice(0, first).trim().split(/\s+/).map(Number);
        for (let i = 0; i + 1 < pairs.length && nums.length < n; i += 2) nums.push({ id: pairs[i], offset: first + pairs[i + 1] });
      }
      found = { text, objects: nums };
    } catch { /* nicht entpackbar (beschädigt, verschlüsselt, zu groß): überspringen */ }
    from = end + 9;
    if (found) { yield found; onLarge(found.text.length); found = null; }
  }
}

/**
 * @param {Buffer} buffer Rohbytes des PDFs
 * @param {(bytes: number) => void} [onLarge] nach jedem entpackten Strom: Zeit zum Aufräumen (cleanUp in analyzeBody.js)
 * @returns {{ ok: boolean, reason: 'not_pdf'|'encrypted'|null, pages: number|null }}
 */
export function inspectPdf(buffer, onLarge = () => {}) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 8) return { ok: false, reason: 'not_pdf', pages: null };
  const head = buffer.subarray(0, HEADER_WINDOW).toString('latin1');
  if (!head.includes('%PDF-')) return { ok: false, reason: 'not_pdf', pages: null };
  const latin1 = buffer.toString('latin1');
  if (/\/Encrypt\s*(<<|\d+\s+\d+\s+R)/.test(latin1)) return { ok: false, reason: 'encrypted', pages: null };

  const ids = new Set();
  collectPages(latin1, ids);
  for (const s of readObjectStreams(latin1, buffer, onLarge)) {
    // Seiten im Objektstrom: Objektnummer aus der Kopftabelle des Stroms
    for (const m of s.text.matchAll(PAGE_RE)) {
      let id = null;
      for (const o of s.objects) { if (o.offset <= m.index) id = o.id; else break; }
      ids.add(id === null ? `s@${m.index}` : String(id));
    }
  }
  return { ok: true, reason: null, pages: ids.size > 0 ? ids.size : null };
}

/** Token-Schätzung für das Budget: nach Seiten, sonst vorsichtiger Festwert. */
export function pdfTokenEstimate(pages) {
  return Number.isInteger(pages) && pages > 0 ? pages * TOKENS_PER_PDF_PAGE : UNKNOWN_PDF_TOKENS;
}
