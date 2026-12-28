// Der Mood-Check im FocusRitual kennt vier Lernzustände plus
// 'good' beim Überspringen. Der Karten-Prompt (server/prompts.js →
// getCardSystem) und CardLearningPhase kennen dagegen nur drei Stufen:
// good | okay | bad. Ohne diese Übersetzung landeten "müde", "gestresst" und
// "überfordert" im Standardzweig "fit und motiviert" – das Gegenteil dessen,
// was Lumo dem Nutzer im Ritual zusagt.
//
// Die Zuordnung folgt den Zusagen, die WarmupPhase anzeigt:
//   tired / overwhelmed → bad   („kurz und einfach“, „Schritt für Schritt“)
//   stressed            → okay  („Ich halte es übersichtlich“)
const SESSION_MOODS = {
  focused: 'good',
  good: 'good',
  stressed: 'okay',
  tired: 'bad',
  overwhelmed: 'bad',
};

export function toSessionMood(ritualMood) {
  return SESSION_MOODS[ritualMood] ?? null;
}
