/**
 * Rate-Limit ruhig (Prüfbericht 2026-12-04, Nr. 28)
 *
 *   RC-01  Rate-Limit-Texte (Minuten) und „KI-Plätze belegt“ sind ruhige Hinweise (neutraler Bannerstil)
 *   RC-02  longWaitText: nur 429 mit Minuten liefert die Meldung, sonst ''
 *   RC-03  Lernzettel (Seite und aufklappbar) bei 429 mit Minuten: ruhiger Text + „Schließen“, kein „Nochmal versuchen“,
 *          kein Fehlertext; Budget-Pause und echte Fehler bleiben wie bisher
 */
import { it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isCalmNotice, longWaitText, offersRetry } from '../src/utils/calmNotice.js';
import { analyzeLimitText, busyText } from '../server/rateLimits.js';
import { FRIENDLY_ERROR, TIMEOUT_ERROR } from '../server/aiErrors.js';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const CAPACITY = 'Gerade lernen viele gleichzeitig. Warte ein paar Sekunden, dann geht es weiter.';

it('RC-01 Wartezeiten im ruhigen Stil', () => {
  for (const m of [analyzeLimitText(42), analyzeLimitText(1), busyText(3), CAPACITY]) assert.equal(isCalmNotice(m), true, m);
  for (const m of [FRIENDLY_ERROR, TIMEOUT_ERROR, 'Du bist gerade offline. Lumo braucht eine Verbindung zum Lernen.', '', undefined]) assert.equal(isCalmNotice(m), false, String(m));
  assert.match(read('server/index.js'), new RegExp(CAPACITY.replace(/\./g, '\\.')), 'Text gleich wie am Server');
  assert.equal(offersRetry(CAPACITY), true, 'kurze Wartezeit: Knopf bleibt');
});

it('RC-02 longWaitText', () => {
  const err = (status, message) => Object.assign(new Error(message), { status });
  assert.equal(longWaitText(err(429, busyText(12))), busyText(12));
  assert.equal(longWaitText(err(429, analyzeLimitText(5))), analyzeLimitText(5));
  assert.equal(longWaitText(err(429, CAPACITY)), '');
  assert.equal(longWaitText(err(503, busyText(12))), '');
  assert.equal(longWaitText(null), '');
});

it('RC-03 Lernzettel bei 429', () => {
  for (const f of ['src/components/LernzettelInline.jsx', 'src/screens/session/LernzettelScreen.jsx']) {
    const s = read(f);
    assert.match(s, /setWaitText\(longWaitText\(err\)\);/, f);
    assert.match(s, /setPaused\(isBudgetPause\(err\)\)/, f + ': Budget-Pause unverändert');
    const at = s.indexOf('{waitText}');
    assert.ok(at > 0, f);
    const block = s.slice(s.lastIndexOf('<div', at), s.indexOf('</div>', at));
    assert.match(block, /Schließen/, f);
    assert.doesNotMatch(block, /Nochmal versuchen|--red/, f);
  }
  assert.match(read('src/screens/session/LernzettelScreen.jsx'), /setFailed\(!isBudgetPause\(err\) && !longWaitText\(err\)\);/);
  assert.match(read('src/components/LernzettelInline.jsx'), /if \(waitClosed\) return null;/);
});
