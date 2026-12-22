// Selbst geschriebene Texte und Kerninhalte für scripts/analyze-blocks-eval.mjs. Vor der Messung am 22.12.2026
// festgelegt und danach nicht geändert. Ein Kerninhalt gilt als vorhanden, wenn in EINEM Block (Titel, content,
// subtopics) alle Muster seiner Liste vorkommen.
const kurz = `Das Herz ist ein Hohlmuskel und pumpt das Blut in zwei Kreisläufen. Die rechte Herzhälfte schickt sauerstoffarmes Blut in die Lunge, die linke Herzhälfte versorgt mit sauerstoffreichem Blut den ganzen Körper. Herzklappen wirken wie Ventile und verhindern, dass Blut zurückfließt. Den Takt gibt der Sinusknoten vor, ein natürlicher Schrittmacher im rechten Vorhof. Arterien führen das Blut vom Herzen weg und haben dicke, elastische Wände. Venen bringen es zurück; Venenklappen und die Muskelpumpe der Beine helfen dabei. In den feinen Kapillaren findet der Austausch von Sauerstoff, Nährstoffen und Kohlendioxid statt. Der Blutdruck wird mit zwei Werten angegeben: Der systolische Wert entsteht, wenn das Herz sich zusammenzieht, der diastolische, wenn es erschlafft. Dauerhaft erhöhter Blutdruck heißt Hypertonie und schädigt mit der Zeit die Gefäße. Bewegung und salzarme Ernährung können ihn senken.`;

const mittel = `Auf einem Markt treffen Menschen aufeinander, die etwas kaufen, und solche, die etwas verkaufen wollen. Die Nachfrage beschreibt, welche Menge eines Gutes die Käufer zu einem bestimmten Preis haben möchten. In der Regel gilt: Je höher der Preis, desto geringer die nachgefragte Menge. Das hat zwei Gründe. Erstens weichen Käufer auf andere Güter aus, wenn etwas teurer wird, das ist der Substitutionseffekt. Zweitens können sie sich von ihrem Einkommen insgesamt weniger leisten, das ist der Einkommenseffekt. Zeichnet man Preis und Menge in ein Diagramm, fällt die Nachfragekurve von links oben nach rechts unten.

Das Angebot beschreibt, welche Menge die Verkäufer zu einem bestimmten Preis anbieten. Hier ist der Zusammenhang umgekehrt: Je höher der Preis, desto mehr lohnt es sich zu produzieren, und desto größer ist die angebotene Menge. Der Grund sind steigende Grenzkosten, also die Kosten für jede weitere hergestellte Einheit. Die Angebotskurve steigt deshalb an.

Wo sich beide Kurven schneiden, liegt das Marktgleichgewicht. Zum Gleichgewichtspreis wollen die Käufer genau so viel kaufen, wie die Verkäufer anbieten. Liegt der Preis darüber, bleibt Ware liegen, es entsteht ein Angebotsüberschuss. Die Verkäufer senken dann ihre Preise. Liegt der Preis darunter, gibt es eine Knappheit, den Nachfrageüberschuss, und der Preis steigt. So findet der Markt ohne zentrale Planung in sein Gleichgewicht zurück. Ein Beispiel: Kostet ein Brötchen beim Bäcker plötzlich zwei Euro, bleiben am Abend viele übrig. Der Bäcker senkt den Preis oder backt weniger, bis Angebot und Nachfrage wieder zusammenpassen. Verkauft er dagegen schon um neun Uhr das letzte Brötchen, war der Preis zu niedrig oder die Menge zu klein.

Wichtig ist der Unterschied zwischen einer Bewegung auf der Kurve und einer Verschiebung der Kurve. Ändert sich nur der Preis des Gutes, bewegt man sich entlang der Kurve. Ändert sich etwas anderes, verschiebt sich die ganze Kurve. Die Nachfrage steigt zum Beispiel, wenn die Einkommen steigen, wenn ein Ersatzgut teurer wird oder wenn ein Produkt in Mode kommt. Das Angebot steigt, wenn Rohstoffe billiger werden oder eine neue Technik die Herstellung erleichtert.

Wie stark die Menge auf den Preis reagiert, misst die Preiselastizität. Man teilt die prozentuale Änderung der Menge durch die prozentuale Änderung des Preises. Ist das Ergebnis dem Betrag nach größer als eins, ist die Nachfrage elastisch: Schon kleine Preiserhöhungen vertreiben viele Käufer, etwa bei einer von vielen Limonadenmarken. Ist es kleiner als eins, ist sie unelastisch. Das gilt für lebenswichtige Güter ohne Ersatz, zum Beispiel Insulin. Für Unternehmen ist das entscheidend: Bei unelastischer Nachfrage steigt der Umsatz durch eine Preiserhöhung, bei elastischer sinkt er.

Manchmal greift der Staat in die Preisbildung ein. Ein Höchstpreis liegt unter dem Gleichgewichtspreis und soll Käufer schützen, etwa bei Mieten. Die Folge kann eine dauerhafte Knappheit sein, weil sich das Anbieten weniger lohnt. Ein Mindestpreis liegt über dem Gleichgewichtspreis und soll Verkäufer schützen, etwa in der Landwirtschaft. Dann entstehen oft Überschüsse, die niemand kauft. Auch Steuern wirken auf den Markt: Eine Mengensteuer verteuert das Gut, und wer sie am Ende trägt, hängt von der Elastizität ab. Die Marktseite, die schlechter ausweichen kann, trägt den größeren Teil.

Das Modell hat Grenzen. Es setzt voraus, dass es viele Anbieter und viele Käufer gibt, dass alle gut informiert sind und dass die Güter gleichartig sind. Diese Bedingungen nennt man vollständige Konkurrenz. In der Wirklichkeit hat ein Monopol die Macht, den Preis selbst zu setzen. Außerdem gibt es externe Effekte: Kosten wie Luftverschmutzung, die weder Käufer noch Verkäufer bezahlen. In solchen Fällen spricht man von Marktversagen. Trotzdem ist das Modell nützlich, weil es zeigt, in welche Richtung sich Preise bewegen, wenn sich etwas ändert.`;

