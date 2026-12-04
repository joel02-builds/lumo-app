// Warme, nie-technische Fehlermeldung mit optionalem Retry und Ausstieg zur Übersicht.
import { isCalmNotice, offersRetry } from '../utils/calmNotice.js';

export default function ErrorBanner({ message, onRetry, onClose, onExit }) {
  return (
    <div className={isCalmNotice(message) ? 'error-banner error-banner--calm' : 'error-banner'} role="alert">
      <p>{message}</p>
      <div className="error-actions">
        {/* Nr. 23: bei Tagespause und Rate-Limit mit Minuten hilft ein sofortiger neuer Versuch nicht */}
        {onRetry && offersRetry(message) && (
          <button className="lumo-btn lumo-btn--primary" onClick={onRetry}>
            Nochmal versuchen
          </button>
        )}
        {onClose && (
          <button className="text-link" onClick={onClose}>
            Schließen
          </button>
        )}
        {onExit && (
          <button className="text-link" onClick={onExit}>
            Zur Übersicht
          </button>
        )}
      </div>
    </div>
  );
}
