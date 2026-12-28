/**
 * Anführungszeichen: kein Text darf an einem Zitat abbrechen
 * ─────────────────────────────────────────────────────────────────────────────
 * Die KI antwortet in JSON. Dort beendet ein gerades " das Textfeld. Öffnet das Modell ein Zitat mit „ und schließt es mit ",
 * fehlt der Rest des Textes, und das JSON bleibt trotzdem gültig. Live am 28.12.2026: Alle drei Blöcke einer Analyse endeten so
 * („Die Beziehungsebene liegt „unter Wasser“, Rest weg), auch eine Chat-Antwort.
 *
 * Darum sieht das Modell nur noch »…« und schreibt nur noch »…«. Dafür gibt es kein gerades Gegenstück, das es verwechseln kann.
 *   forModel   alles, was hinausgeht: jedes Zitat wird »…«, einzelne Zeichen ohne Partner fallen weg, Zoll und Sekunden werden ″
 *   fromModel  alles, was zurückkommt: abgebrochene Texte erkennen und kürzen, danach »…« wieder als „…“
 * Beides ruft nur askOnce (index.js) auf, es gilt also für jede Route. Gespeichert und angezeigt wird immer „…“.
 *
 * Grenze: Programmcode verliert dabei seine geraden Zeichen (print("x") erscheint als print(„x“)).
 */
import { splitSentences } from './materialGuard.js';

const DOUBLE = /["„“”‟«»＂〝〞]/;
const ENDS_WORD = /[.,;:!?)\]}]/;

