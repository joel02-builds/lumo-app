/**
 * Die Schritte des Zufallstesters und sein „Merkbuch“. Jeder Schritt bedient die App über sichtbare Knöpfe wie ein
 * Mensch und schreibt mit, was der Nutzer getan hat. rules.js vergleicht danach Merkbuch und gespeicherten Stand.
 * Ein Schritt, der gerade nicht geht, tut nichts. So bleibt ein gekürzter Ablauf immer ausführbar.
 */
import { fileOf, screenOf, prng, CONSENT } from './browser.js';
import { materialText } from './server.js';
import { oldState, OLD_FORMS } from './old-data.js';

const RATINGS = ['Nochmal', 'Schwer', 'Gut', 'Leicht'];               // Lernkarten der Sitzung
const REVIEWS = ['Keine Ahnung', 'Schwer', 'Mittel', 'Leicht'];         // Karteikarten, dahinter steht der Abstand
const GRADED = /^(Notiert, weiter|Weiter) →$/;                          // nach der Abschlussfrage, je nach Ergebnis
const SKIP_MOOD = 'Überspringen – einfach starten', WARMUP_GO = "Los geht's →", BACK = 'Zurück zur Übersicht'; // Stimmung und Warteseite
const CLICKED = /klick gemacht/;
const NEXT = /^(Weiter →|Fertig ✓)$/;
const NEXT_BLOCK = /^Nächsten Block starten →$/;
const SEND = /^(Abschicken|Antworten)$/; // „Antworten“ heißt der Knopf in der Schlussrunde
const DOUBLE_TAP_MS = 60;
const HALF_BACKUP = /konnte gerade nicht alles auf diesem Gerät lesen/; // backupText in projectExport.js
/** Kennzeichen in jedem Stück Material: Es steht nie im Speicher (rules.js) und genau einmal in der Anfrage. */
export const MARK = 'Teilx';
export const TAKE_OVER = 'Hier weitermachen'; // der Hinweis im Tab, den ein anderer abgelöst hat
/** Knöpfe, die am Gelernten nichts ändern: für den Schritt „stoebern“. */
const HARMLESS = /^(← ?)?Zurück( zur Übersicht)?$|^\+ Neues Fach$|^Neues Fach( starten)?$|^lumo$|^Andere Fächer$|^Alle Blöcke( ansehen →)?$|Mein Lernstand|^Einstellungen öffnen$|^Blöcke anpassen$|^Fachfarbe ändern$|^Neu analysieren$|^Nochmal versuchen$|^Abbrechen$|^Schließen$|^Fertig$|^Karteikarten ansehen|^Kurz durchatmen$|^Zurück zur Frage$|^Nächsten Block starten →$|^Alle Karten zeigen$|^Karteikarten für diese Lücken erstellen$|^M\d+ Block \d+ Karten?→$/;
const norm = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
/** Fächer heißen „Fach M<Material> #<Nummer>.“, daran erkennt der Tester sie überall wieder. */
const FULL = 'x'.repeat(5e6);
export const numberOf = (text) => { const m = /#(\d+)\./.exec(text ?? ''); return m ? Number(m[1]) : null; };
/** Umbenannte Fächer beginnen damit. */
export const NEW_NAME = /^Name \d/;
export const repsOf = (c) => c?.fsrs?.reps ?? c?.repetitions ?? 0;
export const clone = (v) => structuredClone(v);

/** Leeres Merkbuch. `seen` ist der zuletzt gesehene Stand (für „Unbeteiligtes bleibt gleich“). */
export const newBook = () => ({ subjects: {}, cards: {}, notes: {}, oldNotes: [], seen: { cards: {}, blocks: {}, order: {}, sessions: 0 } });

/** Der bestätigende Knopf in „Serverdaten wirklich löschen?“. „Ja, löschen“ heißt auch der für die Daten auf dem Gerät: Der sendet ohne Einwilligung nichts. */
const confirmsServerDelete = (button) => /^(Ja, löschen|Nochmal versuchen)$/.test(button.label) && /^Serverdaten wirklich löschen\?/.test(button.parentNode?.parentNode?.textContent ?? '');

export function createUser(world, server) {
  const u = { world, server, book: newBook(), planned: {}, front: null, nextSubject: 1, backup: null, serverDeleted: false, onServer: null, touched: {}, results: {}, blind: new Set(), did: {} };
  let left = Infinity; // „cut“: So viele Tipps macht der Schritt noch, dann bricht er ab (irgendwann in der Pause danach)
  let double = false;  // „doppelt“: Jeder Tipp kommt zweimal, der zweite an derselben Stelle
  class Cut extends Error {}
  const s = () => u.front.screen;
  const page = () => u.front.page;
  /**
   * Der Stand dieser Seite: was sie zuletzt sichern wollte, auch wenn es nicht ging. Sonst fiele nicht auf, was nie gespeichert wurde.
   * In einem abgelösten Tab gilt der gespeicherte Stand: Sein eigener liegt überholt unter dem Hinweis.
   */
  const state = () => (page().mine && (!world.owner || world.owner === page()) ? JSON.parse(page().mine) : world.local());
  const wait = (ms) => world.advance(ms);
  const until = async (test, ms = 30000) => { for (let t = 0; t < ms && !test(); t += 250) await wait(250); return test(); };
  const press = async (button, ms) => {
    if (left <= 0) throw new Cut();
    noteReturn();
    const spot = s().spot(button); const { label } = button;
    if (confirmsServerDelete(button)) page().deletesAsked += 1;
    s().press(button); left -= 1; u.taps += 1;
    if (double) { await wait(DOUBLE_TAP_MS); s().pressAt(label, spot); }
    await wait(left <= 0 ? ms * world.rand() : ms);
    if (left <= 0) throw new Cut();
    return true;
  };
  const tap = async (want, ms = 400) => { const button = s().find(want).at(-1); return button ? press(button, ms) : false; };
  const write = async (value, test = (f) => f.localName === 'textarea') => { const ok = s().type(s().fields().filter(test).at(-1), value); await wait(30); return ok; };
  const nth = (list, i) => list[(i || 0) % list.length];

  // ── Wo bin ich? ───────────────────────────────────────────────────────────────────────────────────────────────
  const has = (want) => s().has(want);
  const shown = (want) => s().buttons().some((b) => (want instanceof RegExp ? want.test(b.label) : b.label === want)); // auch ausgegraut
  const at = {
    form: () => shown('Jetzt analysieren →'),
    home: () => has('Einstellungen öffnen'),
    check: () => has('Pause machen') && shown('Abschicken') && !has('Pause'), // „Pause“ steht nur über den Karten; der Pausen-Vorschlag hat auch „Pause machen“
    cards: () => !at.check() && (has(CLICKED) || has('Ja, verstanden') || has(/^(Okay, kurz nochmal →|Lieber überspringen)$/) || RATINGS.every(has) || (has(/^Pause/) && shown(SEND)) || has('Fertig ✓')),
    mood: () => has(SKIP_MOOD),
    waiting: () => /zum Warmwerden:/.test(s().text()) || has('Zurück zur Frage'), // der Knopf fehlt, solange dort ein Fehler steht
    flash: () => /Karteikarten↓ Export/.test(s().text()),
    analysing: () => /Ich (schaue mir dein Material an|erkenne die Struktur|teile in Lernblöcke auf|schätze die Schwierigkeit ein|bin noch dabei) …/.test(s().text()),
  };
  // Auf dem Formular gibt es keinen Schriftzug: „Zurück“ führt dahin, woher man kam
  // und auch nicht auf der Stimmungs- und der Warteseite.
  const home = async () => { if (at.form()) await tap('Zurück'); if (at.mood() || at.waiting()) await tap(BACK); if (!at.home()) await tap('lumo'); if (!at.home()) await tap('Alle Blöcke'); return at.home(); };
  const subjects = async () => { if (has('+ Neues Fach') || has('Erstes Fach starten →')) return true; return await home() && tap('Andere Fächer'); };
  const settings = async () => await home() && tap('Einstellungen öffnen');
  const flashcards = async () => at.flash() || (await home() && await tap(/Karten? .*(fällig|warte)/) && at.flash());
  /** Nummer des Fachs, das diese Seite gerade zeigt. */
  const shownSubject = () => (at.home() && numberOf(s().text())) || page().k || numberOf(state()?.projectName);
  const idOf = (k) => { const p = state(); return numberOf(p?.projectName) === k ? p.activeProjectId : p?.projects?.find((x) => numberOf(x?.topic) === k)?.id ?? null; };
  const blocksOf = (k) => { const p = state(); return (numberOf(p?.projectName) === k ? p.blocks : p?.projects?.find((x) => numberOf(x?.topic) === k)?.blocks) ?? []; };

  // ── Merkbuch: Bewertungen ─────────────────────────────────────────────────────────────────────────────────────
  /** Welche Karteikarte müsste die Bewertung eines Begriffs treffen? Eigene Fassung der Regel aus rateTarget.js. */
  const targetOf = (concept, { blockId, projectId, title }) => {
    const hits = (state()?.flashcards ?? []).filter((c) => norm(c?.concept) === norm(concept) && c.blockId === blockId && (c.aspect ?? 'verstehen') === 'verstehen'
      && c.status !== 'mastered' && (c.projectId ? c.projectId === projectId : c.blockTitle === title));
    return hits.length === 1 ? hits[0].id : null;
  };
  /** `again`: „Karten nochmal ansehen“ nach einem Wiedereinstieg, das zählt nicht. */
  const openRound = (again = false) => {
    const { k, title } = page().session; const block = blocksOf(k).find((b) => b.title === title);
    page().round ??= { blockId: block?.id, projectId: idOf(k), title, targets: {}, rated: new Set(), counts: !again };
    return page().round;
  };
  /** Je Runde und Begriff zählt eine Bewertung. Ändert sich das Ziel bis zum Ende der Runde, ist beides erlaubt. */
  const noteRating = (concept) => {
    noteNew(); const round = openRound(); if (!round.counts || concept in round.targets) return;
    const id = targetOf(concept, round); round.targets[concept] = id; round.rated.add(id);
    if (u.book.cards[id]) u.book.cards[id].reps += 1;
  };
  const compareTargets = (p) => {
    noteNew();
    for (const [concept, id] of Object.entries(p.round?.targets ?? {})) {
      const now = targetOf(concept, p.round); if (now === id) continue;
      if (u.book.cards[id]) { u.book.cards[id].reps -= 1; u.book.cards[id].maybe += 1; }
      if (u.book.cards[now]) u.book.cards[now].maybe += 1;
      p.round.targets[concept] = null; // ab jetzt nur noch „vielleicht“
    }
  };
  const endRound = (p) => { compareTargets(p); p.round = null; };
  /** Neue Fächer und Karten im Stand ins Merkbuch übernehmen. Eine Karte gehört dem Fach, in dem sie bestellt wurde. */
  function noteNew() {
    noteReturn();
    const p = state(); const k = numberOf(p?.projectName);
    if (k && !u.book.subjects[k] && u.planned[k] && p.blocks?.length) u.book.subjects[k] = u.planned[k];
    for (const c of p?.flashcards ?? []) {
      if (!c?.id || u.book.cards[c.id]) continue;
      const call = Number(/\(n(\d+)-/.exec(c.question)?.[1]);
      u.book.cards[c.id] = { k: world.requests.find((r) => r.call === call)?.session?.k ?? null, reps: repsOf(c), maybe: 0, question: c.question };
    }
  }
  /**
   * Nach „geraetLeer“ kommt mit der neuen Einwilligung zurück, was der Server noch hat: alles auf einmal, aber wann, weiß nur
   * die App. Ab dann gehört es ins Merkbuch. Am Ende (`must`) muss es da sein.
   */
  function noteReturn(must = false) {
    const from = u.onServer; if (!from) return;
    const cards = new Set((state()?.flashcards ?? []).map((c) => c?.id));
    const isBack = Object.entries(from.subjects).every(([k, sub]) => { const blocks = blocksOf(Number(k)); return blocks.length > 0 && sub.done.every((t) => blocks.some((b) => b.title === t && b.status === 'completed')); })
      && Object.keys(from.cards).every((id) => cards.has(id));
    if (!isBack && !must) return;
    for (const [k, sub] of Object.entries(from.subjects)) {
      const mine = (u.book.subjects[k] ??= sub); mine.done = [...new Set([...mine.done, ...sub.done])];
      if (mine.result !== sub.result) delete mine.result; // zwei Ergebnisse: Das später eingetragene gilt
    }
    for (const [id, card] of Object.entries(from.cards)) { const mine = (u.book.cards[id] ??= card); mine.maybe += Math.max(0, card.reps - mine.reps); }
    u.book.seen = newBook().seen; u.onServer = null;
  }
  const cardOnScreen = () => { const mark = /\((n\d+-\d+)\)/.exec(s().text())?.[1]; return mark && Object.values(u.book.cards).findLast((c) => c.question?.includes(`(${mark})`)); };

  // ── Bausteine ─────────────────────────────────────────────────────────────────────────────────────────────────
  const enter = (k, title) => { page().session = { k, title }; u.touched[`${k}|${title}`] = Infinity; };
  const startBlock = async (index) => {
    if (at.cards() || at.check()) { if (page().session) enter(page().session.k, page().session.title); return true; }
    if (page().round) endRound(page()); // Ein Schritt kann eine Runde verlassen und gleich die nächste beginnen
    if (has(/^Jetzt starten/) && has('Alle Blöcke ansehen →')) { enter(page().k, `M${u.planned[page().k]?.m} Block 1`); await tap(/^Jetzt starten/); }
    else {
      if (!await home()) return false;
      const list = s().find(/^M\d+ Block \d+/); if (!list.length) return false;
      const button = nth(list, index); const title = /^M\d+ Block \d+/.exec(button.label)[0]; const k = shownSubject();
      await press(button, 150);
      // Antwortet ein langsamer Speicher genau jetzt, steht statt des Plans „Willkommen zurück“ da, und „Jetzt starten“ meint einen anderen Block.
      if (/Lumo hat gewählt/.test(s().text()) || !has(/^(Jetzt starten →|Nochmal lernen|Block starten)$/)) return false;
      enter(k, title); await tap(/^(Jetzt starten →|Nochmal lernen|Block starten)$/);
    }
    for (let i = 0; i < 10 && !at.cards() && !at.check(); i++) {
      // Die Warteseite geht nach kurzer Pause von selbst weiter, der Knopf ist schneller: Beides kommt vor
      if (!await tap(at.mood() ? SKIP_MOOD : WARMUP_GO)) await until(() => at.cards() || at.check() || has(WARMUP_GO), 8000);
    }
    return at.cards() || at.check();
  };
  /** „Nächsten Block starten“ im Abschluss: Es muss der Block beginnen, der darüber steht (Karten schon durch: gleich mit der Abschlussfrage). */
  const nextBlock = async (button) => {
    if (!button) return;
    const title = /Als Nächstes\s*(M\d+ Block \d+)/.exec(s().text())?.[1]; const k = page().session?.k ?? shownSubject(); if (page().round) endRound(page()); // Fach des Blocks, der gerade fertig ist
    enter(k, title); await press(button, 600);
    const p = state(); const open = blocksOf(k).find((x) => x.title === title);
    if (left > 0 && !world.localFailed && (!(at.mood() || at.check()) || numberOf(p?.projectName) !== k || open?.status !== 'in-progress')) world.problems.push({ rule: 'naechster-block', detail: `„Nächsten Block starten“ hat ${title} nicht begonnen` });
  };
  const noteField = () => s().fields().filter((f) => f.localName === 'textarea' && /Notiz|Schreib dir/.test(f.label)).at(-1);
  const noteKey = (concept) => `${page().session?.k}|${page().session?.title}|${concept}`;
  /** Steht im Notizfeld genau das, was der Nutzer hier zuletzt geschrieben hat? */
  const checkNote = (concept, open) => {
    const field = noteField(); const key = noteKey(concept); const known = u.book.notes[key];
    if (field?.value && field.value !== known) world.problems.push({ rule: 'notiz-fremd', detail: `${key}: „${field.value}“ statt „${known ?? ''}“` });
    else if (known && !field?.value && open) world.problems.push({ rule: 'notiz-verloren', detail: `${key}: „${known}“ fehlt im Notizfeld` });
  };
  /** Eine Lernkarte bis zur Bewertung führen. Gibt den Begriff zurück oder null. */
  const oneCard = async (q) => {
    openRound();
    if (has('Okay, kurz nochmal →')) await tap(q === 0 ? 'Lieber überspringen' : 'Okay, kurz nochmal →', 600);
    if (has(CLICKED)) { checkNote(/M\d+\.\d+[ab]/.exec(s().text())?.[0], true); await tap(CLICKED); }
    if (has('Ja, verstanden')) await tap('Ja, verstanden');
    if (shown(SEND) && !at.check()) {
      await write('Meine Antwort.'); if (!await tap(SEND, 100)) return null;
      await until(() => has('Gut') || has(SEND) || has(NEXT));
    }
    if (!has(RATINGS[q])) { if (has(NEXT)) { await tap(NEXT, 600); return 'weiter'; } return null; }
    const concept = /M\d+\.\d+[ab]/.exec(s().text())?.[0];
    if (left > 0) noteRating(concept);
    await tap(RATINGS[q], 600);
    return concept;
  };
  const finishCards = async (qs) => {
    for (let i = 0; i < 14 && at.cards(); i++) if (await oneCard(nth(qs, i)) === null) await wait(600);
    return at.check();
  };

  // ── Schritte ──────────────────────────────────────────────────────────────────────────────────────────────────
  const steps = {
    /** Nur als erster Schritt sinnvoll: Auf dem Gerät liegt schon ein Stand aus einer alten App-Version. */
    async alt({ form }) {
      if (u.nextSubject > 1) return;
      const old = oldState(form); const text = JSON.stringify(old.state);
      page().dead = true; world.store.set('lumo_project', text); world.idb.set('lumo_v2', text);
      for (const [key, value] of Object.entries(old.notes)) world.store.set(key, value);
      Object.assign(u.book.subjects, old.subjects); Object.assign(u.book.cards, old.cards); u.book.oldNotes = old.noteTexts; u.book.seen.sessions = old.state.sessionsTotal;
      u.nextSubject = Object.keys(old.subjects).length + 1;
      load(); await wait(2500);
    },
    /** Fach anlegen: Material m, n Blöcke, optional Termin; danach starten, ansehen, nochmal analysieren oder abbrechen. */
    async fach({ m, n, date = '', abgabe = false, sprint = false, then }) {
      // Jedes zweite Fach direkt aus der Übersicht oder vom Startbildschirm, die anderen über „Meine Fächer“
      if (!at.form() && u.nextSubject % 2 === 0) { if (!has('Neues Fach')) await home(); await tap(/^Neues Fach( starten)?$/); }
      if (!at.form()) { await subjects(); await tap(/^(\+ Neues Fach|Erstes Fach starten →|Projekt starten)$/); }
      if (!at.form()) return;
      const k = u.nextSubject; u.nextSubject += 1;
      const plan = u.planned[k] = { m, n, date, goal: date ? (abgabe ? 'homework' : 'exam') : 'understand', sprint: false, done: [], deleted: false };
      await write(`Fach M${m} #${k}.`, (f) => f.localName === 'input' && f.type === 'text');
      await write(materialText(m, n));
      await tap('Jetzt analysieren →');
      page().k = k;
      if (date) {
        await tap(/Prüfungs- oder Abgabetermin/); await tap(abgabe ? /Abgabe$/ : /Prüfung$/);
        await write(date, (f) => f.type === 'date'); await tap("Los geht's →");
        if (has('Sprint starten')) { plan.sprint = sprint; await tap(sprint ? 'Sprint starten' : 'Nein, normal lernen', 100); }
      } else await tap('Jetzt loslegen →', 100);
      if (then === 'abbrechen') { await tap(/^Zurück( zur Übersicht)?$/); return; }
      const ready = () => has('Alle Blöcke ansehen →') || has(/Nochmal versuchen/);
      await until(ready);
      if (then === 'neu' && await tap('Neu analysieren', 100)) await until(ready);
      if (!has('Alle Blöcke ansehen →')) return;
      if (then === 'starten') await startBlock(0); else if (then !== 'nichts') await tap('Alle Blöcke ansehen →');
    },
    /**
     * Ein Fach aus mehreren Teilen: Textfeld, TXT (UTF-8 oder „ANSI“), PDF, dazu Dateien, die nicht gehen. `weg`: Eine davon wird wieder entfernt.
     * Hinaus geht genau, was zuletzt dastand. „Zurück“ und Fehler führen ins gefüllte Formular, Neuladen sagt, dass das Material weg ist.
     */
    async material({ m, n, teile, weg, dann }) {
      if (!at.form()) { await subjects(); await tap(/^(\+ Neues Fach|Erstes Fach starten →|Projekt starten)$/); }
      if (!at.form()) return;
      await wait(400); // ein abgebrochener Schritt davor endet mit einem Tipp: So schnell danach gilt der nächste als Doppeltippen
      const wrong = (detail) => world.problems.push({ rule: 'material', detail });
      const k = u.nextSubject; u.nextSubject += 1; const topic = `Fach M${m} #${k}.`; const typed = `${materialText(m, n)} ${MARK}${k}-0;`;
      u.planned[k] = { m, n, date: '', goal: 'understand', sprint: false, done: [], deleted: false };
      const names = () => page().document.querySelectorAll('span').filter((e) => e.attrs.class === 'ob-file-name').map((e) => e.textContent);
      while (has('Datei entfernen')) await tap('Datei entfernen'); // im gefüllten Formular liegt noch etwas von vorher
      await write(topic, (f) => f.localName === 'input' && f.type === 'text'); await write(typed);
      const listed = [];
      for (const [i, kind] of teile.entries()) {
        const mark = `${MARK}${k}-${i + 1};`; const isPdf = kind === 'pdf'; const name = { pdf: `t${i}.pdf`, docx: `t${i}.docx` }[kind] ?? `t${i}.txt`;
        const file = kind === 'gleich' && listed.length ? listed.at(-1).file : fileOf(name, { ansi: Buffer.from(`${mark} Übung für Größen`, 'latin1'), leer: ' \n', pdf: `%PDF-1.4\n1 0 obj\n<< /Type /Page >>\nendobj\n${mark}` }[kind] ?? `${mark} Übung für Größen`);
        s().change(s().fields().filter((f) => f.type === 'file').at(-1), { files: [file] }); await wait(60);
        if (['leer', 'docx'].includes(kind) || (kind === 'gleich' && listed.length)) { if (!/ist leer|DOCX-Dateien werden nicht|ist schon dabei/.test(s().text())) wrong(`„${file.name}“ (${kind}) fällt ohne ein Wort weg`); } else listed.push({ file, mark, isPdf });
      }
      const remove = async (i) => { if (!listed.length) return; const at = i % listed.length; await press(s().find('Datei entfernen')[at], 400); listed.splice(at, 1); };
      if (weg !== undefined) await remove(weg);
      const filled = (when) => {
        const now = [at.form(), s().fields().filter((f) => f.localName === 'input' && f.type === 'text').at(-1)?.value, s().fields().filter((f) => f.localName === 'textarea').at(-1)?.value, ...names()];
        const want = [true, topic, typed, ...listed.map((x) => x.file.name)]; if (now.join('|') !== want.join('|')) wrong(`${when}: Formular ${JSON.stringify(now).slice(0, 200)} statt ${JSON.stringify(want).slice(0, 200)}`);
      };
      filled('ausgefüllt');
      const send = async (button) => {
        if (button) await tap(button, 100); else { await tap('Jetzt analysieren →'); page().k = k; await tap('Jetzt loslegen →', 100); }
        const { materialText: text = '', files = [] } = JSON.parse(world.requests.findLast((r) => r.path === '/api/analyze')?.body ?? '{}');
        const found = [...text.matchAll(new RegExp(`${MARK}\\d+-\\d+;`, 'g'))].map(([x]) => x); const want = [`${MARK}${k}-0;`, ...listed.filter((x) => !x.isPdf).map((x) => x.mark)];
        const pdfs = files.map((f) => `${f.name} ${Buffer.from(f.base64, 'base64')}`); const wantPdfs = listed.filter((x) => x.isPdf).map((x) => `${x.file.name} ${x.file.text}`);
        if (found.join() !== want.join() || pdfs.join('|') !== wantPdfs.join('|')) wrong(`gesendet ${found.join()} und ${files.map((f) => f.name)}, dagestanden hat ${want.join()} und ${listed.filter((x) => x.isPdf).map((x) => x.file.name)}`);
        if (listed.some((x) => !x.isPdf) && !text.includes('Übung für Größen')) wrong('Umlaute aus einer TXT sind kaputt');
      };
      if (dann === 'zurueck') { await tap('Jetzt analysieren →'); await tap('← Zurück'); filled('aus der Zielwahl zurück'); await remove(0); }
      if (dann === 'waehrend') { await send(); if (!at.form()) await tap(/^Zurück/); filled('Analyse verlassen'); } // ohne Netz ist das Formular sofort wieder da
      if (dann === 'fehler') server.ai.mode = 'fehler';
      await send();
      const ended = () => has('Alle Blöcke ansehen →') || at.form();
      if (dann === 'neuladen') { // die Analyse läuft weiter und wird abgeholt (Schritt „analyse“); ohne Netz hatte sie nie begonnen
        const began = at.analysing(); load(); await wait(2500); await until(() => !at.analysing(), 120_000);
        if (at.analysing() && /Gerade keine Verbindung/.test(s().text())) return; // ohne Netz wartet sie, bis es wiederkommt
        if (began && blocksOf(k).length) await tap('Alle Blöcke ansehen →'); else if (began && !/Material speichere ich nicht auf dem Gerät/.test(s().text())) wrong('Neu geladen, und Lumo sagt nichts');
        return;
      }
      await until(ended, 90_000); // Nachfragen über ein langsames Netz
      if (dann === 'fehler') { filled('nach einem Fehler'); server.ai.mode = 'ok'; if (has('Nochmal versuchen')) { await send('Nochmal versuchen'); await until(ended, 90_000); } }
      if (has('Alle Blöcke ansehen →')) await tap('Alle Blöcke ansehen →'); else filled('nach der Analyse');
    },
    /**
     * Eine Analyse, bei der die KI erst antwortet, wenn der Schritt sie lässt; dazwischen `stoer`: gesperrt, Netz weg (mit und ohne Meldung des
     * Browsers), neu geladen, abgestürzt, Tab zu, zweiter Tab, Neustart des Servers, verlassen. `neu`: über „Neu analysieren“.
     * Erwartet: ein KI-Aufruf, und das Ergebnis kommt genau einmal an, außer jemand geht weg oder der Server hat neu gestartet.
     */
    async analyse({ m, n, neu, stoer }) {
      if (!at.form()) { await subjects(); await tap(/^(\+ Neues Fach|Erstes Fach starten →|Projekt starten)$/); }
      if (!at.form()) return;
      await wait(400);
      const wrong = (detail) => world.problems.push({ rule: 'analyse', detail }); const READY = 'Alle Blöcke ansehen →';
      if (!world.online) world.setOnline(true); world.net.mode = 'ok'; server.ai.mode = 'ok';
      const strict = !world.locked && !world.localFailed && world.net.local === 'ok' && world.net.idb === 'ok'; // sonst kann der Merker verloren gehen
      const k = u.nextSubject; u.nextSubject += 1; const topic = `Fach M${m} #${k}.`; const typed = `${materialText(m, n)} ${MARK}${k}-0;`;
      u.planned[k] = { m, n, date: '', goal: 'understand', sprint: false, done: [], deleted: false };
      while (has('Datei entfernen')) await tap('Datei entfernen');
      await write(topic, (f) => f.localName === 'input' && f.type === 'text'); await write(typed); await tap('Jetzt analysieren →'); page().k = k;
      if (neu) { await tap('Jetzt loslegen →', 100); await until(() => has(READY)); if (!has('Neu analysieren')) return; }
      const { calls, aborted } = server.ai; let restarts = 0; let gone = false; let reloaded = false; let finished = false; let toOverview = false;
      const again = async (open, ms) => { reloaded = true; await open(); await wait(ms); };
      const events = {
        warten: (ms) => wait(ms), sperren: async (ms) => { await world.sleep(ms); await wait(60); },
        netz: async (ms) => { world.setOnline(false); await wait(ms); }, wieder: async (ms) => { world.setOnline(true); await wait(ms); },
        funkloch: async (ms) => { const { mode } = world.net; world.net.mode = 'offline'; await wait(ms); world.net.mode = mode; },
        neuladen: (ms) => again(() => load(), ms), absturz: (ms) => again(() => load({ crash: true }), ms),
        zu: (ms) => again(async () => { u.front.close(); await wait(ms); openTab(); }, 2500), tab: (ms) => (world.tabs.length < 2 ? again(() => openTab(), ms) : wait(ms)),
        fertig: async (ms) => { finished = true; server.ai.release(); await wait(ms); }, neustart: async (ms) => { restarts += 1; await server.restart(); await wait(ms); },
        zurueck: async (ms) => { gone = await tap(/^(← )?Zurück( zur Übersicht)?$/, ms); }, schriftzug: async (ms) => { toOverview = Object.keys(u.book.subjects).length > 0; gone = await tap('lumo', ms); }, // ohne Fach ins gefüllte Formular
      };
      server.ai.hold = true;
      try {
        await tap(neu ? 'Neu analysieren' : 'Jetzt loslegen →', nth([60, 300, 900, 4000], Math.floor(world.rand() * 4)));
        for (const [what, ms] of stoer) { if (gone || !at.analysing()) break; await events[what](ms); }
      } finally { server.ai.hold = false; }
      const early = finished; const wasCalled = server.ai.calls - calls;
      if (!world.online) world.setOnline(true); await wait(gone ? 3000 : 0); server.ai.release();
      await until(() => !at.analysing(), 90_000); await wait(3000);
      if (at.analysing()) { wrong('Die Warteseite hört nicht auf'); return; }
      const made = server.ai.calls - calls; const text = s().text(); const isLost = /nicht mehr da/.test(text);
      const isHere = neu ? has(READY) || (reloaded && !gone && !isLost) : blocksOf(k).length > 0; // „Neu analysieren“ ergibt hier dieselben Blöcke: Nach dem Neuladen steht das Ergebnis dann schon da
      if (made > 1 + restarts) wrong(`${made} KI-Aufrufe für einen Tipp`);
      if (gone && has(READY)) wrong('Verlassen, und das Ergebnis kommt trotzdem');
      if (gone && wasCalled && !early && !restarts && server.ai.aborted !== aborted + 1) wrong('Verlassen, und der KI-Aufruf läuft weiter');
      // Gleich nach dem Tipp neu geladen: Die Startanfrage ging nie hinaus (made 0). Dann, und nach einem Neustart des Servers, sagt Lumo es.
      const mayBeLost = restarts || (reloaded && !made);
      // Nie eine Bestätigung bekommen: Dann gibt Lumo nach einer halben Minute ohne Verbindung auf, sagt es, und das Formular ist gefüllt
      const gaveUp = at.form() && !reloaded && /Du bist gerade offline|Lumo kommt gerade nicht durch|Lumo braucht einen Moment länger/.test(text) && (!made || stoer.some(([what, ms]) => what === 'funkloch' && ms >= 30_000));
      if (!gone && !isHere && !gaveUp && (strict || !reloaded) && !(mayBeLost && isLost)) wrong(`${mayBeLost ? 'Die Analyse ist weg, und Lumo sagt nichts' : 'Das Ergebnis kam nie an'}: ${text.slice(-160)}`);
      if (gone && reloaded && at.form() && !/Material speichere ich nicht auf dem Gerät/.test(text)) wrong('Neu geladen und verlassen: kein Satz zum Material');
      if (!isHere && !reloaded && !neu && !toOverview && (!at.form() || !s().fields().some((f) => f.value === typed))) wrong('Das gefüllte Formular ist weg');
      if (strict && world.store.has('lumo_analysis')) wrong('Der Merker bleibt liegen');
      const copies = [...(state()?.projects ?? []).filter((p) => p.id !== state().activeProjectId), { topic: state()?.projectName, blocks: state()?.blocks }].filter((p) => numberOf(p.topic) === k && p.blocks?.length).length;
      if (copies > 1) wrong(`Das Fach ist ${copies}-mal da`);
      await tap(READY);
    },
    async wechseln({ i }) {
      if (!await subjects() || !has('+ Neues Fach')) return; // antwortet ein langsamer Speicher genau jetzt, steht dort „Willkommen zurück“
      const button = nth(s().find('Weiter lernen →'), i); if (!button) return;
      page().k = rowNumber(button); await press(button, 500);
    },
    async fachLoeschen({ i }) {
      if (!await subjects()) return;
      const button = nth(s().find('Projekt löschen'), i); if (!button) return;
      const k = rowNumber(button);
      await press(button, 100);
      if (has('Löschen')) { const sub = u.book.subjects[k] ?? u.planned[k]; if (sub) sub.deleted = true; await tap('Löschen', 100); }
    },
    async lernen({ b }) { await startBlock(b); },
    /** Nur bis zur Warteseite, während die Karten entstehen, und dort etwas tun. `ms`: so lange nach dem Tipp auf die Stimmung. */
    async warteseite({ b, mood, dann, ms }) {
      if (at.cards() || at.check() || !await home()) return;
      const list = s().find(/^M\d+ Block \d+/); if (!list.length) return;
      const button = nth(list, b); const title = /^M\d+ Block \d+/.exec(button.label)[0]; const k = shownSubject();
      await press(button, 150);
      const START = /^(Jetzt starten →|Nochmal lernen|Block starten)$/;
      if (/Lumo hat gewählt/.test(s().text()) || !has(START)) return;
      enter(k, title); await tap(START);
      if (!at.mood()) return;
      const asked = server.ai.calls; await tap(mood, ms);
      if (dann === 'zurueck' && at.waiting()) { await tap(BACK); await wait(1000); }
      if (dann === 'tippen' && at.waiting()) { await write('Das fällt mir ein.'); await wait(30000); if (!at.waiting()) world.problems.push({ rule: 'lernkarte', detail: 'Die Warteseite ist weitergesprungen, obwohl jemand tippt' }); }
      if (dann === 'atmen' && await tap('Kurz durchatmen', 3000)) await tap('Zurück zur Frage');
      if (dann === 'nochmal') { await until(() => has(/^Nochmal versuchen/) || has(WARMUP_GO), 20000); server.ai.mode = 'ok'; await tap(/^Nochmal versuchen/); }
      if (dann === 'neuladen') { load(); await wait(2500); }
      if (server.ai.calls - asked > (dann === 'nochmal' ? 2 : 1)) world.problems.push({ rule: 'lernkarte', detail: `${server.ai.calls - asked} Aufrufe für einen Blockstart` });
    },
    async karte({ q, b, nochmal }) {
      if (!await startBlock(b)) return;
      if (nochmal && at.check() && has('Karten nochmal ansehen')) { openRound(true); await tap('Karten nochmal ansehen'); }
      if (at.cards()) await oneCard(q);
    },
    async fragen({ b, weiter }) {
      if (!await startBlock(b) || !at.cards() || !await tap('Ich möchte lieber frei nachfragen')) return;
      await tap('Einfach erklären →', 3000);
      if (weiter) await until(() => has('Notizen öffnen'), 8000);
    },
    async pause() { await tap(/^Pause/); },
    async pruefen({ b, qs, unsicher, seed }) {
      if (!await startBlock(b)) return;
      if (!at.check() && !await finishCards(qs)) return;
      const { k, title } = page().session ?? {}; const sub = u.book.subjects[k] ?? u.planned[k];
      await write(`${unsicher ? '[[unsicher]] ' : ''}Meine Erklärung.`); await tap('Abschicken', 100);
      await until(() => has(GRADED) || has('Abschicken'));
      if (!has(GRADED)) return;
      if (left > 0 && sub && !sub.done.includes(title)) sub.done.push(title);
      await tap(GRADED, 300);
      await tap('Karteikarten für diese Lücken erstellen', 300);
      if (seed % 3 !== 2) return;
      // Jedes dritte Mal bis zum Abschluss und von dort gleich in den nächsten Block. Kein Zufall aus world.rand: Der Ablauf davor bleibt gleich.
      if (!await tap(/^(Notiert, weiter|Weiter lernen) →$/, 300)) return;
      for (let i = 0; i < 4 && !has(NEXT_BLOCK) && !at.home(); i++) { await until(() => has(/^Weiter →$/) || has(NEXT_BLOCK), 20000); await tap(/^Weiter →$/, 300); }
      await nextBlock(s().find(NEXT_BLOCK).at(-1));
    },
    async karteikarten({ n, q }) {
      if (!await flashcards()) return;
      for (let i = 0; i < n && at.flash(); i++) {
        const card = cardOnScreen(); const face = page().document.body.find((e) => /Tippe zum Aufdecken/.test(e.textContent)).at(-1);
        if (!card || !face) return;
        s().press(face); await wait(400);
        const button = s().find(new RegExp(`^${REVIEWS[q]}`)).at(-1); if (!button) return;
        if (left > 0) card.reps += 1;
        await press(button, 500);
      }
    },
    async karteLoeschen() {
      if (!await flashcards()) return;
      const card = cardOnScreen(); if (!card || !await tap('Karte löschen', 100) || !has('Löschen')) return;
      if (left > 0) card.deleted = true;
      await tap('Löschen', 100);
    },
    async notiz({ b, text, chat }) {
      if (chat) { if (!has('Notizen öffnen')) await steps.fragen({ b, weiter: true }); if (!await tap('Notizen öffnen')) return; }
      else { if (!await startBlock(b) || !has(CLICKED)) return; if (!noteField()) { await tap('Mehr Optionen'); await tap(/^Notiz hinzufügen/); } }
      const field = noteField(); if (!field) return;
      const concept = chat ? '*' : /M\d+\.\d+[ab]/.exec(s().text())?.[0];
      checkNote(concept, true);
      s().type(field, text); u.taps += 1; u.book.notes[noteKey(concept)] = text; await wait(600);
    },
    /**
     * Das offene Fach umbenennen, in der Übersicht oder, wenn sie gerade offen ist, auf der Ergebnisseite (`seite`). Die Nummer bleibt im Namen, daran erkennt ihn der Tester.
     * `art`: 'leer' lässt das Feld leer (der alte Name bleibt), 'lang' ist zu lang, 'weg' verlässt das Feld ohne Enter.
     */
    async umbenennen({ name, art, seite }) {
      if (!(seite && has('Blöcke anpassen')) && !await home()) return;
      const before = s().find(/^Fach umbenennen: /).at(-1)?.label; const k = numberOf(before); const sub = u.book.subjects[k] ?? u.planned[k];
      if (!sub || !await tap(/^Fach umbenennen: /, 50)) return;
      const field = s().fields().find((f) => f.label === 'Name des Fachs'); if (!field) return;
      const text = art === 'leer' ? '  ' : `${name} #${k}.${art === 'lang' ? ' und noch mehr'.repeat(9) : ''}`;
      s().type(field, text); await wait(30);
      if (art !== 'leer') sub.name = text.slice(0, 80).trim();
      field.dispatchEvent(art === 'weg' ? { type: 'focusout' } : { type: 'keydown', key: 'Enter' });
      await wait(50); const shownAs = s().find(/^Fach umbenennen: /).at(-1)?.label;
      const want = art === 'leer' ? before : `Fach umbenennen: ${sub.name}`; // eine Seite ohne IndexedDB kann noch den alten Namen zeigen
      if (shownAs !== want && world.owner === page()) world.problems.push({ rule: 'name', detail: `Fach #${k}: Nach dem Umbenennen steht da „${shownAs}“ statt „${want}“` });
      u.taps += 1; left -= 1; if (left <= 0) throw new Cut();
    },
    async ergebnis({ note }) {
      const k = page().k; const sub = u.book.subjects[k];
      if (!await tap(/Wie lief die Prüfung/) || !await tap(new RegExp(`${note}$`)) || !await tap('Abschicken')) return;
      if (left > 0 && sub) sub.result = { Gut: 'gut', Ausreichend: 'ausreichend' }[note];
      await tap('Weiter lernen');
    },
    /** Seite neu laden. `crash`: ohne dass die Seite sich verabschieden kann (Absturz, vom System beendet). `kurz`: gleich weitertippen. */
    async neuladen({ crash, kurz }) { load({ crash }); u.taps += 1; await wait(kurz || world.rand() < 0.5 ? 60 : 2500); },
    /** Zweiten Tab öffnen (`hinten`: im Hintergrund) oder zwischen beiden wechseln. */
    async tab({ i, hinten = world.rand() < 0.2 }) {
      u.taps += 1;
      if (world.tabs.length < 2) { openTab({ hinten }); await wait(2500); return; }
      u.front = nth(world.tabs, i); if (page().dead) load(); u.front.focus(); await wait(50);
    },
    async tabZu() { if (world.tabs.length < 2) return; u.taps += 1; u.front.close(); u.front = world.tabs[0]; u.front.focus(); await wait(50); },
    async einwilligung({ an }) {
      if (has('Ja, gerne')) { if (an) u.serverDeleted = false; await tap(an ? 'Ja, gerne' : 'Nur lokal'); return; }
      if (an || world.store.get(CONSENT) !== 'accepted' || !await settings() || !await tap(/^Serverdaten löschen/) || !await tap('Ja, löschen', 100)) return;
      await until(() => world.store.get(CONSENT) !== 'accepted' || has('Nochmal versuchen'));
      u.serverDeleted = world.store.get(CONSENT) !== 'accepted'; if (u.serverDeleted) { noteReturn(); u.onServer = null; } await tap('← Zurück'); // seine Antwort kann gerade noch angekommen sein
    },
    async netz({ mode }) { world.net.mode = mode; u.taps += 1; },
    async ki({ mode }) { server.ai.mode = mode; u.taps += 1; },
    async serverLeer() { server.wipe(); u.onServer = null; u.taps += 1; },
    /**
     * Der Speicher des Browsers ist weg: iOS räumt nach sieben Tagen ohne Besuch auf, oder jemand löscht ihn in den Einstellungen
     * (`knopf`). Das Cookie bleibt. Notizen lagen nur dort. Mit Einwilligung ist „Auch meine Serverdaten löschen“ angehakt; jeder zweite nimmt
     * den Haken weg (nach dem Startwert des Schritts), dann bleibt der Stand auf dem Server.
     */
    async geraetLeer({ knopf = false, seed }) {
      if (world.locked) return;
      if (knopf) {
        if (!await settings() || !await tap(/^Daten auf diesem Gerät löschen/) || !await tap('Weiter') || left <= 0) return;
        const box = s().fields().find((f) => f.type === 'checkbox'); const withServer = Boolean(box) && seed % 2 === 0;
        if (box && !box.checked) world.problems.push({ rule: 'server-nach-loeschen', detail: '„Auch meine Serverdaten löschen“ ist nicht vorausgewählt' });
        if (box && !withServer) { box.checked = false; await press(box, 100); }
        const old = page(); left = Infinity; noteNew(); await tap('Ja, löschen', 100);
        await until(() => page() !== old || has(/^(Ja, löschen|Nochmal versuchen)$/), 60000); // mit den Serverdaten dauert es bei langsamem Netz, solange steht da „löscht …“
        if (page() === old) return; // ging nicht, die App sagt es: Alles bleibt, wie es war
        u.serverDeleted = withServer;
      } else { noteNew(); for (const tab of [...world.tabs]) tab.close(); }
      await wait(20000); // was noch unterwegs war, kommt an
      const [kept] = server.states(); const old = u.book; const earlier = u.onServer; const all = [...(kept?.projects ?? []), ...(kept?.blocks?.length ? [{ ...kept, topic: kept.projectName }] : [])];
      u.onServer = kept ? {
        subjects: Object.fromEntries(all.map((x) => [numberOf(x.topic), x]).filter(([k]) => k).map(([k, x]) => [k, { ...(old.subjects[k] ?? u.planned[k] ?? earlier?.subjects[k]), deleted: false, name: NEW_NAME.test(x.topic) ? x.topic : undefined, done: x.blocks.filter((b) => b.status === 'completed').map((b) => b.title), result: x.examResult || undefined }])),
        cards: Object.fromEntries((kept.flashcards ?? []).map((c) => [c.id, { ...(old.cards[c.id] ?? earlier?.cards[c.id]), deleted: false, reps: repsOf(c), maybe: 0, question: c.question }])),
      } : null;
      u.book = newBook(); u.planned = {}; u.touched = {}; u.results = {}; u.blind.clear(); u.taps += 1; // der Server kann ein früheres Ergebnis haben
      if (!knopf) { world.store.clear(); world.idb.clear(); world.owner = null; openTab(); await wait(2500); }
    },
    /**
     * `neu`: Der Speicher ändert sich zwischen zwei Seitenaufrufen, nicht mitten in einem. `kurz`: Dort geht es weiter, bevor feststeht, was mit
     * IndexedDB ist. `idb`: Auch IndexedDB geht nicht, während localStorage voll ist.
     */
    async speicher({ mode, neu, kurz, idb }) {
      if (world.locked) return;
      if (mode === 'gesperrt') { if (u.nextSubject > 1 || world.store.size) return; world.locked = true; world.net.idb = 'gesperrt'; world.net.local = 'gesperrt'; load(); await wait(2500); return; }
      if (neu) u.front.unload();
      world.net.idb = idb ?? (['lesefehler', 'haengt', 'traege'].includes(mode) ? mode : 'ok'); world.net.local = mode === 'voll' ? mode : 'ok'; u.taps += 1;
      if (mode === 'voll') { world.localFailed = true; world.store.set('voll', FULL); } // so voll, wie er sagt: Die App rechnet nach (fitsHere)
      if (neu) { load(); await wait(kurz ? 60 : mode === 'haengt' || mode === 'traege' ? 6000 : 2500); }
    },
    async einstieg() { if (await settings() && await tap(/^Onboarding neu starten/)) await tap('Ja, zurücksetzen'); },
    async backup() {
      const notice = has('Backup sichern'); if (!notice && !await settings()) return; // im Hinweis „kann nichts speichern“ oder in den Einstellungen
      if (world.localFailed) await wait(1000);
      if (page().round && !notice) endRound(page()); // in den Einstellungen ist sie abgerechnet, auch auf Karten, die erst während der Runde ankamen
      noteNew(); // auch Karten, die erst auf dem Weg hierher angekommen sind, stehen im Backup
      const before = world.downloads.length; const book = clone(u.book);
      if (await tap(notice ? 'Backup sichern' : /^Backup exportieren/) && await until(() => world.downloads.length > before, 5000)) { // sie fragt IndexedDB noch einmal
        const text = world.downloads.at(-1); noteNew(); // … und was im letzten Augenblick noch in die Datei kam
        // Eine Hälfte war nicht lesbar, und die App hat es gesagt: Auf so ein Backup verlässt sich niemand. Sagt sie es nicht, zählt es als vollständig.
        if (HALF_BACKUP.test(s().text())) { if (!notice) await tap('← Zurück'); return; }
        for (const c of JSON.parse(text).project?.flashcards ?? []) if (u.book.cards[c?.id]) book.cards[c.id] ??= clone(u.book.cards[c.id]);
        u.backup = { text, book };
      }
      if (!notice) await tap('← Zurück');
    },
    /** Backup einspielen: wie es ist, im zweiten Format (v2, ohne Notizen) oder ohne die Felder neuerer Versionen. */
    async importieren({ form }) {
      if (!u.backup || !await settings() || !await tap(/^Backup importieren/) || !await tap('Ja, Datei wählen', 50)) return;
      const field = s().fields().find((f) => f.type === 'file'); if (!field) return;
      const text = backupAs(form, u.backup.text); const old = u.book; const next = clone(u.backup.book); const { unsaved, mine } = page();
      // Gibt die App eine hängende IndexedDB auf, während der Import läuft, zeigt sie schon das Backup, aber keine Meldung mehr.
      const mark = () => world.store.get('lumo_import_pending'); const before = mark();
      s().change(field, { files: [{ name: 'backup.json', text, size: text.length }] });
      await wait(100); if (world.net.idb === 'haengt') await until(() => /Import erfolgreich/.test(s().text()), 5000); // die App wartet kurz auf den Speicher
      if (!/Import erfolgreich/.test(s().text()) && mark() === before) { Object.assign(page(), { unsaved, mine }); return; } // voller Speicher: Die App sagt es und lässt alles, wie es war
      // Ab jetzt gilt das Backup. Was es nicht enthält, ist weg; Notizen kommen dazu, vorhandene bleiben.
      for (const [k, sub] of Object.entries({ ...u.planned, ...old.subjects })) next.subjects[k] ??= { ...sub, deleted: true };
      for (const [id, card] of Object.entries(old.cards)) next.cards[id] ??= { ...card, deleted: true };
      if (world.store.get(CONSENT) === 'accepted') u.onServer = null; // mit Einwilligung ersetzt es auch den Stand auf dem Server
      const kept = Object.fromEntries(Object.entries(old.notes).filter(([key]) => !old.subjects[key.split('|')[0]]?.deleted)); // mit dem Fach gelöscht
      next.notes = form === 'neu' ? { ...kept, ...next.notes } : kept;
      if (form === 'alt') for (const sub of Object.values(next.subjects)) sub.unknown = true; // Termine je Fach kennt es nicht
      next.oldNotes = old.oldNotes; next.seen = newBook().seen; u.blind.clear(); u.book = next; u.planned = { ...next.subjects }; page().round = null;
      await wait(2500);
    },
    /** Herumtippen wie jemand, der etwas sucht. `knoepfe` nennt sie fest (Zahl = so lange warten), sonst n-mal irgendeiner. */
    async stoebern({ n = 0, knoepfe = [] }) {
      for (const next of knoepfe) if (typeof next === 'number') await wait(next); else await tap(next, 600);
      for (let i = 0; i < n; i++) {
        const button = nth(s().find(HARMLESS), Math.floor(world.rand() * 1e6)); if (!button) return;
        if (NEXT_BLOCK.test(button.label)) { await nextBlock(button); continue; }
        await press(button, nth([60, 400, 1500, 9000], Math.floor(world.rand() * 4)));
      }
    },
    async warten({ ms }) { u.taps += 1; await wait(ms); },
    /** Die Uhr des Geräts wird verstellt (von Hand, nach leerem Akku) oder wieder richtig gestellt (0). */
    async uhr({ ms }) { world.skew = ms; world.skewed = true; u.taps += 1; },
    async tage({ n }) {
      u.taps += 1; if (world.rand() < 0.5) await home();
      for (const key of Object.keys(u.touched)) u.touched[key] += n * 864e5; // im Ruhezustand vergeht für die App keine Zeit
      await world.sleep(n * 864e5);
    },
  };
  const rowNumber = (button) => { let row = button; while (row.parentNode && !numberOf(row.textContent)) row = row.parentNode; return numberOf(row.textContent); };
  const load = (options) => { u.front.load(options); page().k = numberOf(state()?.projectName); };
  const openTab = (options) => { const tab = world.openTab(options); tab.screen = screenOf(tab); if (!options?.hinten) u.front = tab; tab.page.k = numberOf(state()?.projectName); return tab; };
  u.openTab = openTab;
  /** Einen Schritt ausführen. Aller Zufall darin hängt nur an step.seed. */
  u.run = async (step) => {
    world.rand = prng(step.seed ?? 1); left = Infinity; double = false;
    if (has(TAKE_OVER)) {
      await tap(TAKE_OVER, world.rand() < 0.5 ? 60 : 2500); // wer hier weitermacht, tippt zuerst darauf
      // Ohne Neuladen läuft die Runde hier weiter: Der andere Tab hatte sie mit der Uhrzeit des Tipps nachgeholt, jetzt zählt wieder ihr Ende.
      // Nicht `targets` nehmen: Gilt eine Karte nach dem Nachholen als gemeistert, ist sie dort schon kein Ziel mehr.
      for (const id of page().round?.rated ?? []) delete u.book.seen.cards[id];
    }
    left = step.cut ?? Infinity; double = Boolean(step.doppelt); u.taps = 0; world.writes = 0;
    for (const key of Object.keys(u.touched)) if (u.touched[key] === Infinity) u.touched[key] = u.lastEnd; // „berührt“ zählt ab dem Ende des Schritts
    try { await steps[step.op](step); } catch (err) { if (!(err instanceof Cut)) throw err; }
    if (u.taps) u.did[step.op] = (u.did[step.op] ?? 0) + 1;
    await world.settle();
    // Ohne localStorage sichert nur IndexedDB, und zwar sofort: Bis zu vier Zugriffe mit je höchstens 6 ms müssen reichen. Nur eine gestörte bekommt mehr Zeit.
    if (world.localFailed) { await wait(30); if (world.net.idb !== 'ok') { await wait(1000); await until(() => !page().unsaved, 1500); } }
    // Zwischen zwei Karten ist kurz kein Knopf zu sehen. Die Runde läuft trotzdem noch: Sie steht offen im Stand.
    const isOver = () => !has(TAKE_OVER) && !at.cards() && !state()?.pendingRounds;
    for (const tab of world.tabs) if (tab.page.round && (tab.page.dead || (tab === u.front && isOver()))) endRound(tab.page);
    changeOwner(); noteNew();
    u.lastEnd = world.now;
  };
  /**
   * Hat ein anderer Tab übernommen, holt er die offenen Bewertungen des vorigen nach. Ändert er sonst nichts, geht dessen Runde
   * bei „Hier weitermachen“ weiter, und je Begriff zählt immer noch eine Bewertung.
   */
  function changeOwner() {
    if (u.owner !== world.owner && u.owner?.round) (u.owner.dead ? endRound : compareTargets)(u.owner);
    u.owner = world.owner;
  }
  /** Merkbuch nachziehen, auch nach dem letzten Öffnen. `final`: Alles läuft wieder normal, der Server hat geantwortet. */
  u.sync = ({ final = false } = {}) => { changeOwner(); noteReturn(final && world.store.get(CONSENT) === 'accepted'); noteNew(); };
  /** Kommt der Nutzer noch zu seinen Fächern oder zum Einstieg? Erst am Ende aufrufen, tippt sich durch. */
  u.reach = async () => { left = Infinity; double = false; await tap(TAKE_OVER, 3000); return at.form() || await home() || has(/^(Erstes Fach starten →|Projekt starten)$/); };
  return u;
}

/** Ein Backup in älterer Form: v2 aus der Speicher-Warnung (ohne Notizen) oder v1 ohne Felder neuerer Versionen. */
function backupAs(form, text) {
  const data = JSON.parse(text);
  if (form === 'v2') return JSON.stringify({ _lumoExport: true, _version: 2, _exportedAt: data.exportedAt, _appVersion: '1.0', projectData: data.project, streak: data.streak });
  if (form !== 'alt' || !data.project) return text;
  const { pendingRounds, deletions, restoredAt, settingsAt, ...project } = data.project;
  project.projects = (project.projects ?? []).map(({ goalDate, sprintMode, learningStyle, materialName, ...p }) => p);
  return JSON.stringify({ version: '1.0', exportedAt: data.exportedAt, project, streak: data.streak, notes: {} });
}

// ── Zufällige Abläufe ───────────────────────────────────────────────────────────────────────────────────────────────
const pick = (r, list) => list[Math.floor(r() * list.length)];
const WEIGHTS = {
  fach: 9, wechseln: 8, fachLoeschen: 5, lernen: 3, karte: 14, fragen: 4, pause: 4, pruefen: 14, karteikarten: 7, karteLoeschen: 5, notiz: 5, ergebnis: 2, einstieg: 1,
  neuladen: 12, tab: 5, tabZu: 2, einwilligung: 3, netz: 7, ki: 3, serverLeer: 1, speicher: 1, backup: 2, importieren: 2, warten: 8, tage: 3, stoebern: 5, geraetLeer: 1,
};
/** Themen verdichten Abläufe auf Stellen, an denen es bisher Fehler gab. Ohne Thema gelten die Gewichte oben. */
const THEMES = [
  WEIGHTS, WEIGHTS, WEIGHTS,
  { karteLoeschen: 20, fachLoeschen: 10, karteikarten: 15, neuladen: 20, netz: 15, warten: 15, fach: 5, wechseln: 5 }, // Löschen bei schlechtem Netz
  { karte: 25, fragen: 10, pause: 10, neuladen: 20, pruefen: 15, lernen: 5, warten: 5, tab: 5 },                       // Bewertungen
  { notiz: 25, fach: 15, wechseln: 20, neuladen: 10, fachLoeschen: 3, backup: 5, importieren: 5, einstieg: 3, stoebern: 10 }, // Notizen und Fächer
  { tab: 25, fachLoeschen: 8, karteLoeschen: 8, pruefen: 15, karte: 10, karteikarten: 10, neuladen: 5, fach: 8, wechseln: 8, warten: 5, notiz: 5, stoebern: 5 }, // zwei Tabs
  { backup: 15, importieren: 20, fachLoeschen: 10, karteLoeschen: 10, pruefen: 15, neuladen: 10, netz: 10, fach: 8, tab: 4, einwilligung: 5, geraetLeer: 5 }, // Backup
  { speicher: 20, neuladen: 25, pruefen: 15, karteikarten: 10, karteLoeschen: 10, warten: 10, fach: 5 },               // Speicherfehler
  { einwilligung: 20, netz: 20, neuladen: 15, pruefen: 10, warten: 15, karteikarten: 10, serverLeer: 10, geraetLeer: 5 }, // Server
  { fach: 20, pruefen: 25, ergebnis: 20, neuladen: 20, wechseln: 15, netz: 10, tage: 10 },                             // Termine und Prüfungsergebnis
];
/**
 * Startwerte ab hier sind kurze Abläufe rund um Stellen, an denen schon Fehler saßen, die der allgemeine Teil kaum trifft:
 * Der Stand vom Server kommt spät zurück (Browser-Speicher leer, das Cookie nicht, oder Netz langsam), er kommt bei offener
 * Übersicht oder mitten in einer Kartenrunde, oder das allererste Fach wird neu analysiert und der Nutzer geht vorher weg.
 */
export const AIMED_FROM = 1e6;
const AIMED = { fach: 14, fachLoeschen: 14, wechseln: 14, stoebern: 12, einwilligung: 16, warten: 10, pruefen: 9, neuladen: 8, netz: 7, karteLoeschen: 6, karteikarten: 5, karte: 4, notiz: 3, geraetLeer: 3, ergebnis: 2, tab: 2 };
const DATES = ['2027-01-13', '2027-01-20', '2027-02-20', '2027-03-15', '2027-05-01'];
/**
 * Startwerte ab hier sind die Abläufe der beiden Reihen oben (Startwert minus CLOCK_FROM), nur geht die Uhr des Geräts zwischendurch
 * falsch: um eine Stunde, drei Tage oder 400 Tage, vor oder nach. Manchmal antwortet dazu IndexedDB eine Weile nicht.
 */
export const CLOCK_FROM = 2e6;
const CLOCKS = [-400, -400, -3, -1 / 24, 1 / 24, 3, 400, 400].map((days) => days * 864e5);
function withWrongClock(seed, options) {
  const list = randomSteps(seed - CLOCK_FROM, options); const r = prng(seed);
  const put = (at, op, params) => list.splice(at, 0, { op, seed: Math.floor(r() * 1e9), ...params });
  const places = Array.from({ length: 1 + Math.floor(r() * 3) }, () => Math.floor(r() * (list.length + 1))).sort((a, b) => b - a);
  for (const at of places) put(at, 'uhr', { ms: r() < 0.3 ? 0 : pick(r, CLOCKS) });
  if (r() < 0.15) { const at = Math.floor(r() * (list.length + 1)); put(at, 'neuladen', {}); put(at, 'speicher', { mode: 'haengt' }); }
  return list;
}
/**
 * Startwerte ab hier: Die beiden Speicher des Geräts fallen nacheinander aus, und dazwischen lernt jemand weiter. Ist localStorage voll,
 * steht der neueste Stand nur in IndexedDB; ist die danach nicht lesbar oder träge, geht es mit dem älteren weiter. Manchmal geht
 * dazu die Uhr falsch.
 */
export const STORAGE_FROM = 4e6;
function withStorageLoss(seed, { without = [] } = {}) {
  const r = prng(seed); const chance = (p) => r() < p; const int = (n) => Math.floor(r() * n);
  const list = []; const add = (op, params = {}) => list.push({ op, seed: Math.floor(r() * 1e9), ...params, ...(chance(0.05) ? { cut: 1 + int(9) } : {}) });
  add('einwilligung', { an: chance(0.5) }); add('fach', { m: 1, n: 1 + int(2), then: 'ansehen' }); add('pruefen', { b: 0, qs: [2, int(4)], unsicher: true });
  if (chance(0.3)) { add('fach', { m: 1 + int(2), n: 1, then: 'ansehen' }); add('pruefen', { b: 0, qs: [2], unsicher: true }); }
  add('warten', { ms: 20000 });
  const actions = {
    karteikarten: () => ({ n: 1 + int(4), q: int(4) }), karte: () => ({ q: int(4), b: 0 }), pruefen: () => ({ b: int(2), qs: [2, int(4)], unsicher: chance(0.6) }), pause: () => ({}), fragen: () => ({ b: 0, weiter: false }),
    neuladen: () => ({ crash: chance(0.5), ...(chance(0.5) ? { kurz: true } : {}) }), tab: () => ({ i: int(2), hinten: chance(0.2) }), karteLoeschen: () => ({}), wechseln: () => ({ i: int(3) }), fachLoeschen: () => ({ i: int(3) }),
    warten: () => ({ ms: pick(r, [50, 350, 900, 2100, 6000]) }), uhr: () => ({ ms: chance(0.3) ? 0 : pick(r, CLOCKS) }), netz: () => ({ mode: pick(r, ['ok', 'langsam', 'offline']) }), backup: () => ({}), importieren: () => ({ form: 'neu' }),
  };
  const weights = { karteikarten: 26, karte: 22, pruefen: 8, pause: 8, fragen: 4, neuladen: 10, tab: 14, karteLoeschen: 3, wechseln: 2, fachLoeschen: 1, warten: 4, uhr: 2, netz: 2, backup: 1, importieren: 1 };
  const total = Object.values(weights).reduce((a, b) => a + b, 0);
  const parts = 2 + int(4); let mode = 'ok';
  for (let i = 0; i < parts; i += 1) {
    mode = pick(r, { ok: ['voll', 'voll', 'voll', 'lesefehler', 'traege'], voll: ['lesefehler', 'lesefehler', 'haengt', 'traege', 'voll'] }[mode] ?? ['voll', 'ok', 'lesefehler', 'traege', 'haengt']);
    add('speicher', { mode, ...(chance(i > 0 ? 0.7 : 0.3) ? { neu: true, ...(chance(0.4) ? { kurz: true } : {}) } : {}) });
    for (let n = 1 + int(3); n > 0; n -= 1) { let x = r() * total; const op = Object.keys(weights).find((name) => (x -= weights[name]) < 0); add(op, actions[op]()); }
  }
  return list.filter((x) => !without.includes(x.op));
}
/**
 * Startwerte ab hier: dieselbe Reihe, nur geht IndexedDB zwischendurch auch dann nicht, wenn localStorage voll ist. Der neueste Stand steht so
 * lange nirgends: Die App muss es sagen und ihn sichern, sobald IndexedDB wieder geht und sich etwas ändert.
 */
export const BOTH_FROM = 5e6;
function withBothLost(seed, options) {
  const r = prng(seed); const list = []; let back = 0;
  for (const step of withStorageLoss(seed - BOTH_FROM + STORAGE_FROM, options)) {
    const isFull = step.op === 'speicher' && step.mode === 'voll'; const both = isFull && r() < 0.6;
    list.push(both ? { ...step, idb: pick(r, ['haengt', 'gesperrt']) } : step);
    if (step.op === 'speicher') back = both ? 1 + Math.floor(r() * 3) : 0;
    else if (back > 0 && (back -= 1) === 0) list.push({ op: 'speicher', seed: Math.floor(r() * 1e9), mode: 'voll' });
  }
  return list;
}
/** Dieselben Abläufe wie unter 1, dazwischen mehrmals bis zur Warteseite, während die Karten entstehen: verlassen, tippen, neu laden, Fach wechseln. */
export const WAIT_FROM = 6_000_000;
function withWaiting(seed, options) {
  const r = prng(seed); const list = randomSteps(seed - WAIT_FROM, options);
  for (let i = 0; i < 4; i++) {
    const at = 2 + Math.floor(r() * (list.length - 1)); const step = (op, params) => ({ op, seed: Math.floor(r() * 1e9), ...params });
    const more = [step('warteseite', { b: Math.floor(r() * 2), mood: pick(r, [SKIP_MOOD, /Müde/, /Fokussiert/, /Überfordert/]), dann: pick(r, ['zurueck', 'zurueck', 'tippen', 'atmen', 'nochmal', 'neuladen', 'warten']), ms: pick(r, [60, 400, 1500, 4000, 12000]) })];
    if (r() < 0.3) more.unshift(step('ki', { mode: pick(r, ['fehler', 'pause']) }), step('netz', { mode: 'langsam' }));
    if (r() < 0.5) more.push(step('wechseln', { i: Math.floor(r() * 4) }));
    if (r() < 0.4) more.push(step('warten', { ms: 30000 }), step('ki', { mode: 'ok' }));
    list.splice(at, 0, ...more);
  }
  return list;
}

/** Dieselben Abläufe wie unter 1, dazwischen mehrmals ein Fach aus mehreren Teilen: Dateien, die nicht gehen, entfernt, zurück, Fehler, neu geladen. */
export const MATERIAL_FROM = 7_000_000;
function withMaterial(seed, options) {
  const r = prng(seed); const list = randomSteps(seed - MATERIAL_FROM, options);
  for (let i = 0; i < 3; i++) {
    const step = (op, params) => ({ op, seed: Math.floor(r() * 1e9), ...params });
    const more = [step('material', {
      m: 1 + Math.floor(r() * 3), n: 1 + Math.floor(r() * 2), teile: Array.from({ length: Math.floor(r() * 5) }, () => pick(r, ['txt', 'txt', 'ansi', 'pdf', 'pdf', 'leer', 'docx', 'gleich'])),
      ...(r() < 0.4 ? { weg: Math.floor(r() * 5) } : {}), dann: pick(r, ['senden', 'zurueck', 'waehrend', 'fehler', 'neuladen']), ...(r() < 0.08 ? { cut: 1 + Math.floor(r() * 8) } : {}), ...(r() < 0.06 ? { doppelt: true } : {}),
    })];
    if (r() < 0.25) more.unshift(step('netz', { mode: pick(r, ['langsam', 'offline', '429']) }));
    if (r() < 0.2) more.unshift(step('ki', { mode: pick(r, ['fehler', 'pause']) }));
    list.splice(1 + Math.floor(r() * list.length), 0, ...more);
  }
  return list;
}

/** Dieselben Abläufe wie unter 1, dazwischen mehrmals eine Analyse, bei der etwas dazwischenkommt (Schritt „analyse“). */
export const ANALYSIS_FROM = 8_000_000;
const TROUBLE = { warten: 3, sperren: 4, netz: 5, wieder: 3, funkloch: 2, neuladen: 5, absturz: 2, zu: 2, tab: 2, fertig: 4, neustart: 2, zurueck: 1, schriftzug: 1 };
function withAnalysis(seed, options) {
  const r = prng(seed); const list = randomSteps(seed - ANALYSIS_FROM, options); const kinds = Object.entries(TROUBLE).flatMap(([name, n]) => Array(n).fill(name));
  for (let i = 0; i < 3; i++) {
    const step = (op, params) => ({ op, seed: Math.floor(r() * 1e9), ...params });
    list.splice(1 + Math.floor(r() * list.length), 0, step('analyse', {
      m: 1 + Math.floor(r() * 3), n: 1 + Math.floor(r() * 2), ...(r() < 0.25 ? { neu: true } : {}),
      stoer: Array.from({ length: 1 + Math.floor(r() * 5) }, () => { const what = pick(r, kinds); return [what, what === 'sperren' ? pick(r, [5000, 60_000, 600_000]) : pick(r, [60, 700, 2500, 9000, 40_000])]; }),
      ...(r() < 0.12 ? { cut: 3 + Math.floor(r() * 4) } : {}), ...(r() < 0.06 ? { doppelt: true } : {}),
    }));
  }
  return list;
}

/** Dieselben Abläufe wie unter 1, dazwischen wird mehrmals ein Fach umbenannt, oft bei schlechtem Netz, im zweiten Tab oder kurz vor dem Neuladen. */
export const RENAME_FROM = 9_000_000;
function withRenaming(seed, options) {
  const r = prng(seed); const list = randomSteps(seed - RENAME_FROM, options);
  for (let i = 0; i < 4; i++) {
    const step = (op, params) => ({ op, seed: Math.floor(r() * 1e9), ...params });
    const more = [step('umbenennen', { name: `Name ${Math.floor(r() * 1e6)}`, seite: r() < 0.35, ...(r() < 0.3 ? { art: pick(r, ['leer', 'lang', 'weg']) } : {}), ...(r() < 0.06 ? { doppelt: true } : {}) })];
    if (more[0].seite) more.unshift(step('fach', { m: 1 + Math.floor(r() * 3), n: 1 + Math.floor(r() * 2), then: 'nichts' }));
    else if (r() < 0.4) more.unshift(step('wechseln', { i: Math.floor(r() * 4) }));
    if (r() < 0.25) more.unshift(step('netz', { mode: pick(r, ['langsam', 'offline', '429']) }));
    if (r() < 0.2) more.unshift(step('tab', { i: Math.floor(r() * 2) }));
    if (r() < 0.5) more.push(pick(r, [step('neuladen', { crash: r() < 0.5 }), step('tab', { i: 0 }), step('geraetLeer', { knopf: false }), step('backup', {}), step('importieren', { form: 'neu' }), step('einwilligung', { an: true }), step('fachLoeschen', { i: Math.floor(r() * 4) })]));
    list.splice(2 + Math.floor(r() * Math.max(1, list.length - 1)), 0, ...more);
  }
  return list;
}

export function randomSteps(seed, { without = [] } = {}) {
  if (seed >= RENAME_FROM) return withRenaming(seed, { without });
  if (seed >= ANALYSIS_FROM) return withAnalysis(seed, { without });
  if (seed >= MATERIAL_FROM) return withMaterial(seed, { without });
  if (seed >= WAIT_FROM) return withWaiting(seed, { without });
  if (seed >= BOTH_FROM) return withBothLost(seed, { without });
  if (seed >= STORAGE_FROM) return withStorageLoss(seed, { without });
  if (seed >= CLOCK_FROM) return withWrongClock(seed, { without });
  const r = prng(seed); const step = (op, params = {}) => ({ op, seed: Math.floor(r() * 1e9), ...params });
  const int = (n) => Math.floor(r() * n); const chance = (p) => r() < p;
  const make = {
    alt: () => ({ form: pick(r, OLD_FORMS) }),
    fach: () => ({ m: 1 + int(3), n: 1 + int(2), ...(chance(0.45) ? { date: pick(r, DATES), abgabe: chance(0.3), sprint: chance(0.5) } : {}), then: pick(r, ['starten', 'starten', 'ansehen', 'ansehen', 'nichts', 'neu', 'abbrechen']) }),
    wechseln: () => ({ i: int(4) }), fachLoeschen: () => ({ i: int(4) }), lernen: () => ({ b: int(2) }), karte: () => ({ q: int(4), b: int(2), nochmal: chance(0.3) }),
    fragen: () => ({ b: int(2), weiter: chance(0.5) }), pruefen: () => ({ b: int(2), qs: [2, int(4)], unsicher: chance(0.75) }), karteikarten: () => ({ n: 1 + int(3), q: int(4) }),
    notiz: () => ({ b: int(2), text: `Notiz ${int(1e6)}`, chat: chance(0.5) }), ergebnis: () => ({ note: pick(r, ['Gut', 'Ausreichend']) }), neuladen: () => ({ crash: chance(0.4) }), tab: () => ({ i: int(2) }),
    einwilligung: () => ({ an: chance(0.7) }), netz: () => ({ mode: pick(r, ['ok', 'ok', 'langsam', 'langsam', 'offline', '429']) }), ki: () => ({ mode: pick(r, ['ok', 'ok', 'fehler', 'pause']) }),
    speicher: () => ({ mode: pick(r, ['ok', 'lesefehler', 'voll']) }), importieren: () => ({ form: pick(r, ['neu', 'neu', 'v2', 'alt']) }),
    warten: () => ({ ms: pick(r, [50, 150, 280, 350, 900, 2100, 6000, 30000]) }), tage: () => ({ n: pick(r, [1, 3, 10]) }),
    stoebern: () => ({ n: 1 + int(8) }), geraetLeer: () => ({ knopf: chance(0.5) }),
  };
  const aimed = seed >= AIMED_FROM; const list = [];
  if (aimed) {
    const maybe = (p, op, more) => { if (chance(p)) list.push(step(op, { ...make[op]?.(), ...more })); }; const add = (op, more) => maybe(1, op, more);
    const kind = r();
    if (kind < 0.4) {
      add('einwilligung', { an: true }); add('fach'); maybe(0.7, 'pruefen'); maybe(0.5, 'fach'); maybe(0.4, 'wechseln'); maybe(0.4, 'pruefen');
      add('warten', { ms: pick(r, [2100, 6000, 20000]) });
      if (chance(0.65)) add('geraetLeer'); else { add('netz', { mode: 'langsam' }); add('neuladen'); }
    } else if (kind < 0.6) {
      add('einwilligung', { an: true }); add('fach', { m: 1 }); maybe(0.6, 'fach', { m: 2 }); maybe(0.5, 'wechseln', { i: 0 }); maybe(0.5, 'pruefen'); add('warten', { ms: 20000 }); add('geraetLeer');
      add('fach'); add('fachLoeschen', { i: 0 }); add('einwilligung', { an: true }); add('warten', { ms: pick(r, [900, 6000]) });
      if (chance(0.4)) add('stoebern', { n: 0, knoepfe: ['Erstes Fach starten →'] }); else add(pick(r, ['wechseln', 'fach', 'pruefen']));
    } else if (kind < 0.8) {
      add('einwilligung', { an: true }); add('fach'); add('warten', { ms: 6000 }); add('geraetLeer');
      add('fach'); add('pruefen', { b: 0, unsicher: true }); add('warten', { ms: 20000 }); add('karte', { b: 0 }); maybe(0.3, 'netz'); add('einwilligung', { an: true });
      if (chance(0.4)) add('stoebern', { n: 0, knoepfe: ['lumo'] }); else add(pick(r, ['pause', 'fragen', 'wechseln', 'karte', 'neuladen']));
    } else {
      maybe(0.5, 'einwilligung'); list.push(step('fach', { m: 1 + int(3), n: 1 + int(2), then: 'neu', cut: 3 }));
      maybe(0.8, 'stoebern', { n: 0, knoepfe: pick(r, [['lumo', '← Zurück'], ['Zurück', '← Zurück'], ['lumo'], ['Zurück']]) }); maybe(0.7, 'fach');
    }
  } else {
    if (chance(0.25)) list.push(step('alt', make.alt())); else if (chance(0.04)) list.push(step('speicher', { mode: 'gesperrt' }));
    list.push(step('einwilligung', { an: chance(0.8) }), step('fach', { ...make.fach(), then: pick(r, ['starten', 'ansehen']) }));
    if (chance(0.7)) list.push(step('pruefen', { ...make.pruefen(), unsicher: true })); // sonst gäbe es oft gar keine Karten
  }
  const weights = aimed ? AIMED : pick(r, THEMES); const total = Object.values(weights).reduce((a, b) => a + b, 0);
  const count = list.length + (aimed ? 3 + int(8) : 4 + int(13));
  while (list.length < count) {
    let x = r() * total; const op = Object.keys(weights).find((name) => (x -= weights[name]) < 0);
    list.push(step(op, { ...make[op]?.(), ...(chance(0.12) ? { cut: 1 + int(12) } : {}), ...(chance(0.06) ? { doppelt: true } : {}) }));
  }
  return list.filter((x) => !without.includes(x.op));
}
