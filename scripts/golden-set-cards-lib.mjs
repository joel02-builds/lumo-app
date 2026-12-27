/**
 * Golden Set für /api/generate-cards – reine Hilfsfunktionen (keine KI, keine Kosten, im CI getestet)
 * ─────────────────────────────────────────────────────────────────────────────
 * Enthält: Materialien zusammensetzen, Schema-Varianten für das Experiment, automatische Prüfungen
 * (Schema, Kartenzahl, Satzlänge, Mood-Regeln, Abschneiden), Statistik-Helfer.
 * Der Produktionscode wird NICHT verändert: Die Varianten leben nur hier.
 */
import { readFileSync } from 'node:fs';
import { cardSchema } from '../server/prompts.js';

export const SET = JSON.parse(readFileSync(new URL('./golden-set-cards.json', import.meta.url), 'utf8'));
export const MAX_BLOCK_CHARS = 20000; // GENERATE_CARDS_REQ.blockContent
export const CARDS_MAX_TOKENS = 2500; // server/index.js

/** Materialien in der Form, wie die Route sie bekommt; M12 wird aus den anderen zusammengesetzt. */
export function materials(set = SET) {
  const byId = Object.fromEntries(set.materials.map((m) => [m.id, m]));
  return set.materials.map((m) => {
    if (!m.assemble) return { ...m };
    let text = '';
    for (const id of m.assemble.from) {
      const part = byId[id].content;
      if (text.length + part.length + 2 > m.assemble.maxChars) break;
      text += (text ? '\n\n' : '') + part;
    }
    return { ...m, content: text };
  });
}
export const wordCount = (s) => (s.trim().match(/\S+/g) || []).length;

// ───── Schema-Varianten (nur für das Experiment) ─────────────────────────────
const clone = (o) => JSON.parse(JSON.stringify(o));

/** Zählt die optionalen Felder (nicht in „required“ des eigenen Objekts) im ganzen Schema. */
export function countOptional(schema) {
  let n = 0;
  const walk = (s) => {
    if (!s || typeof s !== 'object') return;
    if (s.type === 'object' && s.properties) {
      const req = new Set(s.required || []);
      for (const [k, v] of Object.entries(s.properties)) { if (!req.has(k)) n++; walk(v); }
    }
    if (s.items) walk(s.items);
  };
  walk(schema);
  return n;
}

/** V1 „schlank“: neun statt siebzehn optionale Felder. */
export function slimSchema() {
  const s = clone(cardSchema);
  const item = s.properties.cards.items;
  item.properties.visual_type.enum = ['none', 'comparison', 'timeline', 'cause_effect', 'list', 'process'];
  const vd = item.properties.visual_data.properties;
  for (const k of ['concept_label', 'analogy_label', 'concept_description', 'analogy_description', 'description', 'markers']) delete vd[k];
  return s;
}
export const VARIANTS = { V0: () => cardSchema, V1: slimSchema };

// ───── Prüfungen ─────────────────────────────────────────────────────────────
export function schemaProblems(schema, value, path = '$') {
  const out = [];
  const t = schema.type;
  if (t === 'object') {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return [`${path}: kein Objekt`];
    for (const k of schema.required || []) if (!(k in value)) out.push(`${path}.${k}: fehlt`);
    for (const [k, v] of Object.entries(value)) {
      if (schema.properties && k in schema.properties) out.push(...schemaProblems(schema.properties[k], v, `${path}.${k}`));
      else if (schema.additionalProperties === false) out.push(`${path}.${k}: unbekanntes Feld`);
    }
  } else if (t === 'array') {
    if (!Array.isArray(value)) return [`${path}: kein Array`];
    value.forEach((v, i) => out.push(...schemaProblems(schema.items, v, `${path}[${i}]`)));
  } else if (t === 'string') {
    if (typeof value !== 'string') out.push(`${path}: kein String`);
    else if (schema.enum && !schema.enum.includes(value)) out.push(`${path}: Wert „${value}“ nicht erlaubt`);
  } else if (t === 'number') {
    if (typeof value !== 'number') out.push(`${path}: keine Zahl`);
  } else if (t === 'integer') {
    if (!Number.isInteger(value)) out.push(`${path}: keine ganze Zahl`);
  }
  return out;
}

export function sentenceCount(text) {
  const t = String(text || '')
    .replace(/\b(z)\.\s?(B)\./gi, '$1$2').replace(/\b(d)\.\s?(h)\./gi, '$1$2').replace(/\b(u)\.\s?(a)\./gi, '$1$2')
    .replace(/\b(bzw|ca|usw|vgl|Nr|Abs|Art)\./gi, '$1').replace(/\d+\.\s/g, '#');
  return (t.match(/[.!?…]+(\s|$)/g) || []).length || (t.trim() ? 1 : 0);
}
/** Form des pretest_question-Felds: bekannte Unstimmigkeit (Prompt „null“, Schema „string“). */
export function pretestForm(card) {
  if (!('pretest_question' in card)) return 'fehlt';
  const v = card.pretest_question;
  if (v === null) return 'null';
  if (typeof v !== 'string') return 'anderer Typ';
  if (v.trim() === '') return 'leer';
  if (/^(null|none|keine?)\.?$/i.test(v.trim())) return 'Text „null“';
  return 'gefüllt';
}
const filled = (v) => typeof v === 'string' && v.trim() !== '' && !/^(null|none)$/i.test(v.trim());

