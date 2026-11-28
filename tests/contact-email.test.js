/**
 * Kontakt-E-Mail
 *   KE-01  Die alte Adresse kommt nirgends mehr vor (App, Server, README, Docs)
 *   KE-02  Feedback-Knopf und Einstellungen öffnen eine Mail an die neue Adresse
 */
import { it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');

function files(dir, out = []) {
  for (const n of readdirSync(new URL(dir, root))) {
    if (n.startsWith('_lumo-')) continue;
    let isDir;
    try { isDir = statSync(new URL(dir + n, root)).isDirectory(); } catch { continue; }
    if (isDir) files(dir + n + '/', out);
    else if (/\.(jsx?|mjs|html|md|json)$/.test(n)) out.push(dir + n);
  }
  return out;
}

it('KE-01 alte Adresse entfernt', () => {
  const all = [...files('src/'), ...files('server/'), ...files('docs/'), 'README.md', 'index.html'];
  const hits = all.filter((f) => { try { return read(f).includes('feedback@lumo-app.de'); } catch { return false; } });
  assert.deepEqual(hits, []);
});

it('KE-02 Mail-Links nutzen die neue Adresse', () => {
  for (const f of ['src/components/BetaFeedbackButton.jsx', 'src/screens/SettingsScreen.jsx']) {
    assert.match(read(f), /mailto:lumo\.perceive@gmail\.com\?subject=/, f);
  }
});