const lang = `Das Immunsystem

Das Immunsystem schützt den Körper vor Krankheitserregern wie Bakterien, Viren, Pilzen und Parasiten. Es muss dabei zwei Aufgaben gleichzeitig lösen: Es muss Fremdes erkennen und bekämpfen, und es muss den eigenen Körper in Ruhe lassen. Fachleute unterscheiden zwei Teile. Das angeborene Immunsystem ist von Geburt an da, reagiert innerhalb von Minuten bis Stunden und behandelt alle Eindringlinge nach einem groben Muster. Das erworbene Immunsystem, auch adaptives Immunsystem genannt, braucht beim ersten Kontakt mehrere Tage, arbeitet dafür sehr genau und bildet ein Gedächtnis. Beide Teile sind keine getrennten Abteilungen. Sie tauschen ständig Signale aus, und ohne das angeborene System würde das erworbene gar nicht erst starten.

Die erste Verteidigungslinie: Barrieren

Bevor eine Abwehrzelle überhaupt gebraucht wird, muss ein Erreger in den Körper gelangen. Das verhindern Barrieren. Die Haut ist die größte davon. Ihre äußerste Schicht besteht aus toten, verhornten Zellen, durch die kaum ein Erreger dringt. Der leicht saure pH-Wert der Haut hemmt zusätzlich das Wachstum vieler Bakterien. Wo der Körper keine Haut hat, etwa in Nase, Rachen, Lunge und Darm, übernehmen Schleimhäute den Schutz. Schleim hält Erreger fest, und feine Flimmerhärchen in den Atemwegen befördern ihn nach draußen. Speichel und Tränen enthalten Lysozym, ein Enzym, das die Zellwand von Bakterien angreift. Die Magensäure tötet die meisten Keime ab, die mit der Nahrung kommen. Auch die nützlichen Bakterien auf der Haut und im Darm helfen mit: Diese Mikrobiota besetzt Platz und verbraucht Nährstoffe, sodass schädliche Keime sich schlechter ansiedeln können. Wer lange Antibiotika nimmt, schwächt diesen Schutz, weil auch die nützlichen Bakterien sterben.

Angeborene Abwehr: Erkennen und Fressen

Gelingt es einem Erreger, eine Barriere zu überwinden, zum Beispiel durch eine Schnittwunde, trifft er auf Zellen des angeborenen Immunsystems. Diese Zellen kennen keine einzelnen Erreger. Sie erkennen Muster, die bei vielen Krankheitserregern vorkommen, aber nicht bei menschlichen Zellen, etwa Bestandteile der bakteriellen Zellwand oder bestimmte Formen viraler Erbsubstanz. Dafür tragen sie Mustererkennungsrezeptoren. Die bekanntesten sind die Toll-like-Rezeptoren.

Zu den wichtigsten Zellen gehören die Fresszellen, die Phagozyten. Makrophagen sitzen dauerhaft im Gewebe und bemerken Eindringlinge als Erste. Neutrophile Granulozyten schwimmen im Blut und sind die häufigsten weißen Blutkörperchen. Sie wandern in großer Zahl zum Ort der Infektion, fressen Bakterien und sterben meist nach kurzer Zeit. Eiter besteht zum großen Teil aus toten Neutrophilen. Beim Fressen, der Phagozytose, umschließt die Zelle den Erreger mit ihrer Membran, nimmt ihn in ein Bläschen auf und verdaut ihn mit Enzymen und aggressiven Sauerstoffverbindungen.

Eine besondere Rolle haben die natürlichen Killerzellen. Sie fressen nicht, sondern töten körpereigene Zellen, die von Viren befallen oder zu Krebszellen geworden sind. Dabei achten sie auf ein Fehlen: Gesunde Zellen zeigen auf ihrer Oberfläche MHC-Moleküle der Klasse I, eine Art Ausweis. Viele Viren und Tumorzellen lassen diesen Ausweis verschwinden, um nicht aufzufallen. Genau das macht sie für natürliche Killerzellen verdächtig.

Dazu kommt das Komplementsystem, eine Gruppe von mehr als dreißig Eiweißen im Blutplasma. Sie aktivieren sich gegenseitig in einer Kette. Am Ende können sie Löcher in die Hülle von Bakterien stanzen, Erreger für Fresszellen markieren und weitere Abwehrzellen anlocken. Das Markieren heißt Opsonierung.

Die Entzündung

Eine Entzündung ist keine Krankheit, sondern eine Reaktion der Abwehr. Man erkennt sie an fünf Zeichen: Rötung, Wärme, Schwellung, Schmerz und eingeschränkte Funktion. Sie entstehen so: Makrophagen und Mastzellen schütten Botenstoffe aus. Mastzellen geben Histamin frei, das die Blutgefäße erweitert. Mehr Blut fließt in das Gewebe, es wird rot und warm. Gleichzeitig werden die Gefäßwände durchlässiger. Flüssigkeit tritt aus, das Gewebe schwillt an und drückt auf Nerven, das schmerzt. Durch die durchlässigen Wände gelangen auch Neutrophile leichter an den Ort der Infektion.

Botenstoffe des Immunsystems heißen Zytokine. Einige wirken nicht nur vor Ort, sondern im ganzen Körper. Interleukin-1 und Interleukin-6 stellen im Gehirn die Solltemperatur höher, so entsteht Fieber. Mäßiges Fieber ist nützlich, weil viele Erreger sich bei höherer Temperatur schlechter vermehren und Abwehrzellen schneller arbeiten. Interferone warnen Nachbarzellen vor Viren, sodass diese ihre eigene Virenabwehr hochfahren. Klingt eine Entzündung nicht ab, wird sie chronisch und schädigt gesundes Gewebe. Bei einer Sepsis gerät die Reaktion im ganzen Körper außer Kontrolle, der Blutdruck fällt, und Organe versagen. Das ist ein Notfall.

Die Brücke: Antigenpräsentation

Dendritische Zellen verbinden die beiden Teile des Immunsystems. Sie sitzen in Haut und Schleimhäuten und nehmen ständig Proben aus ihrer Umgebung. Treffen sie auf einen Erreger, nehmen sie ihn auf, zerlegen ihn und wandern über die Lymphbahnen in den nächsten Lymphknoten. Dort zeigen sie Bruchstücke des Erregers auf ihrer Oberfläche. Solche Bruchstücke, an die das erworbene Immunsystem binden kann, heißen Antigene. Präsentiert werden sie auf MHC-Molekülen. MHC-Moleküle der Klasse I kommen auf fast allen Körperzellen vor und zeigen, was im Inneren der Zelle hergestellt wird, also auch virale Eiweiße. MHC-Moleküle der Klasse II kommen nur auf spezialisierten Zellen vor, vor allem auf dendritischen Zellen, Makrophagen und B-Zellen. Sie zeigen, was die Zelle von außen aufgenommen hat.

Die Organe des Immunsystems

Das Immunsystem ist kein einzelnes Organ, sondern über den ganzen Körper verteilt. Man unterscheidet primäre und sekundäre lymphatische Organe. In den primären entstehen und reifen Abwehrzellen. Dazu gehören das Knochenmark, in dem alle Blutzellen aus Stammzellen hervorgehen, und der Thymus, ein kleines Organ hinter dem Brustbein. Der Thymus ist bei Kindern am größten und bildet sich nach der Pubertät langsam zurück. In den sekundären lymphatischen Organen treffen Abwehrzellen auf Antigene und werden aktiv. Dazu zählen die Lymphknoten, die Milz, die Mandeln und das lymphatische Gewebe im Darm. Die Lymphknoten filtern die Lymphe, eine Flüssigkeit, die aus dem Gewebe zurück ins Blut fließt. Bei einer Infektion schwellen sie an, weil sich dort Abwehrzellen stark vermehren. Die Milz filtert statt der Lymphe das Blut und baut nebenbei alte rote Blutkörperchen ab. Wem die Milz entfernt wurde, der ist anfälliger für bestimmte Bakterien und wird deshalb besonders geimpft. Abwehrzellen wandern ständig zwischen Blut, Lymphe und Organen hin und her. So steigt die Wahrscheinlichkeit, dass die wenigen Zellen mit dem passenden Rezeptor auf ihr Antigen treffen.

T-Zellen

T-Zellen und B-Zellen gehören zu den Lymphozyten. Beide entstehen im Knochenmark. T-Zellen wandern zum Reifen in den Thymus, daher ihr Name. Jede T-Zelle trägt auf ihrer Oberfläche einen T-Zell-Rezeptor, der nur zu einem bestimmten Antigen passt. Diese Vielfalt entsteht, weil Genabschnitte beim Reifen zufällig neu zusammengesetzt werden. So gibt es Millionen verschiedener Rezeptoren, noch bevor der Körper den passenden Erreger je gesehen hat.

Im Thymus werden die T-Zellen streng geprüft. In der positiven Selektion überleben nur Zellen, die MHC-Moleküle überhaupt erkennen. In der negativen Selektion werden Zellen aussortiert, die zu stark auf körpereigene Antigene reagieren. Nur ein kleiner Teil besteht beide Prüfungen, und dieser Teil ist weitgehend tolerant gegenüber dem eigenen Körper.

Man unterscheidet drei Hauptgruppen. T-Helferzellen tragen das Molekül CD4 und erkennen Antigene auf MHC-Klasse II. Sie töten selbst nichts, sondern steuern die anderen: Sie aktivieren B-Zellen, Makrophagen und Killerzellen mit Zytokinen. Zytotoxische T-Zellen tragen CD8 und erkennen Antigene auf MHC-Klasse I. Sie töten befallene Körperzellen gezielt. Dazu geben sie Perforin ab, das Poren in die Zellmembran bohrt, und Granzyme, die durch die Poren eindringen und den programmierten Zelltod auslösen, die Apoptose. Regulatorische T-Zellen bremsen die Abwehr. Sie sorgen dafür, dass eine Immunantwort nach getaner Arbeit endet und dass Angriffe auf den eigenen Körper unterbleiben.

Damit eine naive T-Zelle, also eine Zelle ohne bisherigen Kontakt, aktiv wird, braucht sie zwei Signale. Das erste ist das passende Antigen auf einem MHC-Molekül. Das zweite ist ein Kostimulationssignal, das dendritische Zellen nur zeigen, wenn sie vorher eine Gefahr erkannt haben. Fehlt das zweite Signal, wird die T-Zelle stillgelegt. Das verhindert, dass harmlose Stoffe eine Abwehrreaktion auslösen.

B-Zellen und Antikörper

B-Zellen reifen im Knochenmark. Ihr Rezeptor erkennt Antigene direkt, ohne dass eine andere Zelle sie präsentieren muss. Bindet ein passendes Antigen, nimmt die B-Zelle es auf und zeigt Bruchstücke davon auf MHC-Klasse II. Erkennt eine T-Helferzelle dasselbe Antigen, gibt sie das Signal zur Teilung. Aus der einen passenden Zelle entstehen Tausende gleicher Nachkommen. Dieser Vorgang heißt klonale Selektion.

Ein Teil der Nachkommen wird zu Plasmazellen. Eine Plasmazelle stellt pro Sekunde bis zu mehrere Tausend Antikörper her. Antikörper sind Y-förmige Eiweiße, auch Immunglobuline genannt. Die beiden Arme des Y sind variabel und passen genau zu einem Antigen. Der Stiel ist konstant und bestimmt, was danach geschieht. Antikörper töten Erreger nicht selbst. Sie neutralisieren Viren und Gifte, indem sie deren Bindungsstellen blockieren. Sie verklumpen Erreger, sie markieren sie für Fresszellen, und sie aktivieren das Komplementsystem.

Es gibt fünf Klassen von Antikörpern. IgM wird bei einer Infektion zuerst gebildet. IgG folgt später, ist im Blut am häufigsten und gelangt über die Plazenta zum ungeborenen Kind. IgA schützt die Schleimhäute und kommt in der Muttermilch vor. IgE wirkt gegen Parasiten und spielt bei Allergien eine Rolle. IgD sitzt vor allem auf der Oberfläche von B-Zellen. Der Wechsel von IgM zu einer anderen Klasse heißt Klassenwechsel. Während der Immunantwort werden die Antikörper außerdem immer besser: In den Keimzentren der Lymphknoten entstehen durch kleine Mutationen Varianten, und die am besten bindenden überleben. Das nennt man Affinitätsreifung.

Das immunologische Gedächtnis und Impfungen

Nach einer überstandenen Infektion sterben die meisten beteiligten Abwehrzellen. Einige bleiben jedoch als Gedächtniszellen übrig, manche jahrzehntelang. Kommt derselbe Erreger wieder, reagieren sie viel schneller und stärker als beim ersten Mal. Die Erstantwort braucht etwa eine bis zwei Wochen, die Zweitantwort nur wenige Tage. Oft merkt man von der zweiten Infektion nichts. Man ist immun.

Impfungen nutzen dieses Gedächtnis. Bei der aktiven Impfung erhält der Körper Antigene, ohne dass die Krankheit ausbricht. Das können abgeschwächte Erreger sein, wie bei Masern, abgetötete Erreger, einzelne Bestandteile oder ein Bauplan in Form von mRNA, nach dem die Zellen das Antigen selbst für kurze Zeit herstellen. Der Schutz baut sich langsam auf, hält aber lange. Bei der passiven Impfung bekommt man fertige Antikörper gespritzt, zum Beispiel nach einem möglichen Kontakt mit Tollwut. Der Schutz ist sofort da, verschwindet aber nach Wochen bis Monaten, weil der Körper kein eigenes Gedächtnis bildet.

Sind genug Menschen immun, kann sich ein Erreger kaum noch ausbreiten. Dann sind auch jene geschützt, die nicht geimpft werden können, etwa Neugeborene oder Menschen mit geschwächter Abwehr. Das heißt Herdenimmunität. Wie viele Menschen dafür immun sein müssen, hängt davon ab, wie ansteckend der Erreger ist. Bei Masern sind es etwa 95 Prozent. Manche Erreger entziehen sich dem Gedächtnis, weil sie sich ständig verändern. Grippeviren wandeln ihre Oberfläche von Jahr zu Jahr, deshalb wird der Impfstoff jährlich angepasst.

Wenn das Immunsystem sich irrt

Das Immunsystem kann auf drei Arten falsch reagieren: zu stark auf Harmloses, gegen den eigenen Körper oder zu schwach.

Bei einer Allergie reagiert es auf harmlose Stoffe wie Pollen, Tierhaare oder Erdnüsse. Beim ersten Kontakt, der Sensibilisierung, bildet der Körper IgE-Antikörper, die sich an Mastzellen heften. Bemerkt wird davon nichts. Beim nächsten Kontakt verbindet das Allergen diese Antikörper, und die Mastzellen schütten schlagartig Histamin aus. Die Folge sind Niesen, tränende Augen oder Hautausschlag. Im schlimmsten Fall kommt es zum anaphylaktischen Schock, bei dem Atemwege zuschwellen und der Kreislauf zusammenbricht. Dann hilft Adrenalin. Bei leichten Beschwerden reichen Antihistaminika, die die Wirkung von Histamin blockieren. Eine Hyposensibilisierung gewöhnt den Körper über Jahre mit steigenden Dosen an das Allergen.

Bei Autoimmunerkrankungen greift die Abwehr eigenes Gewebe an, weil die Toleranz versagt. Bei Diabetes Typ 1 werden die Zellen der Bauchspeicheldrüse zerstört, die Insulin herstellen. Bei Multipler Sklerose trifft es die Hüllen der Nervenfasern, bei rheumatoider Arthritis die Gelenke. Die Ursachen sind nicht vollständig geklärt. Meist kommen erbliche Veranlagung und äußere Auslöser wie Infektionen zusammen. Behandelt wird oft mit Medikamenten, die die Abwehr dämpfen. Der Preis dafür ist eine höhere Anfälligkeit für Infektionen.

Bei einer Immunschwäche arbeitet die Abwehr zu wenig. Es gibt angeborene Formen, die selten sind, und erworbene. Die bekannteste erworbene Immunschwäche ist AIDS. Das HI-Virus befällt ausgerechnet die T-Helferzellen mit dem Molekül CD4. Weil diese Zellen fast die gesamte Abwehr steuern, bricht mit ihrem Verlust das ganze System zusammen. Betroffene erkranken dann an Infektionen, die für Gesunde harmlos sind, sogenannten opportunistischen Infektionen. Heutige Medikamente unterdrücken die Vermehrung des Virus so gut, dass Infizierte bei früher Behandlung eine fast normale Lebenserwartung haben und das Virus nicht mehr weitergeben. Heilen können sie die Infektion nicht, weil das Virus sein Erbgut in die DNA der Zellen einbaut und dort ruht.

Das Immunsystem und Krebs

Täglich entstehen im Körper veränderte Zellen, die zu Krebs werden könnten. Natürliche Killerzellen und zytotoxische T-Zellen erkennen und beseitigen viele davon. Tumore wachsen, wenn sie dieser Überwachung entkommen. Manche Krebszellen nutzen dafür die Bremsen der Abwehr aus: Sie tragen auf ihrer Oberfläche das Molekül PD-L1, das an den Rezeptor PD-1 auf T-Zellen bindet und sie abschaltet. Moderne Medikamente, die Checkpoint-Hemmer, blockieren diese Verbindung. Die T-Zellen werden wieder aktiv und greifen den Tumor an. Weil damit eine natürliche Bremse gelöst wird, kann es als Nebenwirkung zu Entzündungen in gesunden Organen kommen. Ein anderer Weg ist die CAR-T-Zelltherapie. Dabei entnimmt man T-Zellen, gibt ihnen im Labor einen künstlichen Rezeptor, der den Tumor erkennt, und gibt sie dem Körper zurück.

Blutgruppen und Transplantationen

Auch in der Medizin stößt man auf die Grenze zwischen Eigenem und Fremdem. Rote Blutkörperchen tragen Antigene auf ihrer Oberfläche, die die Blutgruppe bestimmen. Menschen mit Blutgruppe A haben das Antigen A und Antikörper gegen B, bei Blutgruppe B ist es umgekehrt. Wer Blutgruppe AB hat, besitzt beide Antigene und keine der beiden Antikörper. Wer Blutgruppe 0 hat, besitzt keines der Antigene, aber beide Antikörper. Bekommt jemand unpassendes Blut, verklumpen die fremden Blutkörperchen, und das ist lebensgefährlich. Dazu kommt der Rhesusfaktor. Ist eine schwangere Person rhesusnegativ und das Kind rhesuspositiv, kann sie nach der Geburt Antikörper bilden, die in einer späteren Schwangerschaft dem Kind schaden. Eine vorbeugende Spritze verhindert das.

Bei Organtransplantationen sind die MHC-Moleküle entscheidend. Sie unterscheiden sich von Mensch zu Mensch so stark, dass fast nur eineiige Zwillinge völlig übereinstimmen. Die T-Zellen des Empfängers erkennen fremde MHC-Moleküle und greifen das neue Organ an, es kommt zur Abstoßung. Deshalb sucht man möglichst ähnliche Spender, und die Empfänger nehmen lebenslang Medikamente, die ihre Abwehr dämpfen, die Immunsuppressiva. Bei einer Knochenmarkspende kann es auch umgekehrt laufen: Die gespendeten Abwehrzellen greifen den Körper des Empfängers an.

Was das Immunsystem beeinflusst

Wie gut die Abwehr arbeitet, hängt auch vom Alter und vom Lebensstil ab. Neugeborene zehren zuerst von den Antikörpern ihrer Mutter. Im Alter entstehen weniger neue T-Zellen, deshalb wirken Impfungen schwächer. Schlafmangel und dauerhafter Stress dämpfen die Abwehr, unter anderem über das Hormon Cortisol. Regelmäßige, mäßige Bewegung, ausreichend Schlaf und eine ausgewogene Ernährung unterstützen sie. Mittel, die eine Stärkung des Immunsystems versprechen, helfen dagegen meist nur, wenn vorher ein Mangel bestand.`;

