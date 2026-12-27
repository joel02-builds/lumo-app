/**
 * Vorlesen über den Browser. Manchen fehlt die Schnittstelle ganz oder zur Hälfte (z. B. Web-Ansichten in anderen Apps auf
 * Android): Ohne diese Prüfung stürzten die Karteikarten dort beim Wechsel zur nächsten Karte ab. Jede Stelle, die vorliest,
 * fragt zuerst `canSpeak()` und zeigt sonst gar keinen Knopf.
 */
export const canSpeak = () => typeof window !== 'undefined' && Boolean(window.speechSynthesis) && typeof window.SpeechSynthesisUtterance === 'function';

/** Beendet eine laufende Ausgabe. Kann der Browser nicht vorlesen, passiert nichts. */
export const stopSpeaking = () => { if (canSpeak()) window.speechSynthesis.cancel(); };
