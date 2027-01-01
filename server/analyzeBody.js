/**
 * Die Anfrage einer Analyse lesen, ohne das PDF als Text in den Heap zu legen
 * ─────────────────────────────────────────────────────────────────────────────
 * express.json() macht aus einem 20-MB-PDF mehrere Texte zu je 28 MB, und V8 legt sie in den Heap. In einem Container mit 512 MB ist der
 * nur etwa 250 MB groß: Zwölf solche Uploads auf einmal beendeten den Server („heap out of memory“, docs/MESSUNG-2027-01-01.md). Darum
 * nimmt dieser Leser die Dateien als Bytes heraus, BEVOR er den Rest als JSON liest. Sie stehen danach als `bytes` an der Datei, `base64`
 * fehlt dann. Fehler tragen dieselben Kennungen wie bei express.json(), der globale Fehler-Handler in index.js kennt sie.
 *
 * Außerdem hier: wie viele Bytes alle Analysen zusammen belegen dürfen, vom Hochladen bis zum Ende des KI-Aufrufs.
 */
import { randomBytes } from 'node:crypto';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { MAX_TOTAL_FILE_SIZE } from '../src/utils/material.js';

const MB = 1024 * 1024;
/** base64 macht aus 3 Bytes 4 Zeichen. Dazu Platz für Text und die übrigen Felder. */
export const MAX_ANALYZE_BODY = Math.ceil(MAX_TOTAL_FILE_SIZE / 3) * 4 + MB;
/** Anfragen ohne große Dateien passen immer: Ihre Anzahl ist schon begrenzt, und wer nur Text schickt, soll nicht auf fremde PDFs warten. */
export const SMALL_BODY = MB / 2;
/**
 * So viele Bytes dürfen hochladende, wartende und laufende Analysen zusammen belegen (gezählt wird die Größe der Anfrage). Die Zahl der
 * Wartenden allein schützt nicht: Neun große PDFs brauchen ein Vielfaches von neun Texten. Drei ganz volle passen hinein. Mit vier blieben
 * von 512 MB nur noch 40 frei, mit fünf wurde der Server beendet (docs/MESSUNG-2027-01-01.md).
 */
export const MAX_HELD_BYTES = 3 * MAX_ANALYZE_BODY;
/**
 * Stücke über 32 MB gibt Linux sofort zurück, kleinere behält der Prozess und zerlöchert sich damit: Nach sieben Runden lag die Spitze
 * 70 MB höher. Der Rest des Stücks wird nie beschrieben und belegt deshalb nichts.
 */
const OWN_PIECE = 33 * MB;

export function createByteBudget(max = MAX_HELD_BYTES) {
  let held = 0;
  return {
    /**
     * @returns {((left?: number) => void)|null} gibt den Platz zurück (mehrfach aufrufbar); null = kein Platz. Mit `left` bleibt so viel
     * belegt: Kommt eine Anfrage ohne Größenangabe an, zählt erst das Höchste und nach dem Lesen, was wirklich da ist.
     */
    reserve(bytes) {
      if (bytes <= SMALL_BODY) return () => {};
      if (held + bytes > max) return null;
      held += bytes;
      let mine = bytes;
      return (left = 0) => { const next = left <= SMALL_BODY ? 0 : Math.min(mine, left); held -= mine - next; mine = next; };
    },
    held: () => held,
  };
}

/** Angekündigte Größe der Anfrage. Ohne Angabe zählt das Höchste. */
export const announcedBytes = (req) => {
  const length = Number(req.headers['content-length']);
  return Number.isInteger(length) && length >= 0 ? Math.min(length, MAX_ANALYZE_BODY) : MAX_ANALYZE_BODY;
};

setFlagsFromString('--expose_gc');
const collect = runInNewContext('gc');
/**
 * Nach einem großen PDF gleich aufräumen. V8 tut es erst, wenn sein eigener Heap wächst, aber die PDFs liegen daneben: Mehrere schon
 * erledigte Kopien blieben liegen und trieben die Spitze um über 100 MB hoch. Bei 15 MB Heap dauert es wenige Millisekunden.
 */
export const cleanUp = (bytes) => { if (bytes > SMALL_BODY) collect(); };

