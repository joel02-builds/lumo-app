#!/usr/bin/env node
/**
 * Misst, ob Formeln, Programmcode und PDFs mit Zitaten heil durch die echten Routen kommen (28.12.2026). Kostet echtes Geld; ohne --yes Trockenlauf.
 *   node scripts/formulas-eval.mjs --yes --key-tail <4 Zeichen> --out erg.json
 * Ablauf, Kostengrenze und Schlüsselprüfung: run() in quotes-eval.mjs. Material und Listen: formulas-texts.mjs. Kriterien F1 bis F4: docs/.
 */
import { run, textsOf } from './quotes-eval.mjs';
import { CARD, CHECK, CODE, FORMULAS, PDF, TEXTS, makePdf } from './formulas-texts.mjs';

export const MAX_CALLS = 7; export const LIMIT = 0.20;
const count = (s, re) => (s.match(re) ?? []).length;
const blockWith = (done, name, re) => { const blocks = done.find((s) => s.name === name)?.data?.blocks; if (!blocks) throw new Error(`nicht messbar: „${name}“ fehlt`); return blocks.reduce((a, b) => (count(b.content, re) > count(a.content, re) ? b : a)); };
const cards = (name, re) => (done) => { const b = blockWith(done, name, re); return { blockTitle: b.title, blockContent: b.content, difficulty: b.difficulty, goalType: 'exam', mood: 'okay' }; };
const text = (key) => () => ({ topic: TEXTS[key].title, materialText: TEXTS[key].text, goalType: 'exam' });

export const PLAN = [
  { name: 'Analyse mathe', route: 'analyze', estOut: 1300, body: text('mathe') },
  { name: 'Analyse informatik', route: 'analyze', estOut: 1100, body: text('informatik') },
  { name: 'Analyse pdf', route: 'analyze', estOut: 900, body: () => ({ topic: PDF.title, goalType: 'exam', files: [{ base64: makePdf().toString('base64'), mediaType: 'application/pdf', name: 'gedaechtnis.pdf' }] }) },
  { name: 'Karten mathe', route: 'generate-cards', estOut: 1200, body: cards('Analyse mathe', /''/g) },
  { name: 'Karten informatik', route: 'generate-cards', estOut: 1200, body: cards('Analyse informatik', /["\\]/g) },
  { name: 'Bewertung mathe', route: 'evaluate-understanding', estOut: 400, body: () => CHECK },
  { name: 'Kartenbewertung informatik', route: 'evaluate-card-answer', estOut: 120, body: () => CARD },
];

const squeeze = (t) => t.replace(/\s+/g, '');
/** F1: Was aus der Liste steht Zeichen für Zeichen (ohne Leerraum) in den Blöcken? Der Rest wird von Hand beurteilt. */
export const exactIn = (blocks, list) => { const all = squeeze(blocks.map((b) => b.content).join(' ')); return list.map((item) => [item, all.includes(squeeze(item))]); };
/** F2: Steuerzeichen (ein Zeilenumbruch allein ist erlaubt) und Reste von LaTeX-Befehlen, deren \ verschluckt wurde. */
export const mangled = (data) => textsOf(data).filter(([, t]) => /[\u0000-\u0009\u000b-\u001f\u007f]|\n(?:abla|u\b|eq\b)|(?<![\\\p{L}])(?:heta|abla|rac\{|frac\{|arepsilon|sqrt\{|theta|nabla|cdot|varepsilon)|(?<!\p{L})(?:ho|eta)(?![\p{L}])/u.test(t));

if (process.argv[1]?.replaceAll('\\', '/').endsWith('scripts/formulas-eval.mjs')) await run({ PLAN, MAX_CALLS, LIMIT });
