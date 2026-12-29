/**
 * Test-Helfer: echter Produktions-Start des Servers im Kindprozess mit EIGENEM Temp-dist.
 * Rührt das echte dist/ nie an, deshalb können mehrere Testdateien parallel laufen (auch in CI vor dem Build).
 * Wird nicht von `node --test` aufgerufen (nur aus Testdateien importiert).
 */
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const ROOT = new URL('../../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

/** Kleines dist mit Vite-typischen Namen (Hash = 8 Zeichen, auch mit _ und -). */
export function makeDist() {
  const dir = mkdtempSync(join(tmpdir(), 'lumo-dist-'));
  const w = (rel, content) => {
    const p = join(dir, rel);
    mkdirSync(join(p, '..'), { recursive: true });
    writeFileSync(p, content);
  };
  w('index.html', '<!doctype html><title>t</title>');
  w('manifest.json', '{"name":"t"}');
  w('sw.js', '// sw');
  w('robots.txt', 'User-agent: *\n');
  w('icon-192.png', Buffer.from([137, 80, 78, 71]));
  w('fonts/inter-latin.woff2', Buffer.from('wOF2'));
  w('mascot/lumo-idle.webp', Buffer.from('RIFF'));
  const hashed = [
    'assets/index-AbCd1234.js', 'assets/index-AbCd1234.css', 'assets/OnboardingScreen1-Zy9_x-Qw.js',
    'assets/rolldown-runtime-WkwZ5CU-.js', 'assets/workbox-window.prod.es5-Bd17z0YL.js',
  ];
  for (const f of hashed) w(f, f.endsWith('.css') ? 'a{}' : '//x');
  return { dir, hashed, cleanup: () => { try { rmSync(dir, { recursive: true, force: true }); } catch { /* Temp räumt das System */ } } };
}

/**
 * Startet den Server (NODE_ENV=production) und führt alle Proben im Prozess aus.
 * @param {{ frontendUrl?: string, distDir: string }} cfg
 * @param {Array<{ path: string, origin?: string, method?: string, body?: string, headers?: Record<string,string> }>} probes
 */
export function runProd({ frontendUrl = 'https://erlaubt.example', distDir }, probes) {
  const dbDir = mkdtempSync(join(tmpdir(), 'lumo-db-'));
  // Die Proben kommen aus einer Datei: Als Teil der Befehlszeile sprengen viele Proben die Windows-Grenze.
  const probeFile = join(dbDir, 'probes.json');
  // Auch das Ergebnis: process.exit() schneidet eine große Ausgabe unter Linux bei 64 KB ab.
  const resultFile = join(dbDir, 'result.json');
  writeFileSync(probeFile, JSON.stringify(probes));
  const script = `
    const { readFileSync, writeFileSync } = await import('node:fs');
    const { app } = await import('./server/index.js');
    const srv = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    const base = 'http://127.0.0.1:' + srv.address().port;
    const out = [];
    for (const p of JSON.parse(readFileSync(process.env.PROBE_FILE, 'utf8'))) {
      const headers = { 'Content-Type': 'application/json', ...(p.origin ? { Origin: p.origin } : {}), ...(p.headers || {}) };
      // cache: 'no-cache' = Revalidierung wie im Browser (Cache-Control: max-age=0). Ohne das hängt Nodes fetch bei
      // eigenem If-None-Match "Cache-Control: no-cache" an, und Express antwortet darauf bewusst mit 200 statt 304.
      const res = await fetch(base + p.path, { method: p.method || 'GET', headers, body: p.body, redirect: 'manual', cache: 'no-cache' });
      // Analyse-Auftrag: erst weiter, wenn er fertig ist. Mit Pause, sonst greift auf einem langsamen Rechner das Limit für Nachfragen;
      // jede andere Antwort beendet den Lauf, statt endlos weiterzufragen.
      if (p.follow && res.status === 202) for (let state = ''; !['done', 'unknown'].includes(state);) {
        await new Promise((r) => setTimeout(r, 20));
        const r = await fetch(base + '/api/analysis/status', { method: 'POST', headers, body: JSON.stringify({ jobId: p.follow }) });
        state = (await r.json()).data?.state;
        if (!state) { console.log('Nachfrage abgelehnt: ' + r.status); process.exit(1); }
      }
      out.push({ ...p, body: undefined, text: (await res.text()).slice(0, 300), status: res.status, cc: res.headers.get('cache-control'), etag: res.headers.get('etag'), ct: res.headers.get('content-type'), acao: res.headers.get('access-control-allow-origin'), acac: res.headers.get('access-control-allow-credentials') });
    }
    writeFileSync(process.env.RESULT_FILE, JSON.stringify(out));
    process.exit(0);
  `;
  return new Promise((resolve, reject) => {
    execFile(process.execPath, ['--input-type=module', '-e', script], {
      cwd: ROOT,
      env: { ...process.env, NODE_ENV: 'production', ANTHROPIC_API_KEY: 'test-key', DB_PATH: dbDir, FRONTEND_URL: frontendUrl, LUMO_DIST_PATH: distDir, PROBE_FILE: probeFile, RESULT_FILE: resultFile },
      maxBuffer: 16 * 1024 * 1024,
    }, (_e, so) => {
      let result; try { result = JSON.parse(readFileSync(resultFile, 'utf8')); } catch { /* unten gemeldet: Ein Fehler hier drin ließe den Test hängen */ }
      try { rmSync(dbDir, { recursive: true, force: true }); } catch { /* ignore */ }
      if (!result) return reject(new Error('Produktions-Start ohne Ergebnis:\n' + so));
      resolve(result);
    });
  });
}
