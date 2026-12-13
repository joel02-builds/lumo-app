// SessionTimer – Zeit-Orientierung für Menschen mit Zeitblindheit
//
// Design-Prinzipien (ADHS-spezifisch):
// • Kein nackter Zähler: "04:32" ist bedeutungslos. Kontext macht Zeit greifbar.
// • Kein Countdown-Druck: Kein "noch X Minuten". Das erzeugt Anxiety.
// • Eigene Zeile unter dem Kopf: nie über „Pause“ (vorher fest oben rechts, überlappte bei 320–414 px)
// • Immer lesbar (kein Abdimmen per opacity); ab 20 Min. in Gold – sanfte Erinnerung ohne Blinken
// • Sprache statt Zahl: "kurz dabeigeblieben" > "00:03:41"
//
// Props:
//   seconds        – vergangene Sekunden (von SessionScreen)
//   totalCards     – Gesamtzahl Karten in diesem Block (optional)
//   completedCards – Nummer der Karte, die gerade dran ist (optional)

export default function SessionTimer({ seconds, totalCards, completedCards }) {
  const minutes = Math.floor(seconds / 60);

  // Menschenlesbare Zeit
  function getTimeLabel(min) {
    if (min < 1) return 'gerade gestartet';
    if (min === 1) return '1 Min.';
    if (min < 5) return `${min} Min.`;
    if (min < 60) return `${min} Min.`;
    const h = Math.floor(min / 60);
    const rest = min % 60;
    return rest === 0 ? `${h} Std.` : `${h} Std. ${rest} Min.`;
  }

  // Karten-Fortschritt: diskret, nur wenn verfügbar. `current` = Karte, die gerade dran ist (1-basiert);
  // 0 = kein Kartenteil (z. B. Gesamtblock) → nichts anzeigen.
  function getCardProgress(current, total) {
    if (!current || !total || total < 2 || current > total) return null;
    return `${current} von ${total}`;
  }

  const timeLabel = getTimeLabel(minutes);
  const cardProgress = getCardProgress(completedCards, totalCards);
  const isLong = minutes >= 20;

  // Kein aria-hidden: Zeit und Kartennummer stehen sonst nirgends als Text. Keine Live-Region,
  // damit ein Screenreader nicht jede Minute dazwischenredet.
  return (
    <div className="session-time-row">
      <span className={isLong ? 'session-time-row__long' : undefined}>
        {minutes < 1 ? 'gestartet' : `${timeLabel} dabei`}
      </span>
      {cardProgress && <span>Karte {cardProgress}</span>}
    </div>
  );
}
