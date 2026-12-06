/**
 * Teil E (dreistufige Kartenbewertung) – reine Auswertung, keine KI, im CI getestet
 * ─────────────────────────────────────────────────────────────────────────────
 * Stufen: 'stimmt' | 'teilweise' | 'noch nicht ganz'. Im Experiment-Zweig heißt der Wert im Schema
 * „noch_nicht_ganz“ (ohne Leerzeichen); hier wird er auf die Anzeigeform abgebildet.
 */
import { readFileSync } from 'node:fs';

export const LEVELS = ['stimmt', 'teilweise', 'noch nicht ganz'];
const read = (f) => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8'));

/** Fälle mit Sollwert: 36 × teilweise, 12 × noch nicht ganz (neu) + Kontrollfälle (stimmt) aus dem Fantasie-Set. */
export function loadItems({ kontrolle = 24 } = {}) {
  const fantasy = read('./golden-set-fantasy.json');
  const neu = read('./golden-set-teilweise.json');
  const withTopic = (i) => ({ ...fantasy.topics[i.topic], ...i });
  const newItems = neu.items.map((i) => ({ ...withTopic(i), kind: i.soll === 'teilweise' ? 'neu-teilweise' : 'neu-noch-nicht-ganz' }));
  const old = fantasy.items.map((i) => ({ ...withTopic(i) }));
  const fakes = old.filter((i) => i.kind.startsWith('fake'));
  const ctrl = old.filter((i) => i.kind === 'kontrolle').slice(0, kontrolle).map((i) => ({ ...i, soll: 'stimmt' }));
  return { newItems, oldItems: [...fakes, ...ctrl], all104: old.length };
}

export function levelOf(cond, data) {
  if (!data) return null;
  if (cond === 'verdict') {
    const v = String(data.verdict || '').replace(/_/g, ' ');
    return LEVELS.includes(v) ? v : 'ungültig';
  }
  return data.isGood === true ? 'stimmt' : data.isGood === false ? 'nicht stimmt' : null; // bisheriges Schema kennt nur zwei Werte
}

/** Zeilen = Soll, Spalten = Ist. rows: [{ id, run, data }] einer Bedingung. */
export function confusion(cond, rows, items, kinds) {
  const byId = Object.fromEntries(items.map((i) => [i.id, i]));
  const cols = cond === 'verdict' ? [...LEVELS, 'ungültig'] : ['stimmt', 'nicht stimmt'];
  const m = {};
  for (const r of rows) {
    const it = byId[r.id];
    if (!it || !it.soll || (kinds && !kinds.includes(it.kind)) || !r.data) continue;
    const ist = levelOf(cond, r.data);
    m[it.soll] ??= Object.fromEntries(cols.map((c) => [c, 0]));
    m[it.soll][ist] = (m[it.soll][ist] || 0) + 1;
  }
  return m;
}
export function accuracy(matrix) {
  let ok = 0, n = 0; const per = {};
  for (const [soll, row] of Object.entries(matrix)) {
    const sum = Object.values(row).reduce((s, x) => s + x, 0);
    per[soll] = { n: sum, richtig: row[soll] || 0 };
    n += sum; ok += row[soll] || 0;
  }
  return { n, richtig: ok, anteil: n ? +(ok / n).toFixed(3) : null, je: per };
}

/** Gleiche Stufe in allen Läufen? Nur Fälle mit mindestens `min` gültigen Läufen. */
export function consistency(rows, min = 3) {
  const by = {};
  for (const r of rows) { const l = levelOf('verdict', r.data); if (l) (by[r.id] ??= []).push(l); }
  const ids = Object.keys(by).filter((id) => by[id].length >= min);
  const gleich = ids.filter((id) => new Set(by[id]).size === 1);
  return { faelle: ids.length, gleich: gleich.length, anteil: ids.length ? +(gleich.length / ids.length).toFixed(3) : null, wechsler: ids.filter((id) => !gleich.includes(id)).map((id) => ({ id, laeufe: by[id] })) };
}

/** isGood und verdict müssen zusammenpassen (isGood ⇔ stimmt). */
export function isGoodMismatch(rows) {
  let n = 0, bad = 0;
  for (const r of rows) { if (!r.data || typeof r.data.isGood !== 'boolean') continue; n++; if (r.data.isGood !== (r.data.verdict === 'stimmt')) bad++; }
  return { n, abweichend: bad };
}

/** Wie viele Aufrufe haben unknownTerms gefüllt (Auswirkung auf „Kurz nachgefragt“)? */
export function unknownTermsRate(rows, ids) {
  const set = new Set(ids);
  const rs = rows.filter((r) => set.has(r.id) && r.data);
  const filled = rs.filter((r) => Array.isArray(r.data.unknownTerms) && r.data.unknownTerms.length > 0).length;
  return { n: rs.length, gefuellt: filled };
}

export const sum = (xs) => xs.reduce((s, x) => s + (x || 0), 0);
export const costSonnet = (inTok, outTok) => (inTok * 3 + outTok * 15) / 1e6;
