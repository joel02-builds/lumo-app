/**
 * Texte und Erklärungen für scripts/card-content-eval.mjs. Selbst geschrieben, keine Nutzerdaten.
 * Geschichte stammt aus golden-set-cards.json (M03). Steht vor dem ersten bezahlten Aufruf fest.
 */
import { readFileSync } from 'node:fs';

const golden = JSON.parse(readFileSync(new URL('./golden-set-cards.json', import.meta.url), 'utf8')).materials;
const from = (id) => { const { title, content, difficulty } = golden.find((m) => m.id === id); return { title, content, difficulty }; };

export const BLOCKS = {
  gedaechtnis: {
    title: 'Gedächtnis und Aufmerksamkeit', difficulty: 'mittel',
    content: `Das Gedächtnis arbeitet in drei Schritten: Informationen werden aufgenommen (Enkodierung), behalten (Speicherung) und wieder hervorgeholt (Abruf).

Das sensorische Gedächtnis hält Sinneseindrücke nur für einen sehr kurzen Moment fest. Nur was Aufmerksamkeit bekommt, gelangt von dort ins Arbeitsgedächtnis. Das Arbeitsgedächtnis kann etwa vier Einheiten gleichzeitig halten. Ohne Wiederholung gehen sie nach rund 20 Sekunden verloren. Wer mehrere Informationen zu einer sinnvollen Einheit zusammenfasst, nutzt den Platz besser. Das nennt man Chunking. Ins Langzeitgedächtnis gelangt etwas leichter, wenn es mit vorhandenem Wissen verknüpft wird.

Aufmerksamkeit ist selektiv: Sie wählt wenige Reize aus und blendet andere aus. Ablenkende Reize belegen Platz im Arbeitsgedächtnis, der dann für die eigentliche Aufgabe fehlt. Zwei anspruchsvolle Aufgaben lassen sich deshalb kaum gleichzeitig erledigen. Meist wechselt man schnell zwischen ihnen hin und her, und jeder Wechsel kostet Zeit.

Vergessen hat zwei wichtige Ursachen: Gedächtnisspuren zerfallen mit der Zeit, und ähnliche Inhalte überlagern sich gegenseitig (Interferenz). Aktives Abrufen festigt Gelerntes stärker als nochmaliges Lesen.`,
  },
  geschichte: from('M03'),
  // Rund 900 Wörter Sachtext, der fast nur beschreibt: Zuständigkeiten, Reihenfolge, Unterschiede. Einen Grund nennt er einmal (Diskontinuität).
  gesetz: {
    title: 'Wie ein Bundesgesetz entsteht', difficulty: 'mittel',
    content: `An der Gesetzgebung des Bundes sind vier Verfassungsorgane beteiligt: der Bundestag, der Bundesrat, die Bundesregierung und der Bundespräsident. Der Bundestag wird alle vier Jahre gewählt. Er hat 630 Abgeordnete. Der Bundesrat besteht aus Mitgliedern der Landesregierungen. Er hat 69 Stimmen. Jedes Land hat mindestens drei Stimmen. Länder mit mehr als zwei Millionen Einwohnern haben vier, Länder mit mehr als sechs Millionen fünf und Länder mit mehr als sieben Millionen sechs Stimmen. Ein Land kann seine Stimmen nur einheitlich abgeben.

Nicht jedes Gesetz macht der Bund. Das Grundgesetz unterscheidet zwischen ausschließlicher und konkurrierender Gesetzgebung. Zur ausschließlichen Gesetzgebung des Bundes gehören zum Beispiel die auswärtigen Angelegenheiten, die Verteidigung, die Staatsangehörigkeit und die Währung. Bei der konkurrierenden Gesetzgebung dürfen die Länder Gesetze machen, solange und soweit der Bund es nicht getan hat. Dazu zählen zum Beispiel das Strafrecht, das Arbeitsrecht und der Straßenverkehr. Was das Grundgesetz nicht dem Bund zuweist, ist Sache der Länder, etwa das Schulwesen und große Teile des Polizeirechts.

Einen Gesetzentwurf können drei Stellen in den Bundestag einbringen: die Bundesregierung, der Bundesrat und Abgeordnete des Bundestages selbst. Abgeordnete brauchen dafür eine Fraktion oder fünf Prozent aller Mitglieder des Bundestages. Die meisten Entwürfe kommen von der Bundesregierung. Der erste Entwurf entsteht in einem Ministerium und heißt Referentenentwurf. Länder, Verbände und Fachleute können dazu Stellung nehmen. Danach beschließt das Kabinett den Regierungsentwurf.

Ein Regierungsentwurf geht zuerst an den Bundesrat. Dieser hat in der Regel sechs Wochen Zeit für eine Stellungnahme. Die Bundesregierung kann darauf mit einer Gegenäußerung antworten. Dann geht der Entwurf an den Bundestag. Ein Entwurf des Bundesrates geht zuerst an die Bundesregierung, die ihn mit ihrer eigenen Auffassung an den Bundestag weiterleitet. Ein Entwurf aus der Mitte des Bundestages wird dort direkt beraten.

Der Bundestag berät einen Entwurf in drei Lesungen. In der ersten Lesung geht es um die Grundzüge. Am Ende überweist der Bundestag den Entwurf an die Ausschüsse. Ein Ausschuss ist federführend, weitere können mitberaten. In den Ausschüssen sitzen Abgeordnete der Fraktionen, die sich auf ein Fachgebiet spezialisiert haben. Sie können Sachverständige öffentlich anhören. Zum Schluss legt der federführende Ausschuss einen Bericht und eine Beschlussempfehlung vor.

In der zweiten Lesung kann jeder einzelne Abgeordnete Änderungen beantragen. Über diese Anträge wird sofort abgestimmt. Die dritte Lesung folgt meist direkt danach. In ihr können nur noch Fraktionen oder fünf Prozent der Mitglieder Änderungen beantragen, und zwar nur zu Stellen, die in der zweiten Lesung geändert wurden. Am Ende der dritten Lesung steht die Schlussabstimmung. Für ein einfaches Gesetz reicht die Mehrheit der abgegebenen Stimmen. Eine Änderung des Grundgesetzes braucht zwei Drittel der Mitglieder des Bundestages und zwei Drittel der Stimmen des Bundesrates.

Bei den Abstimmungen gibt es verschiedene Mehrheiten. Bei der einfachen Mehrheit muss es mehr Ja- als Nein-Stimmen geben, Enthaltungen zählen nicht mit. Bei der absoluten Mehrheit muss mehr als die Hälfte aller Mitglieder zustimmen. Im Bundestag sind das 316 Stimmen. Für zwei Drittel der Mitglieder sind dort 420 Stimmen nötig. Im Bundesrat braucht ein Beschluss mindestens 35 der 69 Stimmen. Eine Enthaltung wirkt dort wie ein Nein.

Nach dem Beschluss geht das Gesetz an den Bundesrat. Dabei gibt es zwei Arten von Gesetzen. Ein Zustimmungsgesetz kommt nur zustande, wenn der Bundesrat ausdrücklich zustimmt. Welche Gesetze das sind, steht im Grundgesetz. Dazu gehören Änderungen des Grundgesetzes und Gesetze über Steuern, deren Einnahmen ganz oder teilweise an die Länder oder Gemeinden gehen. Alle übrigen Gesetze sind Einspruchsgesetze. Gegen sie kann der Bundesrat Einspruch einlegen, und der Bundestag kann den Einspruch zurückweisen. Dafür braucht er die Mehrheit seiner Mitglieder. Hat der Bundesrat den Einspruch mit zwei Dritteln seiner Stimmen beschlossen, braucht der Bundestag zwei Drittel der abgegebenen Stimmen, mindestens aber die Mehrheit seiner Mitglieder.

Ist der Bundesrat mit einem Gesetz nicht einverstanden, kann er innerhalb von drei Wochen den Vermittlungsausschuss anrufen. Dieser hat 32 Mitglieder, 16 aus dem Bundestag und 16 aus dem Bundesrat. Bei Zustimmungsgesetzen können ihn auch der Bundestag und die Bundesregierung anrufen. Der Vermittlungsausschuss kann selbst kein Gesetz beschließen, er macht nur einen Einigungsvorschlag. Schlägt er Änderungen am Gesetz vor, stimmt der Bundestag noch einmal ab. Einspruch kann der Bundesrat erst einlegen, wenn das Vermittlungsverfahren abgeschlossen ist. Dafür hat er zwei Wochen Zeit.

Ist das Gesetz zustande gekommen, unterschreiben es die zuständigen Mitglieder der Bundesregierung und der Bundeskanzler. Das heißt Gegenzeichnung. Der Bundespräsident prüft, ob das Gesetz nach den Vorschriften des Grundgesetzes zustande gekommen ist, und unterschreibt es ebenfalls. Das heißt Ausfertigung. Danach wird das Gesetz im Bundesgesetzblatt verkündet. Seit 2023 erscheint dieses elektronisch. Das Gesetz tritt an dem Tag in Kraft, der darin genannt ist. Fehlt eine solche Angabe, tritt es am 14. Tag nach dem Tag der Ausgabe in Kraft.

Hat der Bundestag bis zum Ende einer Wahlperiode nicht über einen Entwurf entschieden, ist dieser erledigt. Das nennt man Diskontinuität. Der Grund: Ein neu gewählter Bundestag soll nicht an die Beratungen des alten gebunden sein. Soll der Entwurf doch noch Gesetz werden, muss er neu eingebracht werden.

Vom Gesetz zu unterscheiden ist die Rechtsverordnung. Der Bundestag beschließt sie nicht. Erlassen wird sie von der Bundesregierung, einem Bundesminister oder einer Landesregierung. Dafür braucht es eine Ermächtigung in einem Gesetz, die Inhalt, Zweck und Ausmaß festlegt. Ein Beispiel ist die Straßenverkehrs-Ordnung, die auf dem Straßenverkehrsgesetz beruht. Viele Rechtsverordnungen des Bundes brauchen die Zustimmung des Bundesrates.`,
  },
};

