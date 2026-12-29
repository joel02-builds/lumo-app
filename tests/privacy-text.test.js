/**
 * Datenschutztext: nur Aussagen, die der Code belegt (rechtlich zu prüfen, keine Rechtsberatung)
 *
 *   PT-01  Falsche Aussagen sind weg („keine Lernmaterialien auf dem Server", „lumo-app.de" als Anbieter, „anonymisiert", „7 Tage")
 *   PT-02  Jede im Text genannte Sync-Angabe steht im Snapshot (App.jsx buildSnapshot); Material und Antworten nicht
 *   PT-03  Server entfernt Material beim Speichern (fileBase64, materialText)
 *   PT-04  Empfänger Cloudflare, YouTube, Anthropic stehen im Text; YouTube-Embed nur über youtube-nocookie
 *   PT-05  Spracheingabe-Absatz vorhanden, ohne Browser-Details (Safari/Edge/Chrome/Apple/Google)
 *   PT-06  Rechte: Art. 20, 21, 77, Widerruf; Serverdaten löschen existiert in den Einstellungen
 *   PT-07  Keine Platzhalter („TODO", „[…prüfen]") in der App
 *   PT-08  Entscheidungsliste existiert mit den offenen Punkten
 *   PT-09  Lokale Daten löschen: nur ein Weg, den es wirklich gibt (kein „Daten zurücksetzen")
 *   PT-10  2a widerspricht 2b/4 nicht: kein „bleiben auf deinem Gerät"; Material wird nicht gespeichert, geht aber zur KI
 *   PT-12  Impressum nennt die geltenden Vorschriften (§ 5 DDG, § 18 Abs. 2 MStV); Belege in der Entwurfsliste
 *   PT-13  Impressum enthält keine Selbsteinstufung („kein kommerzielles Angebot", „privates … Projekt")
 *   PT-14  Nutzungsbedingungen: Abschnitt 1 nennt die kostenlose Beta statt „kein kommerzielles Angebot"
 *   PT-15  Nutzungsbedingungen: Stand Dezember 2026; Abschnitt 8 verspricht keine Benachrichtigung, die die App nicht kann
 *   PT-16  Kein Versprechen von Geräte-Sync; Sicherung an diesen Browser gebunden, Umzug nur über Backup
 *   PT-17  Zwischenspeicher der Analyse (2c): gleiche Minuten wie im Server, gilt auch ohne Zustimmung
 *   PT-11  Einzige Kontaktadresse ist lumo.perceive@gmail.com; Name und Anschrift unverändert
 */
