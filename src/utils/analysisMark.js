/**
 * Merkt sich in diesem Tab, dass gerade eine Analyse läuft. Wird die Seite dabei neu geladen, sind die Anfrage und das Material
 * weg: Dateien und Text liegen nur im Arbeitsspeicher und sollen nicht auf dem Gerät bleiben. Statt still wieder vorn zu
 * beginnen, sagt Lumo dann, was passiert ist (components/InterruptedNotice.jsx).
 * Der Merker ist nur eine „1“ und steht in sessionStorage: Er überlebt das Neuladen, gilt aber nicht für andere Tabs.
 */
const KEY = 'lumo_analysis_running';
const CLEAR_AFTER_ERROR_MS = 1000;
let timer = null;
const clear = () => { try { sessionStorage.removeItem(KEY); } catch { /* ohne Speicher auch kein Merker */ } };

export function markAnalysis(state) {
  clearTimeout(timer);
  if (state === 'running') { try { sessionStorage.setItem(KEY, '1'); } catch { /* dann ohne Hinweis */ } }
  // Manche Browser brechen die Anfrage beim Neuladen als Netzwerkfehler ab, bevor die Seite weg ist. Der Merker bleibt darum kurz stehen.
  else if (state === 'failed') timer = setTimeout(clear, CLEAR_AFTER_ERROR_MS);
  else clear();
}

export const wasInterrupted = () => { try { return sessionStorage.getItem(KEY) === '1'; } catch { return false; } };
