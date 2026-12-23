/**
 * Stände, wie ältere App-Versionen sie gespeichert haben: Karten ohne Fach (projectId) und ohne Art (aspect), eine Zahl in
 * difficulty, eine Karte aus der Zeit vor FSRS, Fächer ohne eigenen Termin, Notizen in beiden alten Schemata.
 */
export const OLD_FORMS = ['ein-fach', 'zwei-faecher', 'luecke', 'nur-karten'];
const block = (m, i, status) => ({ id: i, title: `M${m} Block ${i}`, difficulty: 'mittel', estimatedMinutes: 5, content: `Inhalt M${m} Block ${i}`, subtopics: ['Teil'], subject: 'biologie', status,
  confidence: status === 'completed' ? 'unsicher' : null, goodPoints: [], uncertainPoints: [], ...(status === 'completed' ? { completedAt: '2026-12-20T09:00:00.000Z' } : {}) });
const CARDS = [
  { id: '1-0', concept: 'M1.1a', question: 'Frage zu M1.1a? (n0-0)', answer: 'A', hint: 'H', difficulty: 5.28261335, status: 'review', blockId: 1, blockTitle: 'M1 Block 1',
    fsrs: { due: '2027-01-08T08:00:00.000Z', stability: 6.51234, difficulty: 5.28261335, elapsed_days: 3, scheduled_days: 6, learning_steps: 0, reps: 2, lapses: 0, state: 2, last_review: '2027-01-02T08:00:00.000Z' }, nextReview: '2027-01-08T08:00:00.000Z', lastReviewed: '2027-01-02T08:00:00.000Z' },
  { id: '1-1', concept: 'M1.1b', question: 'Frage zu M1.1b? (n0-1)', answer: 'A', hint: 'H', difficulty: 7.4, easeFactor: 2.5, interval: 6, repetitions: 2, nextReview: '2027-01-09T00:00:00.000Z', status: 'review', blockId: 1, blockTitle: 'M1 Block 1' },
];
const saved = (id, m, k, blocks, goalType = 'understand') => ({ id, topic: `Fach M${m} #${k}.`, goalType, blocks, recommendedOrder: blocks.map((b) => b.id), subject: 'biologie', subjectColor: '#8FB8A8', examResult: null, examResultAskedAt: null, savedAt: '2026-12-20T09:05:00.000Z' });
const NOTES = { lumo_notes: JSON.stringify({ 1: 'Alte Blocknotiz' }), 'lumo_note_1_M1.1a': 'Alte Kartennotiz' };

/** @returns gespeicherter Stand, Notiz-Schlüssel und was das Merkbuch darüber wissen muss */
export function oldState(form) {
  const one = [block(1, 1, 'completed'), block(1, 2, 'not-started')]; const two = [block(2, 1, 'completed')]; const open = [block(2, 1, 'not-started')];
  const subject = (m, n, done, extra = {}) => ({ m, n, date: '', goal: 'understand', sprint: false, done, deleted: false, ...extra });
  const base = { projectName: '', materialName: '', goalType: null, goalDate: '', sprintMode: false, blocks: [], recommendedOrder: [], subjectColor: null, learningStyle: null, subjectHistory: [], projects: [], activeProjectId: null, examResult: null, examResultAskedAt: null, blocksAnalyzedTotal: 4, sessionsTotal: 2, flashcards: CARDS };
  const forms = {
    // Ein Fach, das nie unter „Meine Fächer“ gespeichert wurde: noch ohne Nummer
    'ein-fach': [{ projectName: 'Fach M1 #1.', goalType: 'understand', blocks: one, recommendedOrder: [1, 2] }, { 1: subject(1, 2, ['M1 Block 1']) }],
    // Zwei Fächer; der Termin steht nur am Stand und gehört zum offenen Fach
    'zwei-faecher': [{ projectName: 'Fach M1 #1.', goalType: 'exam', goalDate: '2027-02-20', blocks: one, recommendedOrder: [1, 2], activeProjectId: '1700000000001', projects: [saved('1700000000001', 1, 1, one, 'exam'), saved('1700000000002', 2, 2, two)] },
      { 1: subject(1, 2, ['M1 Block 1'], { date: '2027-02-20', goal: 'exam' }), 2: subject(2, 1, ['M2 Block 1']) }],
    // Altes Onboarding-Problem: Die Nummer zeigt noch auf Fach 1, vorne liegt schon neues Material
    luecke: [{ projectName: 'Fach M1 #2.', goalType: 'understand', blocks: one, recommendedOrder: [1, 2], activeProjectId: '1700000000001', projects: [saved('1700000000001', 2, 1, open)] },
      { 1: subject(2, 1, []), 2: subject(1, 2, ['M1 Block 1']) }],
    // Letztes Fach gelöscht: nur Karten und Zähler sind übrig
    'nur-karten': [{}, {}],
  };
  const [extra, subjects] = forms[form];
  const cards = Object.fromEntries(CARDS.map((c) => [c.id, { k: null, old: true, reps: 2, maybe: 0, question: c.question }]));
  return structuredClone({ state: { ...base, ...extra }, subjects, cards, notes: NOTES, noteTexts: ['Alte Blocknotiz', 'Alte Kartennotiz'] });
}
