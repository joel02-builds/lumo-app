/**
 * Lumo Persistent Storage — IndexedDB-first, localStorage-Fallback
 *
 * Architektur:
 * ─────────────────────────────────────────────────────────────────
 * Primärer Layer: IndexedDB (haltbar, 50-80% Disk, nicht vom 7-Tage-Timer
 *                 betroffen, kann mit storage.persist() geschützt werden)
 * Fallback-Layer: localStorage (5MB, 7-Tage-Safari-Regel, Sync)
 *
 * Beim ersten Load: wenn IndexedDB leer, Migration aus localStorage
 * Bei jedem Save:   zuerst IDB, dann localStorage als Sicherheitskopie
 *
 * Eviction-Schutz:
 * navigator.storage.persist() muss einmal aufgerufen werden. Bei Erlaubnis
 * wird der Ursprung gegen automatische Eviction geschützt.
 *
 * Daten-Schema: lumo_v2 (IDB) / lumo_project (localStorage legacy)
 */
import { doneIn, doneKey, hasSavedValue } from './progress.js';
import { addedSince, joinStores, tapsOf, withBook } from './joinStores.js';
import { cleanRounds, isOwnRound, keepOpen } from './ratingJournal.js';
import { isActiveTab, markChanged } from './activeTab.js';
import { allNotes } from './notesStorage.js';

export const IDB_NAME = 'lumo_db';
const IDB_VERSION = 1;
const IDB_STORE = 'state';
const IDB_KEY = 'lumo_v2';
const LS_KEY = 'lumo_project';
const LS_PERSIST_FLAG = 'lumo_persist_requested';

// Merker „IndexedDB hinkt hinterher“ (Gegenprüfung 22.12.2026, Befund 5): localStorage wird sofort geschrieben,
// IndexedDB erst 300 ms später. Wer dazwischen neu lud, bekam aus IndexedDB zurück, was gerade gelöscht war.
// Der Merker steht, solange der letzte Stand noch nicht in IndexedDB liegt; dann gilt beim Start localStorage.
// Eigener Schlüssel statt Zeitstempel im Stand: Das Speicherformat bleibt, ohne Merker gilt alles wie bisher.
const IDB_BEHIND_KEY = 'lumo_idb_behind';
let idbKnown = false;   // erst wenn IndexedDB gelesen (oder geschrieben) ist, wissen wir, dass unser Stand der neuere ist
let behind = null;      // { data, token } des letzten Stands, der noch nach IndexedDB muss

// Merker „IndexedDB war nicht lesbar“: iOS verliert die Verbindung manchmal. Dort kann ein neuerer Stand liegen, den diese
// Seite nicht kennt. Sie schreibt deshalb nicht hinein, und der nächste Start führt beide Stände zusammen.
// Sein Inhalt ist das Buch dieser Zeit: jede Bewertung, von der IndexedDB noch nichts weiß (joinStores.js).
const IDB_UNREAD_KEY = 'lumo_idb_unread';
const MAX_BOOK = 1000;  // rund 100 KB. In manchen Browsern geht IndexedDB nie: Dort wüchse das Buch sonst, bis localStorage voll ist
const IDB_READ_TRIES = 3;
const IDB_RETRY_MS = 150;
let idbUnreadable = false;
// Oft war das nur eine Störung von Sekunden. Nimmt danach localStorage nichts mehr auf, stünde das Neueste nirgends, obwohl
// IndexedDB längst wieder geht. Dann liest die Seite nach, was dort steht, und legt beide Hälften zusammen ab (joinOther).
let other = null;       // { data, counted, book, from }: der Stand dort, das Buch bis dahin, wie viele `ratings` darin schon stehen
// Manchmal antwortet IndexedDB gar nicht, weder mit Ergebnis noch mit Fehler (Safari nach dem Aufwecken). Ohne Frist wartete die
// App für immer: Beim nächsten Start galt dann der alte Stand dort, und ein eingespieltes Backup wurde nie fertig.
const IDB_WAIT_MS = 4000;
const LATE = Symbol('keine Antwort');
const inTime = (work) => new Promise((resolve) => {
  const timer = setTimeout(() => resolve(LATE), IDB_WAIT_MS);
  work.then((value) => { clearTimeout(timer); resolve(value); });
});
// So viele Zeichen fasst localStorage in jedem Browser (üblich sind 5 Millionen, in Safari 2,5).
const LS_FITS_CHARS = 2_000_000;
let loading = null;     // das erste Lesen läuft noch: So lange schreibt niemand nach IndexedDB
const LOAD_SETTLE_MS = 300; // danach hat die App den geladenen Stand übernommen

