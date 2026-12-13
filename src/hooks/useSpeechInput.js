/**
 * useSpeechInput — Web Speech API wrapper
 *
 * Gibt { isListening, isSupported, hint, startListening, stopListening } zurück.
 * hint: ruhiger Satz, wenn die Spracheingabe hier nicht geht (sonst null).
 * onResult(text) wird mit dem transkribierten Text aufgerufen.
 *
 * Browser-Support:
 *   Chrome (Desktop + Android): ✅
 *   Safari iOS 14.5+: ✅ im Browser-Tab (webkit prefix)
 *   iOS, als App auf dem Home-Bildschirm: ❌ – die Schnittstelle kann vorhanden sein und trotzdem
 *     nichts tun (WebKit-Bug 225298; auf echtem Gerät nicht selbst geprüft). Deshalb kein Knopf,
 *     sondern ein Hinweis auf die Diktierfunktion der Tastatur.
 *   Firefox: ❌ (kein SpeechRecognition)
 *
 * ADHS-Designprinzip:
 *   – Keine Permission-Anfrage ohne klaren User-Intent (erst beim Klick)
 *   – Visuelles Feedback während Aufnahme (isListening)
 *   – Kein Alert; geht die Spracheingabe gar nicht (Dienst oder Mikrofon gesperrt), steht ein ruhiger
 *     Satz da, statt dass der Knopf stumm nichts tut
 */

import { useCallback, useEffect, useRef, useState } from 'react';

export const SPEECH_UNAVAILABLE_HINT = 'Spracheingabe geht hier gerade nicht. Tipp einfach, oder diktiere über deine Tastatur.';
const BLOCKING_ERRORS = ['service-not-allowed', 'not-allowed', 'audio-capture', 'language-not-supported'];

/** navigator.standalone gibt es nur auf iPhone/iPad; true = als App vom Home-Bildschirm geöffnet. */
export const isIosHomeScreenApp = () => typeof navigator !== 'undefined' && navigator.standalone === true;

export function useSpeechInput({ onResult, lang = 'de-DE' }) {
  const [isListening, setIsListening] = useState(false);
  const recognitionRef = useRef(null);

  // Einmalig prüfen ob Web Speech API verfügbar ist
  const SpeechRecognition =
    typeof window !== 'undefined'
      ? window.SpeechRecognition || window.webkitSpeechRecognition
      : null;

  const iosApp = isIosHomeScreenApp();
  const [blocked, setBlocked] = useState(false);
  const isSupported = Boolean(SpeechRecognition) && !iosApp && !blocked;
  // Ohne jede Schnittstelle (z. B. Firefox) gab es nie einen Knopf – dort bleibt es still.
  const hint = SpeechRecognition && (iosApp || blocked) ? SPEECH_UNAVAILABLE_HINT : null;

  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      recognitionRef.current = null;
    }
    setIsListening(false);
  }, []);

  const startListening = useCallback(() => {
    if (!SpeechRecognition || isListening) return;

    const recognition = new SpeechRecognition();
    recognition.lang = lang;
    recognition.continuous = false;        // stoppt nach einer Pause
    recognition.interimResults = false;    // nur finale Ergebnisse
    recognition.maxAlternatives = 1;

    recognition.onstart = () => setIsListening(true);

    recognition.onresult = (event) => {
      const transcript = Array.from(event.results)
        .map((r) => r[0].transcript)
        .join(' ')
        .trim();
      if (transcript) onResult(transcript);
    };

    recognition.onerror = (event) => {
      setIsListening(false);
      recognitionRef.current = null;
      if (BLOCKING_ERRORS.includes(event?.error)) setBlocked(true);
    };

    recognition.onend = () => {
      setIsListening(false);
      recognitionRef.current = null;
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      setIsListening(false);
      recognitionRef.current = null;
    }
  }, [SpeechRecognition, isListening, lang, onResult]);

  // Cleanup bei Unmount
  useEffect(() => () => stopListening(), [stopListening]);

  return { isListening, isSupported, hint, startListening, stopListening };
}
