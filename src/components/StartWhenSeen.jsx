/**
 * Ein Tab, der im Hintergrund lädt, startet die App erst, wenn man ihn ansieht. Sonst löste er den Tab ab, in dem gerade
 * gelernt wird (utils/activeTab.js). Meldet ein Browser nie „sichtbar“, führt der Knopf im Hinweis weiter.
 */
import { useEffect, useState } from 'react';
import { isWaitingInBackground } from '../utils/activeTab.js';
import InactiveTabNotice from './InactiveTabNotice.jsx';

export default function StartWhenSeen({ children }) {
  const [waiting, setWaiting] = useState(isWaitingInBackground);

  useEffect(() => {
    if (!waiting) return undefined;
    const check = () => setWaiting(isWaitingInBackground());
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    window.addEventListener('pageshow', check);
    check();
    return () => {
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
      window.removeEventListener('pageshow', check);
    };
  }, [waiting]);

  return waiting ? <InactiveTabNotice onContinue={() => setWaiting(false)} /> : children;
}
