/**
 * Zufallstester: einen Ablauf ausführen, Verstöße sammeln, auf den kürzesten Ablauf kürzen.
 *   node tests/random/run.js --runs 2000 --from 1 --jobs 8      langer Lauf (npm run test:random; ab 1000001: gezielte Reihe)
 *   node tests/random/run.js --runs 2000 --explain 2            dazu je Regel 2 Beispiele, auf den kürzesten Ablauf gekürzt
 *   node tests/random/run.js --seed 17 --shrink                 einen Startwert ansehen und kürzen
 */
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { availableParallelism } from 'node:os';
import { buildApp, createWorld, prng } from './browser.js';
import { startServer } from './server.js';
import { createUser, randomSteps } from './steps.js';
import { check, SAVE_MS } from './rules.js';

process.env.TZ = 'Europe/Berlin';
const START = Date.UTC(2027, 0, 11, 8, 30); // fester Tag, damit jeder Lauf gleich bleibt

/** `patch` baut absichtlich Fehler ein (Selbsttest), `server` teilt einen laufenden Server, `oldRoot` ist eine ältere App-Version. */
export async function createTester({ root, oldRoot, patch, server: shared } = {}) {
  const app = await buildApp(root, patch); const server = shared ?? await startServer();
  const oldApp = oldRoot ? await buildApp(oldRoot) : null;
  const did = {}; const answers = {}; // was die Abläufe wirklich getan haben (für den Bericht)
  /** Ein frischer Browser mit einem offenen Tab. Für Tests, die ihn selbst bedienen; am Ende `world.destroy()`. `browser`: siehe createWorld. */
  async function open(browser = {}) {
    server.wipe(); await server.restart(); Object.assign(server.ai, { mode: 'ok', calls: 0, hold: false, aborted: 0 });
    const world = createWorld({ app, server, startAt: START, ...browser });
    const u = createUser(world, server); u.oldApp = oldApp;
    u.openTab(); await world.advance(2500);
    return { world, u };
  }
  /** Führt einen Ablauf aus. Ergebnis: Liste der Verstöße (Regel, Einzelheit, Schritt). */
  async function run(steps, { trace = null } = {}) {
    const { world, u } = await open();
    const found = []; const collect = (list, at) => { for (const v of list) if (!found.some((f) => f.rule === v.rule && f.detail === v.detail)) found.push({ ...v, at }); };
    try {
      for (const [i, step] of steps.entries()) {
        await u.run(step);
        const list = check(u); collect(list, i);
        trace?.({ i, step, screen: u.front.screen.text().replace(/^Zum Inhalt springen(lumo)?/, '').slice(0, 90), list, u });
      }
      if (u.front.page.unsaved) { await world.advance(SAVE_MS + 500); collect(check(u), 'Ende'); } // Zeit für den Hinweis der App
      // Am Ende wird alles wieder normal: Netz da, alle Tabs zu Ende, Browser zu, neu geöffnet.
      world.rand = prng(7); world.net = { mode: 'ok', idb: 'ok', local: 'ok' }; world.setOnline(true); server.ai.mode = 'ok'; server.ai.release();
      for (const tab of [...world.tabs]) { tab.focus(); await world.advance(3000); }
      u.sync(); collect(check(u), 'Ende'); // was der letzte Schritt noch angestoßen hat
      await world.advance(45000); u.sync();
      for (const tab of [...world.tabs]) tab.close();
      await world.advance(8000);
      u.openTab(); await world.advance(30000); u.sync();
      world.writes = 0; world.requests.length = 0; world.localFailed = false;
      await world.advance(60000); u.sync({ final: true });
      const list = check(u, { final: true });
      if (!await u.reach()) list.push({ rule: 'ausgesperrt', detail: 'Kein Weg zur Übersicht oder zum Einstieg' });
      collect(list, 'Ende');
      for (const [op, n] of Object.entries(u.did)) did[op] = (did[op] ?? 0) + n;
      for (const [status, n] of Object.entries(world.answers)) answers[status] = (answers[status] ?? 0) + n;
      trace?.({ i: 'Ende', step: {}, screen: '', list, u });
    } finally { world.destroy(); }
    return found;
  }
  /** Kürzester Ablauf, der dieselbe Regel noch verletzt. */
  async function shrink(steps, rule) {
    const fails = async (list) => (await run(list)).some((v) => v.rule === rule);
    let best = steps;
    for (let size = Math.ceil(best.length / 2); size >= 1; size = size === 1 ? 0 : Math.ceil(size / 2)) {
      for (let i = 0; i < best.length;) { const next = best.filter((_, j) => j < i || j >= i + size); if (next.length < best.length && await fails(next)) best = next; else i += size; }
    }
    for (let i = 0; i < best.length; i++) for (const key of ['cut', 'crash', 'doppelt', 'date', 'nochmal']) if (best[i][key]) { const next = best.map((s, j) => { if (j !== i) return s; const { [key]: _, ...rest } = s; return rest; }); if (await fails(next)) best = next; }
    return best;
  }
  return { open, run, shrink, server, did, answers, stop: () => server.stop() };
}

