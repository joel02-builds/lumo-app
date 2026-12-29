/**
 * Der Merker für eine laufende Analyse (utils/analysisJob.js)
 *
 * Er enthält nur die Nummer des Auftrags, nie Material, und liegt bei den Daten des Geräts: So findet auch eine neu geladene oder später
 * wieder geöffnete Seite das Ergebnis. Er steht da, bevor die Anfrage hinausgeht, und verschwindet erst, wenn das Ergebnis gespeichert ist.
 * Ist localStorage voll, nimmt ihn sessionStorage auf; das überlebt wenigstens das Neuladen.
 */
import { isActiveTab } from './activeTab.js';

const KEY = 'lumo_analysis';
const stores = () => [() => localStorage, () => sessionStorage];
const attempt = (fn) => { try { return fn() ?? null; } catch { return null; } }; // gesperrter oder voller Speicher

/** 32 zufällige Bytes: Wer die Nummer hat, bekommt das Ergebnis, also darf sie niemand erraten. */
export const newAnalysisNumber = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('');

export function rememberAnalysis(number) {
  forgetAnalysis();
  stores().some((store) => attempt(() => { store().setItem(KEY, number); return true; }));
}
/** Ohne Nummer: jeden Merker. Mit Nummer nur diesen, ein anderer Tab kann inzwischen einen neuen gesetzt haben. Ein abgelöster Tab rührt ihn nicht an. */
export function forgetAnalysis(number) {
  if (!isActiveTab()) return;
  for (const store of stores()) attempt(() => { if (!number || store().getItem(KEY) === number) store().removeItem(KEY); });
}
export const pendingAnalysis = () => stores().reduce((found, store) => found || attempt(() => store().getItem(KEY)), null);
