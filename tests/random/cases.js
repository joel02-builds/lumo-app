/**
 * Gezielte Abläufe zu Fehlern, die der Zufallstester im Dezember 2026 auf main (85429a0) gefunden oder bestätigt hat.
 * `open: true` heißt: Der Fehler ist noch da. random-tester.test.js prüft beides: Ein offener Fall muss seine Regel noch
 * verletzen (sonst ist der Tester zu schwach geworden), ein behobener darf es nicht mehr. Der Zufallslauf darf nur Regeln
 * verletzen, die bei einem offenen Fall stehen (`rule`, dazu `also`: gleiche Ursache, andere sichtbare Folge).
 * `part` ist der Teil des Sprints, der den Fall behebt.
 */
const seeded = (seed, steps) => steps.map((s, i) => ({ seed: seed * 100 + i, ...s })); // Zeiten hängen am Startwert
const consent = { op: 'einwilligung', an: true };
const subject = (m, n = 1, extra = {}) => ({ op: 'fach', m, n, then: 'ansehen', ...extra });
const finish = (b, extra = {}) => ({ op: 'pruefen', b, qs: [2, 2], unsicher: true, ...extra }); // Block abschließen, mit Lücken: gibt drei Karten
const wait = (ms) => ({ op: 'warten', ms });
const net = (mode) => ({ op: 'netz', mode });
const reload = { op: 'neuladen' };
const rate = (q, b = 0) => ({ op: 'karte', q, b });
const tab = (i) => ({ op: 'tab', hinten: false, ...(i === undefined ? {} : { i }) }); // ohne i: zweiten Tab öffnen
const analyse = (stoer, more) => ({ op: 'analyse', m: 1, n: 1, stoer, ...more }); // stoer: [[was, ms], …]
const store = (mode, more) => ({ op: 'speicher', mode, ...more });
const review = (q) => ({ op: 'karteikarten', n: 3, q }); // alle drei Karten aus withCards
const clock = (days) => ({ op: 'uhr', ms: days * 864e5 }); // so weit geht die Uhr des Geräts ab jetzt falsch
const withCards = [subject(1), finish(0), wait(20000)];
const deleteOnServer = { op: 'stoebern', knoepfe: ['Einstellungen öffnen', /^Serverdaten löschen/, 1000, 'Ja, löschen', 3000] };

// Zwei Fächer mit derselben Blocknummer: Während die Karten für das zweite entstehen, wird das erste geöffnet.
const leaveWhileLoading = seeded(2, [subject(1), subject(2), net('langsam'), { op: 'warteseite', b: 0, mood: 'Überspringen – einfach starten', dann: 'zurueck', ms: 60 }, { op: 'wechseln', i: 0 }, wait(40000)]);

const RENAMED_GAP = [
  {"op": "alt", "seed": 532711133, "form": "luecke"},
  {"op": "einwilligung", "seed": 892714037, "an": true},
  {"op": "tab", "seed": 468249378, "i": 0},
  {"op": "geraetLeer", "seed": 83014605, "knopf": false},
  {"op": "einwilligung", "seed": 491884619, "an": true},
  {"op": "netz", "seed": 661054094, "mode": "429"},
  {"op": "umbenennen", "seed": 513525168, "name": "Name 125848", "seite": false},
  {"op": "tab", "seed": 175593971, "i": 0},
  {"op": "fach", "seed": 813434642, "m": 3, "n": 1, "then": "nichts"},
];
const DELETED_GAP = [
  {"op": "alt", "seed": 974520253, "form": "luecke"},
  {"op": "einwilligung", "seed": 696851840, "an": true},
  {"op": "tab", "seed": 555611653, "i": 0},
  {"op": "netz", "seed": 318814187, "mode": "offline"},
  {"op": "pruefen", "seed": 139089323, "b": 0, "qs": [2, 1], "unsicher": true},
  {"op": "tabZu", "seed": 298397413},
  {"op": "fachLoeschen", "seed": 194963327, "i": 3},
];

