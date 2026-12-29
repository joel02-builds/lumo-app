// Die Seite wurde neu geladen, während eine Analyse lief (utils/analysisJob.js): sagen, was war und was jetzt zu tun ist.
//   gone:     Das Ergebnis ließ sich nicht mehr abholen (zu lange weg, Neustart des Servers, noch gar nicht angekommen).
//   material: Zurück im Formular, das nach einem Neuladen leer ist.
const KEEPS_NOTHING = 'Dein Material speichere ich nicht auf dem Gerät. Füge es bitte noch einmal hinzu.';
const TEXTS = {
  gone: `Das Ergebnis deiner Analyse ist leider nicht mehr da, ich hebe es nur kurz auf. ${KEEPS_NOTHING}`,
  material: `Die Seite wurde neu geladen. ${KEEPS_NOTHING}`,
};

export default function InterruptedNotice({ kind, onClose }) {
  return (
    <div className="error-banner error-banner--calm" role="status">
      <p>{TEXTS[kind]}</p>
      <div className="error-actions">
        <button className="text-link" onClick={onClose}>
          Schließen
        </button>
      </div>
    </div>
  );
}
