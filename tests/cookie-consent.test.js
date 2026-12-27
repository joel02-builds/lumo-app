/**
 * Cookie-Einwilligung — lumo_uid nur auf Sync-Routen
 * ─────────────────────────────────────────────────────────────────────────────
 * lumo_uid ist kein technisch notwendiges Cookie (ePrivacy). Der Server darf es
 * deshalb nur auf den Sync-Routen /api/state* setzen – die ruft der Client
 * ausschließlich nach "Ja, gerne" im Cookie-Banner auf. Wer "Nur lokal" wählt,
 * bekommt nie ein Cookie, auch nicht über /api/health oder die KI-Routen.
 *
 *   CC-01  GET /api/health setzt kein Cookie
 *   CC-02  KI-Route ohne Cookie funktioniert und setzt kein Cookie
 *   CC-03  GET /api/state setzt das Cookie (httpOnly)
 *   CC-04  POST /api/state/streak setzt das Cookie
 *   CC-05  Vorhandenes gültiges Cookie wird auf anderen Routen nicht ersetzt
 *   CC-06  Unbekanntes Token auf einer KI-Route erzeugt keine neue Session
 *   CC-08  „Serverdaten löschen“ ohne Sitzung (nie zugestimmt): bestätigt, legt aber nichts an und setzt kein Cookie
 *   CC-09  … mit einem Cookie, das der Server nicht (mehr) kennt: Es wird nur entfernt
 *   CC-10  … mit Sitzung: Stand weg, Sitzung ungültig, Cookie entfernt; ein zweiter Tipp legt nichts Neues an
 *   CC-11  Scheitert die Datenbank, sagt der Server nicht „gelöscht“, und die Sitzung bleibt
 *   CC-07  Client: jeder Sync-Aufruf in App.jsx hängt an der Einwilligung
 *          (Abgleich und Speichern laufen über syncController.js; dessen allowed() prüft sie –
 *          das Verhalten ohne Einwilligung prüft tests/sync-guard.test.js)
 */
import { it, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let server, port, db;

before(async () => {
  process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || 'test-key-cookie-consent';
  process.env.NODE_ENV = 'test';
  process.env.DB_PATH = mkdtempSync(join(tmpdir(), 'lumo-cookie-')); // eigene Datenbank, vor dem Import: CC-08 bis CC-11 zählen Zeilen, andere Testdateien laufen gleichzeitig
  const { app, __setClientForTesting } = await import('../server/index.js');
  ({ db } = await import('../server/db.js'));
  // Kein echter Anthropic-Aufruf: CC-02 erreicht askLumo().
  __setClientForTesting({
    messages: {
      stream() {
        return {
          async finalMessage() {
            return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ hint: 'mock' }) }] };
          },
        };
      },
    },
  });
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  port = server.address().port;
});

after(() => new Promise((resolve) => server.close(resolve)));

async function call(method, path, { body, cookie } = {}) {
  const res = await fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, setCookie: res.headers.get('set-cookie'), all: res.headers.getSetCookie(), json: await res.json().catch(() => null) };
}

const HINT_BODY = { blockTitle: 'Titel', blockContent: 'Inhalt' };

describe('lumo_uid wird nur auf Sync-Routen gesetzt', () => {
  it('CC-01 GET /api/health setzt kein Cookie', async () => {
    const r = await call('GET', '/api/health');
    assert.equal(r.status, 200);
    assert.equal(r.setCookie, null);
  });

  it('CC-02 KI-Route ohne Cookie funktioniert und setzt kein Cookie', async () => {
    const r = await call('POST', '/api/understanding-hint', { body: HINT_BODY });
    assert.equal(r.status, 200);
    assert.equal(r.setCookie, null);
  });

  it('CC-03 GET /api/state setzt das Cookie (httpOnly)', async () => {
    const r = await call('GET', '/api/state');
    assert.equal(r.status, 200);
    assert.match(r.setCookie || '', /^lumo_uid=[0-9a-f]{64};/);
    assert.match(r.setCookie, /HttpOnly/i);
  });

  it('CC-04 POST /api/state/streak setzt das Cookie', async () => {
    const r = await call('POST', '/api/state/streak');
    assert.match(r.setCookie || '', /^lumo_uid=/);
  });

  it('CC-05 vorhandenes gültiges Cookie wird auf anderen Routen nicht ersetzt', async () => {
    const first = await call('GET', '/api/state');
    const cookie = first.setCookie.split(';')[0];
    const health = await call('GET', '/api/health', { cookie });
    const hint = await call('POST', '/api/understanding-hint', { body: HINT_BODY, cookie });
    assert.equal(health.setCookie, null);
    assert.equal(hint.setCookie, null);
  });

  it('CC-06 unbekanntes Token auf einer KI-Route erzeugt keine neue Session', async () => {
    const r = await call('POST', '/api/understanding-hint', {
      body: HINT_BODY,
      cookie: `lumo_uid=${'a'.repeat(64)}`,
    });
    assert.equal(r.status, 200);
    assert.equal(r.setCookie, null);
  });
});