let latest = null;      // der letzte Stand dieser Seite …
let lsFailed = false;   // … und ob localStorage ihn nicht mehr aufnehmen konnte (voll oder gesperrt)
let doneSeen = new Set(); // seit localStorage voll ist: jedes Blockergebnis, das es bis jetzt gab (newerHere)

let ratings = [];             // die Bewertungen dieser Seite (ratingLog im Reducer) …
const noted = new WeakSet();  // … und welche davon schon im Buch stehen
// Bewertungen, die in IndexedDB schon verrechnet sind (joinStores.js). Woanders können sie noch offen sein: in localStorage, wenn es
// voll war und den älteren Stand behielt, im Buch oder in einem abgelösten Tab. Sie zählten sonst ein zweites Mal.
let counted = [];
let justJoined = false;       // beim Start beide Hälften zusammengelegt, und noch kein anderer Tab weiß davon

// ─── IndexedDB Grundoperationen ───────────────────────────────────────────

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = (e) => {
      const db = e.target.result;
      // Wird die Datenbank gelöscht (Einstellungen → Daten auf diesem Gerät löschen, auch aus einem
      // anderen Tab), schließen wir die Verbindung sofort. Sonst bliebe das Löschen blockiert.
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = (e) => reject(e.target.error);
  });
}

async function idbGet(key) {
  try {
    const db = await openDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = (e) => resolve(e.target.result ?? null);
      req.onerror = (e) => reject(e.target.error);
    });
  } catch {
    return undefined; // nicht lesbar (null = gelesen, aber leer)
  }
}

async function idbSet(key, value) {
  try {
    const db = await openDB();
    if (!isActiveTab()) return false; // direkt vor dem Schreiben: Beim Öffnen kann ein anderer Tab übernommen haben
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const req = tx.objectStore(IDB_STORE).put(value, key);
      req.onsuccess = () => resolve(true);
      req.onerror = (e) => reject(e.target.error);
    });
  } catch {
    return false;
  }
}

async function idbDelete(key) {
  try {
    const db = await openDB();
    if (!isActiveTab()) return false;
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const req = tx.objectStore(IDB_STORE).delete(key);
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
    });
  } catch {
    return false;
  }
}

// ─── Storage-Persist-Request ──────────────────────────────────────────────

const LS_PERSIST_ASKED_AT = 'lumo_persist_asked_at';
const PERSIST_RETRY_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

function lsGet(key) { try { return localStorage.getItem(key); } catch { return null; } }
function lsSet(key, value) { try { localStorage.setItem(key, value); } catch { /* ignore */ } }
function lsRemove(key) { try { localStorage.removeItem(key); } catch { /* gesperrt */ } }

