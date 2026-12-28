/**
 * Text aus dem Material, von der KI oder vom Nutzer steht nie in Großbuchstaben: Aus f'(x) wurde sonst F'(X) (die Stammfunktion),
 * aus \n wurde \N. Feste Beschriftungen („Deine Vermutung“) dürfen so aussehen.
 * Geprüft wird der Quelltext: Was steht in jedem Element, dessen Stil `uppercase` setzt?
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const FILES = readdirSync('src', { recursive: true }).map((f) => `src/${String(f).replaceAll('\\', '/')}`);
const read = (f) => readFileSync(f, 'utf8');
const UPPER = /text-?transform\s*:\s*['"`]?\s*(?:uppercase|capitalize)|font-?variant[\w-]*\s*:\s*['"`]?\s*\S*small-caps/i;

/** Ende der Klammer, die bei `i` aufgeht. Zeichenketten und Kommentare zählen nicht mit. */
function closing(s, i) {
  for (let depth = 0; i < s.length; i++) {
    if (s.startsWith('/*', i)) { i = s.indexOf('*/', i) + 1; continue; }
    if (/['"`]/.test(s[i])) { const q = s[i]; for (i++; s[i] !== q; i++) if (s[i] === '\\') i++; continue; }
    if (s[i] === '{') depth++;
    if (s[i] === '}' && --depth === 0) return i;
  }
  throw new Error('Klammer bleibt offen');
}

/** Alle öffnenden Tags: Name, Attribute und der Inhalt bis zum passenden Ende. */
function elements(src) {
  const found = [];
  for (const m of src.matchAll(/<([A-Za-z][\w.]*)(?=[\s/>])/g)) {
    let i = m.index + m[0].length;
    for (; i < src.length && src[i] !== '>'; i++) {
      if (src[i] === '{') i = closing(src, i);
      else if (src[i] === '"') i = src.indexOf('"', i + 1);
    }
    const attrs = src.slice(m.index, i); let end = i + 1;
    if (src[i - 1] !== '/') {
      const tags = new RegExp(`<${m[1]}(?=[\\s>])|</${m[1]}>`, 'g'); tags.lastIndex = i;
      for (let depth = 1, t; depth && (t = tags.exec(src));) { depth += t[0][1] === '/' ? -1 : 1; end = t.index; }
    }
    found.push({ attrs, content: src.slice(i + 1, end), line: src.slice(0, m.index).split('\n').length });
  }
  return found;
}

/** Ausdrücke im Inhalt, die etwas anderes als festen Text ergeben. `a ? 'x' : 'y'` ist fest. */
function dynamic(content) {
  const out = [];
  for (let i = 0; i < content.length; i++) {
    if (content[i] === '<') { // Attribute eines Kindes sind kein Text
      for (i++; i < content.length && content[i] !== '>'; i++) if (content[i] === '{') i = closing(content, i);
      continue;
    }
    if (content[i] !== '{') continue;
    const end = closing(content, i); const code = content.slice(i + 1, end).replace(/\/\*[\s\S]*?\*\//g, '').trim(); i = end;
    if (!code) continue;
    const results = code.replace(/'[^']*'|"[^"]*"/g, "''").replace(/[^?:]+\?(?!\?)/g, '').split(':').map((x) => x.trim());
    if (!results.every((x) => x === "''")) out.push(code);
  }
  return out;
}

/** Verstöße einer Datei: Stil direkt am Element, als Konstante oder über eine CSS-Klasse. */
function violations(src, classes = []) {
  const constants = [...src.matchAll(/const (\w+)\s*=\s*\{/g)].filter((m) => UPPER.test(src.slice(m.index, closing(src, m.index + m[0].length - 1)))).map((m) => m[1]);
  const names = new RegExp(`\\b(?:${[...constants, ...classes].map((c) => c.replace(/-/g, '\\-')).join('|') || '(?!)'})(?![\\w-])`);
  return elements(src).filter((e) => UPPER.test(e.attrs) || names.test(e.attrs)).flatMap((e) => dynamic(e.content).map((code) => `Zeile ${e.line}: {${code}}`));
}

/** Klassen, deren Regel `uppercase` setzt (CSS-Dateien und Stil-Blöcke in Komponenten). */
const upperClasses = (text) => [...text.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => UPPER.test(m[2])).flatMap((m) => [...m[1].matchAll(/\.([a-z][\w-]*)/gi)].map((c) => c[1]));

describe('Dynamischer Text steht nie in Großbuchstaben', () => {
  it('GB-01 die Prüfung selbst erkennt dynamischen Text und lässt feste Beschriftungen zu', () => {
    const p = (inner, style = "{{ fontSize: '11px', textTransform: 'uppercase' }}") => `<div><p style=${style}>${inner}</p>{other}</div>`;
    for (const bad of ['{card.concept}', '{label || \'A\'}', '<b>{title}</b>', 'Fach: {name}', '{ok ? title : \'x\'}', '{`${x}`}']) assert.equal(violations(p(bad)).length, 1, bad);
    for (const good of ['Ursache', "{ok ? 'Frage' : 'Antwort'}", '<Icon size={13} />Sprint', '{/* Notiz */}Fest']) assert.deepEqual(violations(p(good)), [], good);
    assert.equal(violations(`const s = { textTransform: 'uppercase' };\n${p('{x}', '{s}')}`).length, 1);
    assert.equal(violations('<p className="eyebrow">{x}</p>', upperClasses('.eyebrow { text-transform: uppercase; }')).length, 1);
    assert.deepEqual(violations('<p className="eyebrow-title">{x}</p>', ['eyebrow']), []);
  });

  it('GB-02 keine Stelle der App setzt dynamischen Text in Großbuchstaben', () => {
    const jsx = FILES.filter((f) => f.endsWith('.jsx')); const classes = FILES.filter((f) => /\.(css|jsx)$/.test(f)).flatMap((f) => upperClasses(read(f)));
    assert.ok(jsx.length > 30 && classes.length > 0);
    assert.deepEqual(jsx.flatMap((f) => violations(read(f), classes).map((v) => `${f} ${v}`)), []);
  });

  it('GB-03 Großschreibung im Code gibt es nur für das Fach, ein einziges Wort der KI', () => {
    assert.deepEqual(FILES.filter((f) => /\.jsx?$/.test(f) && /to(?:Locale)?UpperCase\(/.test(read(f))), ['src/utils/topic.js']);
  });
});
