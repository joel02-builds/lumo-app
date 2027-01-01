/**
 * Material aus dem Formular: Dateien lesen, sammeln und erst beim Absenden zu einem Text machen
 * ─────────────────────────────────────────────────────────────────────────────
 * Prüfung vom 28.12.2026: Jede Datei ging doppelt hinaus (base64 und noch einmal als Text), darum scheiterten PDFs ab etwa
 * 2,7 MB am 10-MB-Limit des Servers. Der Text der TXT-Dateien wurde schon beim Auswählen ins Textfeld gemischt: Die zweite
 * Datei fiel still weg, eine entfernte ging trotzdem mit.
 *
 * Jetzt: PDFs gehen einmal als Datei hinaus, TXT nur als Text. Beides bleibt getrennt in der Liste (`files`), das Textfeld
 * gehört allein dem Nutzer, und `composeMaterial` setzt den Text beim Absenden zusammen. Dieselbe Funktion rechnet die Warnung aus.
 *
 * Auch der Server benutzt `hasReadableText`: Diese Datei bleibt frei von Importen.
 */

const MB = 1024 * 1024;
/**
 * Alle Dateien zusammen. Die einzige Stelle mit dieser Zahl: Browser, Server und alle Texte lesen sie hier. Die Grenze setzt der
 * Arbeitsspeicher des Servers (512 MB), gemessen in docs/MESSUNG-2027-01-01.md. Wer sie erhöht, muss neu messen.
 */
export const MAX_TOTAL_FILE_SIZE = 20 * MB;
export const MAX_TOTAL_MB = MAX_TOTAL_FILE_SIZE / MB;
export const MAX_FILES = 5;
/** „23,4 MB“, aufgerundet: Knapp über der Grenze stünde sonst „20,0 MB ist zu groß, höchstens 20 MB“. */
const sizeText = (bytes) => `${(Math.ceil((bytes / MB) * 10) / 10).toFixed(1).replace('.', ',')} MB`;
/** Eine Datei allein ist schon zu groß: wie groß sie ist und was hilft. */
export const fileTooLargeText = (name, bytes) => `„${name}“ ist ${sizeText(bytes)} groß. Mehr als ${MAX_TOTAL_MB} MB gehen nicht. Teile die Datei in zwei Hälften, speichere sie kleiner oder füge den Text direkt ein.`;
/** Die Antwort des Servers. Ohne Angabe (die Anfrage war zu groß zum Lesen) fehlt die Größe. */
export const tooLargeText = (bytes = 0, count = 2) => `${count === 1 ? 'Deine Datei ist' : 'Deine Dateien sind zusammen'} ${bytes ? `${sizeText(bytes)} groß` : 'zu groß'}. Mehr als ${MAX_TOTAL_MB} MB gehen nicht. Teile das Material auf, speichere es kleiner oder füge den Text direkt ein.`;
/** So viel Text liest Lumo (MAX_MATERIAL_CHARS im Server). */
export const MAX_MATERIAL_CHARS = 32000;
/** Etwas mehr als das geht hinaus: Daran erkennt der Server, dass er gekürzt hat, und sagt es der KI. */
const MAX_SEND_CHARS = 50000;

/**
 * Langes Material: Die Analyse dauert dann ein bis drei Minuten (29.12.2026: 15 Seiten, 84 s), und mehr als etwa 900 Wörter passen nicht in
 * die Blöcke. Form (Hinweis) und Server (Wartetext) fragen dieselbe Funktion.
 */
export const LONG_TEXT_WORDS = 1200;
export const LONG_PDF_PAGES = 10;
export const countWords = (text) => (typeof text === 'string' ? text.trim().split(/\s+/).filter(Boolean).length : 0);
export const isLongMaterial = (text, pages) => countWords(text) > LONG_TEXT_WORDS || pages > LONG_PDF_PAGES;

/** Steht da überhaupt etwas? Leerzeichen, Striche und Punkte allein sind kein Material. */
export const hasReadableText = (text) => typeof text === 'string' && /[\p{L}\p{N}]/u.test(text);