/** Steht das Zeichen am Anfang eines Wortes ('auf'), am Ende ('zu') oder frei ('offen')? */
function placeOf(text, i, openedJustBefore) {
  const before = text[i - 1]; const after = text[i + 1];
  const starts = before === undefined || /[\s([{<*_/=:,>–—-]/.test(before) || openedJustBefore;
  const goesOn = after !== undefined && !/\s/.test(after) && (!ENDS_WORD.test(after) || text.slice(i + 1, i + 3) === '..');
  if (starts && goesOn) return 'auf';
  return starts ? 'offen' : 'zu';
}

/** Schließt `mark` das Zitat, das mit `opener` begann, egal wo es steht? */
const closes = (mark, opener) => mark === '”' || mark === '〞' || (mark === '“' && opener === '„') || (mark === '«' && opener === '»') || (mark === '»' && opener === '«');

/** Zitate eines Absatzes paaren. `ours`: Text des Modells, dort öffnet » immer und « schließt immer. @returns {{ pairs: [number, number][], lone: number[], drop: number[], primes: number[] }} Stellen im Text */
function pair(text, ours) {
  const open = []; const pairs = []; const drop = []; const primes = [];
  for (let i = 0; i < text.length; i += 1) {
    const mark = text[i];
    if (!DOUBLE.test(mark)) continue;
    const top = open.at(-1);
    if (ours && mark === '»') { open.push(i); continue; }
    if (ours && mark === '«') { if (top === undefined) drop.push(i); else pairs.push([open.pop(), i]); continue; }
    const place = placeOf(text, i, top === i - 1);
    const digits = mark === '"' && /\d+$/.exec(text.slice(Math.max(0, i - 6), i))?.[0];
    if (digits && digits.length < 4) {
      // 24" ist ein Maß. Läuft gerade ein Zitat, nur dann, wenn das nächste Zeichen es noch schließt („Ein 24" Monitor“).
      let next = i + 1; while (next < text.length && !DOUBLE.test(text[next])) next += 1;
      if (top === undefined || (next < text.length && placeOf(text, next, false) === 'zu')) { primes.push(i); continue; }
    }
    const isCloser = top !== undefined && (closes(mark, text[top]) || place === 'zu' || (place === 'offen' && mark !== '„'));
    if (mark !== '„' && mark !== '〝' && isCloser) { open.pop(); pairs.push([top, i]); }
    else if (mark === '„' || mark === '〝' || place !== 'zu') open.push(i); // steht es allein, bleibt es in lone und fällt weg
    else drop.push(i);
  }
  return { pairs, lone: open, drop, primes };
}

// Andere Schreibweisen vorab: ,,Wort'' und ``Wort'' sind doppelte Zeichen, 5'30" sind Minuten und Sekunden.
const tidy = (text) => text
  .replace(/(^|[\s(])(?:,,|``)(?=[^\s,`])/g, '$1„')
  .replace(/(?<=\S)(?:''|´´|’’)/g, '”').replace(/''(?=\S)/g, '"')
  .replace(/(\d\s?)['’´](?=\s?\d{1,2}(?:[.,]\d+)?\s?["″])/g, '$1′');

// Einfache Zeichen nur als klares Paar. Ein Apostroph (geht’s, Hans' Buch) bleibt, was er ist. Gerade ' in Programmcode auch.
const SINGLES = [
  /(?<![\p{L}\p{N}])‚(?=\S)([^‚\n]{0,300}?\S)[‘’'](?![\p{L}\p{N}])/gu,
  /(?<![\p{L}\p{N}])‘(?=\S)([^‘’\n]{0,300}?\S)’(?![\p{L}\p{N}])/gu,
  /(?<![\p{L}\p{N}])›(?=\S)([^›\n]{0,300}?\S)‹(?![\p{L}\p{N}])/gu,
];
const STRAIGHT = /(?<![\p{L}\p{N}(\[{=])'(?![sn]\b)(?=\p{L})([^'\n]{0,300}?\S)'(?![\p{L}\p{N}])/gu;
// Ein einfaches Zeichen, das nie geschlossen wird. Bliebe es stehen, sähe derselbe Text in der Antwort wie abgebrochen aus (cutAt).
const LONE_SINGLE = /(^|[\s(„»])[‚›]+(?=[^\s‘’'‹][^‘’'‹]*$)/gu;
const looksLikeCode = (text) => /[;{}]|\w\(|==?\s*'/.test(text);

function rewrite(text, [open, close, innerOpen, innerClose], ours) {
  return text.split(/(\n[ \t]*\n\s*)/).map((part) => {
    const { pairs, lone, drop, primes } = pair(part, ours);
    const to = new Map();
    for (const i of [...lone, ...drop]) {
      to.set(i, '');
      if (/^\s?$/.test(part[i - 1] ?? '') && part[i + 1] === ' ') to.set(i + 1, ''); // sonst bliebe ein doppeltes Leerzeichen
    }
    for (const i of primes) to.set(i, '″');
    for (const [a, b] of pairs) {
      const isInner = pairs.some(([x, y]) => x < a && b < y); // Zitat im Zitat
      to.set(a, isInner ? innerOpen : open); to.set(b, isInner ? innerClose : close);
    }
    const out = part.split('').map((c, i) => to.get(i) ?? c).join('');
    const singles = SINGLES.reduce((t, re) => t.replace(re, `${innerOpen}$1${innerClose}`), out);
    return (looksLikeCode(singles) ? singles : singles.replace(STRAIGHT, `${innerOpen}$1${innerClose}`)).replace(LONE_SINGLE, '$1');
  }).join('');
}

const toModel = (text) => rewrite(tidy(text), ['»', '«', '›', '‹']);
const toApp = (text) => rewrite(tidy(text), ['„', '“', '‚', '‘'], true);

/** Nachricht an das Modell: Text oder Liste aus Text und PDF. PDFs bleiben, wie sie sind. */
export function forModel(userContent) {
  if (typeof userContent === 'string') return toModel(userContent);
  if (!Array.isArray(userContent)) return userContent;
  return userContent.map((part) => (part?.type === 'text' ? { ...part, text: toModel(part.text) } : part));
}

/**
 * Wo ist der Text abgebrochen? -1: gar nicht. Zwei Zeichen dafür:
 *   - Ein Zitat ist offen und danach kommt nichts mehr (geöffnet mit » oder „, geschlossen mit ").
 *   - Der Text endet mit einem Leerzeichen mitten im Satz (schon geöffnet mit "). In 801 gemessenen Texten kam das nie vor. Bei ein oder
 *     zwei Wörtern (Begriff, Überschrift) sagt ein Leerzeichen am Ende nichts.
 * `sourceKnown`: Das Material ging durch forModel, dort ist jedes Zitat geschlossen. Dann ist ein offenes immer ein Abbruch. Bei einem
 * PDF kann es aus dem Material stammen: Folgt noch ein ganzer Satz, ist es nur ein einzelnes Zeichen und fällt weg. Endet der Text mit
 * einem Satzzeichen, ist es nicht sicher (sure: false).
 * @returns {{ at: number, sure: boolean }}
 */
export function cutAt(text, sourceKnown = true) {
  const from = text.lastIndexOf('\n') + 1; // nach einem Zeilenumbruch ging es weiter
  const last = tidyLength(text.slice(from));
  // Gepaart wird der ganze Absatz: Ein Zitat darf in der Zeile davor begonnen haben
  const paragraph = tidyLength(text.split(/\n[ \t]*\n/).at(-1));
  const lone = pair(paragraph, true).lone.map((i) => i - (paragraph.length - last.length)).filter((i) => i >= 0);
  const single = last.search(LONE_SINGLE);
  const open = lone[0] ?? (single < 0 ? -1 : single + Number(!/[‚›]/.test(last[single])));
  const rest = open >= 0 ? last.slice(open) : '';
  if (open >= 0 && (sourceKnown || splitSentences(rest).length < 2)) return { at: from + open, sure: sourceKnown || !/[.!?…]\s*$/.test(rest) };
  // Leerraum am Ende kam in 917 gespeicherten Texten nie vor: Hier wollte das Modell weiterschreiben. Nach einem ganzen Satz oder einer
  // neuen Zeile ist das kein Beweis: einmal neu fragen, den Text aber behalten.
  if (!/(?:\s|\()$/.test(text) || text.trim().split(/\s+/).length <= 2) return { at: -1, sure: true };
  return { at: text.length, sure: !/(?:\n\s*|[.!?…]["“”»«‹›‘)*]*\s+)$/.test(text) };
}
// Wie tidy, aber ohne die Länge zu ändern: cutAt braucht Stellen im echten Text.
const tidyLength = (text) => text.replace(/''/g, '””');

/** Den angebrochenen Satz weglassen. Gibt es davor keinen ganzen, bleibt nichts. */
export function withoutCut(text, at) {
  const head = text.slice(0, at).trimEnd();
  if (/[.!?…]["“”»«)*]*$/.test(head)) return head;
  return splitSentences(head).slice(0, -1).join('').trimEnd();
}

/**
 * Antwort des Modells für die App: abgebrochene Texte kürzen, dann „…“. Leere Einträge in Textlisten fallen weg.
 * @returns {{ data: unknown, cut: number, sure: number }} cut: abgebrochene Texte, sure: davon sicher. Nur Zahlen, nie Inhalt.
 */
export function fromModel(data, sourceKnown = true) {
  let cut = 0; let sure = 0;
  const walk = (v) => {
    if (typeof v === 'string') {
      const found = cutAt(v, sourceKnown);
      if (found.at < 0) return toApp(v);
      cut += 1;
      if (!found.sure) return toApp(v); // kann so im Material stehen: Der Text bleibt, nur das einzelne Zeichen fällt weg
      sure += 1; return toApp(withoutCut(v, found.at));
    }
    if (Array.isArray(v)) return v.map(walk).filter((x, i) => x !== '' || v[i] === '');
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  const clean = walk(data);
  return { data: clean, cut, sure };
}