/**
 * Erklärungen am Blockende. „richtig“ gibt alle Kernaussagen des Textes richtig wieder, „falsch“ behauptet nur, was ihm widerspricht.
 * Die richtige zu Geschichte zählt die drei Ursachen auf, weil der Text sie so nennt („Ursachen der Revolution waren …“), und nennt
 * darüber hinaus keinen Grund.
 */
export const EXPLANATIONS = [
  { block: 'geschichte', kind: 'richtig', text: 'Die Ursachen waren eine Finanzkrise des Staates, steigende Brotpreise und die ständische Ordnung. Es gab drei Stände: Klerus, Adel und alle übrigen. Der dritte Stand trug die Steuerlast und hatte wenig politischen Einfluss. Die Ideen kamen von Aufklärern wie Montesquieu mit der Gewaltenteilung und Rousseau mit der Volkssouveränität. Im Mai 1789 berief der König die Generalstände ein. Im Juni erklärte sich der dritte Stand zur Nationalversammlung und schwor im Ballhaus, bis zu einer Verfassung zusammenzubleiben. Am 14. Juli wurde die Bastille gestürmt, im August kam die Erklärung der Menschen- und Bürgerrechte. 1791 wurde Frankreich eine konstitutionelle Monarchie. Nach dem Fluchtversuch des Königs und dem Krieg gegen Österreich wurde die Monarchie im September 1792 abgeschafft und die Republik ausgerufen. Der König wurde im Januar 1793 hingerichtet, dann folgte die Terrorherrschaft unter Robespierre. Im November 1799 endete die Revolution mit dem Staatsstreich von Napoleon.' },
  { block: 'geschichte', kind: 'falsch', text: 'Der Adel musste damals die ganzen Steuern zahlen und hatte trotzdem nichts zu sagen. Der dritte Stand bestand aus den Priestern und hatte am meisten Macht. Am 14. Juli 1789 hat Napoleon die Bastille gestürmt, das war das Schloss des Königs. Danach blieb der König bis 1799 an der Macht und hat selbst die Republik ausgerufen. Robespierre war der König, der am Ende geflohen ist.' },
  { block: 'gedaechtnis', kind: 'richtig', text: 'Das Gedächtnis arbeitet in drei Schritten: aufnehmen, behalten und wieder abrufen. Das sensorische Gedächtnis hält Sinneseindrücke nur ganz kurz fest. Nur worauf man die Aufmerksamkeit richtet, kommt ins Arbeitsgedächtnis. Dort passen etwa vier Einheiten hinein, und ohne Wiederholung sind sie nach rund 20 Sekunden weg. Mit Chunking fasst man mehrere Informationen zu einer sinnvollen Einheit zusammen und nutzt den Platz besser. Ins Langzeitgedächtnis kommt etwas leichter, wenn man es mit Bekanntem verknüpft. Aufmerksamkeit wählt wenige Reize aus und blendet andere aus. Ablenkungen belegen Platz im Arbeitsgedächtnis, der dann für die Aufgabe fehlt. Deshalb kann man zwei schwierige Aufgaben kaum gleichzeitig machen, man wechselt nur hin und her, und jeder Wechsel kostet Zeit. Man vergisst, weil Gedächtnisspuren mit der Zeit zerfallen und weil sich ähnliche Inhalte überlagern, das heißt Interferenz. Selbst abrufen festigt mehr als nochmal lesen.' },
  { block: 'gedaechtnis', kind: 'falsch', text: 'Das Arbeitsgedächtnis kann unbegrenzt viel gleichzeitig halten und behält alles für immer, auch ohne Wiederholung. Alles, was man sieht und hört, landet automatisch dort, egal, ob man aufpasst oder nicht. Deshalb kann man problemlos zwei schwierige Aufgaben gleichzeitig machen, und das Wechseln kostet keine Zeit. Chunking bedeutet, dass man Informationen in möglichst viele Einzelteile zerlegt. Am besten lernt man, wenn man den Text immer wieder liest, das bringt mehr, als sich selbst abzufragen.' },
];

