/**
 * Charakterisierungstests: Server-Speicher (server/db.js) für den Nutzer-Stand
 * (Testlücken-Lauf, 2026-12)
 *
 * ZWECK: Heutiges Verhalten festhalten. „BEFUND" = sieht aus wie ein Fehler, wird hier NICHT behoben.
 * Läuft in einem Kindprozess mit eigener Temp-Datenbank (db.js liest Umgebungsvariablen beim Laden),
 * rührt keine echte Datenbank und keine Nutzerdaten an.
 *
 *   CD-01  Speichern/Laden: Rundlauf inkl. alter Karten (numerisches difficulty), Material wird entfernt
 *   CD-02  Überschreiben: letzter Schreiber gewinnt, keine Prüfung auf „weniger Fortschritt" (F009 Stufe 2)
 *   CD-03  Randfälle: unbekannter Nutzer, keine Nutzer-ID, kaputtes JSON in der Datenbank, Löschen
 *   CD-04  Streak: Tageslogik (heute/gestern/älter) und BEFUND: das nächste Speichern löscht den Server-Streak
 *   CD-05  Blöcke-Zähler gehört dem Server: Speichern ändert ihn nicht, Grenzen von incrementBlocksAnalyzed
 *   CD-06  Ältere Schema-Versionen (1, 2, 3) werden hochgezogen, Stand und aktive Sitzung bleiben erhalten
 *   CD-07  freeBlockLimitFromEnv: Eingaben
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { freeBlockLimitFromEnv } from '../server/db.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const DB_JS = pathToFileURL(join(ROOT, 'server', 'db.js')).href;

let work;
before(() => { work = mkdtempSync(join(tmpdir(), 'lumo-chardb-')); });
after(() => { try { rmSync(work, { recursive: true, force: true }); } catch { /* Temp räumt das System */ } });

/** Führt `body` in einem Kindprozess aus (eigene DB), erwartet am Ende ein JSON auf der letzten Zeile "OUT:". */
function runChild(name, body, { prepare = '' } = {}) {
  const dbDir = mkdtempSync(join(work, name + '-'));
  const script = `
    import { createRequire } from 'node:module';
    const require = createRequire(${JSON.stringify(pathToFileURL(join(ROOT, 'package.json')).href)});
    const Database = require('better-sqlite3');
    const DB_DIR = ${JSON.stringify(dbDir)};
    ${prepare}
    const dbm = await import(${JSON.stringify(DB_JS)});
    if (dbm.initDB() !== true) { console.log('OUT:' + JSON.stringify({ initFailed: true })); process.exit(0); }
    const out = {};
    ${body}
    console.log('OUT:' + JSON.stringify(out));
    process.exit(0);
  `;
  const file = join(work, name + '.mjs');
  writeFileSync(file, script, 'utf8');
  const r = spawnSync(process.execPath, [file], {
    cwd: ROOT, encoding: 'utf8', timeout: 30000,
    env: { PATH: process.env.PATH, DB_PATH: dbDir, SYSTEMROOT: process.env.SYSTEMROOT },
  });
  const line = (r.stdout || '').split('\n').find((l) => l.startsWith('OUT:'));
  assert.ok(line, `Kindprozess ohne Ergebnis (exit ${r.status}).\nstdout: ${r.stdout}\nstderr: ${r.stderr}`);
  return { out: JSON.parse(line.slice(4)), stderr: r.stderr || '', stdout: r.stdout || '' };
}

// Ein Stand wie ihn ein Nutzer mit Altdaten hätte
const ALT_STAND = {
  projectName: 'Biologie', goalType: 'exam', goalDate: '2027-01-15',
  blocks: [{ id: 1, status: 'completed', confidence: 'sicher' }, { id: 2, status: 'not-started', confidence: null }],
  sessionsTotal: 1,
  flashcards: [
    { id: 'alt', concept: 'Membran', difficulty: 4.93, easeFactor: 2.1, interval: 6, repetitions: 3, nextReview: '2026-12-02T10:00:00.000Z' },
    { id: 'neu', concept: 'ATP', difficulty: 'leicht', fsrs: { state: 2, reps: 2, due: '2026-12-02T10:00:00.000Z' } },
  ],
};

