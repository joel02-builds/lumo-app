export const SUBJECT_COLORS = {
  biologie: '#4CAF82',
  chemie: '#E07B54',
  physik: '#5B8DEF',
  mathematik: '#9B6DFF',
  geschichte: '#C4924A',
  psychologie: '#E8719A',
  wirtschaft: '#4BBFBF',
  informatik: '#7EC8E3',
  sprachen: '#FFB347',
  medizin: '#FF6B6B',
  jura: '#8B9DC3',
  default: '#D4A843',
};

// Nr. 22: Namen für die Farbknöpfe (Screenreader) und Auswahl für NEUE Fächer ohne Rot (#FF6B6B).
// SUBJECT_COLORS bleibt unverändert: Gespeicherte Fächer (auch „Medizin“, das automatisch diese Farbe
// bekommt) behalten ihre Farbe.
export const COLOR_NAMES = {
  '#4CAF82': 'Grün', '#E07B54': 'Orange', '#5B8DEF': 'Blau', '#9B6DFF': 'Violett', '#C4924A': 'Braun',
  '#E8719A': 'Rosa', '#4BBFBF': 'Türkis', '#7EC8E3': 'Hellblau', '#FFB347': 'Apricot', '#FF6B6B': 'Rot',
  '#8B9DC3': 'Graublau', '#D4A843': 'Gold',
};
const PICKER_HIDDEN = new Set(['#FF6B6B']);

/** Farben für die Auswahl: ohne Standard und ohne Rot. [schlüssel, farbe] */
export function pickerColors() {
  return Object.entries(SUBJECT_COLORS).filter(([key, c]) => key !== 'default' && !PICKER_HIDDEN.has(c));
}

export function getSubjectColor(subject) {
  if (!subject) return SUBJECT_COLORS.default;
  const key = subject.toLowerCase().trim();
  return SUBJECT_COLORS[key] || SUBJECT_COLORS.default;
}

export function getBlockColor(block) {
  return block?.subject_color || getSubjectColor(block?.subject);
}