import { it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const legal = read('src/screens/LegalScreen.jsx');
const app = read('src/App.jsx');
const text = legal.replace(/\s+/g, ' ');

it('PT-01 falsche Aussagen entfernt', () => {
  assert.doesNotMatch(text, /keine<\/em> deiner Lernmaterialien/);
  assert.doesNotMatch(text, /lumo-app\.de/);
  assert.doesNotMatch(text, /anonymisierten Lernstand/);
  assert.doesNotMatch(text, /max\. 7 Tage/);
  assert.doesNotMatch(text, /UUID/);
});

it('PT-02 Sync-Angaben stimmen mit dem Snapshot überein', () => {
  const snap = app.slice(app.indexOf('function buildSnapshot'), app.indexOf('export default function App'));
  for (const key of ['projectName', 'materialName', 'goalType', 'goalDate', 'learningStyle', 'subjectColor', 'subjectHistory', 'blocks', 'flashcards', 'examResult', 'sessionsTotal', 'blocksAnalyzedTotal']) {
    assert.ok(snap.includes(key + ':'), key + ' fehlt im Snapshot');
  }
  assert.doesNotMatch(snap, /materialText|fileBase64/);
  for (const phrase of ['Projektname', 'Dateiname', 'Kurzfassung', 'Karteikarten', 'Prüfungsergebnis', 'Streak']) {
    assert.ok(text.includes(phrase), phrase + ' fehlt im Text');
  }
  assert.match(text, /<strong[^>]*>Nicht<\/strong> auf unserem Server gespeichert werden der Text oder die Datei/);
});

it('PT-03 Server entfernt Material', () => {
  const db = read('server/db.js');
  assert.match(db, /const \{ fileBase64, materialText, \.\.\.safeState \} = state;/);
});

it('PT-04 Empfänger im Text, Embed nur nocookie', () => {
  assert.match(text, /Cloudflare:<\/strong> Vor unserem Server/);
  assert.match(text, /YouTube \(Google\):/);
  assert.match(text, /youtube-nocookie\.com/);
  assert.match(text, /API von Anthropic/);
  const yt = read('src/components/YoutubePanel.jsx');
  assert.match(yt, /https:\/\/www\.youtube-nocookie\.com\/embed\//);
  assert.doesNotMatch(yt, /https:\/\/www\.youtube\.com\/embed\//);
});

it('PT-05 Spracheingabe ohne ungeprüfte Browser-Details', () => {
  const i = text.indexOf('Spracheingabe (optional)');
  assert.ok(i > -1);
  const block = text.slice(i, text.indexOf('</p>', i));
  assert.match(block, /Lumo erhält nur den erkannten Text/);
  assert.match(block, /tippe deine Antwort einfach/);
  assert.doesNotMatch(block, /Safari|Edge|Chrome|Apple|Google|Firefox/);
});

it('PT-06 Betroffenenrechte', () => {
  for (const art of ['Art. 20 DSGVO', 'Art. 21 DSGVO', 'Art. 77 DSGVO']) assert.ok(text.includes(art), art);
  assert.match(text, /Einwilligung widerrufen/);
  assert.match(text, /Backup exportieren/);
  const settings = read('src/screens/SettingsScreen.jsx');
  assert.match(settings, /Backup exportieren/);
  assert.match(settings, /deleteServerState/);
});

it('PT-07 keine Platzhalter in der App', () => {
  assert.doesNotMatch(legal, /TODO|\[[^\]]*prüfen\]/);
});

it('PT-08 Entscheidungsliste vorhanden', () => {
  const doc = read('docs/ENTWURF-datenschutz-F006-F007.md');
  assert.match(doc, /keine Rechtsberatung/);
  for (const topic of ['Art. 6', 'TDDDG', 'DPA', 'Speicherdauer|Aufbewahrung', 'Art. 9', 'Server-Region|Region', '7 Tage']) {
    assert.match(doc, new RegExp(topic), topic);
  }
});

it('PT-09 Löschweg existiert wirklich', () => {
  assert.doesNotMatch(text, /Daten zurücksetzen|Backup →/);
  // Seit Dez. 2026 gibt es den Knopf in Lumo (Einstellungen → „Daten auf diesem Gerät löschen"), den Browser-Weg weiterhin
  assert.match(text, /Lokale Daten löschen:<\/strong> Einstellungen → „Daten auf diesem Gerät löschen“/);
  assert.match(text, /Alternativ geht das in den Einstellungen deines Browsers/);
  assert.doesNotMatch(text, /keinen Knopf/);
  assert.match(read('src/screens/SettingsScreen.jsx'), /<LocalDataDelete \/>/);
  assert.ok(read('src/components/LocalDataDelete.jsx').includes('Daten auf diesem Gerät löschen'));
  // gleiche Aussage in der Entscheidungsliste, weiter als „rechtlich zu prüfen“ geführt
  assert.match(read('docs/ENTWURF-datenschutz-F006-F007.md'), /rechtlich zu prüfen/);
});

it('PT-10 lokal, Server und KI widerspruchsfrei', () => {
  assert.doesNotMatch(text, /bleiben auf deinem Gerät|auf den Server gelangen/);
  const local = text.slice(text.indexOf('a) Lokal in deinem Browser'), text.indexOf('b) Auf unserem Server'));
  assert.ok(local.length > 50, 'Abschnitt 2a fehlt');
  assert.match(local, /über unseren Server an die KI von Anthropic/);
  assert.match(local, /speichert Lumo dabei nicht als Ganzes/);
  // Live-Test 28.12.2026: Die Kurzfassung ist seit Dezember eine vollständige Stoffsammlung, das steht an beiden Stellen (a und b)
  assert.equal(text.replace(/\s+/g, ' ').match(/geben den Stoff aber ausführlich wieder und können bei kurzen Texten fast wortgleich mit deinem Material sein/g)?.length, 2);
  assert.doesNotMatch(local, /Lernmaterial, Lernfortschritt/);
  // Beleg: Der gespeicherte Stand (lokal wie Server) enthält weder Materialtext noch Datei.
  const snap = app.slice(app.indexOf('function buildSnapshot'), app.indexOf('export default function App'));
  assert.doesNotMatch(snap, /materialText|fileBase64|files:/);
  // … und kein Schreibweg umgeht ihn: Projekt-Speichern nur mit dem Snapshot (sofort, 300 ms später, neuer Versuch nach einem Ausfall),
  const saves = [...app.matchAll(/\bsaveProject(?:Async)?\(([^)]*)\)/g)].map((m) => m[1]);
  assert.deepEqual(saves, ['snapshot', 'snapshot', 'snapshot']);
  // gespeicherte Fächer ohne Rohmaterial,
  const reducer = read('src/state/appReducer.js');
  const project = reducer.slice(reducer.indexOf("case 'SAVE_CURRENT_PROJECT'"), reducer.indexOf("case 'LOAD_PROJECT'"));
  assert.ok(project.includes('const current = {'));
  assert.doesNotMatch(project, /materialText|fileBase64|files:/);
  // und keine Zeile in src/, die in einen Browser-Speicher schreibt, nennt es.
  const writes = execFileSync('git', ['ls-files', 'src'], { cwd: new URL('../', import.meta.url), encoding: 'utf8' })
    .split(String.fromCharCode(10)).filter((f) => /[.]jsx?$/.test(f))
    .flatMap((f) => read(f).split(String.fromCharCode(10)))
    .filter((line) => /setItem[(]|lsSet[(]|idbSet[(]|[.]put[(]/.test(line));
  assert.ok(writes.length > 10);
  assert.deepEqual(writes.filter((line) => /materialText|fileBase64|base64/i.test(line)), []);
});

it('PT-17 Zwischenspeicher während der Analyse (rechtlich zu prüfen, keine Rechtsberatung)', () => {
  const [, minutes] = /JOB_LIFETIME_MS = (\d+) \* 60 \* 1000/.exec(read('server/analyzeJobs.js'));
  const part = text.slice(text.indexOf('c) Kurz im Arbeitsspeicher unseres Servers'), text.indexOf('3. Cookie'));
  assert.ok(part.includes(`höchstens ${minutes} Minuten nach dem Start der Analyse`), part);
  assert.match(part, /auch ohne Zustimmung/);
  assert.match(part, /wird danach sofort verworfen/);
  assert.match(part, /merkt sich dein Browser eine zufällige Nummer/);
  assert.match(text, /Stand: Dezember 2026\. <\/p> <\/section>/);
  const row = read('docs/ENTWURF-datenschutz-F006-F007.md').split(String.fromCharCode(10)).find((l) => l.startsWith('| 27 |'));
  assert.ok(row?.includes('rechtlich zu prüfen') && row.includes('keine Rechtsberatung'));
});

it('PT-11 eine Kontaktadresse, Name und Anschrift unverändert', () => {
  const tracked = execFileSync('git', ['ls-files', 'src', 'server', 'public', 'docs', 'index.html', 'README.md'], {
    cwd: new URL('../', import.meta.url), encoding: 'utf8',
  }).split('\n').filter((f) => /\.(jsx?|mjs|html|md|json|txt|webmanifest)$/.test(f));
  assert.deepEqual(tracked.filter((f) => read(f).includes('heidenjoel@web.de')), []);
  const addresses = new Set(legal.match(/[\w.+-]+@[\w-]+\.[a-z]{2,}/gi));
  assert.deepEqual([...addresses], ['lumo.perceive@gmail.com']);
  assert.match(legal, /href="mailto:lumo\.perceive@gmail\.com"/);
  assert.match(text, /Joel Heiden<br \/> Borgloher Senke 1<br \/> 49176 Hilter am Teutoburger Wald<br \/> Deutschland/);
  assert.match(text, /Joel Heiden, Borgloher Senke 1, 49176 Hilter am Teutoburger Wald\. E-Mail: lumo\.perceive@gmail\.com/);
  assert.match(text, /Fragen zum Datenschutz: lumo\.perceive@gmail\.com/);
});

it('PT-12 Impressum: geltende Vorschriften mit Beleg', () => {
  assert.doesNotMatch(legal, /TMG|Telemediengesetz|RStV/);
  assert.match(text, /Angaben gemäß § 5 DDG:/);
  assert.match(text, /Verantwortlich für den Inhalt nach § 18 Abs\. 2 MStV: Joel Heiden, Anschrift wie oben\./);
  const doc = read('docs/ENTWURF-datenschutz-F006-F007.md');
  const row = doc.split(String.fromCharCode(10)).find((line) => line.startsWith('| 21 |'));
  for (const part of ['rechtlich zu prüfen', 'gesetze-im-internet.de/ddg/__5.html', 'recht.bund.de/bgbl/1/2024/149', 'gesetze-bayern.de/Content/Document/MStV-18', 'gvbl-2020-23.pdf']) {
    assert.ok(row?.includes(part), part);
  }
});

it('PT-13 Impressum ohne Selbsteinstufung', () => {
  const imprint = text.slice(text.indexOf("{tab === 'impressum' && ("), text.indexOf("{tab === 'tos' && ("));
  assert.ok(imprint.includes('Angaben gemäß § 5 DDG'), 'Impressum-Abschnitt nicht gefunden');
  assert.doesNotMatch(imprint, /kommerziell|privates|Forschungs|Beta/);
  assert.match(imprint, /> Verantwortlich für den Inhalt nach § 18 Abs\. 2 MStV: Joel Heiden, Anschrift wie oben\. <\/p>/);
});

it('PT-14 Nutzungsbedingungen: zeitlich begrenzte Aussage', () => {
  const terms = text.slice(text.indexOf("{tab === 'tos' && ("), text.indexOf("{tab === 'privacy' && ("));
  assert.ok(terms.includes('1. Beschreibung des Dienstes'), 'Abschnitt nicht gefunden');
  assert.doesNotMatch(terms, /kein kommerzielles Angebot|nicht kommerziell/);
  assert.match(terms, /Lumo befindet sich in einer öffentlichen, kostenlosen Beta\./);
  assert.equal(terms.slice(0, terms.indexOf('2. Nutzungsvoraussetzungen')).match(/Beta/g).length, 1, 'Beta steht in Abschnitt 1 doppelt');
  const doc = read('docs/ENTWURF-datenschutz-F006-F007.md');
  const row = doc.split(String.fromCharCode(10)).find((line) => line.startsWith('| 22 |'));
  for (const part of ['rechtlich zu prüfen', 'keine Rechtsberatung', '§ 309 Nr. 7', 'gesetze-im-internet.de/bgb/__309.html']) {
    assert.ok(row?.includes(part), part);
  }
  for (const [id, topic] of [['23', 'Stand: Dezember 2026'], ['24', 'Abschnitt 8']]) {
    const open = doc.split(String.fromCharCode(10)).find((line) => line.startsWith('| ' + id + ' |'));
    for (const part of [topic, 'rechtlich zu prüfen', 'keine Rechtsberatung']) assert.ok(open?.includes(part), id + ': ' + part);
  }
});

it('PT-15 Nutzungsbedingungen: Stand und ehrliche Änderungsklausel', () => {
  const terms = text.slice(text.indexOf("{tab === 'tos' && ("), text.indexOf("{tab === 'privacy' && ("));
  assert.match(terms, /Stand: Dezember 2026 · Diese Nutzungsbedingungen/);
  const s8 = terms.slice(terms.indexOf('8. Änderungen'), terms.indexOf('9. Anwendbares Recht'));
  assert.ok(s8.length > 20, 'Abschnitt 8 nicht gefunden');
  assert.match(s8, /Die aktuelle Fassung ist immer in der App abrufbar\./);
  assert.doesNotMatch(s8, /bekanntgegeben|Benachrichtigung|stimmst du .* zu/);
  // Abschnitt 7 bleibt unverändert (Frage 22)
  assert.match(terms, /Lumo wird als kostenloses Beta-Projekt ohne Gewährleistung zur Verfügung gestellt\./);
  const doc = read('docs/ENTWURF-datenschutz-F006-F007.md').split(String.fromCharCode(10));
  for (const id of ['22', '23', '24']) {
    const row = doc.find((l) => l.startsWith('| ' + id + ' |'));
    assert.ok(row?.includes('rechtlich zu prüfen') && row.includes('keine Rechtsberatung'), id);
  }
});

it('PT-16 kein Geräte-Sync versprochen (Datenschutz und Cookie-Banner; rechtlich zu prüfen, keine Rechtsberatung)', () => {
  const promises = /geräteübergreifend|auf allen (deinen )?Geräten|zwischen (deinen )?Geräten|Geräten? synchron|Synchronisation/i;
  const banner = read('src/components/CookieConsent.jsx');
  const bannerText = banner.slice(banner.indexOf('export default function')).replace(/\s+/g, ' ');
  for (const file of execFileSync('git', ['ls-files', 'src/screens', 'src/components'], { cwd: new URL('../', import.meta.url), encoding: 'utf8' }).split('\n').filter((f) => f.endsWith('.jsx'))) {
    const visible = read(file).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(visible, promises, file);
  }
  assert.match(text, /Die Sicherung ist an diesen Browser gebunden: Ein Wechsel auf ein anderes Gerät funktioniert derzeit nicht\./);
  assert.match(text, /ein Backup exportieren und es auf dem anderen Gerät importieren/);
  assert.match(bannerText, /Unser Server sichert deinen Lernstand, nur für diesen Browser\./);
  const doc = read('docs/ENTWURF-datenschutz-F006-F007.md').split(String.fromCharCode(10));
  const row = doc.find((l) => l.startsWith('| 26 |'));
  assert.ok(row?.includes('rechtlich zu prüfen') && row.includes('keine Rechtsberatung'));
});