/**
 * Bittet den Browser um persistenten Speicher (Schutz vor Eviction). Safari iOS gewährt das
 * praktisch nur installierten Web-Apps.
 *
 * Regeln (F033):
 * – Ist der Speicher schon persistent (navigator.storage.persisted()), wird NICHT erneut angefragt.
 * – Wurde kürzlich (7 Tage) gefragt und abgelehnt, wird nicht erneut gefragt. Manche Browser
 *   (z. B. Firefox) zeigen bei persist() ihren EIGENEN Dialog; wir wiederholen ihn nicht bei jedem Start.
 *   Den Zeitpunkt merken wir VOR dem Aufruf: Schließt jemand den Tab mit offenem Dialog, kommt er
 *   nicht beim nächsten Laden wieder.
 * – Wir zeigen keinen eigenen Dialog. Jeder Fehler wird abgefangen (Ergebnis dann false).
 * – Der Aufrufer darf nicht darauf warten (siehe App.jsx): Das Promise kann offen bleiben,
 *   solange ein Browser-Dialog nicht beantwortet ist.
 *
 * @returns {Promise<boolean>} true = Speicher ist persistent
 */
export async function requestPersistentStorage() {
  try {
    const st = typeof navigator !== 'undefined' ? navigator.storage : undefined;
    if (!st?.persist) return false;

    if (typeof st.persisted === 'function' && (await st.persisted())) {
      lsSet(LS_PERSIST_FLAG, '1');
      return true;
    }
    // Ältere Browser ohne persisted(): das Flag einer früheren Zusage gilt weiter.
    if (typeof st.persisted !== 'function' && lsGet(LS_PERSIST_FLAG)) return true;

    const askedAt = Number(lsGet(LS_PERSIST_ASKED_AT));
    if (Number.isFinite(askedAt) && askedAt > 0 && Date.now() - askedAt < PERSIST_RETRY_AFTER_MS) return false;
    lsSet(LS_PERSIST_ASKED_AT, String(Date.now()));

    const granted = await st.persist();
    if (granted) lsSet(LS_PERSIST_FLAG, '1');
    return Boolean(granted);
  } catch {
    return false;
  }
}

/**
 * Gibt aktuellen Storage-Status zurück:
 * { layer: 'idb'|'localStorage'|'none', persisted: bool, usageBytes, quotaBytes }
 */
export async function getStorageStatus() {
  const status = { layer: 'none', persisted: false, usageBytes: 0, quotaBytes: 0 };
  try {
    if (navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      status.usageBytes = est.usage || 0;
      status.quotaBytes = est.quota || 0;
    }
    if (navigator.storage?.persisted) {
      status.persisted = await navigator.storage.persisted();
    }
  } catch { /* ignore */ }

  // Welcher Layer ist aktiv?
  try {
    const idbData = await inTime(idbGet(IDB_KEY));
    if (idbData && idbData !== LATE) {
      status.layer = 'idb';
      return status;
    }
  } catch { /* ignore */ }
  try {
    if (typeof localStorage !== 'undefined' && localStorage.getItem(LS_KEY)) {
      status.layer = 'localStorage';
      return status;
    }
  } catch { /* ignore */ }
  return status;
}

// ─── Migration: localStorage → IndexedDB ─────────────────────────────────

async function migrateFromLocalStorage() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data) return null;
    // Migration: Daten in IDB schreiben
    await inTime(idbSet(IDB_KEY, { ...data, _migratedAt: new Date().toISOString() }));
    return data;
  } catch {
    return null;
  }
}

// ─── Öffentliche API ───────────────────────────────────────────────────────

/**
 * Hätte localStorage den Stand `text` aufgenommen, zusammen mit allem, was dort sonst noch liegt? Dann ist localStorage nie der ältere
 * von zwei Ständen: Jede App-Version sicherte dort zuerst, nur ein zu großer Stand kam allein in IndexedDB an.
 */
function fitsHere(text) {
  try {
    let size = text.length;
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key !== LS_KEY) size += key.length + (localStorage.getItem(key) ?? '').length;
    }
    return size < LS_FITS_CHARS;
  } catch {
    return false;
  }
}

const see = (...lists) => { for (const keys of lists) if (Array.isArray(keys)) for (const key of keys) doneSeen.add(key); };