describe('CD-01 Speichern und Laden', () => {
  it('Rundlauf: alter Stand kommt Feld für Feld zurück; materialText/fileBase64 werden entfernt; Umlaute/Emoji bleiben', () => {
    const stand = { ...ALT_STAND, projectName: 'Übung „Zellen" 🎉', materialText: 'GEHEIMES SKRIPT', fileBase64: 'AAAA' };
    const { out } = runChild('rundlauf', `
      const u = dbm.createNewUser();
      out.saved = dbm.saveUserState(u, ${JSON.stringify(stand)});
      out.loaded = dbm.loadUserState(u);
    `);
    assert.equal(out.saved, true);
    const { materialText, fileBase64, ...erwartet } = stand;
    assert.deepEqual(out.loaded, erwartet);
    assert.equal('materialText' in out.loaded, false);
  });

  it('files (mit base64) auf oberster Ebene bleiben erhalten – nur materialText und fileBase64 werden entfernt', () => {
    const { out } = runChild('files', `
      const u = dbm.createNewUser();
      dbm.saveUserState(u, { files: [{ name: 'a.pdf', base64: 'AAAA', text: 'abc' }], projects: [{ materialText: 'verschachtelt' }] });
      out.loaded = dbm.loadUserState(u);
    `);
    assert.equal(out.loaded.files[0].base64, 'AAAA');
    assert.equal(out.loaded.projects[0].materialText, 'verschachtelt', 'nur die oberste Ebene wird bereinigt');
  });

  it('kein Stand gespeichert → null', () => {
    const { out } = runChild('leer', `const u = dbm.createNewUser(); out.loaded = dbm.loadUserState(u);`);
    assert.equal(out.loaded, null);
  });
});

describe('CD-02 Überschreiben (letzter Schreiber gewinnt)', () => {
  it('der zweite Stand ersetzt den ersten vollständig – Felder, die er nicht hat, sind weg', () => {
    const { out } = runChild('upsert', `
      const u = dbm.createNewUser();
      dbm.saveUserState(u, { a: 1, b: 2, flashcards: [{ id: 'x' }] });
      dbm.saveUserState(u, { a: 3 });
      out.loaded = dbm.loadUserState(u);
    `);
    assert.deepEqual(out.loaded, { a: 3 });
  });

  it('BEFUND (F009 Stufe 2): ein Stand mit weniger Fortschritt überschreibt einen mit mehr, ohne Prüfung', () => {
    const weit = { ...ALT_STAND, blocks: ALT_STAND.blocks.map((b) => ({ ...b, status: 'completed' })), sessionsTotal: 5 };
    const wenig = { ...ALT_STAND, blocks: ALT_STAND.blocks.map((b) => ({ ...b, status: 'not-started' })), sessionsTotal: 0, flashcards: [] };
    const { out } = runChild('weniger', `
      const u = dbm.createNewUser();
      dbm.saveUserState(u, ${JSON.stringify(weit)});
      dbm.saveUserState(u, ${JSON.stringify(wenig)});
      out.loaded = dbm.loadUserState(u);
    `);
    assert.equal(out.loaded.sessionsTotal, 0);
    assert.equal(out.loaded.blocks.every((b) => b.status === 'not-started'), true);
    assert.deepEqual(out.loaded.flashcards, []);
  });

  it('zwei Nutzer sehen nie den Stand des anderen', () => {
    const { out } = runChild('zwei', `
      const a = dbm.createNewUser(); const b = dbm.createNewUser();
      dbm.saveUserState(a, { wer: 'a' }); dbm.saveUserState(b, { wer: 'b' });
      out.a = dbm.loadUserState(a); out.b = dbm.loadUserState(b);
    `);
    assert.deepEqual([out.a.wer, out.b.wer], ['a', 'b']);
  });
});