describe('„Serverdaten löschen“ legt nichts an', () => {
  // Der Knopf steht auch bei „Nur lokal“ da: Nach „Daten auf diesem Gerät löschen“ kann auf dem Server noch etwas liegen.
  const users = () => db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  const remove = async (cookie) => { const before = users(); const r = await call('DELETE', '/api/state', { cookie }); return { ...r, created: users() - before }; };
  /** Alle Set-Cookie-Kopfzeilen, die einen Wert setzen statt das Cookie zu entfernen. */
  const given = (r) => r.all.filter((c) => !/^lumo_uid=;/.test(c));

  it('CC-08 ohne Cookie: bestätigt, kein Nutzer, gar keine Cookie-Kopfzeile', async () => {
    const r = await remove();
    assert.equal(r.status, 200); assert.deepEqual(r.json, { ok: true });
    assert.equal(r.created, 0); assert.deepEqual(r.all, []);
  });

  it('CC-09 unbekanntes Token, unbekannte alte Nummer oder Unsinn: kein Nutzer, das Cookie wird nur entfernt', async () => {
    for (const value of ['a'.repeat(64), '3f2504e0-4f89-41d3-9a0c-0305e82c3301', 'unsinn']) {
      const r = await remove(`lumo_uid=${value}`);
      assert.deepEqual(r.json, { ok: true }, value); assert.equal(r.created, 0, value);
      assert.deepEqual(given(r), [], value); assert.equal(r.all.length, 1, value);
    }
  });

  it('CC-10 mit Sitzung: Stand und Sitzung weg, Cookie entfernt; zweimal getippt entsteht nichts Neues', async () => {
    const cookie = (await call('GET', '/api/state')).setCookie.split(';')[0];
    await call('POST', '/api/state', { cookie, body: { state: { projectName: 'Fach', blocks: [{ id: 1, title: 'Block', status: 'completed' }] } } });
    assert.equal((await call('GET', '/api/state', { cookie })).json.state.projectName, 'Fach');
    const states = () => db.prepare('SELECT COUNT(*) AS n FROM user_state').get().n; const before = states();
    const r = await remove(cookie);
    assert.deepEqual(r.json, { ok: true }); assert.equal(states(), before - 1); assert.equal(r.created, 0); assert.deepEqual(given(r), []);
    for (const again of [cookie, undefined]) { const second = await remove(again); assert.deepEqual(second.json, { ok: true }); assert.equal(second.created, 0); assert.deepEqual(given(second), []); }
    // Die alte Sitzung gilt nicht mehr: Mit neuer Einwilligung beginnt eine neue, leere.
    const later = await call('GET', '/api/state', { cookie }); assert.equal(later.json.state, null); assert.match(later.setCookie, /^lumo_uid=[0-9a-f]{64};/);
  });

  it('CC-11 Datenbankfehler: nicht als gelöscht melden, die Sitzung bleibt für den nächsten Versuch', async () => {
    const cookie = (await call('GET', '/api/state')).setCookie.split(';')[0];
    await call('POST', '/api/state', { cookie, body: { state: { projectName: 'Fach', blocks: [{ id: 1, title: 'Block', status: 'completed' }] } } });
    const { error } = console; console.error = () => {};
    db.prepare = function (sql) { if (/^DELETE FROM user_state/.test(sql)) throw new Error('nachgestellt'); return Object.getPrototypeOf(db).prepare.call(this, sql); };
    let r; try { r = await remove(cookie); } finally { delete db.prepare; console.error = error; }
    assert.deepEqual(r.json, { ok: false }); assert.deepEqual(r.all, []);
    assert.equal((await call('GET', '/api/state', { cookie })).json.state.projectName, 'Fach');
    assert.deepEqual((await remove(cookie)).json, { ok: true });
  });
});

describe('Client ruft Sync-Routen nur mit Einwilligung auf', () => {
  it('CC-07 jeder Sync-Aufruf in App.jsx hängt an der Einwilligung', () => {
    const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    // Laden und Speichern: nur über den Controller, und der fragt allowed()
    assert.match(app, /allowed: \(\) => \{[\s\S]*?localStorage\.getItem\('lumo_cookie_consent'\) === 'accepted'/);
    assert.equal(app.match(/loadServerState/g).length, 2, 'nur Import und load: des Controllers');
    assert.equal(app.match(/sendServerState/g).length, 2, 'nur Import und send: des Controllers');
    assert.match(app, /consent === 'accepted'\) syncRef\.current\.connect\(\)/);
    // Streak: eigener Aufruf, weiter direkt geprüft
    const at = app.indexOf('syncStreak(', app.indexOf('export default function App'));
    assert.ok(at > 0, 'syncStreak( nicht gefunden');
    assert.ok(app.slice(Math.max(0, at - 400), at).includes("cookieConsent === 'accepted'"), 'syncStreak ohne Einwilligungs-Prüfung');
  });
});
