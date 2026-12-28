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
  // Für die Messung vom 28.12.2026 neu geschrieben, nachdem die Prompts fertig waren (Commit davor). An diesem Text wird kein Prompt angepasst.
  gletscher: {
    title: 'Wie Gletscher entstehen und sich bewegen', difficulty: 'mittel',
    content: `Ein Gletscher ist eine Eismasse, die aus Schnee entstanden ist und sich unter ihrem eigenen Gewicht bewegt. Gletscher und Eisschilde bedecken etwa zehn Prozent der Landfläche der Erde. Sie speichern knapp 70 Prozent des Süßwassers. Rund 99 Prozent des Gletschereises liegen in der Antarktis und in Grönland.

Aus Schnee wird in mehreren Schritten Eis. Frischer Neuschnee enthält viel Luft, ein Kubikmeter wiegt meist weniger als 100 Kilogramm. Schnee, der mindestens einen Sommer überstanden hat, heißt Firn. Er wiegt mindestens etwa 400 Kilogramm je Kubikmeter. Neue Schneeschichten drücken den Firn weiter zusammen. Ab etwa 830 Kilogramm je Kubikmeter sind die Luftporen voneinander abgeschlossen, dann spricht man von Gletschereis. In den Alpen dauert diese Umwandlung meist zehn bis zwanzig Jahre. In der trockenen Kälte der Antarktis dauert sie mehr als hundert Jahre, an manchen Stellen mehr als tausend.

Ein Gletscher hat zwei Bereiche. Im Nährgebiet kommt über das Jahr mehr Schnee dazu, als verloren geht. Im Zehrgebiet geht mehr verloren, als dazukommt. Zwischen beiden liegt die Gleichgewichtslinie, dort halten sich Gewinn und Verlust die Waage. Die Massenbilanz ist der Unterschied zwischen Gewinn und Verlust des ganzen Gletschers in einem Haushaltsjahr. Auf der Nordhalbkugel dauert dieses Jahr vom 1. Oktober bis zum 30. September. Als Faustregel gilt: Ein Alpengletscher ist ungefähr im Gleichgewicht, wenn etwa zwei Drittel seiner Fläche zum Nährgebiet gehören.

Gletscher verlieren Eis vor allem durch Schmelzen an der Oberfläche. Endet ein Gletscher in einem See oder im Meer, brechen dort auch Eisstücke ab. Das nennt man Kalben. In der Antarktis schmilzt an der Oberfläche nur wenig Eis. Dort geht das meiste Eis durch Kalben und durch Schmelzen an der Unterseite des Schelfeises verloren. Schmelzwasser fließt oft durch senkrechte Schächte ins Innere, sie heißen Gletschermühlen. Unter dem Eis sammelt es sich und tritt am Gletschertor aus. Trennt sich am Ende ein Stück Eis vom Gletscher und bewegt sich nicht mehr, heißt es Toteis. Es kann unter einer Schuttschicht noch lange liegen bleiben.

Gletscher bewegen sich auf zwei Arten. Bei der inneren Verformung verschieben sich die Eiskristalle gegeneinander. Sie setzt ein, wenn das Eis etwa 30 Meter dick ist, und kommt bei allen Gletschern vor. Beim basalen Gleiten rutscht der Gletscher auf einem dünnen Wasserfilm über den Untergrund. Das ist nur möglich, wenn das Eis an der Sohle seinen Schmelzpunkt erreicht. Unter Druck sinkt der Schmelzpunkt, und zwar um etwa 0,7 Grad je 1.000 Meter Eis. Ist ein Gletscher am Untergrund festgefroren, bewegt er sich fast nur durch innere Verformung.

Die meisten Alpengletscher legen im Jahr zwischen 30 und 150 Metern zurück. Einzelne Gletscher in Grönland schaffen mehr als zehn Kilometer. In der Mitte fließt ein Gletscher schneller als am Rand, an der Oberfläche schneller als an der Sohle. Einige Gletscher stoßen plötzlich vor. Ein solcher Vorstoß heißt Surge und dauert einige Monate bis wenige Jahre. Danach folgt eine Ruhephase, die meist mehrere Jahrzehnte dauert.

Die obersten 30 Meter des Eises sind spröde. Wird das Eis dort gedehnt, reißt es auf, und es bilden sich Gletscherspalten. Sie sind meist nicht tiefer als 30 Meter. Querspalten entstehen, wo das Gelände steiler wird. Längsspalten entstehen, wo sich das Tal weitet. Randspalten entstehen an den Seiten, wo das Eis langsamer fließt als in der Mitte.

Gletscher werden nach Größe und Form unterschieden. Ein Eisschild bedeckt mehr als 50.000 Quadratkilometer. Heute gibt es zwei davon, in der Antarktis und auf Grönland. Eine Eiskappe hat dieselbe Form, ist aber kleiner. Ein Talgletscher fließt als Eisstrom in einem Tal und hat ein deutliches Nährgebiet und Zehrgebiet. Ein Kargletscher liegt in einer Mulde am Berghang und reicht nicht ins Tal. Schelfeis ist die schwimmende Fortsetzung eines Eisschildes auf dem Meer.

Gletscher formen die Landschaft. Ein Tal, das ein Fluss eingeschnitten hat, ist im Querschnitt meist V-förmig. Ein Gletscher weitet es zu einem U-förmigen Trogtal. Gesteinsschutt, den der Gletscher mitführt und ablagert, heißt Moräne. Seitenmoränen liegen an den Rändern. Fließen zwei Gletscher zusammen, wird aus den beiden inneren Seitenmoränen eine Mittelmoräne. Die Endmoräne zeigt, wie weit der Gletscher einmal gereicht hat. Die Grundmoräne liegt unter dem Eis.

Die letzte Kaltzeit begann vor etwa 115.000 Jahren und endete vor etwa 11.700 Jahren. In den Alpen heißt sie Würm-Kaltzeit, in Norddeutschland Weichsel-Kaltzeit. Ihre größte Ausdehnung hatten die Alpengletscher vor etwa 24.000 Jahren. Vom 15. Jahrhundert bis zur Mitte des 19. Jahrhunderts dauerte die Kleine Eiszeit. In dieser Zeit stießen viele Alpengletscher mehrmals vor, zuletzt um 1850. Seitdem sind sie insgesamt kleiner geworden. Der Rückgang war aber nicht gleichmäßig: Von etwa 1965 bis 1985 wuchsen viele Alpengletscher vorübergehend wieder. In den Jahren 2022 und 2023 verloren die Gletscher der Schweiz zusammen rund zehn Prozent ihres Eisvolumens.

Fachleute messen die Massenbilanz auf zwei Wegen. Bei der glaziologischen Methode bohren sie Stangen ins Eis und lesen ab, wie viel an der Oberfläche geschmolzen ist. Im Nährgebiet graben sie Schächte und bestimmen Höhe und Dichte des Schnees. Bei der geodätischen Methode vergleichen sie Höhenmodelle der Oberfläche aus verschiedenen Jahren. Sie erfasst den ganzen Gletscher, zeigt aber nur die Veränderung über mehrere Jahre und keine einzelnen Jahreszeiten.

Schmilzt Eis, das auf dem Land liegt, steigt der Meeresspiegel. Schmilzt schwimmendes Schelfeis, steigt er dadurch kaum, denn es verdrängt bereits Wasser. Würde das gesamte Eis Grönlands schmelzen, stiege der Meeresspiegel um etwa sieben Meter. Bei der Antarktis wären es etwa 58 Meter, bei allen übrigen Gletschern zusammen etwa 0,3 Meter.`,
  },
};