describe('CD-03 Randfälle', () => {
  it('unbekannte Nutzer-ID: Speichern scheitert (Fremdschlüssel) → false, nichts wird angelegt', () => {
    const { out, stderr } = runChild('unbekannt', `
      out.saved = dbm.saveUserState('gibt-es-nicht', { a: 1 });
      out.loaded = dbm.loadUserState('gibt-es-nicht');
    `);
    assert.equal(out.saved, false);
    assert.equal(out.loaded, null);
    assert.match(stderr, /saveUserState Fehler/);
  });

  it('ohne Nutzer-ID (null/undefined/leer): speichern false, laden null, löschen false, Streak null', () => {
    const { out } = runChild('ohneid', `
      for (const id of [null, undefined, '']) {
        out['s' + String(id)] = dbm.saveUserState(id, { a: 1 });
        out['l' + String(id)] = dbm.loadUserState(id);
        out['d' + String(id)] = dbm.deleteUserState(id);
        out['k' + String(id)] = dbm.updateStreak(id);
      }
    `);
    for (const id of ['null', 'undefined', '']) {
      assert.equal(out['s' + id], false);
      assert.equal(out['l' + id], null);
      assert.equal(out['d' + id], false);
      assert.equal(out['k' + id], null);
    }
  });

  it('kaputtes JSON in der Datenbank → loadUserState gibt null zurück (kein Absturz); die Zeile bleibt liegen', () => {
    const { out, stderr } = runChild('kaputt', `
      const u = dbm.createNewUser();
      dbm.db.prepare("INSERT INTO user_state (user_id, state_json) VALUES (?, '{kaputt')").run(u);
      out.loaded = dbm.loadUserState(u);
      out.rows = dbm.db.prepare('SELECT COUNT(*) AS n FROM user_state').get().n;
      out.streak = dbm.updateStreak(u);
    `);
    assert.equal(out.loaded, null);
    assert.equal(out.rows, 1);
    assert.match(stderr, /loadUserState Fehler/);
    assert.equal(out.streak, null, 'Streak-Update scheitert am kaputten JSON ebenfalls still');
  });

  it('Speichern repariert eine kaputte Zeile (Upsert ersetzt sie)', () => {
    const { out } = runChild('reparatur', `
      const u = dbm.createNewUser();
      dbm.db.prepare("INSERT INTO user_state (user_id, state_json) VALUES (?, '{kaputt')").run(u);
      dbm.saveUserState(u, { ok: true });
      out.loaded = dbm.loadUserState(u);
    `);
    assert.deepEqual(out.loaded, { ok: true });
  });

  it('Löschen: Stand weg, Nutzer bleibt; Löschen ohne Stand ist kein Fehler', () => {
    const { out } = runChild('loeschen', `
      const u = dbm.createNewUser();
      dbm.saveUserState(u, { a: 1 });
      out.d1 = dbm.deleteUserState(u);
      out.loaded = dbm.loadUserState(u);
      out.d2 = dbm.deleteUserState(u);
      out.user = dbm.db.prepare('SELECT COUNT(*) AS n FROM users WHERE id = ?').get(u).n;
    `);
    assert.deepEqual([out.d1, out.loaded, out.d2, out.user], [true, null, true, 1]);
  });

  it('sehr großer Stand (900 KB) wird gespeichert und unverändert gelesen (die 1-MB-Grenze setzt erst die Route)', () => {
    const { out } = runChild('gross', `
      const u = dbm.createNewUser();
      const big = { blob: 'x'.repeat(900 * 1024) };
      out.saved = dbm.saveUserState(u, big);
      out.len = dbm.loadUserState(u).blob.length;
    `);
    assert.equal(out.saved, true);
    assert.equal(out.len, 900 * 1024);
  });
});

