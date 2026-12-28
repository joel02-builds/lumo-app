/**
 * Anführungszeichen: kein Text darf an einem Zitat abbrechen
 * ─────────────────────────────────────────────────────────────────────────────
 * Die KI antwortet in JSON. Dort beendet ein gerades " das Textfeld. Öffnet das Modell ein Zitat mit „ und schließt es mit ",
 * fehlt der Rest des Textes, und das JSON bleibt trotzdem gültig. Live am 28.12.2026: Alle drei Blöcke einer Analyse endeten so
 * („Die Beziehungsebene liegt „unter Wasser“, Rest weg), auch eine Chat-Antwort.
 *
 * Darum sieht das Modell nur noch »…« und schreibt nur noch »…«. Dafür gibt es kein gerades Gegenstück, das es verwechseln kann.
 *   forModel   alles, was hinausgeht: jedes Zitat wird »…«, ein einzelnes " wird ″
 *   fromModel  alles, was zurückkommt: abgebrochene Texte erkennen und kürzen, danach »…« wieder als „…“, in Programmcode als "…"
 * Beides ruft nur askOnce (index.js) auf, es gilt also für jede Route. Gespeichert und angezeigt wird immer „…“.
 *
 * Grundregel (28.12.2026, aus f''(x) wurde f(x)): Ein Zeichen, das nicht eindeutig zu einem Zitat gehört, verschwindet nie. Striche hinter
 * Buchstabe, Zahl oder Klammer sind Ableitung, Minute oder Sekunde. '' bleibt, wie es ist (für JSON harmlos), nur " muss ″ werden.
 * Weg fallen allein „ » « und Zeichen am Wortanfang, die es nur als Anführungszeichen gibt und die niemand schließt.
 */
import { splitSentences } from './materialGuard.js';

const TOKEN = /\\"|"""|''+|´´+|’’+|,,|``|["„“”‟«»＂〝〞]/g;
const ENDS_WORD = /[.,;:!?)\]}`]/;
const isSoft = (mark) => /^['´’,`]/.test(mark); // '' ,, `` : Zitat oder etwas ganz anderes
const isStraight = (mark) => mark === '"' || mark === '＂';

/** Steht das Zeichen am Anfang eines Wortes ('auf'), am Ende ('zu') oder frei ('offen')? */
function placeOf(text, i, openedJustBefore, length = 1) {
  const before = text[i - 1]; const after = text[i + length];
  const starts = before === undefined || /[\s([{<*_/=:,>`–—-]/.test(before) || openedJustBefore;
  const goesOn = after !== undefined && !/\s/.test(after) && (!ENDS_WORD.test(after) || text.slice(i + length, i + length + 2) === '..');
  if (starts && goesOn) return 'auf';
  return starts ? 'offen' : 'zu';
}

/** Schließt `mark` das Zitat, das mit `opener` begann, egal wo es steht? */
const closes = (mark, opener) => mark === '”' || mark === '〞' || (mark === '“' && opener === '„') || (mark === '«' && opener === '»') || (mark === '»' && opener === '«');

// Davor ein Formelzeichen: einzelner Buchstabe (auch mit Index), Produkt wie uv, \theta, kurze Zahl. Danach geht es ohne Lücke oder mit einem Rechenzeichen weiter.
const SYMBOL = /(?:\\[a-zA-Z]+|(?<![\p{L}\p{N}])(?!(?:ja|da|so|zu|im|in|an|am|um|ob|es|er|wo|du|ab|je|ok|oh|ei|tu)$)[a-z]{2}|(?<![\p{L}\p{N}])\p{L}(?:_\{?[\p{L}\p{N}]+\}?|[₀-₉ₐ-ₜ]+)?|(?<!\d)\d{1,3})$/u;
const symbolBefore = (text, i) => SYMBOL.exec(text.slice(Math.max(0, i - 14), i))?.[0] ?? '';
const goesStraightOn = (text, i) => /^[\p{L}\p{N}(]/u.test(text.slice(i, i + 2));
const isInTerm = (text, i) => /^\s*[=+*·<>≤≥≠^]|^\s+[-−]\s*(?:\d|\p{L}(?!\p{L}))/u.test(text.slice(i, i + 6));

const LOOK_AHEAD = 40; // Zeichen; ohne Grenze bräuchte ein Text aus lauter Zitaten Sekunden
/** Gehen alle offenen Zitate auch ohne das Zeichen `at` noch zu? Dann war es ein Strich in einer Formel („Löse y" + 4y' = 0“). */
function closesWithout(text, tokens, at, open) {
  let depth = open.length; const soft = isSoft(open.at(-1).mark);
  for (let t = at + 1; t < Math.min(tokens.length, at + LOOK_AHEAD); t += 1) {
    const { i, mark } = tokens[t];
    const after = i + mark.length; const symbol = symbolBefore(text, i);
    if (isSoft(mark)) {
      if (/^[,`]/.test(mark) || placeOf(text, i, false, mark.length) === 'auf') depth += 1;
      else if (soft && mark.length === 2 && placeOf(text, i, false, 2) === 'zu' && !goesStraightOn(text, after) && !(symbol && isInTerm(text, after))) depth -= 1;
    } else if (mark.length === 1) {
      const place = placeOf(text, i, false);
      if (place === 'auf' || mark === '„') depth += 1;
      else if (place === 'zu' && !(symbol && goesStraightOn(text, after))) depth -= 1;
    }
    if (depth === 0) return symbol ? 'vielleicht' : 'sicher'; // ein Zitat endet eher hinter einem Wort als hinter einem Formelzeichen
  }
  return false;
}

