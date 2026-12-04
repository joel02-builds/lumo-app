/**
 * Fängt das Installations-Angebot des Browsers (beforeinstallprompt, Android/Desktop-Chrome) beim
 * App-Start ab und hebt es auf. Das Ereignis kommt nur einmal und oft sehr früh – lange bevor das
 * Dashboard sichtbar ist, wo das Installations-Banner jetzt steht (Prüfbericht 2026-12-03, Nr. 2).
 * Wird in main.jsx geladen.
 */
let deferredPrompt = null;
const listeners = new Set();

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    listeners.forEach((fn) => fn(e));
  });
}

export function getInstallPrompt() {
  return deferredPrompt;
}

export function clearInstallPrompt() {
  deferredPrompt = null;
}

/** Ruft fn auf, sobald ein Angebot kommt. Rückgabe: abmelden. */
export function onInstallPrompt(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
