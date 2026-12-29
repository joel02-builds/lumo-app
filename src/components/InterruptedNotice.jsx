// Die Seite wurde während der Analyse neu geladen (utils/analysisMark.js): sagen, was war und was jetzt zu tun ist.
export default function InterruptedNotice({ onClose }) {
  return (
    <div className="error-banner error-banner--calm" role="status">
      <p>Die Seite wurde neu geladen, darum ist die Analyse abgebrochen. Dein Material speichere ich nicht auf dem Gerät. Füge es bitte noch einmal hinzu.</p>
      <div className="error-actions">
        <button className="text-link" onClick={onClose}>
          Schließen
        </button>
      </div>
    </div>
  );
}