/**
 * Prüft eine fertige Antwort. `res` = { stopReason, data (geparstes JSON oder null), parseError, outputTokens }.
 * Gibt Kennzahlen + eine Liste Verstöße zurück.
 */
export function checkCards({ res, mood, schema }) {
  const m = SET.moods.find((x) => x.id === mood.id || x.mood === mood.mood) || mood;
  const e = m.erwartet;
  const v = [];
  const info = {};
  if (res.stopReason === 'max_tokens') v.push('abgeschnitten (max_tokens)');
  else if (res.stopReason !== 'end_turn') v.push(`stop_reason ${res.stopReason}`);
  if (!res.data) { v.push('kein gültiges JSON' + (res.parseError ? ` (${res.parseError})` : '')); return { verstoesse: v, info, gueltig: false }; }
  const problems = schemaProblems(schema, res.data);
  if (problems.length) v.push('Schema: ' + problems.slice(0, 3).join('; '));
  const cards = Array.isArray(res.data.cards) ? res.data.cards : [];
  info.karten = cards.length;
  if (cards.length < e.min || cards.length > e.max) v.push(`Kartenzahl ${cards.length} (erwartet ${e.min}–${e.max})`);
  const expl = cards.map((c) => String(c.explanation || ''));
  info.explanationZeichenMax = Math.max(0, ...expl.map((s) => s.length));
  info.explanationZeichenMittel = expl.length ? Math.round(expl.reduce((s, x) => s + x.length, 0) / expl.length) : 0;
  info.questionZeichenMax = Math.max(0, ...cards.map((c) => String(c.question || '').length));
  info.conceptZeichenMax = Math.max(0, ...cards.map((c) => String(c.concept || '').length));
  info.saetzeMax = Math.max(0, ...expl.map(sentenceCount));
  if (e.satzMax && info.saetzeMax > e.satzMax) v.push(`Erklärung mit ${info.saetzeMax} Sätzen (erlaubt ${e.satzMax})`);
  const leer = cards.filter((c) => !filled(c.concept) || !filled(c.explanation) || !filled(c.question)).length;
  if (leer) v.push(`${leer} Karte(n) mit leerem Pflichtfeld`);
  if (!e.whyErlaubt) {
    const w = cards.filter((c) => filled(c.why_question)).length;
    if (w) v.push(`why_question trotz Verbot bei ${w} Karte(n)`);
    info.pretestFormen = {};
    for (const c of cards) { const f = pretestForm(c); info.pretestFormen[f] = (info.pretestFormen[f] || 0) + 1; }
    const pq = cards.filter((c) => filled(c.pretest_question)).length;
    if (pq) v.push(`pretest_question trotz Verbot bei ${pq} Karte(n)`);
  }
  // Schlüsselwörter: kommen sie im Erklärtext vor?
  const kw = cards.flatMap((c) => (Array.isArray(c.keywords) ? c.keywords.map((k) => ({ k, t: String(c.explanation || '') })) : []));
  info.keywords = kw.length;
  info.keywordsImText = kw.length ? +(kw.filter(({ k, t }) => t.toLowerCase().includes(String(k).toLowerCase())).length / kw.length).toFixed(2) : null;
  return { verstoesse: v, info, gueltig: problems.length === 0 };
}

// ───── Statistik ─────────────────────────────────────────────────────────────
export function pct(arr, p) {
  const a = arr.filter((x) => Number.isFinite(x)).sort((x, y) => x - y);
  if (!a.length) return null;
  return a[Math.min(a.length - 1, Math.max(0, Math.ceil((p / 100) * a.length) - 1))];
}
export const mean = (arr) => { const a = arr.filter((x) => Number.isFinite(x)); return a.length ? a.reduce((s, x) => s + x, 0) / a.length : null; };

/** Preise wie server/aiBudget.js (claude-sonnet-4-6): 3 $ / 15 $ je Million Tokens. */
export const PRICES = { sonnet: { in: 3, out: 15 }, haiku: { in: 1, out: 5 } };
export const costOf = (usage, p = PRICES.sonnet) => ((usage?.input_tokens || 0) * p.in + (usage?.output_tokens || 0) * p.out) / 1e6;

/** Kartentext für die Prüfung durch die zweite KI (nur Konzept, Erklärung, Frage – keine Visuals). */
export function cardsForJudge(data) {
  return (data?.cards || []).map((c, i) => `Karte ${i + 1}\nKonzept: ${c.concept}\nErklärung: ${c.explanation}\nFrage: ${c.question}`).join('\n\n');
}
export const JUDGE_SYSTEM = `Du prüfst Lernkarten gegen ihr Quellmaterial. Finde Aussagen in den Karten, die sachliche Behauptungen enthalten (Namen, Zahlen, Jahreszahlen, Fachbegriffe, Zusammenhänge), die im Material NICHT stehen und sich auch nicht direkt daraus ergeben. Alltagsbeispiele und Analogien, die nur veranschaulichen, zählen nicht, solange sie keine neue Sachbehauptung über das Fach enthalten. Gib nur echte Abweichungen an, jeweils kurz (höchstens 20 Wörter). Wenn alles gedeckt ist, gib eine leere Liste zurück.`;
export const judgeSchema = {
  type: 'object',
  properties: { unsupported: { type: 'array', items: { type: 'string' } } },
  required: ['unsupported'],
  additionalProperties: false,
};