const KEY = Buffer.from('ase64":"'); // "base64":" und "fileBase64":". In einem Text stünde vor dem Anführungszeichen ein \, das passt nie.
const QUOTE = 0x22;
const CHUNK = 64 * 1024; // durch 4 teilbar, so bleibt jedes Stück für sich lesbar. Klein, denn große Texte räumt V8 erst spät weg

/** base64 an Ort und Stelle in Bytes wandeln: Das Ergebnis ist kürzer und überholt das Lesen nie. Ein zweites Stück Speicher je PDF entfällt. */
function decode(body, from, to) {
  let end = from;
  for (let at = from; at < to; at += CHUNK) end += body.write(body.latin1Slice(at, Math.min(at + CHUNK, to)), end, 'base64');
  return body.subarray(from, end);
}

/** Der Inhalt einer Anfrage: Dateien als Bytes, alles andere wie JSON.parse. Danach gehört `body` den Dateien. */
export function parseAnalyzeBody(body) {
  const mark = randomBytes(12).toString('hex'); // zufällig, damit niemand in seinem Text auf eine fremde Stelle zeigen kann
  const places = [];
  const rest = [];
  let from = 0;
  for (let at = body.indexOf(KEY); at !== -1; at = body.indexOf(KEY, from)) {
    const start = at + KEY.length;
    const end = body.indexOf(QUOTE, start);
    if (end === -1) break;
    rest.push(body.subarray(from, start), Buffer.from(end > start ? `${mark}${places.length}` : ''));
    if (end > start) places.push([start, end]);
    from = end;
  }
  rest.push(body.subarray(from));
  const data = JSON.parse(Buffer.concat(rest).toString('utf8'));
  const files = places.map(([start, end]) => decode(body, start, end)); // erst jetzt: Es überschreibt die Anfrage
  const bytesOf = (value) => (typeof value === 'string' && value.startsWith(mark) ? files[Number(value.slice(mark.length))] : Buffer.from(typeof value === 'string' ? value : '', 'base64'));
  const withBytes = ({ base64, ...file }) => ({ ...file, bytes: bytesOf(base64) });
  if (data?.fileBase64) data.fileBase64 = bytesOf(data.fileBase64);
  if (Array.isArray(data?.files)) data.files = data.files.map((file) => (file && typeof file === 'object' ? withBytes(file) : file));
  return data;
}

const failure = (status, type) => Object.assign(new Error(type), { status, type });

/** Express-Middleware statt express.json(). */
export function readAnalyzeBody(req, _res, next) {
  if (!req.is('application/json')) { next(); return; }
  if ((req.headers['content-encoding'] ?? 'identity') !== 'identity') { next(failure(415, 'encoding.unsupported')); return; }
  const length = Number(req.headers['content-length']);
  const isKnown = Number.isInteger(length) && length >= 0;
  let size = 0; let isOver = false;
  // Ein Stück, in das direkt geschrieben wird. Sonst lägen die Teile und das Ganze kurz nebeneinander.
  let whole = isKnown && length > MAX_ANALYZE_BODY ? null : Buffer.allocUnsafeSlow(isKnown && length <= SMALL_BODY ? length : OWN_PIECE);
  const finish = (err) => {
    if (isOver) return;
    isOver = true; whole = null;
    if (!err) { next(); return; }
    // Den Rest verwerfen und erst dann antworten: Eine Antwort mitten ins Hochladen sieht der Browser sonst als Verbindungsfehler.
    if (req.complete || req.destroyed) { next(err); return; }
    req.once('end', () => next(err)); req.once('close', () => { if (!req.complete) next(err); }); req.resume();
  };
  req.on('data', (chunk) => {
    if (isOver) return;
    size += chunk.length;
    if (size > MAX_ANALYZE_BODY) { finish(failure(413, 'entity.too.large')); return; }
    chunk.copy(whole, size - chunk.length);
  });
  req.on('end', () => {
    if (isOver) return;
    try { req.body = parseAnalyzeBody(size > SMALL_BODY || isKnown ? whole.subarray(0, size) : Buffer.from(whole.subarray(0, size))); req.releaseBytes?.(size); } catch { finish(failure(400, 'entity.parse.failed')); return; }
    finish();
  });
  req.on('close', () => finish(failure(400, 'request.aborted')));
  req.on('error', () => finish(failure(400, 'request.aborted')));
  if (isKnown && length > MAX_ANALYZE_BODY) finish(failure(413, 'entity.too.large'));
}