/**
 * Welche Blockergebnisse aus localStorage sind sicher jünger als die in IndexedDB (`stored`)? Am Datum ist das nicht zu sehen, wenn die Uhr
 * zurückgestellt wurde. War localStorage voll, steht in `stored` jedes Ergebnis, das es bis dahin gab: Nur was dort fehlt, kam danach.
 * (Nicht bloß, was damals hier lag: Auch der Server kann inzwischen ein älteres gebracht haben.) Sonst ist localStorage nie der ältere
 * Speicher (fitsHere).
 */
function newerHere(stored, text) {
  if (!stored._newerThanLs) { const fits = fitsHere(text); return () => fits; }
  const before = Array.isArray(stored._doneSeen) ? new Set(stored._doneSeen) : null;
  return (b) => Boolean(before) && !before.has(doneKey(b));
}

/**
 * Lädt den gespeicherten Projektstand.
 * Reihenfolge: IDB → localStorage-Migration → null
 */
export function loadProjectAsync() {
  const run = readNewest().finally(() => { if (loading === run) loading = null; });
  loading = run;
  return run;
}

async function readNewest() {
  const start = lsGet(LS_KEY); // damit hat diese Seite angefangen
  // 0. localStorage ist nachweislich neuer. Ein Stand ohne Wert gewinnt nie gegen IndexedDB.
  // Sofort gelesen, vor jedem await: Der erste Speicher-Effekt der App läuft, während wir auf IDB warten.
  if (lsGet(IDB_BEHIND_KEY)) {
    const local = loadProjectSync();
    if (local) { idbKnown = true; return local; }
  }
  const wasUnread = lsGet(IDB_UNREAD_KEY) !== null;

  // 1. IDB lesen, notfalls ein zweites und drittes Mal. Kommt gar keine Antwort, hilft auch das nicht.
  let data = await inTime(idbGet(IDB_KEY));
  for (let n = 1; data === undefined && n < IDB_READ_TRIES; n += 1) {
    await pause(IDB_RETRY_MS);
    data = await inTime(idbGet(IDB_KEY));
  }
  if (data === undefined || data === LATE) {
    idbUnreadable = true;
    noteRatings(ratings);
    return null; // mit localStorage hat die Seite schon angefangen
  }
  idbKnown = true; // nur nach echtem Lesen, sonst gälte ein alter Stand als neuer

  // 2. Wenn IDB leer: aus localStorage migrieren
  if (!data) {
    await migrateFromLocalStorage();
    return null; // auch hier: Der Stand von dort ist längst da, und inzwischen kann ein neues Fach entstehen
  }

  // Der gesunde Fall: Beide Speicher sind gleich, es gibt nichts zu übernehmen. Antwortet IndexedDB erst nach Sekunden, ist die Seite
  // längst weiter. Übernähme sie den alten Stand trotzdem, setzte sich ein gerade entstehendes Fach auf das zuletzt offene.
  const { _newerThanLs, _counted, _doneSeen, _migratedAt, ...plain } = data;
  const text = JSON.stringify(plain);
  const isHereNewer = newerHere(data, text);
  if (!wasUnread && !_newerThanLs && text === start) return null;

  // Verschieden, und nichts sagt, welcher der neuere ist: Eine ältere App-Version hat das nicht vermerkt, oder die letzte Seite ging zu,
  // bevor IndexedDB geantwortet hat. Der Zähler der Sitzungen steigt nur, der weitere Stand gilt dann ganz. Sonst zählen beide. Wurde
  // derselbe Block wiederholt, gilt das Ergebnis aus localStorage, wenn der Stand dort Platz hatte: Das Datum kann von einer falschen Uhr sein.
  const first = parse(start);
  const isOpen = !wasUnread && !_newerThanLs;
  const ahead = isOpen && first ? (first.sessionsTotal || 0) - (data.sessionsTotal || 0) : 0;
  if (ahead > 0) return null;
  if (ahead < 0) data = { ...data, _newerThanLs: true };

  // 3. Beim letzten Mal war IDB nicht lesbar, oder nur dort steht das Neueste, und hier wurde schon bewertet, bevor die Antwort
  // kam (auch auf einer Seite, die davor schon wieder zu war): Beide Stände können etwas haben, das dem anderen fehlt.
  counted = Array.isArray(data._counted) ? data._counted : [];
  see(data._doneSeen);
  const local = hasSavedValue(latest) ? latest : loadProjectSync();
  const isNewer = Boolean(data._newerThanLs) && !wasUnread;
  const added = isNewer && local && first ? addedSince(first, local) : null; // Fächer, die erst auf dieser Seite entstanden sind
  if (local && (!isNewer || added || ratings.length > 0 || local.pendingRounds?.length > 0)) {
    const book = [...readBook(), ...ratings.filter((r) => !noted.has(r))];
    const joined = joinStores(local, data, { book, counted, isNewer, added, isHereNewer });
    counted = joined.counted;
    justJoined = true;
    data = { ...joined.data, _newerThanLs: true };
  }
  return hasSavedValue(data) ? data : null;
}