export const CASES = [
  // Teil 2: Bewertungen sofort sichern
  { open: false, part: 2, rule: 'bewertung-verloren', name: 'Neuladen mitten in den Karten', steps: seeded(1, [...withCards, rate(1), reload]) },
  { open: false, part: 2, rule: 'bewertung-verloren', name: '„frei nachfragen“ mitten in den Karten', steps: seeded(1, [...withCards, rate(1), { op: 'fragen', b: 0 }]) },
  { open: false, part: 2, rule: 'bewertung-verloren', name: 'Pause mitten in den Karten', steps: seeded(1, [...withCards, rate(1), { op: 'pause' }]) },

  // Teil 3: Löschen gilt, Abgleich
  { open: false, part: 3, rule: 'fach-zurueck', also: ['karte-des-fachs-zurueck', 'server-ungleich'], name: 'Fach gelöscht, bevor der Server geantwortet hat', steps: seeded(1, [consent, subject(2), finish(0), wait(20000), net('langsam'), reload, { op: 'fachLoeschen', i: 0 }]) },
  { open: false, part: 3, rule: 'karte-zurueck', name: 'Karte offline gelöscht', steps: seeded(1, [consent, ...withCards, net('offline'), reload, { op: 'karteLoeschen' }]) },
  { open: false, part: 3, rule: 'karte-zurueck', name: 'Zwei Sicherungen überholen sich', steps: seeded(16, [consent, subject(1), finish(0), wait(30000), { op: 'karteikarten', n: 1, q: 0 }, net('langsam'), wait(2100), { op: 'karteLoeschen' }, wait(30000)]) },
  { open: false, part: 3, rule: 'zaehler', name: 'Einziges Fach vor der Server-Antwort gelöscht: Sitzungszähler fällt', steps: seeded(1, [consent, subject(2), finish(0), net('langsam'), reload, { op: 'fachLoeschen', i: 0 }]) },
  { open: false, part: 3, rule: 'ergebnis', name: 'Älterer Server-Stand löscht das Prüfungsergebnis', steps: seeded(1, [consent, subject(1, 1, { date: '2027-01-20', then: 'neu' }), finish(0, { unsicher: false }), wait(6000), net('langsam'), reload, { op: 'ergebnis', note: 'Gut' }, wait(30000)]) },
  { open: false, part: 3, rule: 'block-veraendert', name: 'Älterer Server-Stand ersetzt das neue Ergebnis eines wiederholten Blocks', steps: seeded(2, [consent, subject(2, 2), finish(1, { unsicher: false }), finish(1), reload, reload]) },
  { open: false, part: 3, rule: 'fach-weg', name: 'Gleiches Material in zwei Fächern', steps: seeded(1, [consent, subject(1, 2), subject(1, 1, { then: 'nichts' }), reload]) },
  { open: false, part: 3, rule: 'block-offen', also: ['karte-weg'], name: 'IndexedDB nicht lesbar, aber beschreibbar', steps: seeded(1, [subject(1, 2), { op: 'speicher', mode: 'voll' }, finish(0), wait(20000), { op: 'speicher', mode: 'lesefehler' }, reload]) },
  { open: false, part: 3, rule: 'karte-zurueck', also: ['reihenfolge'], name: 'Karte gelöscht, während localStorage voll ist', steps: seeded(1, [...withCards, { op: 'speicher', mode: 'voll' }, { op: 'karteLoeschen' }]) },
  { open: false, part: 3, rule: 'server-nach-loeschen', name: '„Serverdaten löschen“ und eine Sicherung unterwegs', steps: seeded(2, [consent, subject(1, 2), net('langsam'), { op: 'einwilligung', an: false }]) },
  { open: false, part: 3, rule: 'fortschritt-fremd', also: ['bewertung-doppelt', 'karte-weg'], name: 'Späte KI-Antwort überschreibt ein eingespieltes Backup', steps: seeded(1, [subject(1), { op: 'backup' }, finish(0, { qs: [2, 0] }), { op: 'importieren', form: 'neu' }]) },
  { open: false, part: 3, rule: 'block-offen', name: 'Backup bei vollem localStorage enthält einen alten Stand', steps: seeded(1, [{ op: 'speicher', mode: 'voll' }, subject(1), finish(0), wait(20000), { op: 'backup' }, { op: 'importieren', form: 'neu' }]) },
  { open: false, part: 3, rule: 'karte-zurueck', also: ['fach-zurueck', 'karte-des-fachs-zurueck', 'zaehler', 'reihenfolge'], name: 'Karte in einem Tab gelöscht, der andere bringt sie zurück', steps: seeded(1, [...withCards, tab(), tab(0), { op: 'lernen', b: 0 }, tab(1), { op: 'karteLoeschen' }, tab(0), { op: 'karteikarten', n: 2, q: 2 }]) },
  { open: false, part: 3, rule: 'fach-zurueck', name: 'Frisch analysiertes Fach gesichert, dann offline gelöscht', steps: seeded(1, [consent, subject(3, 1, { then: 'nichts' }), wait(3000), net('offline'), reload, { op: 'fachLoeschen', i: 0 }]) },
  { open: false, part: 3, rule: 'fortschritt-fremd', name: 'Gleiches Material frisch analysiert, localStorage voll, neu geladen', steps: seeded(1, [consent, subject(2, 2), finish(0), { op: 'speicher', mode: 'voll' }, wait(30000), subject(2, 2, { then: 'nichts' }), reload]) },

  // Teil 4: nur ein aktiver Tab
  { open: false, part: 4, rule: 'fortschritt-fremd', also: ['block-fremd', 'block-offen', 'karte-falsches-fach', 'karte-weg', 'fach-weg', 'termin'], name: 'Lerneinheit landet im Fach des anderen Tabs', steps: seeded(1, [subject(3, 1, { then: 'starten' }), tab(), subject(2), tab(0), finish(0)]) },
  { open: false, part: 4, rule: 'block-veraendert', also: ['karte-veraendert', 'bewertung-doppelt', 'bewertung-verloren'], name: 'Pausen-Merker geht im anderen Tab verloren', steps: seeded(1, [subject(1, 2), finish(0), wait(9000), { op: 'lernen', b: 1 }, tab(), rate(2, 1), rate(2, 1), { op: 'pause' }, tab(0), { op: 'karteikarten', n: 1, q: 2 }, wait(6000)]) },
  { open: false, part: 4, rule: 'fach-weg', also: ['block-fremd'], name: 'Ein Tab wartet im Formular und benennt danach das Fach des anderen um', steps: seeded(1, [tab(), subject(2, 1, { then: 'starten' }), { op: 'tabZu' }, subject(3, 1, { then: 'abbrechen' })]) },
  { open: false, part: 4, rule: 'bewertung-verloren', name: 'Der zweite Tab überschreibt die Karten, die der erste gerade bekommen hat', steps: seeded(1, [subject(3), finish(0), { op: 'pause' }, tab(), rate(2)]) },
  { open: false, part: 4, rule: 'karte-weg', name: 'Späte Karten aus dem ersten Tab verschwinden wieder', steps: seeded(1, [consent, subject(2, 1, { then: 'starten' }), finish(0), { op: 'karteLoeschen' }, tab(), { op: 'notiz', b: 0, text: 'Notiz', chat: false }, { op: 'wechseln', i: 0 }]) },
  { open: false, part: 4, rule: 'zaehler', also: ['karte-veraendert'], name: 'Fach in einem Tab gelöscht, der andere setzt den Sitzungszähler zurück', steps: seeded(1, [{ op: 'alt', form: 'zwei-faecher' }, consent, rate(3), tab(), finish(1, { qs: [2, 1] }), { op: 'fachLoeschen', i: 2 }, tab(0), { op: 'karteLoeschen' }]) },

  // Teil 5: alles hängt am Fach
  { open: false, part: 5, rule: 'notiz-verloren', name: '„Neues Fach“ löscht die Notizen', steps: seeded(1, [subject(1), { op: 'notiz', b: 0, text: 'Meine Notiz', chat: true }, subject(2, 1, { then: 'nichts' })]) },
  { open: false, part: 5, rule: 'notiz-fremd', name: 'Notiz erscheint im anderen Fach unter derselben Blocknummer', steps: seeded(1, [subject(2, 2, { then: 'nichts' }), subject(3, 2), { op: 'notiz', b: 1, text: 'Meine Notiz', chat: true }, { op: 'wechseln', i: 0 }, { op: 'notiz', b: 1, text: 'Andere Notiz', chat: true }]) },
  { open: false, part: 5, rule: 'notiz-verloren', name: 'Notiz der ersten Karte wird nicht wieder angezeigt', steps: seeded(1, [subject(1), { op: 'notiz', b: 0, text: 'Meine Notiz' }, reload, { op: 'notiz', b: 0, text: 'Andere Notiz' }]) },
  { open: false, part: 5, rule: 'termin', name: 'Fachwechsel übernimmt den Termin des anderen Fachs', steps: seeded(1, [subject(1), subject(2, 1, { date: '2027-05-01' }), { op: 'wechseln', i: 0 }]) },
  { open: false, part: 5, rule: 'fach-weg', name: '„Neu analysieren“ abgebrochen, danach „+ Neues Fach“', steps: seeded(1, [subject(1, 1, { then: 'ansehen' }), reload, subject(2, 2, { then: 'neu', cut: 6 }), subject(3)]) },
  { open: false, part: 5, rule: 'fach-weg', name: 'Alter Stand: Nummer zeigt auf ein anderes Fach ohne erledigten Block', steps: seeded(1, [{ op: 'alt', form: 'luecke' }, { op: 'wechseln', i: 1 }]) },

  // Teil 6: Gegenprüfung durch einen zweiten, unbeteiligten Prüfer
  { open: false, part: 6, rule: 'fach-weg', name: '„+ Neues Fach“, „Zurück“, nochmal „+ Neues Fach“: Der Speicher ist leer', steps: seeded(1, [subject(1, 2), finish(0), subject(2), { op: 'stoebern', knoepfe: ['lumo', 'Andere Fächer', '+ Neues Fach', 'Zurück', '+ Neues Fach'] }]) },
  { open: false, part: 6, rule: 'fach-weg', name: '„Neues Fach starten“ in der Übersicht, „Zurück“, weiterlernen, nochmal und ein neues Fach anlegen', steps: seeded(1, [consent, subject(1, 2), finish(0), wait(20000), { op: 'stoebern', knoepfe: ['lumo', 'Neues Fach starten', 'Zurück'] }, finish(1), wait(20000), { op: 'stoebern', knoepfe: ['lumo', 'Neues Fach starten', 'Zurück', 'Neues Fach starten'] }, reload, subject(2), wait(8000)]) },
  { open: false, part: 6, rule: 'fach-weg', name: '„Neu analysieren“ scheitert, „Zurück“, „+ Neues Fach“: Die erste Analyse ist weg', steps: seeded(1, [subject(1), subject(2, 1, { then: 'nichts' }), { op: 'ki', mode: 'fehler' }, { op: 'stoebern', knoepfe: ['Neu analysieren', 9000, '← Zurück', '+ Neues Fach'] }]) },
  { open: false, part: 6, rule: 'server-ungleich', also: ['block-offen', 'karte-weg'], name: 'Backup vor der Einwilligung eingespielt: Der Server lehnt danach jede Sicherung ab', steps: seeded(1, [consent, subject(1, 2), { op: 'backup' }, finish(0), wait(20000), { op: 'geraetLeer' }, subject(3), { op: 'importieren', form: 'neu' }, consent, wait(30000)]) },
  { open: false, part: 6, rule: 'fach-weg', name: 'Fach kommt vom Server, während die Übersicht „Noch keine Fächer“ zeigt: „Erstes Fach starten“ verwirft es', steps: seeded(1, [consent, subject(1), wait(8000), { op: 'geraetLeer' }, subject(2), { op: 'fachLoeschen', i: 0 }, consent, wait(5000), { op: 'stoebern', knoepfe: ['Erstes Fach starten →'] }]) },
  { open: false, part: 6, rule: 'block-offen', name: 'Fortschritt kommt vom Server, während die Übersicht offen ist: „Weiter lernen“ lädt die ältere Kopie des Fachs', steps: seeded(1, [consent, subject(1, 3, { n: 2 }), subject(2, 4), { op: 'wechseln', i: 0 }, finish(0), wait(20000), { op: 'geraetLeer' }, subject(3), { op: 'fachLoeschen', i: 0 }, consent, wait(5000), { op: 'wechseln', i: 0 }]) },
  { open: false, part: 6, rule: 'bewertung-verloren', name: 'Der Server antwortet mitten in den Karten, dann über den Schriftzug hinaus: Die Übernahme überschreibt die Bewertung', steps: seeded(1, [consent, subject(1), wait(8000), { op: 'geraetLeer' }, subject(2), finish(0), wait(20000), rate(1), consent, { op: 'stoebern', knoepfe: ['lumo', 3000] }]) },
  { open: false, part: 6, rule: 'fach-weg', name: 'Allererstes Fach: „Neu analysieren“ verlassen, zurück ins Formular, anderes Material: Es ersetzt das erste Fach', steps: seeded(1, [subject(1, 2, { then: 'neu', cut: 3 }), { op: 'stoebern', knoepfe: ['lumo', '← Zurück'] }, subject(2, 2)]) },

  // Teil 7: zweite Gegenprüfung – die Uhr des Geräts geht falsch, oder IndexedDB antwortet nie
  ...['haengt', 'lesefehler'].map((mode) => ({ open: false, part: 7, rule: 'block-veraendert', name: `Block wiederholt, während localStorage voll ist, dann noch einmal bei nachgehender Uhr, während IndexedDB ausfällt (${mode}): Das ältere Ergebnis kommt zurück`,
    steps: seeded(1, [subject(2), finish(0), wait(4000), { op: 'speicher', mode: 'voll', neu: true }, finish(0, { unsicher: false }), wait(4000), clock(-3), { op: 'speicher', mode, neu: true }, finish(0), wait(6000), { op: 'speicher', mode: 'ok', neu: true }, wait(9000)]) })),
  { open: false, part: 7, rule: 'block-veraendert', name: 'dasselbe mit Einwilligung: Beide Speicher haben das neue Ergebnis, aber der Server bringt das ältere zurück',
    steps: seeded(1, [consent, subject(1), store('voll'), finish(1, { qs: [2, 0] }), tab(1), store('haengt', { neu: true, kurz: true }), clock(-1 / 24), finish(0, { unsicher: false })]) },
  { open: false, part: 7, rule: 'bewertung-verloren', name: 'Karte in beiden Gerätespeichern wiederholt und dadurch gemeistert, bevor eine offene Runde nachgeholt wird: Deren Tipp fehlt',
    steps: seeded(1, [subject(2), finish(0, { qs: [2] }), wait(20000), store('voll'), finish(1, { qs: [2, 0] }), clock(400), store('haengt', { neu: true }), review(2), store('voll'), rate(2), store('lesefehler', { neu: true, kurz: true })]) },
  { open: false, part: 7, rule: 'bewertung-doppelt', name: 'Karte ohne IndexedDB erst als Karteikarte, dann in der Runde bewertet, zwei Tabs führen die Speicher nacheinander zusammen: Eine Bewertung zählt zweimal',
    steps: seeded(1, [subject(1), finish(0, { qs: [2] }), wait(20000), store('voll'), store('lesefehler', { neu: true }), review(2), rate(1), store('traege'), tab(1), store('voll', { neu: true, kurz: true }), tab(0), rate(3)]) },
  ...[0, -400].map((days) => ({ open: false, part: 7, rule: 'fach-zurueck', also: ['fach-weg'], name: `Altes Fach ohne Nummer gelöscht, während IndexedDB hängt${days ? ' und die Uhr nachgeht' : ''}: Es kommt zurück und verdrängt ein neues aus demselben Material`,
    steps: seeded(1, [{ op: 'alt', form: 'ein-fach' }, { op: 'speicher', mode: 'haengt', neu: true }, clock(days), { op: 'fachLoeschen', i: 0 }, subject(1, 2), { op: 'speicher', mode: 'ok', neu: true }, wait(3000), reload]) })),
  { open: false, part: 7, rule: 'bewertung-verloren', also: ['karte-veraendert', 'block-veraendert'], name: 'Uhr zurückgestellt, dann eine schon wiederholte Karte bewertet: Ihr Lernstand beginnt bei null', steps: seeded(1, [...withCards, finish(0), clock(-3), finish(0)]) },
  { open: false, part: 7, rule: 'bewertung-verloren', name: 'Karten entstanden bei vorgehender Uhr: Nach dem Neuladen zählt die Bewertung nicht', steps: seeded(1, [clock(400), ...withCards, clock(0), rate(1), reload]) },
  { open: false, part: 7, rule: 'bewertung-verloren', name: 'Bewertet, während die Uhr nachging, dann richtig gestellt und neu geladen', steps: seeded(1, [...withCards, clock(-3), rate(1), clock(0), reload]) },
  { open: false, part: 7, rule: 'fach-weg', also: ['karte-weg'], name: 'Backup vor der Einwilligung eingespielt, der Server kennt eine Löschmarkierung aus der Zukunft', steps: seeded(1, [consent, clock(400), ...withCards, { op: 'backup' }, { op: 'fachLoeschen', i: 0 }, wait(30000), clock(0), { op: 'geraetLeer' }, subject(3), { op: 'importieren', form: 'neu' }, consent, wait(30000)]) },
  { open: false, part: 7, rule: 'fach-weg', also: ['karte-weg'], name: 'dasselbe, aber die Uhr geht beim Einspielen nach', steps: seeded(1, [consent, ...withCards, { op: 'backup' }, { op: 'fachLoeschen', i: 0 }, wait(30000), clock(-400), { op: 'geraetLeer' }, subject(3), { op: 'importieren', form: 'neu' }, consent, wait(30000)]) },
  { open: false, part: 7, rule: 'server-ungleich', name: 'Einwilligung und sofort Backup: Der Server wirft einen Teil davon weg', steps: seeded(1, [consent, clock(400), ...withCards, { op: 'backup' }, { op: 'fachLoeschen', i: 0 }, wait(30000), clock(0), { op: 'geraetLeer' }, subject(3), net('langsam'), consent, { op: 'importieren', form: 'neu' }, net('ok'), wait(30000), reload, wait(30000)]) },
  { open: false, part: 7, rule: 'block-veraendert', name: 'Uhr zurückgestellt, dann einen Block wiederholt: Beim Zusammenführen kommt sein altes Ergebnis zurück', steps: seeded(1, [...withCards, clock(-400), store('lesefehler', { neu: true }), finish(0, { unsicher: false }), store('ok'), reload]) },
  { open: false, part: 7, rule: 'fach-weg', name: 'IndexedDB antwortet nie: Das neue Fach ist beim nächsten Start weg', steps: seeded(1, [subject(1, 2), { op: 'speicher', mode: 'haengt' }, reload, subject(2), wait(6000)]) },
  { open: false, part: 7, rule: 'block-offen', also: ['fach-zurueck', 'zaehler', 'karte-weg', 'block-veraendert'], name: 'IndexedDB antwortet beim Einspielen eines Backups nicht: Die App wartet für immer und speichert nichts mehr', steps: seeded(1, [subject(1, 2), { op: 'backup' }, finish(0), { op: 'speicher', mode: 'haengt' }, { op: 'importieren', form: 'neu' }, finish(1)]) },
  // … oder beide Speicher fallen nacheinander aus: Erst steht der neueste Stand nur in IndexedDB, dann lernt eine Seite ohne ihn weiter.
  { open: false, part: 7, rule: 'bewertung-verloren', name: 'localStorage voll, dann IndexedDB nicht lesbar: dieselbe Karteikarte in beiden Hälften bewertet', steps: seeded(1, [...withCards, store('voll'), review(2), store('lesefehler', { neu: true }), review(2), store('ok'), reload]) },
  { open: false, part: 7, rule: 'bewertung-verloren', name: 'dasselbe mit Lernkarten: In jeder Hälfte eine Runde, die zweite endet mit einem Absturz', steps: seeded(1, [...withCards, store('voll'), rate(2), { op: 'pause' }, store('lesefehler', { neu: true }), rate(3), { op: 'neuladen', crash: true }, store('ok'), reload]) },
  { open: false, part: 7, rule: 'bewertung-verloren', name: 'dasselbe, aber die Seite ist wieder zu, bevor feststeht, dass IndexedDB nicht antwortet', steps: seeded(1, [...withCards, store('voll'), review(2), store('haengt'), { op: 'neuladen', kurz: true }, { ...review(2), n: 1 }, store('ok', { neu: true })]) },
  { open: false, part: 7, rule: 'bewertung-verloren', name: 'dasselbe zweimal hintereinander, dazwischen ist localStorage weiter voll', steps: seeded(1, [...withCards, store('voll'), review(2), store('lesefehler', { neu: true }), review(2), store('voll', { neu: true }), review(2), store('lesefehler', { neu: true }), review(2), store('ok'), reload]) },
  { open: false, part: 7, rule: 'bewertung-doppelt', also: ['bewertung-verloren'], name: 'Eine offene Runde steht in beiden Speichern, und jede Hälfte holt sie nach: Sie zählt einmal', steps: seeded(1, [...withCards, rate(2), store('voll'), { op: 'pause' }, store('lesefehler', { neu: true }), review(1), store('ok'), reload]) },
  { open: false, part: 7, rule: 'bewertung-doppelt', name: 'Zwei Tabs, beide ohne IndexedDB: Der zweite holt die offene Runde nach, dann geht sie im ersten weiter', steps: seeded(1, [...withCards, store('haengt', { neu: true }), rate(1), tab(), wait(6000), tab(0), { op: 'pause' }, store('ok'), reload]) },
  { open: false, part: 7, rule: 'bewertung-doppelt', name: 'dasselbe, aber der zweite Tab kann IndexedDB wieder lesen und führt zusammen', steps: seeded(1, [...withCards, store('lesefehler', { neu: true }), rate(1), store('ok'), tab(), wait(6000), tab(0), { op: 'pause' }, wait(3000)]) },
  { open: false, part: 7, rule: 'bewertung-verloren', name: 'Zweimal ohne IndexedDB, dazwischen mitten in der Runde neu geladen: Die Karte ist schon wiederholt, bevor die Runde nachgeholt ist', steps: seeded(1, [...withCards, store('lesefehler', { neu: true }), rate(1), store('haengt', { neu: true, kurz: true }), review(2)]) },
  { open: false, part: 7, rule: 'bewertung-verloren', name: 'Mitten in der Runde neu geladen, IndexedDB antwortet langsam: Auch da ist die Karte vorher wiederholt', steps: seeded(4, [...withCards, rate(1), store('traege', { neu: true, kurz: true }), review(2)]) },
  // … oder IndexedDB ging nur beim Start nicht. Läuft danach localStorage voll, ist sie der einzige Ort für alles Neue.
  { open: false, part: 7, rule: 'fach-weg', also: ['karte-weg', 'karte-des-fachs-zurueck', 'zaehler', 'reihenfolge'], name: 'IndexedDB beim Start nicht lesbar und gleich wieder da, dann ist localStorage voll: Alles danach Gelernte ist beim nächsten Start weg', steps: seeded(1, [...withCards, store('lesefehler', { neu: true }), store('voll'), subject(2), finish(0), wait(20000), reload]) },
  { open: false, part: 7, rule: 'fach-weg', also: ['karte-weg', 'block-offen', 'bewertung-verloren', 'zaehler', 'reihenfolge'], name: 'dasselbe, und in IndexedDB steht schon etwas, das diese Seite nicht kennt: Beides bleibt', steps: seeded(1, [...withCards, store('voll'), subject(3, 2), finish(0), wait(20000), store('haengt', { neu: true }), store('voll'), review(2), subject(2), finish(0), wait(20000), reload]) },
  { open: false, part: 7, rule: 'bewertung-verloren', also: ['bewertung-doppelt'], name: 'dasselbe mitten in einer Kartenrunde, die mit einem Absturz endet', steps: seeded(1, [...withCards, store('voll'), review(2), store('lesefehler', { neu: true }), store('voll'), rate(2), { op: 'neuladen', crash: true }, store('ok'), reload]) },
  { open: false, part: 7, rule: 'fach-weg', also: ['karte-weg', 'block-offen', 'reihenfolge'], name: 'Das Backup aus dem Hinweis „kann nichts speichern“ enthält nur eine der beiden Hälften', steps: seeded(1, [...withCards, store('voll'), subject(3, 2), finish(0), wait(20000), store('lesefehler', { neu: true }), store('voll'), review(2), store('voll', { idb: 'gesperrt' }), finish(0), wait(6000), { op: 'backup' }, store('ok'), { op: 'importieren', form: 'neu' }, reload]) },
  { open: false, part: 7, rule: 'block-offen', also: ['karte-weg', 'zaehler'], name: 'Beide Speicher gehen eine Weile nicht, dann ist IndexedDB wieder da: Die nächste Änderung sichert alles nach', steps: seeded(1, [subject(1, 2), store('voll', { neu: true, idb: 'gesperrt' }), finish(0), wait(12000), store('voll'), subject(2), reload]) },
  { open: false, part: 7, rule: 'block-offen', also: ['karte-weg', 'zaehler'], name: 'dasselbe, aber danach ändert sich nichts mehr: Die Seite sichert von selbst nach', steps: seeded(1, [subject(1, 2), store('voll', { neu: true, idb: 'gesperrt' }), finish(0), wait(12000), store('voll'), wait(12000), reload]) },
  { open: false, part: 7, rule: 'block-offen', also: ['karte-weg', 'zaehler'], name: '… auch wenn nur localStorage wieder Platz hat und IndexedDB weiter hängt', steps: seeded(1, [subject(1, 2), store('voll', { neu: true, idb: 'haengt' }), finish(0), wait(12000), store('haengt'), wait(14000), reload]) },
  { open: false, part: 7, rule: 'karte-zurueck', name: 'localStorage voll, Karte gelöscht, und die Seite geht gleich danach zu', steps: seeded(1, [...withCards, store('voll'), { op: 'karteLoeschen' }, reload]) },
  { open: false, part: 7, rule: 'bewertung-verloren', name: 'Der erste Tab konnte IndexedDB nicht lesen, der zweite legt beide Hälften zusammen, und bevor das gesichert ist, geht es im ersten weiter', steps: seeded(1, [...withCards, store('voll', { neu: true }), rate(2), store('lesefehler', { neu: true }), store('traege'), rate(1), tab(), tab(0), review(2)]) },
  { open: false, part: 7, rule: 'bewertung-verloren', name: 'IndexedDB war nur beim Start nicht lesbar: Im Backup aus den Einstellungen fehlt eine Hälfte, eingespielt ist sie weg', steps: seeded(1, [...withCards, store('voll'), review(2), store('lesefehler', { neu: true }), store('ok'), { op: 'backup' }, { op: 'importieren', form: 'neu' }, reload]) },
  { open: false, part: 7, rule: 'block-offen', also: ['fortschritt-fremd'], name: 'Der neueste Stand steht nur in IndexedDB, dort ist ein anderes Fach offen, und sie antwortet erst mitten in der Sitzung', steps: seeded(1, [subject(1, 2), subject(2, 2), wait(20000), store('voll'), { op: 'wechseln', i: 0 }, store('traege', { neu: true, kurz: true }), finish(0)]) },
  { open: false, part: 7, rule: 'block-offen', also: ['block-fremd', 'fach-weg', 'karte-weg'], name: 'IndexedDB antwortet erst, wenn schon ein neues Fach entsteht: Es setzt sich auf das alte, und dessen erledigter Block ist weg', steps: seeded(1, [subject(1, 2), finish(0), wait(20000), store('traege', { neu: true, kurz: true }), subject(2, 2), wait(9000)]) },
  { open: false, part: 7, rule: 'ohne-einwilligung', name: '„Serverdaten löschen“ bei „Nur lokal“: Der Server legt dafür einen Nutzer an und setzt ein Cookie', steps: seeded(1, [{ op: 'einwilligung', an: false }, subject(1), deleteOnServer]) },

  // „Schneller anfangen“: Die Karten entstehen schon ab dem Tipp auf die Stimmung
  { open: false, part: 8, rule: 'lernkarte', name: 'Warteseite verlassen und ein anderes Fach mit derselben Blocknummer geöffnet: Die späten Karten landen nirgends', steps: leaveWhileLoading },
  { open: false, part: 8, rule: 'lernkarte', name: 'Fehler auf der Warteseite, „Nochmal versuchen“, neu laden', steps: seeded(1, [subject(1), { op: 'ki', mode: 'fehler' }, { op: 'warteseite', b: 0, mood: /Müde/, dann: 'nochmal', ms: 60 }, reload, { op: 'warteseite', b: 0, mood: /Müde/, dann: 'tippen', ms: 60 }]) },

  // Analyse als Auftrag (29.12.2026)
  { open: false, part: 9, rule: 'analyse', name: 'Neu geladen, während die Analyse läuft', steps: seeded(1, [consent, analyse([['warten', 2500], ['neuladen', 2500], ['fertig', 9000]]), wait(9000)]) },
  { open: false, part: 9, rule: 'analyse', name: 'Dasselbe Material in einem zweiten Fach, dabei neu geladen: nicht für schon gespeichert halten', steps: seeded(1, [subject(1), analyse([['warten', 2500], ['neuladen', 2500], ['fertig', 9000]])]) },
  { open: false, part: 9, rule: 'analyse', name: 'Netz weg, Handy gesperrt, zweiter Tab, wieder Netz', steps: seeded(1, [subject(2), analyse([['warten', 2500], ['netz', 9000], ['sperren', 600_000], ['tab', 2500], ['fertig', 700], ['wieder', 9000]])]) },
  { open: false, part: 9, rule: 'analyse', name: '„Neu analysieren“, Neustart des Servers, neu geladen: Die erste Analyse bleibt', steps: seeded(1, [analyse([['warten', 2500], ['neustart', 700], ['neuladen', 2500]], { neu: true }), wait(9000)]) },
  { open: false, part: 9, rule: 'analyse', name: 'Ohne Netz verlassen: Der KI-Aufruf endet, sobald es wieder da ist', steps: seeded(1, [analyse([['warten', 2500], ['netz', 2500], ['zurueck', 2500]])]) },

  // Fach umbenennen (1.1.2027). Die zwei Abläufe beginnen mit alten Daten, in denen das offene Fach die Nummer eines anderen trägt
  { open: false, part: 10, rule: 'name', name: 'Umbenannt, während der Server nicht antwortet: Der alte Name kommt nicht zurück', steps: RENAMED_GAP },
  { open: false, part: 10, rule: 'fach-zurueck', also: ['server-ungleich'], name: 'Ohne Netz gelöscht: Auf dem Server liegt das Fach noch unter der fremden Nummer und kommt nicht zurück', steps: DELETED_GAP },
].map((c) => ({ open: true, ...c }));