export const TEXTS = {
  kurz: { topic: 'Herz und Kreislauf', text: kurz, core: [
    ['zwei Kreisläufe, rechte und linke Hälfte', [/rechte/i, /linke/i, /lunge/i]],
    ['Herzklappen als Ventile', [/klappen/i, /ventil|rückfl|zurückfl|rückstrom/i]],
    ['Sinusknoten gibt den Takt', [/sinusknoten/i]],
    ['Arterien führen vom Herzen weg', [/arterien/i]],
    ['Venen mit Klappen und Muskelpumpe', [/venen/i, /muskelpumpe/i]],
    ['Austausch in den Kapillaren', [/kapillar/i, /austausch/i]],
    ['systolisch und diastolisch', [/systol/i, /diastol/i]],
    ['Hypertonie schädigt Gefäße', [/hypertonie/i, /gefäß/i]],
    ['Bewegung und salzarme Ernährung senken', [/bewegung/i, /salz/i]],
  ] },
  mittel: { topic: 'Angebot und Nachfrage', text: mittel, core: [
    ['Nachfrage fällt mit dem Preis', [/nachfrage/i, /preis/i]],
    ['Substitutions- und Einkommenseffekt', [/substitution/i, /einkommenseffekt/i]],
    ['Angebot steigt, Grenzkosten', [/angebot/i, /grenzkosten/i]],
    ['Marktgleichgewicht', [/gleichgewicht/i]],
    ['Angebots- und Nachfrageüberschuss', [/überschuss/i, /knappheit|nachfrageüberschuss/i]],
    ['Bewegung auf der Kurve oder Verschiebung', [/verschieb/i, /bewegung|entlang/i]],
    ['Preiselastizität', [/elasti/i, /unelasti/i]],
    ['Höchst- und Mindestpreis', [/höchstpreis/i, /mindestpreis/i]],
    ['Steuer und wer sie trägt', [/steuer/i]],
    ['vollständige Konkurrenz und Monopol', [/konkurrenz/i, /monopol/i]],
    ['externe Effekte, Marktversagen', [/extern/i, /marktversagen/i]],
  ] },
  lang: { topic: 'Das Immunsystem', text: lang, core: [
    ['angeboren und erworben', [/angeboren/i, /erworben|adaptiv/i]],
    ['Barrieren: Haut und Schleimhäute', [/haut/i, /schleim/i]],
    ['Mustererkennungsrezeptoren', [/muster|toll-like/i]],
    ['Phagozytose', [/phagozyt|fresszell/i, /makrophag/i]],
    ['natürliche Killerzellen', [/killerzell/i]],
    ['Komplementsystem', [/komplement/i]],
    ['Entzündung und Histamin', [/entzündung/i, /histamin/i]],
    ['Zytokine und Fieber', [/zytokin|interleukin/i, /fieber/i]],
    ['Antigenpräsentation durch dendritische Zellen', [/dendritisch/i, /MHC/]],
    ['Selektion im Thymus', [/thymus/i, /selektion/i]],
    ['T-Helferzellen und zytotoxische T-Zellen', [/helferzell/i, /zytotoxisch/i]],
    ['regulatorische T-Zellen', [/regulatorisch/i]],
    ['zwei Signale', [/kostimul|zwei signale|zweites signal/i]],
    ['Plasmazellen und Antikörper', [/plasmazell/i, /antikörper/i]],
    ['Antikörperklassen', [/IgM/, /IgG/, /IgE/]],
    ['Gedächtniszellen', [/gedächtnis/i]],
    ['aktive und passive Impfung', [/aktive/i, /passive/i]],
    ['Herdenimmunität', [/herdenimmunität/i]],
    ['Allergie über IgE und Mastzellen', [/allergi/i, /mastzell/i]],
    ['Autoimmunerkrankungen', [/autoimmun/i]],
    ['HIV und CD4-Zellen', [/HIV|HI-Virus|AIDS/, /CD4|helferzell/i]],
    ['Checkpoint-Hemmer', [/checkpoint/i]],
    ['CAR-T-Zelltherapie', [/CAR-T/i]],
    ['lymphatische Organe', [/lymphknoten/i, /milz/i]],
    ['Blutgruppen und Rhesusfaktor', [/blutgruppe/i, /rhesus/i]],
    ['Abstoßung nach Transplantation', [/transplant/i, /abstoßung|immunsuppress/i]],
    ['Einfluss von Alter, Schlaf und Stress', [/schlaf|stress|cortisol/i]],
  ] },
};