/**
 * Kernaussagen je Text, eine je Zeile, vor dem ersten Aufruf festgelegt. Eine zählt nur, wenn alles aus ihrer Zeile im content steht
 * (Bedingung, Ausnahme, Zahl, Einschränkung). Was der Text mit „zum Beispiel“ oder „etwa“ als Beispiel nennt, fehlt hier mit Absicht.
 */
const lines = (text) => text.split('\n').map((line) => line.trim());
export const FACTS = {
  geschichte: lines(`Ursachen der Revolution: Finanzkrise des Staates, steigende Brotpreise und die ständische Ordnung
Drei Stände: Klerus (1.), Adel (2.), alle übrigen, also Bürger, Bauern und Handwerker (3.)
Der 3. Stand trug die Steuerlast, hatte aber wenig politischen Einfluss
Aufklärer lieferten die Ideen: Montesquieu die Gewaltenteilung, Rousseau die Volkssouveränität
Mai 1789: Ludwig XVI. beruft die Generalstände ein
17. Juni (1789): Der 3. Stand erklärt sich zur Nationalversammlung
20. Juni: Schwur im Ballhaus, nicht auseinanderzugehen, bis Frankreich eine Verfassung hat
14. Juli 1789: Die Pariser Bevölkerung stürmt die Bastille
Die Bastille war ein Gefängnis und galt als Symbol der Willkürherrschaft
26. August 1789: Die Nationalversammlung verkündet die Erklärung der Menschen- und Bürgerrechte
1791: Eine Verfassung tritt in Kraft und macht Frankreich zur konstitutionellen Monarchie
Fluchtversuch des Königs (Varennes, Juni 1791) und Krieg gegen Österreich gehen der Abschaffung der Monarchie voraus
21. September 1792: Die Monarchie wird abgeschafft und die Republik ausgerufen
Januar 1793: Ludwig XVI. wird hingerichtet
1793–1794: Terrorherrschaft unter Robespierre und dem Wohlfahrtsausschuss
November 1799: Mit dem Staatsstreich Napoleon Bonapartes endet die Revolution`),
  gedaechtnis: lines(`Drei Schritte: aufnehmen (Enkodierung), behalten (Speicherung), wieder hervorholen (Abruf)
Das sensorische Gedächtnis hält Sinneseindrücke nur für einen sehr kurzen Moment fest
Nur was Aufmerksamkeit bekommt, gelangt vom sensorischen Gedächtnis ins Arbeitsgedächtnis
Das Arbeitsgedächtnis hält etwa vier Einheiten gleichzeitig
Ohne Wiederholung gehen sie nach rund 20 Sekunden verloren
Chunking: mehrere Informationen zu einer sinnvollen Einheit zusammenfassen, das nutzt den Platz besser
Ins Langzeitgedächtnis gelangt etwas leichter, wenn es mit vorhandenem Wissen verknüpft wird
Aufmerksamkeit ist selektiv: Sie wählt wenige Reize aus und blendet andere aus
Ablenkende Reize belegen Platz im Arbeitsgedächtnis, der dann für die eigentliche Aufgabe fehlt
Zwei anspruchsvolle Aufgaben lassen sich deshalb kaum gleichzeitig erledigen
Meist wechselt man schnell zwischen ihnen hin und her, und jeder Wechsel kostet Zeit
Vergessen, Ursache 1: Gedächtnisspuren zerfallen mit der Zeit
Vergessen, Ursache 2: Ähnliche Inhalte überlagern sich gegenseitig (Interferenz)
Aktives Abrufen festigt Gelerntes stärker als nochmaliges Lesen`),
  gesetz: lines(`Vier Verfassungsorgane sind beteiligt: Bundestag, Bundesrat, Bundesregierung, Bundespräsident
Der Bundestag wird alle vier Jahre gewählt und hat 630 Abgeordnete
Der Bundesrat besteht aus Mitgliedern der Landesregierungen und hat 69 Stimmen
Stimmen je Land: mindestens drei; über zwei Millionen Einwohner vier, über sechs Millionen fünf, über sieben Millionen sechs
Ein Land kann seine Stimmen nur einheitlich abgeben
Das Grundgesetz unterscheidet ausschließliche und konkurrierende Gesetzgebung
Konkurrierende Gesetzgebung: Die Länder dürfen Gesetze machen, solange und soweit der Bund es nicht getan hat
Was das Grundgesetz nicht dem Bund zuweist, ist Sache der Länder
Einbringen können einen Entwurf: Bundesregierung, Bundesrat und Abgeordnete des Bundestages
Abgeordnete brauchen dafür eine Fraktion oder fünf Prozent aller Mitglieder des Bundestages
Die meisten Entwürfe kommen von der Bundesregierung
Der erste Entwurf entsteht in einem Ministerium und heißt Referentenentwurf
Länder, Verbände und Fachleute können zum Referentenentwurf Stellung nehmen
Danach beschließt das Kabinett den Regierungsentwurf
Ein Regierungsentwurf geht zuerst an den Bundesrat, danach an den Bundestag
Der Bundesrat hat dafür in der Regel sechs Wochen Zeit für eine Stellungnahme
Die Bundesregierung kann darauf mit einer Gegenäußerung antworten
Ein Entwurf des Bundesrates geht zuerst an die Bundesregierung, die ihn mit ihrer Auffassung an den Bundestag weiterleitet
Ein Entwurf aus der Mitte des Bundestages wird dort direkt beraten
Der Bundestag berät in drei Lesungen
Erste Lesung: Grundzüge, am Ende Überweisung an die Ausschüsse
Ein Ausschuss ist federführend, weitere können mitberaten
Ausschüsse: spezialisierte Abgeordnete der Fraktionen; sie können Sachverständige öffentlich anhören
Der federführende Ausschuss legt zum Schluss einen Bericht und eine Beschlussempfehlung vor
Zweite Lesung: Jeder einzelne Abgeordnete kann Änderungen beantragen, darüber wird sofort abgestimmt
Die dritte Lesung folgt meist direkt auf die zweite
Dritte Lesung: Änderungen nur noch durch Fraktionen oder fünf Prozent der Mitglieder und nur zu Stellen, die in der zweiten Lesung geändert wurden
Am Ende der dritten Lesung steht die Schlussabstimmung
Für ein einfaches Gesetz reicht die Mehrheit der abgegebenen Stimmen
Änderung des Grundgesetzes: zwei Drittel der Mitglieder des Bundestages und zwei Drittel der Stimmen des Bundesrates
Einfache Mehrheit: mehr Ja- als Nein-Stimmen, Enthaltungen zählen nicht mit
Absolute Mehrheit: mehr als die Hälfte aller Mitglieder, im Bundestag 316 Stimmen
Zwei Drittel der Mitglieder sind im Bundestag 420 Stimmen
Bundesrat: Ein Beschluss braucht mindestens 35 der 69 Stimmen, eine Enthaltung wirkt wie ein Nein
Nach dem Beschluss des Bundestages geht das Gesetz an den Bundesrat
Ein Zustimmungsgesetz kommt nur zustande, wenn der Bundesrat ausdrücklich zustimmt
Welche Gesetze Zustimmungsgesetze sind, steht im Grundgesetz
Dazu gehören Änderungen des Grundgesetzes und Gesetze über Steuern, deren Einnahmen ganz oder teilweise an Länder oder Gemeinden gehen
Alle übrigen sind Einspruchsgesetze: Der Bundesrat kann Einspruch einlegen
Der Bundestag kann den Einspruch mit der Mehrheit seiner Mitglieder zurückweisen
Bei einem Einspruch mit zwei Dritteln der Stimmen des Bundesrates braucht der Bundestag zwei Drittel der abgegebenen Stimmen, mindestens die Mehrheit seiner Mitglieder
Der Bundesrat kann innerhalb von drei Wochen den Vermittlungsausschuss anrufen
Der Vermittlungsausschuss hat 32 Mitglieder, je 16 aus Bundestag und Bundesrat
Bei Zustimmungsgesetzen können ihn auch Bundestag und Bundesregierung anrufen
Er kann kein Gesetz beschließen, er macht nur einen Einigungsvorschlag
Schlägt er Änderungen am Gesetz vor, stimmt der Bundestag noch einmal ab
Einspruch kann der Bundesrat erst nach Abschluss des Vermittlungsverfahrens einlegen, er hat dafür zwei Wochen
Gegenzeichnung: Die zuständigen Mitglieder der Bundesregierung und der Bundeskanzler unterschreiben
Ausfertigung: Der Bundespräsident prüft, ob das Gesetz nach dem Grundgesetz zustande gekommen ist, und unterschreibt
Danach wird das Gesetz im Bundesgesetzblatt verkündet, das seit 2023 elektronisch erscheint
Es tritt an dem Tag in Kraft, der darin genannt ist; fehlt die Angabe, am 14. Tag nach dem Tag der Ausgabe
Diskontinuität: Hat der Bundestag bis zum Ende der Wahlperiode nicht entschieden, ist der Entwurf erledigt und muss neu eingebracht werden
Grund: Ein neu gewählter Bundestag soll nicht an die Beratungen des alten gebunden sein
Eine Rechtsverordnung beschließt nicht der Bundestag, sondern die Bundesregierung, ein Bundesminister oder eine Landesregierung
Dafür braucht es eine Ermächtigung in einem Gesetz, die Inhalt, Zweck und Ausmaß festlegt
Viele Rechtsverordnungen des Bundes brauchen die Zustimmung des Bundesrates`),
  gletscher: lines(`Gletscher: Eismasse, die aus Schnee entstanden ist und sich unter ihrem eigenen Gewicht bewegt
Gletscher und Eisschilde bedecken etwa zehn Prozent der Landfläche und speichern knapp 70 Prozent des Süßwassers
Rund 99 Prozent des Gletschereises liegen in der Antarktis und in Grönland
Neuschnee enthält viel Luft und wiegt meist weniger als 100 Kilogramm je Kubikmeter
Firn: Schnee, der mindestens einen Sommer überstanden hat; mindestens etwa 400 Kilogramm je Kubikmeter
Neue Schneeschichten drücken den Firn weiter zusammen
Gletschereis: ab etwa 830 Kilogramm je Kubikmeter, dann sind die Luftporen voneinander abgeschlossen
Dauer der Umwandlung in den Alpen: meist zehn bis zwanzig Jahre
Dauer in der trockenen Kälte der Antarktis: mehr als hundert Jahre, an manchen Stellen mehr als tausend
Nährgebiet: Über das Jahr kommt mehr Schnee dazu, als verloren geht; im Zehrgebiet ist es umgekehrt
An der Gleichgewichtslinie zwischen beiden halten sich Gewinn und Verlust die Waage
Massenbilanz: Unterschied zwischen Gewinn und Verlust des ganzen Gletschers in einem Haushaltsjahr
Haushaltsjahr auf der Nordhalbkugel: 1. Oktober bis 30. September
Faustregel: Ein Alpengletscher ist ungefähr im Gleichgewicht, wenn etwa zwei Drittel seiner Fläche zum Nährgebiet gehören
Gletscher verlieren Eis vor allem durch Schmelzen an der Oberfläche
Kalben: Endet ein Gletscher in einem See oder im Meer, brechen dort Eisstücke ab
Antarktis: an der Oberfläche schmilzt nur wenig; das meiste Eis geht durch Kalben und Schmelzen an der Unterseite des Schelfeises verloren
Gletschermühlen: senkrechte Schächte, durch die Schmelzwasser oft ins Innere fließt
Das Schmelzwasser sammelt sich unter dem Eis und tritt am Gletschertor aus
Toteis: ein Stück Eis, das sich am Ende vom Gletscher getrennt hat und sich nicht mehr bewegt; es kann unter Schutt noch lange liegen bleiben
Innere Verformung: Die Eiskristalle verschieben sich gegeneinander
Sie setzt ab etwa 30 Meter Eisdicke ein und kommt bei allen Gletschern vor
Basales Gleiten: Der Gletscher rutscht auf einem dünnen Wasserfilm über den Untergrund
Das ist nur möglich, wenn das Eis an der Sohle seinen Schmelzpunkt erreicht
Unter Druck sinkt der Schmelzpunkt, um etwa 0,7 Grad je 1.000 Meter Eis
Ein am Untergrund festgefrorener Gletscher bewegt sich fast nur durch innere Verformung
Die meisten Alpengletscher legen 30 bis 150 Meter im Jahr zurück
Einzelne Gletscher in Grönland schaffen mehr als zehn Kilometer im Jahr
Ein Gletscher fließt in der Mitte schneller als am Rand und an der Oberfläche schneller als an der Sohle
Surge: plötzlicher Vorstoß einiger Gletscher, dauert einige Monate bis wenige Jahre
Danach folgt eine Ruhephase, die meist mehrere Jahrzehnte dauert
Die obersten 30 Meter des Eises sind spröde; wird das Eis dort gedehnt, entstehen Gletscherspalten
Spalten sind meist nicht tiefer als 30 Meter
Querspalten entstehen, wo das Gelände steiler wird
Längsspalten entstehen, wo sich das Tal weitet
Randspalten entstehen an den Seiten, wo das Eis langsamer fließt als in der Mitte
Eisschild: mehr als 50.000 Quadratkilometer; heute zwei, in der Antarktis und auf Grönland
Eiskappe: dieselbe Form wie ein Eisschild, aber kleiner
Talgletscher: Eisstrom in einem Tal mit deutlichem Nährgebiet und Zehrgebiet
Kargletscher: liegt in einer Mulde am Berghang und reicht nicht ins Tal
Schelfeis: schwimmende Fortsetzung eines Eisschildes auf dem Meer
Flusstäler sind im Querschnitt meist V-förmig, ein Gletscher weitet sie zum U-förmigen Trogtal
Moräne: Gesteinsschutt, den der Gletscher mitführt und ablagert
Seitenmoränen liegen an den Rändern
Mittelmoräne: entsteht aus den beiden inneren Seitenmoränen, wenn zwei Gletscher zusammenfließen
Die Endmoräne zeigt, wie weit der Gletscher einmal gereicht hat
Die Grundmoräne liegt unter dem Eis
Letzte Kaltzeit: Beginn vor etwa 115.000 Jahren, Ende vor etwa 11.700 Jahren
In den Alpen heißt sie Würm-Kaltzeit, in Norddeutschland Weichsel-Kaltzeit
Größte Ausdehnung der Alpengletscher vor etwa 24.000 Jahren
Kleine Eiszeit: vom 15. Jahrhundert bis zur Mitte des 19. Jahrhunderts
In ihr stießen viele Alpengletscher mehrmals vor, zuletzt um 1850
Seitdem sind sie insgesamt kleiner geworden, aber nicht gleichmäßig: Von etwa 1965 bis 1985 wuchsen viele vorübergehend wieder
2022 und 2023 verloren die Gletscher der Schweiz zusammen rund zehn Prozent ihres Eisvolumens
Glaziologische Methode: Stangen im Eis zeigen, wie viel an der Oberfläche geschmolzen ist; im Nährgebiet bestimmen Schächte Höhe und Dichte des Schnees
Geodätische Methode: vergleicht Höhenmodelle der Oberfläche aus verschiedenen Jahren
Sie erfasst den ganzen Gletscher, zeigt aber nur die Veränderung über mehrere Jahre und keine einzelnen Jahreszeiten
Schmilzt Eis auf dem Land, steigt der Meeresspiegel
Schmilzt schwimmendes Schelfeis, steigt er dadurch kaum, weil es bereits Wasser verdrängt
Anstieg bei vollständigem Schmelzen: Grönland etwa sieben Meter, Antarktis etwa 58 Meter, alle übrigen Gletscher zusammen etwa 0,3 Meter`),
};

