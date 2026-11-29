/**
 * Trust-Proxy-Tests E-01
 * ─────────────────────────────────────────────────────────────────────────────
 * Muster aus einem Produktions-Log (Render, 2026-11-24, damals trust proxy 2):
 *   socket = 127.0.0.1
 *   X-Forwarded-For = "<Client>, <Cloudflare-Edge>, <interne Render-IP>"
 *   req.ip war die Cloudflare-Edge (falsch)
 * Die Client-IP ist hier durch eine Dokumentations-IP (RFC 5737) ersetzt.
 *
 * Annahme: Client → Cloudflare → Render (interner Hop + lokaler Proxy) → App.
 *   addrs = [socket, Render-intern, Cloudflare-Edge, Client, …vom Client mitgeschickt]
 *   trust proxy 3 → req.ip = Client
 *
 * Fälschungen: Cloudflare HÄNGT an ein vorhandenes X-Forwarded-For an (Cloudflare-Doku "HTTP headers").
 * Was der Client selbst mitschickt, steht deshalb links von seiner echten Adresse und wird nicht gelesen.
 * Wird die Kette kürzer (Zugriff an Cloudflare oder am internen Hop vorbei, anderer Host), wäre 3 zu
 * hoch und der Wert fälschbar (TP-05). Bei einem Hosting-Wechsel neu prüfen.
 *
 *   TP-01  trust proxy der App liefert auf dem Log-Muster die Client-IP
 *   TP-02  mitgeschickte Einträge links werden ignoriert
 *   TP-03  kein XFF → socket-IP
 *   TP-04  trust proxy 2 liefert die Cloudflare-Edge (alter Fehler)
 *   TP-05  Grenze der Annahme: bei kürzerer Kette ist 3 fälschbar
 *   TP-06  Haupt-App: app.get('trust proxy') === 3
 *   TP-07  verschiedene Cloudflare-Edges ergeben für denselben Client denselben Schlüssel
 */

import { it, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createServer } from 'node:http';

// ─── Testdaten ───────────────────────────────────────────────────────────────
const REAL_CLIENT_IP  = '203.0.113.42';   // Dokumentations-IP statt echter Nutzer-IP
const CLOUDFLARE_EDGE = '172.70.250.3';
const RENDER_INTERNAL = '10.199.180.209';
const XFF_NORMAL      = `${REAL_CLIENT_IP}, ${CLOUDFLARE_EDGE}, ${RENDER_INTERNAL}`;

// ─── Hilfsfunktionen ─────────────────────────────────────────────────────────

/** Erstellt eine minimale Express-App mit einer /ip-Route die req.ip zurückgibt */
function makeApp(trustProxy) {
  const app = express();
  if (trustProxy !== undefined) app.set('trust proxy', trustProxy);
  app.get('/ip', (req, res) => res.json({ ip: req.ip }));
  return app;
}

function startServer(app) {
  return new Promise(resolve => {
    const server = createServer(app);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function stopServer(server) {
  return new Promise(resolve => server.close(resolve));
}

async function getIp(port, xff) {
  const headers = xff !== null ? { 'X-Forwarded-For': xff } : {};
  const res = await fetch(`http://127.0.0.1:${port}/ip`, { headers });
  const { ip } = await res.json();
  return ip;
}

// ─── Einstellung der Haupt-App auf dem Log-Muster ───────────────────────────

describe('Trust-Proxy der App auf der Kette Client → Cloudflare → Render', () => {
  let server, port, setting;

  before(async () => {
    process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || 'test-key-trust-proxy';
    process.env.NODE_ENV = 'test';
    ({ app: { settings: { 'trust proxy': setting } } } = await import('../server/index.js'));
    server = await startServer(makeApp(setting));
    port = server.address().port;
  });

  after(async () => { await stopServer(server); });

  it('TP-01: req.ip ist die Client-IP', async () => {
    assert.equal(await getIp(port, XFF_NORMAL), REAL_CLIENT_IP);
  });

  it('TP-02: mitgeschickte Einträge links werden ignoriert', async () => {
    for (const fake of ['192.0.2.1', '192.0.2.1, 198.51.100.7, 10.0.0.1']) {
      assert.equal(await getIp(port, `${fake}, ${XFF_NORMAL}`), REAL_CLIENT_IP, fake);
    }
  });

  it('TP-03: ohne XFF liefert req.ip die socket-IP', async () => {
    assert.equal(await getIp(port, null), '127.0.0.1');
  });

  it('TP-07: wechselnde Cloudflare-Edges ändern den Schlüssel nicht', async () => {
    for (const edge of ['172.70.250.3', '172.71.99.8', '104.23.1.1']) {
      assert.equal(await getIp(port, `${REAL_CLIENT_IP}, ${edge}, ${RENDER_INTERNAL}`), REAL_CLIENT_IP, edge);
    }
  });

  it('TP-06: app.get("trust proxy") ist auf 3 gesetzt', () => {
    assert.equal(setting, 3);
  });
});

// ─── Negativ-Tests ──────────────────────────────────────────────────────────

describe('trust proxy: 2 — zu niedrig für diese Kette', () => {
  let server, port;
  before(async () => { server = await startServer(makeApp(2)); port = server.address().port; });
  after(async () => { await stopServer(server); });

  it('TP-04: liefert die Cloudflare-Edge (wie im Log vom 24.11.)', async () => {
    assert.equal(await getIp(port, XFF_NORMAL), CLOUDFLARE_EDGE);
  });
});

describe('Grenze der Annahme: kürzere Kette', () => {
  let server, port;
  before(async () => { server = await startServer(makeApp(3)); port = server.address().port; });
  after(async () => { await stopServer(server); });

  it('TP-05: fehlt ein Hop, kommt der Wert aus dem Header des Clients', async () => {
    const ATTACKER_IP = '192.0.2.1';
    assert.equal(await getIp(port, `${ATTACKER_IP}, ${REAL_CLIENT_IP}, ${CLOUDFLARE_EDGE}`), ATTACKER_IP);
  });
});