function readBook() {
  try {
    const book = JSON.parse(lsGet(IDB_UNREAD_KEY));
    return Array.isArray(book) ? book.filter((r) => r?.card && Number.isFinite(r.q) && Number.isFinite(r.at)) : [];
  } catch {
    return [];
  }
}

/**
 * Die Bewertungen dieser Seite, vor jedem Speichern. Solange sie nicht weiß, was in IndexedDB steht, kommen neue ins Buch.
 * Jede genau einmal: Hat ein anderer Tab das Buch inzwischen eingetragen und entfernt, fängt hier ein neues an.
 */
export function noteRatings(log) {
  if (!mayWrite()) return;
  ratings = log;
  if (!idbKnown && !other) writeBook();
}

function writeBook() {
  const fresh = ratings.filter((r) => !noted.has(r));
  if (fresh.length === 0 && !((idbUnreadable || other) && lsGet(IDB_UNREAD_KEY) === null)) return;
  try {
    localStorage.setItem(IDB_UNREAD_KEY, JSON.stringify([...readBook(), ...fresh].slice(-MAX_BOOK)));
    for (const r of fresh) noted.add(r);
  } catch { /* Speicher voll: beim nächsten Speichern noch einmal */ }
}

/** Fehlt in localStorage etwas, das der nächste Start braucht: der Stand, der Merker oder eine Bewertung im Buch? */
const missesHere = () => lsFailed || lsGet(IDB_UNREAD_KEY) === null || ratings.some((r) => !noted.has(r));

/** IndexedDB war beim Start nicht lesbar: noch einmal fragen. Geht es wieder nicht, versucht es das nächste Speichern. */
async function askAgain() {
  const data = await inTime(idbGet(IDB_KEY));
  if (data === undefined || data === LATE || !idbUnreadable) return; // … oder ein anderes Speichern war schneller
  idbUnreadable = false;
  if (!data) return; // dort steht nichts: Dieser Stand ist der einzige
  const book = [...readBook(), ...ratings.filter((r) => !noted.has(r))];
  const { _newerThanLs, _counted, _doneSeen, _migratedAt, ...plain } = data;
  other = { data, counted: Array.isArray(_counted) ? _counted : [], book, from: ratings.length, isHereNewer: newerHere(data, JSON.stringify(plain)) };
}

/**
 * Was diese Seite und IndexedDB zusammen wissen, wie es sonst der nächste Start ausrechnet. Immer aus dem Stand, der dort zuerst
 * stand: So zählt nichts doppelt, egal wie oft gesichert wird. Eine Kartenrunde, die hier gerade läuft, bleibt offen.
 */
function joinOther(data) {
  const { data: joined, counted: inside } = joinStores(data, other.data, { book: [...other.book, ...ratings.slice(other.from)], counted: other.counted, isHereNewer: other.isHereNewer });
  const { _newerThanLs, _counted, _doneSeen, ...both } = joined;
  const running = keepOpen(cleanRounds(data.pendingRounds).filter(isOwnRound), data.flashcards, both.flashcards);
  return { data: running.length > 0 ? { ...both, pendingRounds: running } : both, counted: inside };
}