/**
 * Absichtlich eingebaute Fehler: Jede Regel (RULES in rules.js) muss bei einem davon anschlagen. Sonst hieße „nichts
 * gefunden“ nur, dass sie nichts prüft. Je Eintrag: Regeln, die anschlagen müssen, die eingebauten Fehler und der Ablauf dazu.
 */
const REDUCER = 'src/state/appReducer.js';
const consentToo = seeded(1, [consent, ...withCards, { op: 'karteLoeschen' }, wait(6000)]);
const material = (teile, dann, more) => ({ op: 'material', m: 1, n: 1, teile, dann, ...more });
export const FAULTS = [
  { rules: ['name'], steps: seeded(1, [subject(1), { op: 'umbenennen', name: 'Name 1' }, subject(2), { op: 'wechseln', i: 0 }]), // der neue Name steht nur im Arbeitsstand
    patch: [[REDUCER, '...(state.renamedAt && { renamedAt: state.renamedAt }),', "...(state.renamedAt && { topic: 'Fach M1 #1.' }),"]] },
  { rules: ['material'], steps: seeded(1, [material(['txt', 'txt'], 'senden')]), // die zweite Datei fällt still weg
    patch: [['src/utils/material.js', 'const list = files || [];', 'const list = (files || []).slice(0, 1);']] },
  { rules: ['material'], steps: seeded(1, [material(['txt', 'pdf'], 'senden', { weg: 0 })]), // Entferntes geht trotzdem mit
    patch: [['src/screens/onboarding/OnboardingScreen1.jsx', 'onNext({ topic, materialText, files });', 'onNext({ topic, materialText, files: (window.allFiles = [...(window.allFiles || []), ...files]) });'],
      ['src/screens/onboarding/OnboardingScreen1.jsx', 'const changeFiles = (next) => {', 'const changeFiles = (next) => { window.allFiles ??= next;']] },
  { rules: ['material'], steps: seeded(1, [material(['pdf'], 'fehler')]), // der Weg zurück ins gefüllte Formular fehlt
    patch: [['src/state/appReducer.js', "onboardingStep: 1, formFilled: true, error });", "onboardingStep: 1, formFilled: false, error });"]] },
  { rules: ['material'], steps: seeded(1, [material(['txt'], 'neuladen')]), // neu geladen, ohne ein Wort
    patch: [['src/utils/analysisMark.js', 'export const pendingAnalysis = () => ', 'export const pendingAnalysis = () => null && ']] },
  { rules: ['analyse'], steps: seeded(1, [analyse([['warten', 2500], ['neuladen', 2500], ['fertig', 9000]])]), // neu geladen, und das Ergebnis holt niemand ab
    patch: [['src/utils/analysisMark.js', 'export const pendingAnalysis = () => ', 'export const pendingAnalysis = () => null && ']] },
  { rules: ['analyse'], steps: seeded(1, [analyse([['warten', 2500], ['zurueck', 2500]])]), // verlassen, und der KI-Aufruf läuft weiter
    patch: [['src/utils/analysisJob.js', 'finish(); sending.abort(); ask?.controller.abort();\n      endAnalysis(jobId, api);', 'finish(); sending.abort(); ask?.controller.abort();']] },
  { rules: ['analyse'], steps: seeded(1, [analyse([['warten', 2500]])]), // zwei Aufrufe für einen Tipp
    patch: [['src/utils/analysisJob.js', 'const { state, long } = await api.startAnalysis(', "await api.startAnalysis({ ...payload, jobId: [...jobId].reverse().join('') }).catch(() => {});\n      const { state, long } = await api.startAnalysis("]] },
  { rules: ['analyse'], steps: seeded(1, [subject(1), analyse([['warten', 2500], ['neuladen', 2500], ['fertig', 9000]]), reload]), // der Merker bleibt: Nach jedem Neuladen kommt es noch einmal
    patch: [['src/App.jsx', 'forgetAnalysis(landed);', '']] },
  { rules: ['material'], steps: seeded(1, [material([], 'senden', { cut: 1 })]), // der eingefügte Text landet im Gerätespeicher
    patch: [['src/App.jsx', 'sessionsTotal: state.sessionsTotal,', 'sessionsTotal: state.sessionsTotal, materialText: state.materialText,']] },
  { rules: ['lernkarte'], steps: leaveWhileLoading, // Verlassen bricht nicht mehr ab: Die späten Karten landen im anderen Fach
    patch: [['src/utils/cardRequest.js', 'return function cancel() {', 'return function cancel() { return;']] },
  { rules: ['lernkarte'], steps: seeded(1, [subject(1), { op: 'warteseite', b: 0, mood: 'Überspringen – einfach starten', dann: 'tippen', ms: 60 }]), // springt weiter, obwohl jemand tippt
    patch: [['src/screens/session/WarmupPhase.jsx', 'if (!touchedRef.current && ', 'if (']] },
  { rules: ['naechster-block'], steps: [subject(1, 2), finish(0)].map((step) => ({ ...step, seed: 2 })), // „Nächsten Block starten“ führt nur in die Übersicht. Startwert 2: Der Schritt geht bis zum Abschluss weiter
    patch: [['src/screens/session/SessionSummaryScreen.jsx', 'onClick={() => onStartBlock(nextBlock.id)}', 'onClick={onPause}']] },
  { rules: ['absturz'], steps: seeded(1, [...withCards, { op: 'karteLoeschen' }]),
    patch: [['src/state/appReducer.js', "case 'REMOVE_FLASHCARD': {", "case 'REMOVE_FLASHCARD': { throw new Error('eingebaut');"]] },
  { rules: ['ausgesperrt'], steps: seeded(1, [subject(1)]),
    patch: [['src/screens/WelcomeBackScreen.jsx', "export default function WelcomeBackScreen(", "export default function WelcomeBackScreen() { return null; }\nfunction Unused("], ['src/components/LumoWordmark.jsx', 'export default function LumoWordmark(', "export default function LumoWordmark() { return null; }\nfunction Unused("]] },
  { rules: ['ohne-einwilligung', 'geraet-uneins'], steps: seeded(1, withCards),
    patch: [['src/App.jsx', 'allowed: () => {', 'allowed: () => { return true;'], ['src/App.jsx', "localLoaded && consent === 'accepted'", 'localLoaded'], ['src/utils/storage.js', 'export async function saveProjectAsync(data) {', 'export async function saveProjectAsync(data) { return true;']] },
  { rules: ['ohne-einwilligung'], steps: seeded(1, [subject(1), { op: 'stoebern', knoepfe: ['Einstellungen öffnen', /^Serverdaten löschen/, 1000] }]), // löscht schon vor der Rückfrage
    patch: [['src/screens/SettingsScreen.jsx', 'setConfirmDeleteServer(true);', 'setConfirmDeleteServer(true); deleteServerState();']] },
  { rules: ['ohne-einwilligung'], steps: seeded(1, [subject(1), deleteOnServer]), // schickt die Anfrage zweimal
    patch: [['src/screens/SettingsScreen.jsx', 'const result = await deleteServerState();', 'await deleteServerState(); const result = await deleteServerState();']] },
  { rules: ['ohne-einwilligung'], steps: seeded(1, [subject(1), { op: 'geraetLeer', knopf: true }]), // „Daten auf diesem Gerät löschen“ meldet sich ungefragt beim Server
    patch: [['src/components/LocalDataDelete.jsx', 'if (withServer && consent) {', 'if (true) {']] },
  { rules: ['ohne-einwilligung'], steps: seeded(1, [subject(1), deleteOnServer]), // der Server vor der Korrektur: legt fürs Löschen einen Nutzer an
    server: (real) => ({ ...real, request: async (path, options) => {
      if (options.method !== 'DELETE' || options.headers.cookie) return real.request(path, options);
      const { cookie } = await real.request('/api/state', { method: 'GET', headers: {} });
      return { ...await real.request(path, { ...options, headers: { ...options.headers, cookie } }), gives: true };
    } }) },
  { rules: ['ohne-einwilligung'], steps: seeded(1, [subject(1)]), // eine KI-Anfrage bringt ein Cookie mit
    server: (real) => ({ ...real, request: async (path, options) => ({ ...await real.request(path, options), ...(path.startsWith('/api/state') ? {} : { cookie: `lumo_uid=${'a'.repeat(64)}`, gives: true }) }) }) },
  { rules: ['lernkarte'], steps: seeded(1, withCards), // der Server gibt die Belegstellen mit heraus
    server: (real) => ({ ...real, request: async (path, options) => { const res = await real.request(path, options); return path === '/api/generate-cards' ? { ...res, text: res.text.replaceAll('"question":', '"question_sources":[1],"question":') } : res; } }) },
  { rules: ['karte-veraendert', 'karte-doppelt', 'reihenfolge', 'schleife', 'bewertung-doppelt'], steps: seeded(1, [consent, ...withCards, rate(2), rate(2), { op: 'karteLoeschen' }, wait(6000)]),
    patch: [['src/state/appReducer.js', 'flashcards: state.flashcards.filter(card => card.id !== action.payload),', "flashcards: state.flashcards.filter(card => card.id !== action.payload).map((c) => ({ ...c, hint: `${c.hint}!` })).reverse(),"],
      ['src/state/appReducer.js', '...stamped] };', '...stamped, stamped[0]] };'],
      ['src/utils/syncController.js', 'if (replace && latest === snapshot) setFlag(false);', 'if (replace && latest === snapshot) setFlag(false); confirmed = null; schedule(snapshot);'],
      ['src/utils/ratingJournal.js', 'const updated = reviewAt(card, quality, when);', 'const updated = reviewAt({ ...card, ...reviewAt(card, quality, when) }, quality, when);']] },
  { rules: ['zwei-schreiber', 'stumm'], steps: seeded(1, [...withCards, tab(), tab(0), { op: 'karteikarten', n: 1, q: 2 }]),
    patch: [['src/utils/storage.js', 'const mayWrite = () => !writesBlocked && isActiveTab();', 'const mayWrite = () => !writesBlocked;'],
      ['src/App.jsx', 'if (!isActiveTab()) return; // Nach „Hier weitermachen“', '// Nach „Hier weitermachen“'], ['src/App.jsx', 'useEffect(() => watchActiveTab(setTabActive), []);', '']] },
  { rules: ['stumm'], steps: seeded(1, [...withCards, store('voll', { idb: 'haengt' }), review(2)]), // beide Speicher ausgefallen, ohne den Hinweis
    patch: [['src/App.jsx', '            setStorageBlocked(true);', '']] },
  { rules: ['block-offen', 'karte-weg'], steps: seeded(1, [...withCards, store('lesefehler', { neu: true }), store('voll'), subject(2), finish(0), wait(20000), reload]), // fragt IndexedDB nicht noch einmal. Das Fach selbst kommt seit den Aufträgen vom Server zurück, ohne das Gelernte
    patch: [['src/utils/storage.js', 'if (idbUnreadable && missesHere()) {', 'if (false) {']] },
  { rules: ['server-ungleich'], steps: consentToo,
    patch: [['src/utils/syncController.js', 'timer = setTimeout(flush, debounceMs);', '']] },
  { rules: ['server-nach-loeschen'], steps: seeded(1, [consent, subject(1), wait(6000), { op: 'einwilligung', an: false }]),
    patch: [['src/utils/serverSync.js', "deleting = sending.then(() => fetchWithCookies('/api/state', { method: 'DELETE' }));", 'deleting = Promise.resolve({ ok: true });']] },
  { rules: ['bewertung-verloren'], steps: seeded(1, [...withCards, rate(2)]),
    patch: [['src/utils/ratingJournal.js', 'return rounds.map((r) => r.id).reduce(', 'if (rounds.length) return { ...state, pendingRounds: [] }; return rounds.map((r) => r.id).reduce(']] },
  { rules: ['notiz-fremd', 'notiz-verloren'], steps: seeded(1, [subject(2, 2), subject(3, 2), { op: 'notiz', b: 1, text: 'Meine Notiz', chat: true }, { op: 'wechseln', i: 0 }, { op: 'notiz', b: 1, text: 'Andere Notiz', chat: true }]),
    patch: [['src/utils/notesStorage.js', "${projectId || ''}", '']] },
  { rules: ['termin', 'block-offen', 'block-veraendert', 'ergebnis', 'zaehler'], steps: seeded(1, [subject(1, 1, { date: '2027-01-20' }), finish(0), { op: 'tage', n: 10 }, reload, { op: 'ergebnis', note: 'Gut' }, subject(2)]),
    patch: [[REDUCER, "goalDate: state.goalDate || '',", "goalDate: '',"], [REDUCER, '        blocks: state.blocks,', "        blocks: state.blocks.map((b) => ({ ...b, status: 'not-started' })),"],
      [REDUCER, 'examResult: state.examResult,', 'examResult: null,'], [REDUCER, 'sessionsTotal: state.sessionsTotal,', 'sessionsTotal: 0,']] },
  { rules: ['fortschritt-fremd', 'block-fremd', 'karte-falsches-fach', 'fach-weg'], steps: seeded(1, [subject(1), subject(2), subject(3, 2), finish(0), wait(20000), { op: 'wechseln', i: 0 }]),
    patch: [[REDUCER, "        status: 'not-started',", "        status: b.id === 2 ? 'completed' : 'not-started',"], [REDUCER, 'blocks: project.blocks,', 'blocks: state.blocks,'],
      [REDUCER, '(c.projectId ? c : { ...c, projectId })', "({ ...c, projectId: 'x' })"], [REDUCER, 'projects: state.projects,', 'projects: state.projects.slice(-1),']] },
  { rules: ['fach-zurueck', 'karte-des-fachs-zurueck', 'karte-zurueck', 'karte-weg'], steps: seeded(1, [subject(1), finish(0), wait(20000), { op: 'karteLoeschen' }, subject(2), { op: 'fachLoeschen', i: 0 }]),
    patch: [[REDUCER, 'flashcards: state.flashcards.filter(card => card.id !== action.payload),', 'flashcards: state.flashcards.filter((card, i) => card.id === action.payload || i !== 0),'],
      [REDUCER, 'const projects = state.projects.filter(p => p.id !== action.payload);', 'const projects = state.projects;'], [REDUCER, '? state.flashcards.filter(c => c?.projectId !== action.payload)', '? state.flashcards']] },
];
