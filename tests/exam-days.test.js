/**
 * Tage bis zur Prüfung und Sprint-Modus (Prüfbericht 2026-12-03, Nr. 4 und Nr. 5)
 *
 *   ED-01  Termin 06.12., heute 03.12. → 3 Tage in Europe/Berlin, UTC und America/Los_Angeles,
 *          auch kurz vor (23:30) und kurz nach (00:30) Mitternacht
 *   ED-02  Grenzfälle: heute = 0, morgen = 1, gestern = -1, Zeitumstellung (29.03.), leer/ungültig = null
 *   ED-03  Dashboard, Zielwahl (Sprint-Hinweis) und Willkommen-Screen rechnen alle mit daysUntilDate
 *   ED-04  „Neu analysieren“ und „Nochmal versuchen“ geben den Sprint-Modus mit
 *   ED-05  Reducer: START_ANALYSIS mit sprintMode true hält ihn, ANALYSIS_SUCCESS ändert ihn nicht
 */
import { it, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { daysUntilDate } from '../src/utils/examDays.js';
import { appReducer, initialState } from '../src/state/appReducer.js';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const TZ_BEFORE = process.env.TZ;
after(() => { if (TZ_BEFORE === undefined) delete process.env.TZ; else process.env.TZ = TZ_BEFORE; });

it('ED-01 drei Zeitzonen, 23:30 und 00:30', () => {
  for (const tz of ['Europe/Berlin', 'UTC', 'America/Los_Angeles']) {
    process.env.TZ = tz;
    assert.equal(daysUntilDate('2026-12-06', new Date(2026, 11, 3, 23, 30)), 3, tz + ' 23:30');
    assert.equal(daysUntilDate('2026-12-06', new Date(2026, 11, 4, 0, 30)), 2, tz + ' 00:30');
    assert.equal(daysUntilDate('2026-12-06', new Date(2026, 11, 3, 0, 0)), 3, tz + ' 00:00');
    // Beleg für den alten Fehler: UTC-Parsing + ceil
    const old = (d, now) => { const t = new Date(now); t.setHours(0, 0, 0, 0); return Math.ceil((new Date(d) - t) / 86400000); };
    if (tz === 'Europe/Berlin') assert.equal(old('2026-12-06', new Date(2026, 11, 3, 23, 30)), 4, 'alte Rechnung zählte 4');
  }
});

it('ED-02 Grenzfälle', () => {
  process.env.TZ = 'Europe/Berlin';
  const now = new Date(2026, 11, 3, 12, 0);
  assert.equal(daysUntilDate('2026-12-03', now), 0);
  assert.equal(daysUntilDate('2026-12-04', now), 1);
  assert.equal(daysUntilDate('2026-12-02', now), -1);
  assert.equal(daysUntilDate('2027-03-29', new Date(2027, 2, 27, 23, 30)), 2, 'über die Zeitumstellung');
  assert.equal(daysUntilDate('', now), null);
  assert.equal(daysUntilDate(null, now), null);
  assert.equal(daysUntilDate('kein Datum', now), null);
});

it('ED-03 alle drei Stellen nutzen dieselbe Rechnung', () => {
  for (const p of ['src/screens/dashboard/DashboardScreen.jsx', 'src/screens/onboarding/OnboardingScreen3.jsx', 'src/screens/WelcomeBackScreen.jsx']) {
    const s = read(p);
    assert.match(s, /import \{ daysUntilDate \} from '\.\.\/(\.\.\/)?utils\/examDays\.js';/, p);
    assert.doesNotMatch(s, /new Date\(goalDate\)|new Date\(dateStr\)/, p);
  }
});

it('ED-04 Sprint-Modus wird bei Neu-Analyse mitgegeben', () => {
  const app = read('src/App.jsx');
  assert.match(app, /onRetry=\{hasMaterial \? \(\) => runAnalysis\(state\.goalType, state\.goalDate, state\.sprintMode\) : undefined\}/);
  assert.match(app, /onReanalyze=\{hasMaterial \? \(\) => runAnalysis\(state\.goalType, state\.goalDate, state\.sprintMode\) : undefined\}/);
  assert.doesNotMatch(app, /runAnalysis\(state\.goalType, state\.goalDate\)/);
});

it('ED-05 Reducer hält den Sprint-Modus', () => {
  const s0 = { ...initialState, goalType: 'exam', goalDate: '2026-12-06', sprintMode: true };
  const s1 = appReducer(s0, { type: 'START_ANALYSIS', goalType: s0.goalType, goalDate: s0.goalDate, sprintMode: s0.sprintMode });
  assert.equal(s1.sprintMode, true);
  const s2 = appReducer(s1, { type: 'ANALYSIS_SUCCESS', data: { blocks: [{ id: 1, title: 'a' }], recommendedOrder: [1], subject: 'Bio' } });
  assert.equal(s2.sprintMode, true);
  assert.equal(s2.goalDate, '2026-12-06');
});