const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/**
 * Synchroner Load für useReducer-Init (nur localStorage, IDB ist async).
 * Nach dem ersten Render wird loadProjectAsync() aufgerufen und state ggf. aktualisiert.
 */
export function loadProjectSync() {
  return withBook(parse(lsGet(LS_KEY)), readBook());
}

function parse(raw) {
  try {
    const data = raw ? JSON.parse(raw) : null;
    return hasSavedValue(data) ? data : null;
  } catch {
    return null;
  }
}

/**
 * Speichert den aktuellen Projektstand in IDB + localStorage.
 * Beide Layer werden beschrieben (defense in depth).
 */
export async function saveProjectAsync(data) {
  if (!mayWrite()) return true;
  if (loading) {
    // Dieser Stand entstand, bevor IndexedDB gelesen war, und darf dort nichts Neueres ersetzen.
    await loading;
    if (!idbUnreadable) await pause(LOAD_SETTLE_MS); // sonst gibt es nichts zu übernehmen, und das Neueste steht vielleicht noch nirgends
    if (!mayWrite() || (latest && latest !== data)) return true; // der neuere sichert sich selbst
  }
  if (idbUnreadable && missesHere()) {
    await askAgain();
    if (!mayWrite()) return true;
    if (latest && latest !== data) return !idbUnreadable; // der neuere sichert sich selbst. Geht es weiter nicht, erfährt es die App schon jetzt
  }
  // IDB (primär)
  const seen = behind;
  const log = ratings;
  const joined = other && joinOther(data);
  // Passt der Stand nicht mehr in localStorage, ist IndexedDB der einzige aktuelle Speicher. Der Vermerk steht im Stand
  // selbst (localStorage ist ja voll) und lässt ihn beim nächsten Start gewinnen.
  const onlyHere = lsFailed && latest === data;
  if (joined) see(other.data._doneSeen, doneIn(other.data), doneIn(data), doneIn(joined.data));
  const only = { _newerThanLs: true, _doneSeen: [...doneSeen] };
  const value = joined ? { ...joined.data, ...only, _counted: joined.counted } : {
    ...data,
    ...(onlyHere ? only : {}),
    ...(onlyHere || counted.length > 0 ? { _counted: [...new Set([...counted, ...tapsOf(ratings)])] } : {}),
  };
  const idbOk = !idbUnreadable && await inTime(idbSet(IDB_KEY, value)) === true;
  if (!isActiveTab()) return true; // inzwischen abgelöst: Auch die Merker gehören jetzt dem anderen Tab
  if (idbOk) {
    idbKnown = !other; // sonst hat localStorage nur eine Hälfte und darf beim Start nie allein gelten
    for (const r of log) noted.add(r);
    // Nur wenn genau dieser Stand der letzte war (nicht, wenn inzwischen neu gespeichert wurde, auch in einem anderen Tab)
    if (behind?.data === data && lsGet(IDB_BEHIND_KEY) === behind.token) lsRemove(IDB_BEHIND_KEY);
    if (latest === data && lsGet(IDB_UNREAD_KEY) !== null) {
      lsRemove(IDB_UNREAD_KEY);
      markChanged(); // Ein abgelöster Tab, der IndexedDB nicht lesen konnte, baut auf einem überholten Stand auf: Er lädt neu
    }
  }

  // localStorage (Fallback/Sicherheitskopie), außer es kam während des Wartens ein neuerer Stand dazu:
  // Der steht dort schon, und dieser hier brächte z. B. eine eben gelöschte Karte zurück. War localStorage für den neueren noch voll,
  // versucht der es gleich selbst noch einmal.
  if (writesBlocked || behind !== seen || (lsFailed && latest !== data)) return idbOk;
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(data));
  } catch {
    // QuotaExceededError oder privater Modus — ignorieren
  }

  return idbOk;
}

