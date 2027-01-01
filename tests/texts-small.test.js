/**
 * Texte und Kleinkram (Prüfbericht 2026-12-03, Nr. 11–16, 22, 24)
 *
 *   TS-01  Kartenzähler zeigt die Karte, die gerade dran ist (1-basiert); nach dem Kartenteil keiner mehr
 *   TS-02  Block-Abschluss: Überschrift einmal gewählt (useMemo), „drangeblieben“
 *   TS-03  Kein „Alright“ mehr
 *   TS-04  Einzahl: Karte heute fällig, Karte bewertet, Karteikarte wartet, Karte wartet, Block wartet
 *   TS-05  Wiederholungs-Vorschau aus FSRS (Minuten/Stunden/Tage), „In 1 Tag“, „In 3 Tagen“
 *   TS-06  „Kurz nachgefragt“ in der Antwort-Ansicht nur einmal, ein Satz zum Begriff
 *   TS-07  Farbknöpfe mit Namen; Rot nicht in der Auswahl, gespeicherte Farben unverändert
 *   TS-08  Theme-Farbe in Manifest und Meta-Tag gleich
 *   TS-09  Client-Abbruch im Log als client_abort, Timeout bleibt timeout
 */
import { it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatUntil } from '../src/utils/reviewPreview.js';
import { SUBJECT_COLORS, getSubjectColor, pickerColors, COLOR_NAMES } from '../src/utils/subjectColors.js';
import { classifyAiError } from '../server/aiErrors.js';
import Anthropic from '@anthropic-ai/sdk';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const srcFiles = (dir) => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? srcFiles(p) : /\.(jsx?|html)$/.test(f) ? [p] : []; });
const allSrc = srcFiles(fileURLToPath(new URL('../src', import.meta.url))).map((p) => readFileSync(p, 'utf8')).join('\n');

it('TS-01 Kartenzähler', () => {
  const card = read('src/screens/session/CardLearningPhase.jsx');
  assert.match(card, /onCardProgress\?\.\(inCards \? currentIndex - firstIndex \+ 1 : 0, cards\.length - firstIndex\);/);
  assert.match(card, /const inCards = phase !== 'done';/);
  const timer = read('src/components/SessionTimer.jsx');
  assert.match(timer, /if \(!current \|\| !total \|\| total < 2 \|\| current > total\) return null;/);
  assert.doesNotMatch(timer, /done === total/);
});

it('TS-02 Überschrift stabil, Rechtschreibung', () => {
  const s = read('src/screens/session/BlockCompletePhase.jsx');
  assert.match(s, /const headline = useMemo\(\(\) => randomMessage\(status\), \[status\]\);/);
  assert.match(s, /\{headline\}/);
  assert.doesNotMatch(s, /\{randomMessage\(status\)\}/);
  assert.doesNotMatch(allSrc, /dranbeigeblieben/i);
  assert.ok(s.includes('Angepackt und drangeblieben. Das zählt.'));
});

it('TS-03 kein Englisch', () => {
  assert.doesNotMatch(allSrc, /Alright/);
  assert.ok(read('src/screens/session/WarmupPhase.jsx').includes('Gut – heute gehen wir rein.'));
});

it('TS-04 Einzahl', () => {
  const dash = read('src/screens/dashboard/DashboardScreen.jsx');
  assert.ok(dash.includes("${dueCount} ${dueCount === 1 ? 'Karte' : 'Karten'} heute fällig"));
  assert.ok(dash.includes("'Gerade ist keine fällig.'")); // „Karten warten“ steht nur noch bei fälligen Karten
  assert.ok(dash.includes("${total === 1 ? 'Block wartet' : 'Blöcke warten'}"));
  assert.ok(read('src/screens/FlashcardScreen.jsx').includes("{ratedCount} {ratedCount === 1 ? 'Karte' : 'Karten'} bewertet."));
  assert.ok(read('src/screens/WeakSpotsScreen.jsx').includes("{pendingFlashcards === 1 ? 'Karteikarte wartet' : 'Karteikarten warten'}"));
  assert.doesNotMatch(read('src/screens/FlashcardScreen.jsx'), /In \$\{daysUntilReview\} Tagen/);
});