export const show = (steps) => steps.map(({ op, seed, ...p }) => `${op}${Object.keys(p).length ? ` ${JSON.stringify(p)}` : ''}`).join(' → ');

// ── Aufruf von Hand ─────────────────────────────────────────────────────────────────────────────────────────────────
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : process.argv[i + 1]?.startsWith('--') || process.argv[i + 1] === undefined ? true : process.argv[i + 1]; };
async function work({ from, runs, without, explain }) {
  const t = await createTester(); const rules = {}; const short = [];
  for (let seed = from; seed < from + runs; seed++) {
    const steps = randomSteps(seed, { without });
    for (const rule of new Set((await t.run(steps).catch((err) => [{ rule: 'TESTER', detail: String(err?.stack) }])).map((v) => v.rule))) (rules[rule] ??= []).push(seed);
  }
  for (const [rule, seeds] of Object.entries(rules)) for (const seed of seeds.slice(0, explain)) {
    const steps = await t.shrink(randomSteps(seed, { without }), rule);
    short.push({ rule, seed, steps: show(steps), detail: (await t.run(steps)).find((v) => v.rule === rule)?.detail });
  }
  await t.stop(); return { rules, short, did: t.did, answers: t.answers };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const without = String(arg('without', '')).split(',').filter(Boolean);
  if (process.env.LUMO_RANDOM_PART) {
    process.send(await work(JSON.parse(process.env.LUMO_RANDOM_PART)), () => process.exit(0));
  } else if (arg('seed')) {
    const seed = Number(arg('seed')); const t = await createTester(); const steps = randomSteps(seed, { without });
    const found = await t.run(steps, { trace: ({ i, step, screen, list }) => t.server.say(`${i} ${show([step])}\n     ${screen}${list.map((v) => `\n   ! ${v.rule}: ${v.detail}`).join('')}`) });
    if (arg('shrink')) for (const rule of new Set(found.map((v) => v.rule))) t.server.say(`\n${rule}: ${show(await t.shrink(steps, rule))}`);
    await t.stop();
  } else {
    const runs = Number(arg('runs', 1000)); const from = Number(arg('from', 1)); const jobs = Math.min(Number(arg('jobs', Math.max(1, availableParallelism() - 2))), runs);
    const started = Date.now(); const size = Math.ceil(runs / jobs); const all = {}; const did = {}; const answers = {}; const explained = []; const explain = Number(arg('explain', 0));
    await Promise.all(Array.from({ length: jobs }, (_, j) => new Promise((resolve, reject) => {
      const part = { from: from + j * size, runs: Math.min(size, runs - j * size), without, explain: Math.ceil(explain / 2) };
      if (part.runs <= 0) { resolve(); return; }
      const child = fork(fileURLToPath(import.meta.url), [], { env: { ...process.env, LUMO_RANDOM_PART: JSON.stringify(part) } });
      child.on('message', ({ rules, short, ...counts }) => {
        explained.push(...short);
        for (const [to, from] of [[did, counts.did], [answers, counts.answers]]) for (const [key, n] of Object.entries(from)) to[key] = (to[key] ?? 0) + n;
        for (const [rule, seeds] of Object.entries(rules)) (all[rule] ??= []).push(...seeds);
      });
      child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`Teil ${j} endete mit ${code}`))));
    })));
    console.log(`${runs} Abläufe (Startwerte ${from} bis ${from + runs - 1}) in ${Math.round((Date.now() - started) / 1000)} s`);
    console.log(`Schritte: ${Object.entries(did).sort((a, b) => b[1] - a[1]).map(([op, n]) => `${op} ${n}`).join(', ')}`);
    console.log(`Antworten auf /api/state: ${Object.entries(answers).map(([status, n]) => `${status}: ${n}`).join(', ')}`);
    for (const [rule, seeds] of Object.entries(all).sort((a, b) => b[1].length - a[1].length)) console.log(`${String(seeds.length).padStart(6)}  ${rule.padEnd(24)} z. B. ${seeds.sort((a, b) => a - b).slice(0, 5).join(', ')}`);
    for (const rule of Object.keys(all)) for (const e of explained.filter((x) => x.rule === rule).sort((a, b) => a.steps.length - b.steps.length).slice(0, explain)) console.log(`\n${rule} (Startwert ${e.seed}): ${e.detail}\n   ${e.steps}`);
    process.exitCode = Object.keys(all).length ? 1 : 0;
  }
}