/** Ist dieses Zeichen ein Strich (Ableitung, Maß) und kein Zitatende? */
function isPrime(text, tokens, t, open) {
  const { i, mark } = tokens[t]; const top = open.at(-1); const after = i + mark.length;
  const symbol = symbolBefore(text, i);
  if (isSoft(mark) && top && !isSoft(top.mark)) return top.mark !== '„' || goesStraightOn(text, after) || closesWithout(text, tokens, t, open);
  if (symbol && top && top.i + top.mark.length === i - symbol.length) {
    const rest = closesWithout(text, tokens, t, open); // "f" ist ein Zitat, ,,f'' ist positiv'' nicht
    return Boolean(rest) && (goesStraightOn(text, after) || isInTerm(text, after) || (isSoft(mark) && rest === 'sicher'));
  }
  if ((symbol || /[)\]}|]/.test(text[i - 1] ?? '')) && goesStraightOn(text, after)) return true;
  if (!top) return Boolean(symbol) || isSoft(mark);
  if (isSoft(mark)) {
    if (goesStraightOn(text, after) || (symbol && isInTerm(text, after))) return true;
    if (isInTerm(text, after)) return closesWithout(text, tokens, t, open); // sin'' = …
  }
  return Boolean(symbol && closesWithout(text, tokens, t, open));
}