/**
 * Synchroner Save für sofortige localStorage-Konsistenz
 * (wird von App.jsx in useEffect aufgerufen, async Save läuft parallel).
 */
export function saveProjectSync(data) {
  // Rückgabe: ob der Schreibvorgang geklappt hat (für den Hinweis „kann nichts speichern“).
  if (!mayWrite()) return true; // absichtlich nichts geschrieben, kein Fehler
  latest = data;
  // Ein abgelöster Tab, der IndexedDB nicht lesen konnte, kennt nur eine der beiden Hälften. Er muss neu laden, auch wenn man
  // zu ihm zurückkehrt, bevor IndexedDB das Zusammengelegte bestätigt hat. Sonst überschriebe er die andere Hälfte.
  if (justJoined) { justJoined = false; markChanged(); }
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(data));
    lsFailed = false;
    if (other) writeBook(); // bis IndexedDB diesen Stand auch hat, führt der nächste Start beide zusammen
    // Vor dem ersten Lesen von IndexedDB keinen neuen Merker setzen, einen vorhandenen aber mitführen.
    behind = { data, token: idbKnown ? `${Date.now()}-${Math.random()}` : lsGet(IDB_BEHIND_KEY) };
    if (idbKnown) lsSet(IDB_BEHIND_KEY, behind.token);
    return true;
  } catch {
    // localStorage voll: Dort steht noch der ältere Stand, er darf nicht als neuer gelten.
    if (!lsFailed) see(doneIn(parse(lsGet(LS_KEY))));
    see(doneIn(data));
    lsFailed = true;
    lsRemove(IDB_BEHIND_KEY);
    return false;
  }
}

/** Der neueste Stand, falls er nicht (oder nur zur Hälfte) in localStorage steht, sonst null (für den Backup-Export). */
export const unsavedProject = () => (other ? joinOther(latest).data : lsFailed ? latest : null);

/**
 * Vor jedem Backup. War IndexedDB beim Start nicht lesbar, kann dort eine Hälfte liegen, die hier niemand sieht: Meist geht sie längst
 * wieder, dann gehört sie mit in die Datei.
 * @returns {Promise<boolean>} false: Sie ist weiter nicht lesbar, im Backup fehlt vielleicht etwas. Das muss die App sagen (backupText).
 */
export async function readOtherHalf() {
  if (loading) { await loading; await pause(LOAD_SETTLE_MS); }
  if (idbUnreadable && latest) await askAgain();
  return !idbUnreadable;
}

/**
 * Eingespieltes Backup: ersetzt den Stand in beiden Speichern, auch während die App selbst nicht schreiben darf.
 * Wirft, wenn localStorage voll ist. Klappt IndexedDB nicht, gilt beim nächsten Start localStorage (Merker).
 */
export async function replaceProject(data) {
  localStorage.setItem(LS_KEY, JSON.stringify(data));
  lsSet(IDB_BEHIND_KEY, `${Date.now()}-backup`);
  if (lsGet(IDB_UNREAD_KEY) !== null) lsSet(IDB_UNREAD_KEY, '[]'); // die Bewertungen im Buch gehören zum ersetzten Stand
  if (await inTime(idbSet(IDB_KEY, data)) === true) { lsRemove(IDB_BEHIND_KEY); lsRemove(IDB_UNREAD_KEY); }
}

// Während „Daten auf diesem Gerät löschen“ läuft (in diesem und in anderen Tabs), schreibt die App nichts,
// sonst schriebe der Speicher-Effekt den Stand sofort zurück (utils/localDataDelete.js).
let writesBlocked = false;
export const blockStorageWrites = () => { writesBlocked = true; };
export const unblockStorageWrites = () => { writesBlocked = false; };
export const areStorageWritesBlocked = () => writesBlocked;

/** Darf diese Seite den Stand sichern? Nicht, wenn ein anderer Tab übernommen hat (activeTab.js). Vor jedem Schreiben fragen. */
const mayWrite = () => !writesBlocked && isActiveTab();