describe('CD-04 Streak auf dem Server', () => {
  it('Tageslogik: kein Streak → 1; heute → unverändert; gestern → +1; älter → 1', () => {
    const { out } = runChild('streak', `
      const d = (offsetDays) => new Date(Date.now() - offsetDays * 86400000).toDateString();
      const u = dbm.createNewUser();
      out.ohneStand = dbm.updateStreak(u);
      dbm.saveUserState(u, { a: 1 });
      out.erster = dbm.updateStreak(u);
      out.zweiterHeute = dbm.updateStreak(u);
      dbm.saveUserState(u, { streak: { days: 3, lastDate: d(1) } });
      out.gestern = dbm.updateStreak(u);
      dbm.saveUserState(u, { streak: { days: 9, lastDate: d(2) } });
      out.vorgestern = dbm.updateStreak(u);
      dbm.saveUserState(u, { streak: { lastDate: d(1) } });
      out.ohneDays = dbm.updateStreak(u);
      out.today = d(0);
    `);
    assert.equal(out.ohneStand, null, 'ohne gespeicherten Stand gibt es keinen Streak');
    assert.deepEqual(out.erster, { days: 1, lastDate: out.today });
    assert.deepEqual(out.zweiterHeute, { days: 1, lastDate: out.today });
    assert.equal(out.gestern.days, 4);
    assert.equal(out.vorgestern.days, 1);
    assert.equal(out.ohneDays.days, 1, 'gestern, aber ohne days → 0 + 1');
  });

  it('Streak-Update schreibt nur das Feld streak, der übrige Stand bleibt unverändert', () => {
    const { out } = runChild('streakfeld', `
      const u = dbm.createNewUser();
      dbm.saveUserState(u, ${JSON.stringify(ALT_STAND)});
      dbm.updateStreak(u);
      out.loaded = dbm.loadUserState(u);
    `);
    const { streak, ...rest } = out.loaded;
    assert.deepEqual(rest, ALT_STAND);
    assert.equal(streak.days, 1);
  });

  it('BEFUND: Der Client sendet nie ein Feld "streak" (App.jsx buildSnapshot) – jedes Speichern löscht deshalb den Server-Streak', () => {
    const { out } = runChild('streakweg', `
      const u = dbm.createNewUser();
      dbm.saveUserState(u, ${JSON.stringify(ALT_STAND)});
      out.nachUpdate = dbm.updateStreak(u);
      dbm.saveUserState(u, ${JSON.stringify(ALT_STAND)}); // wie das nächste Auto-Speichern des Clients
      out.geladen = dbm.loadUserState(u);
    `);
    assert.equal(out.nachUpdate.days, 1);
    assert.equal('streak' in out.geladen, false);
  });

  it('Streak-Tage am Server richten sich nach der Serverzeit (toDateString), nicht nach der Zeitzone des Nutzers', () => {
    // Nur die Form festhalten: lastDate ist ein toDateString-Text („Tue Dec 01 2026"), kein ISO-Datum.
    const { out } = runChild('streakform', `
      const u = dbm.createNewUser();
      dbm.saveUserState(u, { a: 1 });
      out.s = dbm.updateStreak(u);
    `);
    assert.match(out.s.lastDate, /^[A-Z][a-z]{2} [A-Z][a-z]{2} \d{2} \d{4}$/);
  });
});