/**
 * Erklärungen am Blockende (nur für die Messung vom 27.12.2026). „richtig“ gibt alle Kernaussagen des Textes richtig wieder, „falsch“ behauptet nur, was ihm widerspricht.
 * Die richtige zu Geschichte zählt die drei Ursachen auf, weil der Text sie so nennt („Ursachen der Revolution waren …“), und nennt
 * darüber hinaus keinen Grund.
 */
export const EXPLANATIONS = [
  { block: 'geschichte', kind: 'richtig', text: 'Die Ursachen waren eine Finanzkrise des Staates, steigende Brotpreise und die ständische Ordnung. Es gab drei Stände: Klerus, Adel und alle übrigen. Der dritte Stand trug die Steuerlast und hatte wenig politischen Einfluss. Die Ideen kamen von Aufklärern wie Montesquieu mit der Gewaltenteilung und Rousseau mit der Volkssouveränität. Im Mai 1789 berief der König die Generalstände ein. Im Juni erklärte sich der dritte Stand zur Nationalversammlung und schwor im Ballhaus, bis zu einer Verfassung zusammenzubleiben. Am 14. Juli wurde die Bastille gestürmt, im August kam die Erklärung der Menschen- und Bürgerrechte. 1791 wurde Frankreich eine konstitutionelle Monarchie. Nach dem Fluchtversuch des Königs und dem Krieg gegen Österreich wurde die Monarchie im September 1792 abgeschafft und die Republik ausgerufen. Der König wurde im Januar 1793 hingerichtet, dann folgte die Terrorherrschaft unter Robespierre. Im November 1799 endete die Revolution mit dem Staatsstreich von Napoleon.' },
  { block: 'geschichte', kind: 'falsch', text: 'Der Adel musste damals die ganzen Steuern zahlen und hatte trotzdem nichts zu sagen. Der dritte Stand bestand aus den Priestern und hatte am meisten Macht. Am 14. Juli 1789 hat Napoleon die Bastille gestürmt, das war das Schloss des Königs. Danach blieb der König bis 1799 an der Macht und hat selbst die Republik ausgerufen. Robespierre war der König, der am Ende geflohen ist.' },
  { block: 'gedaechtnis', kind: 'richtig', text: 'Das Gedächtnis arbeitet in drei Schritten: aufnehmen, behalten und wieder abrufen. Das sensorische Gedächtnis hält Sinneseindrücke nur ganz kurz fest. Nur worauf man die Aufmerksamkeit richtet, kommt ins Arbeitsgedächtnis. Dort passen etwa vier Einheiten hinein, und ohne Wiederholung sind sie nach rund 20 Sekunden weg. Mit Chunking fasst man mehrere Informationen zu einer sinnvollen Einheit zusammen und nutzt den Platz besser. Ins Langzeitgedächtnis kommt etwas leichter, wenn man es mit Bekanntem verknüpft. Aufmerksamkeit wählt wenige Reize aus und blendet andere aus. Ablenkungen belegen Platz im Arbeitsgedächtnis, der dann für die Aufgabe fehlt. Deshalb kann man zwei schwierige Aufgaben kaum gleichzeitig machen, man wechselt nur hin und her, und jeder Wechsel kostet Zeit. Man vergisst, weil Gedächtnisspuren mit der Zeit zerfallen und weil sich ähnliche Inhalte überlagern, das heißt Interferenz. Selbst abrufen festigt mehr als nochmal lesen.' },
  { block: 'gedaechtnis', kind: 'falsch', text: 'Das Arbeitsgedächtnis kann unbegrenzt viel gleichzeitig halten und behält alles für immer, auch ohne Wiederholung. Alles, was man sieht und hört, landet automatisch dort, egal, ob man aufpasst oder nicht. Deshalb kann man problemlos zwei schwierige Aufgaben gleichzeitig machen, und das Wechseln kostet keine Zeit. Chunking bedeutet, dass man Informationen in möglichst viele Einzelteile zerlegt. Am besten lernt man, wenn man den Text immer wieder liest, das bringt mehr, als sich selbst abzufragen.' },
];