it('TS-05 Vorschau aus FSRS', () => {
  const now = new Date('2026-12-04T10:00:00Z');
  const at = (ms) => new Date(now.getTime() + ms).toISOString();
  const M = 60000, H = 60 * M, D = 24 * H;
  assert.equal(formatUntil(at(10 * M), now), '10 Min.');
  assert.equal(formatUntil(at(20 * 1000), now), '1 Min.');
  assert.equal(formatUntil(at(3 * H), now), '3 Std.');
  assert.equal(formatUntil(at(D), now), '1 Tag');
  assert.equal(formatUntil(at(D), now, { dative: true }), '1 Tag');
  assert.equal(formatUntil(at(3 * D), now), '3 Tage');
  assert.equal(formatUntil(at(3 * D), now, { dative: true }), '3 Tagen');
  assert.equal(formatUntil(at(42 * D), now), '6 Wochen');
  assert.equal(formatUntil(at(90 * D), now), '3 Monate');
  assert.equal(formatUntil(at(90 * D), now, { dative: true }), '3 Monaten');
  assert.equal(formatUntil(at(-M), now), null);
  assert.equal(formatUntil('kaputt', now), null);
  const fs = read('src/screens/FlashcardScreen.jsx');
  assert.match(fs, /return formatUntil\(result\.nextReview, now\) \|\| 'Gleich';/);
  assert.doesNotMatch(fs, /result\.interval \|\| 1/);
  assert.match(fs, /\{untilReview \? `In \$\{untilReview\}` : 'Heute fällig'\}/);
});

it('TS-06 „Kurz nachgefragt“ nur einmal', () => {
  const s = read('src/screens/session/CardLearningPhase.jsx');
  // Seit dem dreistufigen Urteil steht die Überschrift in utils/cardVerdict.js (verdictView), die Ansicht nutzt sie.
  const start = s.indexOf('{verdictInfo.headline}');
  const main = s.slice(start, s.indexOf('Hier die Antwort', start));
  assert.ok(main.length > 100, 'Antwort-Ansicht nicht gefunden');
  assert.equal((main.match(/'Kurz nachgefragt'/g) || []).length, 0, 'die Ansicht selbst schreibt die Überschrift nicht noch einmal');
  assert.equal((read('src/utils/cardVerdict.js').match(/'Kurz nachgefragt'/g) || []).length, 1, 'nur die Überschrift');
  assert.match(main, /\{unknownTerms\.length > 0 && misconception \? misconception : feedback\}/);
  assert.match(main, /\{misconception && unknownTerms\.length === 0 && \(/);
});

it('TS-07 Farbknöpfe', () => {
  const colors = pickerColors().map(([, c]) => c);
  assert.ok(!colors.includes('#FF6B6B'));
  assert.equal(colors.length, Object.keys(SUBJECT_COLORS).length - 2);
  assert.equal(SUBJECT_COLORS.medizin, '#FF6B6B', 'gespeicherte/abgeleitete Farben bleiben');
  assert.equal(getSubjectColor('Medizin'), '#FF6B6B');
  for (const c of colors) assert.ok(COLOR_NAMES[c], c);
  for (const f of ['src/screens/dashboard/DashboardScreen.jsx', 'src/screens/MaterialConfirmationScreen.jsx']) assert.match(read(f), /<SubjectColorPicker /, f);
  for (const f of ['src/components/SubjectColorPicker.jsx']) {
    const s = read(f);
    assert.match(s, /pickerColors\(\)/, f);
    assert.match(s, /aria-label=\{`Fachfarbe \$\{COLOR_NAMES\[/, f);
    assert.match(s, /aria-pressed=/, f);
    assert.doesNotMatch(s, /Object\.entries\(SUBJECT_COLORS\)/, f);
  }
});

it('TS-08 Theme-Farbe gleich', () => {
  const manifest = JSON.parse(read('public/manifest.json'));
  const meta = read('index.html').match(/<meta name="theme-color" content="([^"]+)"/)[1];
  assert.equal(manifest.theme_color, meta);
});

it('TS-09 Log-Klasse client_abort', () => {
  // Echte SDK-Klasse: Am Fehler allein ist „gegangen“ nicht zu erkennen, darüber entscheidet askLumo am Signal
  // (client-abort-log.test.js).
  assert.equal(classifyAiError(new Anthropic.APIUserAbortError()), 'other');
  assert.equal(classifyAiError(Object.assign(new Error('client_aborted'), { name: 'ClientAbortError' })), 'client_abort');
  assert.equal(classifyAiError(new Error('request_timeout')), 'timeout');
  assert.equal(classifyAiError(new Anthropic.APIConnectionTimeoutError()), 'timeout');
});

it('Karteikarten: die Zeile „Reihenfolge“ bricht um (ohne Umbruch war die Seite bei 375 px 484 px breit)', () => {
  const fs = read('src/screens/FlashcardScreen.jsx');
  const row = fs.match(/<div style=\{\{([^}]*)\}\}>\s*<span[^>]*>Reihenfolge:<\/span>/);
  assert.ok(row, 'Zeile gefunden');
  assert.match(row[1], /flexWrap: 'wrap'/);
});