// Python: f"Hallo {name}" beginnt ein Zitat, f"(x) nicht
function isCodePrefix(text, i) {
  const line = text.slice(i + 1).split('\n', 1)[0]; const end = line.indexOf('"');
  return end >= 0 && /(?<![\p{L}\p{N}])[fFrRbB]$/u.test(text.slice(Math.max(0, i - 3), i)) && (/\w\([fFrRbB]$/.test(text.slice(Math.max(0, i - 3), i)) || /\{.*\}/.test(line.slice(0, end)));
}

/**
 * Zitate eines Absatzes paaren. `ours`: Text des Modells, dort öffnet » immer und « schließt immer, und '' ist nie ein Zitat.
 * @returns {{ pairs: [object, object][], lone: object[], drop: object[], primes: object[] }} Zeichen { i, mark }; lone: offen geblieben, drop: ohne Anfang
 */
function pair(text, ours) {
  const tokens = [...text.matchAll(TOKEN)].map((m) => ({ i: m.index, mark: m[0] })).filter((t) => !(ours && isSoft(t.mark)));
  const open = []; const pairs = []; const drop = []; const primes = [];
  tokens.forEach((token, t) => {
    const { i, mark } = token; const top = open.at(-1); const after = i + mark.length;
    if (mark === '"""' || mark === '\\"') { primes.push(token); return; } // Python-Hilfetext, maskiertes Zeichen in Code
    if (ours && mark === '»') { open.push(token); return; }
    if (ours && mark === '«') { if (top) pairs.push([open.pop(), token]); else drop.push(token); return; }
    const place = placeOf(text, i, top !== undefined && top.i + top.mark.length === i, mark.length);
    if (isSoft(mark)) {
      if (mark.length !== 2) return; // f'''
      if (/^[,`]/.test(mark)) { if (place === 'auf' && /^[^\s,`]/.test(text.slice(after)) && /^$|[\s(]/.test(text[i - 1] ?? '')) open.push(token); return; }
      if (place === 'auf') { if (/^[\p{L}\p{N}]/u.test(text.slice(after, after + 2)) && /\S(?:''|´´|’’)(?![\p{L}\p{N}('´’])/u.test(text.slice(after))) open.push(token); return; }
      if (place === 'zu' && !isPrime(text, tokens, t, open)) pairs.push([open.pop(), token]);
      return;
    }
    if (mark === '"' && isCodePrefix(text, i)) { open.push(token); return; }
    if (/["“”＂]/.test(mark) && place === 'zu' && isPrime(text, tokens, t, open)) { primes.push(token); return; }
    const isCloser = top !== undefined && (closes(mark, top.mark) || place === 'zu' || (place === 'offen' && mark !== '„'));
    if (mark !== '„' && mark !== '〝' && isCloser) pairs.push([open.pop(), token]);
    else if (mark === '„' || mark === '〝' || place !== 'zu') open.push(token);
    else drop.push(token);
  });
  return { pairs, lone: open, drop, primes };
}

/** Ein Zeichen ohne Partner. Nur was es allein als Anführungszeichen gibt, fällt weg. */
function alone(text, { i, mark }) {
  if (isSoft(mark)) return mark;
  if (isStraight(mark)) return '″';
  const touches = /[\p{L}\p{N})\]}]$/u.test(text.slice(Math.max(0, i - 2), i));
  if (/[“”]/.test(mark) && touches) return '″';
  if (/[«»]/.test(mark) && touches && goesStraightOn(text, i + 1)) return mark === '»' ? '≫' : '≪';
  return '';
}

// Einfache Zeichen nur als klares Paar. Ein Apostroph (geht’s, Hans' Buch) bleibt, was er ist. Gerade ' in Programmcode auch.
// Nur am Wortanfang: In (fg)‘(x) = f’(x) beginnt kein Zitat. Und nicht, wenn das Ende ein Strich ist: 'ne Funktion f'
const SINGLES = [
  /(?<=^|[\s([{„»*–—-])‚(?=\S)([^‚\n]{0,300}?\S)[‘’'](?![\p{L}\p{N}(])/gu,
  /(?<=^|[\s([{„»*–—-])‘(?=\S)([^‘’\n]{0,300}?\S)’(?![\p{L}\p{N}(])/gu,
  /(?<![\p{L}\p{N}])›(?=\S)([^›\n]{0,300}?\S)‹(?![\p{L}\p{N}(])/gu,
];
const STRAIGHT = /(?<=^|[\s„»*–—-])'(?![sn]\b)(?=\p{L})([^'\n]{0,300}?\S)'(?![\p{L}\p{N}('])/gu;
const quoteSingles = (text, re, from, to, code) => text.replace(re, (all, inner) => (code?.single.has(inner) ? `'${inner}'` : !all.startsWith('›') && /[^\p{L}\p{N}]\p{L}$/u.test(inner) ? all : `${from}${inner}${to}`));
// Ein einfaches Zeichen, das nie geschlossen wird. Bliebe es stehen, sähe derselbe Text in der Antwort wie abgebrochen aus (cutAt).
const LONE_SINGLE = /(^|[\s(„»])[‚›]+(?=[^\s‘’'‹][^‘’'‹]*$)/gu;
const looksLikeCode = (text) => /[;{}]|\w\(|==?\s*'|\[\s*'/.test(text);

// Steht das Zitat in Programmcode? Dann bekommt die App gerade Zeichen: print("x"). Im Zweifel „…“; ein Fehlgriff ändert nur das Aussehen.
const CODE_BEFORE = /\w\($|\w\([fFrRbB]$|(?<![\p{L}\p{N}])[fFrRbB]$|\{\s*$|(?:[=!<>]=|\+=)\s*$|<\w[^<>\n]*=$|\b(?:return|echo|case|import|include)\s$/u;
const ASSIGNS = /(?<![^\s;(,])[a-z_][\w.[\]]*\s*=\s*$/;
const HAS_CODE = /;[ \t]*(?:\n|$)|[A-Za-z_]\w*\(|[{}]|\b(?:let|const|var|String|char|int|def)\s/;
function isCode(text, [a, b], codeBefore) {
  const lineStart = text.lastIndexOf('\n', a.i - 1) + 1; const before = text.slice(lineStart, a.i); const after = text.slice(b.i + 1).split('\n', 1)[0];
  if (CODE_BEFORE.test(before) || (/\[\s*$/.test(before) && /^\s*[\],]/.test(after))) return true;
  if (ASSIGNS.test(before) && (isStraight(a.mark) || HAS_CODE.test(text) || /^\s*$/.test(after))) return true;
  if (before.split('`').length % 2 === 0 && after.includes('`')) return true;
  return codeBefore !== undefined && /^\s*(?:[,+:]\s*|[,+]\s*[\w.]+\s*[+:,=]\s*)$/.test(text.slice(codeBefore + 1, a.i)); // print("a", "b")
}

/**
 * Was stand im Material in Programmcode zwischen geraden Zeichen? Dieselben Wörter bekommen sie in der Antwort zurück, auch wenn der Code
 * dort mitten in einem Satz steht (name = "Ada"). @returns {{ double: Set<string>, single: Set<string> }}
 */
function codeStrings(userContent) {
  const double = new Set(); const single = new Set();
  const texts = typeof userContent === 'string' ? [userContent] : (Array.isArray(userContent) ? userContent : []).map((p) => (p?.type === 'text' ? p.text : ''));
  for (const part of texts.flatMap((t) => t.split(/\n[ \t]*\n/))) {
    let codeBefore;
    for (const [a, b] of pair(part, false).pairs.sort(([x], [y]) => x.i - y.i)) {
      const inner = part.slice(a.i + 1, b.i);
      // "x" oder "%d" in einem Absatz mit Code ist Code, auch ohne Klammer davor
      const isPlain = /\\[ntr0"\\]|%[a-z]/.test(inner) || (/^\S?$|[{}_]/.test(inner) && looksLikeCode(part));
      if (isStraight(a.mark) && isStraight(b.mark) && (isPlain || isCode(part, [a, b], codeBefore))) { double.add(inner); codeBefore = b.i; }
    }
    if (looksLikeCode(part)) for (const m of part.matchAll(/(?<![\p{L}\p{N})])'([^'\n]{0,80})'(?![\p{L}\p{N}('])/gu)) single.add(m[1]);
  }
  return { double, single };
}

function rewrite(text, [open, close, innerOpen, innerClose], ours, code) {
  return text.split(/(\n[ \t]*\n\s*)/).map((part) => {
    const { pairs, lone, drop, primes } = pair(part, ours);
    const to = new Map();
    const set = ({ i, mark }, value) => { to.set(i, value); for (let k = 1; k < mark.length; k += 1) to.set(i + k, ''); };
    for (const token of [...lone, ...drop]) {
      const value = alone(part, token); set(token, value);
      if (value === '' && /^\s?$/.test(part[token.i - 1] ?? '') && part[token.i + 1] === ' ') to.set(token.i + 1, ''); // sonst bliebe ein doppeltes Leerzeichen
    }
    for (const token of primes) if (!isSoft(token.mark)) set(token, token.mark.replace(/[^\\]/g, '″'));
    let codeBefore;
    for (const [a, b] of [...pairs].sort(([x], [y]) => x.i - y.i)) {
      const isInner = pairs.some(([x, y]) => x.i < a.i && b.i < y.i); // Zitat im Zitat
      const inner = part.slice(a.i + 1, b.i).replace(/\\″/g, '\\"'); const known = code?.double.has(inner) ? '"' : code?.single.has(inner) && "'";
      if (ours && (known || (!isInner && isCode(part, [a, b], codeBefore)))) { set(a, known || '"'); set(b, known || '"'); codeBefore = b.i; continue; }
      set(a, isInner ? innerOpen : open); set(b, isInner ? innerClose : close);
    }
    const out = part.split('').map((c, i) => to.get(i) ?? c).join('');
    const singles = SINGLES.reduce((t, re) => quoteSingles(t, re, innerOpen, innerClose, code), out);
    return (looksLikeCode(singles) ? singles : quoteSingles(singles, STRAIGHT, innerOpen, innerClose, code)).replace(LONE_SINGLE, '$1');
  }).join('');
}

const toModel = (text) => rewrite(text, ['»', '«', '›', '‹']);
const toApp = (text, code) => rewrite(text, ['„', '“', '‚', '‘'], true, code).replace(/›([^›‹\n]*)‹/g, '‚$1‘').replace(/″″″/g, '"""').replace(/\\″/g, '\\"'); // Python: """Hilfe"""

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
  const last = text.slice(from);
  // Gepaart wird der ganze Absatz: Ein Zitat darf in der Zeile davor begonnen haben
  const paragraph = text.split(/\n[ \t]*\n/).at(-1);
  const lone = pair(paragraph, true).lone.map(({ i }) => i - (paragraph.length - last.length)).filter((i) => i >= 0);
  const single = last.search(LONE_SINGLE);
  const open = lone[0] ?? (single < 0 ? -1 : single + Number(!/[‚›]/.test(last[single])));
  const rest = open >= 0 ? last.slice(open) : '';
  if (open >= 0 && (sourceKnown || splitSentences(rest).length < 2)) return { at: from + open, sure: sourceKnown || !/[.!?…]\s*$/.test(rest) };
  // Leerraum am Ende kam in 917 gespeicherten Texten nie vor: Hier wollte das Modell weiterschreiben. Nach einem ganzen Satz oder einer
  // neuen Zeile ist das kein Beweis: einmal neu fragen, den Text aber behalten.
  if (!/(?:\s|\()$/.test(text) || text.trim().split(/\s+/).length <= 2) return { at: -1, sure: true };
  return { at: text.length, sure: !/(?:\n\s*|[.!?…]["“”»«‹›‘)*]*\s+)$/.test(text) };
}

/** Den angebrochenen Satz weglassen. Gibt es davor keinen ganzen, bleibt nichts. */
export function withoutCut(text, at) {
  const head = text.slice(0, at).trimEnd();
  if (/[.!?…]["“”»«)*]*$/.test(head)) return head;
  return splitSentences(head).slice(0, -1).join('').trimEnd();
}

/**
 * Antwort des Modells für die App: abgebrochene Texte kürzen, dann „…“. Leere Einträge in Textlisten fallen weg.
 * `source`: die Anfrage, wie sie vor forModel war; nur um Programmcode wiederzuerkennen.
 * @returns {{ data: unknown, cut: number, sure: number }} cut: abgebrochene Texte, sure: davon sicher. Nur Zahlen, nie Inhalt.
 */
export function fromModel(data, sourceKnown = true, source = null) {
  let cut = 0; let sure = 0; const code = codeStrings(source);
  const walk = (v) => {
    if (typeof v === 'string') {
      const found = cutAt(v, sourceKnown);
      if (found.at < 0) return toApp(v, code);
      cut += 1;
      if (!found.sure) return toApp(v, code); // kann so im Material stehen: Der Text bleibt, nur das einzelne Zeichen fällt weg
      sure += 1; return toApp(withoutCut(v, found.at), code);
    }
    if (Array.isArray(v)) return v.map(walk).filter((x, i) => x !== '' || v[i] === '');
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  const clean = walk(data);
  return { data: clean, cut, sure };
}
