/**
 * Steht im älteren Tab, wenn Lumo in einem zweiten geöffnet wurde (utils/activeTab.js). Der ältere speichert nichts mehr;
 * ohne diesen Hinweis lernte man dort weiter, und am Ende wäre es weg.
 */
import Button from './Button.jsx';
import LumoMascot from './LumoMascot.jsx';

export default function InactiveTabNotice({ onContinue }) {
  return (
    <main className="screen">
      <div className="screen-content">
        <LumoMascot state="idle" />
        <h1>Du hast Lumo in einem anderen Tab geöffnet.</h1>
        <p style={{ margin: 0, color: 'var(--text-secondary)' }}>
          Damit nichts durcheinanderkommt, geht es immer nur in einem weiter. Dein Stand ist gespeichert.
        </p>
        <Button onClick={onContinue}>Hier weitermachen</Button>
      </div>
    </main>
  );
}
