/**
 * PDF-Vorprüfung im Browser (Seiten und Lesbarkeit), bevor der Nutzer warten muss
 * ─────────────────────────────────────────────────────────────────────────────
 * Die verbindliche Prüfung macht der Server (server/pdfPages.js, mit Objektströmen und Budget).
 * Hier nur die schnelle, vorsichtige Variante: Kopf „%PDF-“, „/Encrypt“ und die Seitenobjekte, die
 * im Klartext stehen. Sie kann zu WENIG zählen (komprimierte Objektströme), nie zu viel – ein PDF
 * wird im Browser also nur abgelehnt, wenn es sicher über der Grenze liegt. Alles andere prüft der
 * Server. Grenze und Texte müssen mit dem Server übereinstimmen (tests/pdf-limits.test.js).
 */
export const MAX_PDF_PAGES = 50;
export const PDF_TOO_MANY_PAGES_TEXT = `Dieses PDF hat mehr als ${MAX_PDF_PAGES} Seiten. Wähle einen Abschnitt oder teile die Datei auf.`;
/** Alle PDFs zusammen; hängt die App an, was darum nicht dabei ist. */
export const PDF_TOTAL_PAGES_TEXT = `Deine PDFs haben zusammen mehr als ${MAX_PDF_PAGES} Seiten. Nimm eine Datei weniger oder wähle einen Abschnitt.`;
export const PDF_UNREADABLE_TEXT = 'Dieses PDF kann ich nicht öffnen. Wenn es mit einem Passwort geschützt ist, speichere es ohne Passwort neu oder füge den Text direkt ein.';

const HEADER_WINDOW = 1024;
const PAGE_RE = /\/Type\s*\/Page(?![A-Za-z])/g;
const OBJ_RE = /(\d+)\s+(\d+)\s+obj\b/g;

/** @param {Uint8Array} bytes @returns {{ ok: boolean, reason: 'not_pdf'|'encrypted'|null, pages: number|null }} */
export function inspectPdfLight(bytes) {
  if (!bytes || bytes.length < 8) return { ok: false, reason: 'not_pdf', pages: null };
  const latin1 = new TextDecoder('latin1').decode(bytes);
  if (!latin1.slice(0, HEADER_WINDOW).includes('%PDF-')) return { ok: false, reason: 'not_pdf', pages: null };
  if (/\/Encrypt\s*(<<|\d+\s+\d+\s+R)/.test(latin1)) return { ok: false, reason: 'encrypted', pages: null };
  const headers = [...latin1.matchAll(OBJ_RE)].map((m) => ({ pos: m.index, id: m[1] }));
  const ids = new Set();
  for (const m of latin1.matchAll(PAGE_RE)) {
    let id = null;
    for (let lo = 0, hi = headers.length - 1; lo <= hi;) {
      const mid = (lo + hi) >> 1;
      if (headers[mid].pos <= m.index) { id = headers[mid].id; lo = mid + 1; } else hi = mid - 1;
    }
    ids.add(id ?? '@' + m.index);
  }
  return { ok: true, reason: null, pages: ids.size > 0 ? ids.size : null };
}

/** Ruhiger Hinweistext, wenn das PDF sicher nicht geht; sonst null (dann entscheidet der Server). */
export function pdfProblemText(bytes, r = inspectPdfLight(bytes)) {
  if (!r.ok) return PDF_UNREADABLE_TEXT;
  if (r.pages !== null && r.pages > MAX_PDF_PAGES) return PDF_TOO_MANY_PAGES_TEXT;
  return null;
}
