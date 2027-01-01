/**
 * PDFs erst auf dem Weg zur KI in base64 wandeln
 * ─────────────────────────────────────────────────────────────────────────────
 * Das SDK baut die Anfrage als einen Text. Mit einem 20-MB-PDF liegen dann während der ganzen Analyse zwei Texte zu je 28 MB und eine
 * Kopie als Bytes im Speicher, bei drei Analysen über 400 MB von 512 (docs/MESSUNG-2027-01-01.md). Darum bekommt das SDK nur eine Marke,
 * und `fetchWithPdfs` setzt an ihre Stelle den Inhalt, Stück für Stück in ein Blob (außerhalb des Heaps, mit bekannter Länge). Danach
 * ist das PDF selbst überflüssig: Ein zweiter Versuch (secondTry.js) schickt dasselbe Blob. Was hinausgeht, ist Byte für Byte dasselbe
 * wie vorher (tests/big-pdf.test.js GP-05).
 */
import { randomBytes } from 'node:crypto';

const MARK_RE = /lumo-pdf-[0-9a-f]{32}/g;
// Beide durch 3 teilbar: base64 ohne Füllzeichen in der Mitte. Gelesen wird klein (große Texte räumt V8 erst spät weg), abgelegt in
// großen Stücken (viele kleine zerlöchern den Speicher).
const READ = 48 * 1024;
const STORE = 64 * READ;
const pdfs = new Map(); // Marke → Buffer, nach dem ersten Senden die fertige Anfrage als Blob

/** Marken für die PDFs einer Anfrage. `release` gibt den Inhalt frei. */
export function withPdfMarks(content) {
  const marks = [];
  const marked = content.map((part) => {
    if (!Buffer.isBuffer(part.source?.data)) return part;
    const mark = `lumo-pdf-${randomBytes(16).toString('hex')}`;
    marks.push(mark); pdfs.set(mark, part.source.data);
    return { ...part, source: { ...part.source, data: mark } };
  });
  return { content: marked, release: () => marks.forEach((mark) => pdfs.delete(mark)) };
}

/**
 * Jedes Stück wird gleich ein eigenes Blob: Das kopiert sofort, darum reicht ein einziger Zwischenspeicher. Gäbe man dem großen Blob die
 * Stücke selbst, sammelte es sie erst alle ein, und jedes enthielte den Inhalt des letzten (Node 24).
 */
function* pieces(text, marks) {
  const store = Buffer.allocUnsafeSlow((STORE / 3) * 4);
  let from = 0;
  for (const { 0: mark, index } of marks) {
    yield text.slice(from, index);
    const bytes = pdfs.get(mark);
    for (let at = 0; at < bytes.length; at += STORE) {
      const end = Math.min(at + STORE, bytes.length);
      let size = 0;
      for (let i = at; i < end; i += READ) size += store.latin1Write(bytes.base64Slice(i, Math.min(i + READ, end)), size);
      yield new Blob([store.subarray(0, size)]);
    }
    from = index + mark.length;
  }
  yield text.slice(from);
}

/** Für `new Anthropic({ fetch })`. */
export function fetchWithPdfs(url, init) {
  if (pdfs.size === 0 || typeof init?.body !== 'string') return fetch(url, init);
  const marks = [...init.body.matchAll(MARK_RE)].filter(([mark]) => pdfs.has(mark)); // eine erfundene Marke in einem Text bleibt Text
  if (marks.length === 0) return fetch(url, init);
  const known = pdfs.get(marks[0][0]);
  const body = known instanceof Blob ? known : new Blob(pieces(init.body, marks));
  for (const [mark] of marks) pdfs.set(mark, body);
  return fetch(url, { ...init, body });
}