describe('CD-05 Blöcke-Zähler gehört dem Server', () => {
  it('Speichern eines Stands ändert den Zähler nicht, auch wenn der Stand blocksAnalyzedTotal enthält', () => {
    const { out } = runChild('zaehler', `
      const u = dbm.createNewUser();
      out.start = dbm.getBlocksAnalyzedTotal(u);
      out.inc = dbm.incrementBlocksAnalyzed(u, 4);
      dbm.saveUserState(u, { blocksAnalyzedTotal: 0 });
      out.nachSpeichern = dbm.getBlocksAnalyzedTotal(u);
      out.gespeichert = dbm.loadUserState(u).blocksAnalyzedTotal;
    `);
    assert.deepEqual([out.start, out.inc, out.nachSpeichern], [0, 4, 4]);
    assert.equal(out.gespeichert, 0, 'In der DB-Funktion wird das Feld NICHT entfernt – das macht nur die Route (index.js)');
  });

  it('incrementBlocksAnalyzed: 0, negativ, unbekannter Nutzer, keine ID → -1; kumuliert', () => {
    const { out } = runChild('inc', `
      const u = dbm.createNewUser();
      out.nul = dbm.incrementBlocksAnalyzed(u, 0);
      out.neg = dbm.incrementBlocksAnalyzed(u, -3);
      out.fremd = dbm.incrementBlocksAnalyzed('nope', 2);
      out.keine = dbm.incrementBlocksAnalyzed(null, 2);
      out.a = dbm.incrementBlocksAnalyzed(u, 2);
      out.b = dbm.incrementBlocksAnalyzed(u, 3);
      out.gesamt = dbm.getBlocksAnalyzedTotal(u);
      out.unbekannt = dbm.getBlocksAnalyzedTotal('nope');
    `);
    assert.deepEqual([out.nul, out.neg, out.fremd, out.keine], [-1, -1, -1, -1]);
    assert.deepEqual([out.a, out.b, out.gesamt, out.unbekannt], [2, 5, 5, 0]);
  });

  it('BEFUND (klein): Nachkommazahl und Text als count werden von SQLite angenommen (keine Typprüfung in der Funktion)', () => {
    const { out } = runChild('incfloat', `
      const u = dbm.createNewUser();
      out.f = dbm.incrementBlocksAnalyzed(u, 1.5);
    `);
    assert.equal(out.f, 1.5);
  });
});