/**
 * Bytes einer Textdatei → Text, oder null, wenn es keiner ist. Der Windows-Editor speichert als UTF-8, als „ANSI“ (Windows-1252)
 * oder als „Unicode“ (UTF-16 mit Vorspann). Gültiges UTF-8 ist nie zufällig ANSI-Text mit Umlauten, darum zuerst streng als UTF-8.
 */
export function decodeText(bytes) {
  const as = (encoding, options) => new TextDecoder(encoding, options).decode(bytes);
  let text;
  if (bytes[0] === 0xff && bytes[1] === 0xfe) text = as('utf-16le');
  else if (bytes[0] === 0xfe && bytes[1] === 0xff) text = as('utf-16be');
  else { try { text = as('utf-8', { fatal: true }); } catch { text = as('windows-1252'); } }
  return text.includes('\0') ? null : text; // Nullbytes: ein Bild, ein Archiv oder etwas anderes, das nur .txt heißt
}

const isSame = (a, b) => a.size === b.size && a.base64 === b.base64 && a.text === b.text;
/** „skript.pdf“ gibt es schon mit anderem Inhalt → „skript (2).pdf“ */
function freeName(name, files) {
  const taken = new Set(files.map((f) => f.name)); if (!taken.has(name)) return name;
  const [, stem, ending] = /^(.*?)(\.[^.]*)?$/s.exec(name);
  for (let n = 2; ; n += 1) { const next = `${stem} (${n})${ending ?? ''}`; if (!taken.has(next)) return next; }
}

/**
 * Gelesene Dateien in die Liste aufnehmen. Was nicht hineinpasst, steht mit Namen in `messages`: Still fällt nichts weg.
 * Eine Datei: { name, size, text } oder { name, size, base64, mediaType, pages } (pages null = im Browser nicht zählbar).
 */
export function addFiles(current, incoming, { maxPages, pagesText }) {
  const files = [...current]; const messages = []; const left = { count: [], size: [], pages: [], sum: 0 };
  const sum = (key) => files.reduce((n, f) => n + (f[key] || 0), 0);
  for (const file of incoming) {
    if (files.some((f) => isSame(f, file))) messages.push(`„${file.name}“ ist schon dabei.`);
    else if (files.length >= MAX_FILES) left.count.push(file.name);
    else if (sum('size') + file.size > MAX_TOTAL_FILE_SIZE) { left.size.push(`${file.name} (${sizeText(file.size)})`); left.sum += file.size; }
    else if (file.pages && sum('pages') + file.pages > maxPages) left.pages.push(file.name);
    else files.push({ ...file, name: freeName(file.name, files) });
  }
  const tell = (names, why) => { if (names.length) messages.push(`${why} Nicht dabei: ${names.join(', ')}`); };
  tell(left.count, `Mehr als ${MAX_FILES} Dateien gehen nicht auf einmal.`);
  tell(left.size, `Deine Dateien wären zusammen ${sizeText(sum('size') + left.sum)} groß. Mehr als ${MAX_TOTAL_MB} MB gehen nicht auf einmal. Lade sie nacheinander als eigene Fächer hoch.`);
  tell(left.pages, pagesText);
  return { files, messages };
}

/**
 * Was hinausgeht: der Text aus dem Textfeld und allen Textdateien der Liste, dazu die PDFs. `total` ist die ganze Länge,
 * `cut` nennt alles, was nicht mehr vollständig unter MAX_MATERIAL_CHARS passt.
 */
export function composeMaterial(typed, files) {
  const list = files || [];
  const parts = [...(hasReadableText(typed) ? [{ name: 'Eingefügter Text', text: typed }] : []), ...list.filter((f) => hasReadableText(f?.text))];
  // Eine Quelle allein braucht keine Überschrift
  const pieces = parts.length === 1 ? [parts[0].text] : parts.map((p, i) => `${i ? '\n\n' : ''}--- ${p.name} ---\n${p.text}`);
  let total = 0;
  const cut = parts.filter((_, i) => { total += pieces[i].length; return total > MAX_MATERIAL_CHARS; }).map((p) => p.name);
  const pdfs = list.filter((f) => f?.base64).map(({ name, base64, mediaType }) => ({ name, base64, mediaType }));
  return { materialText: pieces.join('').slice(0, MAX_SEND_CHARS), pdfs, total, cut };
}