// Ein importiertes Backup ist beim nächsten Start der neueste Stand: Weder der IndexedDB-Stand
// noch der Server-Stand dürfen es überschreiben (Prüfbericht 2026-12-03, Nr. 10). Der Schlüssel wird
// beim Import gesetzt und beim nächsten Start gelesen und sofort entfernt.
export const IMPORT_PENDING_KEY = 'lumo_import_pending';


/**
 * Löscht alle Projektdaten aus beiden Layern.
 */
export async function clearProjectAsync() {
  if (!isActiveTab()) return;
  await idbDelete(IDB_KEY);
  try { localStorage.removeItem(LS_KEY); } catch { /* ignore */ }
  try { localStorage.removeItem(LS_PERSIST_FLAG); } catch { /* ignore */ }
}

// ─── Export / Import ──────────────────────────────────────────────────────

/** Der neueste Stand auf diesem Gerät: der dieser Seite, sonst IndexedDB, außer sie hinkt hinterher oder war nicht lesbar. */
async function newestProject() {
  const unsaved = unsavedProject();
  if (unsaved) return unsaved;
  const stored = idbUnreadable || lsGet(IDB_BEHIND_KEY) ? null : await inTime(idbGet(IDB_KEY));
  if (stored && stored !== LATE) {
    const { _newerThanLs, _counted, _doneSeen, ...data } = stored;
    return data;
  }
  try { return JSON.parse(localStorage.getItem(LS_KEY)); } catch { return null; }
}

/**
 * Exportiert alle Lumo-Daten als JSON-Datei (Download im Browser).
 * Vollständiges Backup: Projekte, Blöcke, Karteikarten, Streaks, Notizen, alles.
 * @returns {Promise<boolean>} ob wirklich alles lesbar war (readOtherHalf)
 */
export async function exportAllData() {
  const complete = await readOtherHalf();
  const data = await newestProject();

  if (!data) throw new Error('Keine Daten zum Exportieren gefunden.');

  // Streak separat hinzufügen
  let streak = null;
  try {
    const raw = localStorage.getItem('lumo_streak');
    if (raw) streak = JSON.parse(raw);
  } catch { /* ignore */ }
  let notes = {};
  try { notes = allNotes(); } catch { /* gesperrt */ }

  const exportData = {
    _lumoExport: true,
    _version: 2,
    _exportedAt: new Date().toISOString(),
    _appVersion: '1.0',
    projectData: data,
    streak,
    ...(Object.keys(notes).length ? { notes } : {}),
  };

  const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const date = new Date().toISOString().split('T')[0];
  a.download = `lumo-backup-${date}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return complete;
}

/**
 * Importiert eine zuvor exportierte Lumo-Backup-Datei.
 * Gibt den importierten Projekt-Stand zurück (muss in App-State übernommen werden).
 */
export async function importFromFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const raw = JSON.parse(e.target.result);
        if (!raw._lumoExport) {
          reject(new Error('Keine gültige Lumo-Backup-Datei.'));
          return;
        }
        const data = raw.projectData;
        if (!data) {
          reject(new Error('Backup enthält keine Projektdaten.'));
          return;
        }
        await saveProjectAsync(data);
        if (raw.streak) {
          try { localStorage.setItem('lumo_streak', JSON.stringify(raw.streak)); } catch { /* ignore */ }
        }
        resolve(data);
      } catch (err) {
        reject(new Error('Backup-Datei konnte nicht gelesen werden: ' + err.message));
      }
    };
    reader.onerror = () => reject(new Error('Datei konnte nicht geöffnet werden.'));
    reader.readAsText(file);
  });
}

// ─── Legacy-Kompatibilität ────────────────────────────────────────────────
// Alte sync-Aufrufe in App.jsx und anderswo bleiben funktionsfähig.
// Neue async-Aufrufe kommen schrittweise hinzu.

export const loadProject = loadProjectSync;
export const saveProject = saveProjectSync;