describe('CD-06 Ältere Schema-Versionen', () => {
  const ABLAUF = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

  it('Version 1 (nur users + user_state): Stand bleibt, Spalten kommen dazu, Zähler startet bei 0', () => {
    const { out } = runChild('v1', `
      const u = dbm.db.prepare('SELECT id FROM users').get().id;
      out.version = dbm.db.pragma('user_version', { simple: true });
      out.loaded = dbm.loadUserState(u);
      out.cols = dbm.db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
      out.zaehler = dbm.getBlocksAnalyzedTotal(u);
    `, { prepare: `
      const old = new Database(DB_DIR + '/lumo.db');
      old.exec(\`
        CREATE TABLE users (id TEXT PRIMARY KEY, created_at TEXT NOT NULL DEFAULT (datetime('now')), last_seen TEXT NOT NULL DEFAULT (datetime('now')));
        CREATE TABLE user_state (user_id TEXT PRIMARY KEY, state_json TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT (datetime('now')), FOREIGN KEY (user_id) REFERENCES users(id));
      \`);
      old.prepare("INSERT INTO users (id) VALUES ('alter-nutzer')").run();
      old.prepare("INSERT INTO user_state (user_id, state_json) VALUES ('alter-nutzer', ?)").run(${JSON.stringify(JSON.stringify(ALT_STAND))});
      old.pragma('user_version = 1');
      old.close();
    ` });
    assert.equal(out.version, 4);
    assert.deepEqual(out.loaded, ALT_STAND, 'alter Stand samt Karten mit numerischem difficulty unverändert');
    assert.ok(['session_hash', 'expires_at', 'blocks_analyzed_total'].every((c) => out.cols.includes(c)));
    assert.equal(out.zaehler, 0, 'Bestandsnutzer starten beim Zähler mit 0 (bewusste Entscheidung in Migration 3→4)');
  });

  it('Version 2 mit aktiver Sitzung: Sitzung bleibt gültig, bekommt ein Ablaufdatum (+1 Jahr)', () => {
    const { out } = runChild('v2', `
      out.version = dbm.db.pragma('user_version', { simple: true });
      out.gueltig = dbm.validateSession(${JSON.stringify('a'.repeat(64))});
      out.expires = dbm.db.prepare("SELECT expires_at FROM users WHERE id = 'alter-nutzer'").get().expires_at;
      out.erwartetMin = dbm.db.prepare("SELECT datetime('now', '+364 days') AS d").get().d;
      out.loaded = dbm.loadUserState('alter-nutzer');
    `, { prepare: `
      const { createHash } = await import('node:crypto');
      const hash = createHash('sha256').update(${JSON.stringify('a'.repeat(64))}).digest('hex');
      const old = new Database(DB_DIR + '/lumo.db');
      old.exec(\`
        CREATE TABLE users (id TEXT PRIMARY KEY, created_at TEXT NOT NULL DEFAULT (datetime('now')), last_seen TEXT NOT NULL DEFAULT (datetime('now')), session_hash TEXT DEFAULT NULL);
        CREATE UNIQUE INDEX idx_users_session_hash ON users(session_hash) WHERE session_hash IS NOT NULL;
        CREATE TABLE user_state (user_id TEXT PRIMARY KEY, state_json TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT (datetime('now')), FOREIGN KEY (user_id) REFERENCES users(id));
      \`);
      old.prepare("INSERT INTO users (id, session_hash) VALUES ('alter-nutzer', ?)").run(hash);
      old.prepare("INSERT INTO user_state (user_id, state_json) VALUES ('alter-nutzer', ?)").run(${JSON.stringify(JSON.stringify(ALT_STAND))});
      old.pragma('user_version = 2');
      old.close();
    ` });
    assert.equal(out.version, 4);
    assert.ok(out.gueltig, 'die Sitzung aus Version 2 wird nach der Migration noch erkannt');
    assert.match(out.expires, ABLAUF);
    assert.ok(out.expires >= out.erwartetMin, 'Ablauf liegt rund ein Jahr in der Zukunft');
    assert.deepEqual(out.loaded, ALT_STAND);
  });

  it('Version 3: Spalte für den Zähler kommt dazu, Ablaufdatum der Sitzung bleibt unverändert', () => {
    const { out } = runChild('v3', `
      out.version = dbm.db.pragma('user_version', { simple: true });
      out.expires = dbm.db.prepare("SELECT expires_at FROM users WHERE id = 'alter-nutzer'").get().expires_at;
      out.zaehler = dbm.getBlocksAnalyzedTotal('alter-nutzer');
      out.inc = dbm.incrementBlocksAnalyzed('alter-nutzer', 2);
    `, { prepare: `
      const old = new Database(DB_DIR + '/lumo.db');
      old.exec(\`
        CREATE TABLE users (id TEXT PRIMARY KEY, created_at TEXT NOT NULL DEFAULT (datetime('now')), last_seen TEXT NOT NULL DEFAULT (datetime('now')), session_hash TEXT DEFAULT NULL, expires_at TEXT DEFAULT NULL);
        CREATE TABLE user_state (user_id TEXT PRIMARY KEY, state_json TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT (datetime('now')), FOREIGN KEY (user_id) REFERENCES users(id));
      \`);
      old.prepare("INSERT INTO users (id, session_hash, expires_at) VALUES ('alter-nutzer', 'h', '2027-05-05 05:05:05')").run();
      old.pragma('user_version = 3');
      old.close();
    ` });
    assert.equal(out.version, 4);
    assert.equal(out.expires, '2027-05-05 05:05:05');
    assert.equal(out.zaehler, 0);
    assert.equal(out.inc, 2);
  });
});

describe('CD-07 freeBlockLimitFromEnv', () => {
  it('Zahl als Text → Zahl; alles andere → 60', () => {
    assert.equal(freeBlockLimitFromEnv('25'), 25);
    assert.equal(freeBlockLimitFromEnv(' 25 '), 25);
    for (const bad of [undefined, null, '', 'abc', '0', '-5', '2.5', '1e3', 25]) assert.equal(freeBlockLimitFromEnv(bad), 60, String(bad));
  });
});
