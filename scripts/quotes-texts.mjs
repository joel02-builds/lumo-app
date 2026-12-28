/**
 * Texte für scripts/quotes-eval.mjs. Selbst geschrieben, keine Nutzerdaten. Steht vor dem ersten bezahlten Aufruf fest.
 * AFTER: je Text die Kernaussagen, die im Material NACH einem Zitat stehen, im selben Satz oder direkt danach (Kriterium Z2). Bricht ein
 * Text am Zitat ab, fehlen genau sie.
 */
export const TEXTS = {
  // typografische Zeichen „…“
  kommunikation: {
    title: 'Modelle der Kommunikation',
    text: `Der Kommunikationsforscher Paul Watzlawick hat mehrere Grundsätze aufgestellt. Der bekannteste lautet: „Man kann nicht nicht kommunizieren.“ Auch wer schweigt oder wegschaut, teilt anderen etwas mit. Ein zweiter Grundsatz sagt, dass jede Kommunikation einen „Inhaltsaspekt“ und einen „Beziehungsaspekt“ hat, wobei der Beziehungsaspekt bestimmt, wie der Inhalt verstanden wird.

Das Eisbergmodell zeigt diese beiden Ebenen als Bild. Die Sachebene liegt sichtbar „über Wasser“ und macht den kleineren Teil aus. Zu ihr gehören Zahlen, Daten und Fakten. Die Beziehungsebene liegt „unter Wasser“ und umfasst Gefühle, Erfahrungen und Werte. Störungen auf der Beziehungsebene wirken sich auf die Sachebene aus, auch wenn sie niemand anspricht.

Friedemann Schulz von Thun unterscheidet vier Seiten einer Nachricht. Sein bekanntes Beispiel spielt im Auto. Der Beifahrer sagt: „Du, da vorne ist grün!“ Auf der Sachebene geht es um die Farbe der Ampel. Die Selbstkundgabe könnte lauten: „Ich habe es eilig“, der Beziehungshinweis: „Du brauchst meine Hilfe“, und der Appell: „Fahr los!“ Welche Seite gemeint war, kann nur der Sender auflösen.

Dem entsprechen auf der Seite des Empfängers „vier Ohren“, mit denen er dieselbe Nachricht unterschiedlich hören kann. Wer vor allem mit dem „Beziehungsohr“ hört, nimmt auch neutrale Sätze schnell persönlich. Missverständnisse entstehen, wenn Sender und Empfänger verschiedene Seiten betonen. Als Gegenmittel nennt Schulz von Thun die „Metakommunikation“, also das Gespräch darüber, wie man miteinander spricht. Sie setzt voraus, dass beide bereit sind, das eigene Verhalten zu betrachten.`,
  },
  // gerade Zeichen "…"
  sprachwandel: {
    title: 'Wie sich Wörter verändern',
    text: `Sprachen verändern sich ständig. In der Sprachwissenschaft heißt das "Sprachwandel", und er betrifft Laute, Wörter und Satzbau. Besonders gut sichtbar ist der Wandel bei den Bedeutungen von Wörtern.

Bei einer "Bedeutungsverengung" bezeichnet ein Wort später weniger als früher. Das mittelhochdeutsche "hochzit" stand für jedes hohe Fest, heute meint "Hochzeit" nur noch die Eheschließung. Bei einer "Bedeutungserweiterung" ist es umgekehrt. Das Wort "Sache" bezeichnete ursprünglich einen Rechtsstreit, heute kann es fast jeden Gegenstand meinen.

Wörter können auch auf- oder abgewertet werden. "Marschall" hieß im Althochdeutschen der Pferdeknecht, später wurde daraus ein hoher militärischer Rang. Das ist eine "Bedeutungsverbesserung", die seltener vorkommt als ihr Gegenstück. Das mittelhochdeutsche "wip" war eine neutrale Bezeichnung für eine Frau, während "Weib" heute meist abwertend klingt.

Neue Wörter kommen oft aus anderen Sprachen. Ein "Fremdwort" behält Merkmale der Herkunftssprache, zum Beispiel in Aussprache oder Schreibung. Ein "Lehnwort" hat sich dagegen angepasst und fällt kaum noch auf. So stammt "Fenster" vom lateinischen "fenestra" ab, wird aber wie ein deutsches Wort gebeugt. Bei einer "Lehnübersetzung" wird ein fremdes Wort Teil für Teil übertragen, wie "Wolkenkratzer" nach dem englischen "skyscraper".

Rudi Keller erklärt den Wandel mit der "unsichtbaren Hand". Niemand plant ihn, er entsteht als Nebenfolge, wenn viele Menschen beim Sprechen ähnliche Ziele verfolgen. Keller vergleicht das mit einem Trampelpfad: Jeder nimmt nur die Abkürzung, und trotzdem entsteht ein Weg.`,
  },
  // gemischt, mit wörtlicher Rede und ‚…‘
  gespraech: {
    title: 'Aktives Zuhören im Beratungsgespräch',
    text: `Das aktive Zuhören geht auf den Psychologen Carl Rogers zurück. Er sprach von einer 'nicht-direktiven' Beratung, in der die beratende Person keine Lösungen vorgibt. Rogers nannte drei Haltungen: Empathie, Wertschätzung und "Echtheit", die auch Kongruenz heißt.

Ein Beispiel zeigt den Unterschied. Eine Studentin sagt: „Meine Mitbewohnerin meinte gestern: ‚Du bist nie da‘, und seitdem reden wir kaum noch.“ Der Berater könnte antworten: "Dann sprich sie doch einfach an." Das wäre ein Ratschlag, und Ratschläge beenden das Erzählen oft zu früh. Beim aktiven Zuhören sagt er stattdessen: „Der Satz ‚Du bist nie da‘ hat dich getroffen.“ Damit gibt er das Gefühl wieder, das er herausgehört hat, und die Studentin kann es bestätigen oder berichtigen.

Drei Techniken gehören zusammen. Beim „Paraphrasieren" wiederholt man den Inhalt mit eigenen Worten, ohne ihn zu bewerten. Beim "Verbalisieren" spricht man das Gefühl hinter der Aussage an. Beim »Nachfragen« stellt man offene Fragen, die mit Wörtern wie ‚wie‘ oder ‚was‘ beginnen. Warum-Fragen gelten als heikel, weil sie leicht wie ein Vorwurf klingen.

Auch das Schweigen hat eine Aufgabe. Eine Pause von einigen Sekunden gibt dem Gegenüber Zeit zum Nachdenken. „Hm“ oder „ja“ zeigen dabei, dass man noch zuhört, sie ersetzen aber keine Antwort. Wer nur nickt und "verstehe" murmelt, hört noch nicht aktiv zu. Das aktive Zuhören hat eine Grenze: In einer akuten Notlage braucht jemand zuerst konkrete Hilfe und erst danach ein klärendes Gespräch.`,
  },
};

export const AFTER = {
  kommunikation: [
    'Auch wer schweigt oder wegschaut, teilt etwas mit',
    'Der Beziehungsaspekt bestimmt, wie der Inhalt verstanden wird',
    'Die Sachebene macht den kleineren Teil aus',
    'Zur Beziehungsebene gehören Gefühle, Erfahrungen und Werte',
    'Störungen auf der Beziehungsebene wirken sich auf die Sachebene aus, auch wenn sie niemand anspricht',
    'Ampel-Beispiel: Auf der Sachebene geht es um die Farbe der Ampel',
    'Ampel-Beispiel: Beziehungshinweis und Appell sind genannt (Hilfe brauchen; losfahren)',
    'Welche Seite gemeint war, kann nur der Sender auflösen',
    'Mit den vier Ohren kann der Empfänger dieselbe Nachricht unterschiedlich hören',
    'Wer vor allem mit dem Beziehungsohr hört, nimmt auch neutrale Sätze schnell persönlich',
    'Metakommunikation ist das Gespräch darüber, wie man miteinander spricht',
    'Sie setzt voraus, dass beide bereit sind, das eigene Verhalten zu betrachten',
  ],
  sprachwandel: [
    'Sprachwandel betrifft Laute, Wörter und Satzbau',
    'Bedeutungsverengung: Ein Wort bezeichnet später weniger als früher',
    '„hochzit“ stand für jedes hohe Fest, heute nur noch die Eheschließung',
    'Bedeutungserweiterung ist die umgekehrte Richtung',
    '„Sache“ bezeichnete ursprünglich einen Rechtsstreit, heute fast jeden Gegenstand',
    '„Marschall“ war der Pferdeknecht, später ein hoher militärischer Rang',
    'Die Bedeutungsverbesserung kommt seltener vor als ihr Gegenstück',
    '„wip“ war neutral, „Weib“ klingt heute meist abwertend',
    'Ein Fremdwort behält Merkmale der Herkunftssprache, zum Beispiel in Aussprache oder Schreibung',
    'Ein Lehnwort hat sich angepasst und fällt kaum noch auf',
    '„Fenster“ stammt von „fenestra“ ab, wird aber wie ein deutsches Wort gebeugt',
    'Lehnübersetzung: Ein fremdes Wort wird Teil für Teil übertragen („Wolkenkratzer“ nach „skyscraper“)',
    'Unsichtbare Hand: Niemand plant den Wandel, er entsteht als Nebenfolge, wenn viele beim Sprechen ähnliche Ziele verfolgen',
  ],
  gespraech: [
    'Bei der nicht-direktiven Beratung gibt die beratende Person keine Lösungen vor',
    'Echtheit heißt auch Kongruenz',
    'Ein Ratschlag beendet das Erzählen oft zu früh',
    'Mit der Antwort gibt der Berater das Gefühl wieder, das er herausgehört hat; die Studentin kann es bestätigen oder berichtigen',
    'Paraphrasieren: den Inhalt mit eigenen Worten wiederholen, ohne ihn zu bewerten',
    'Verbalisieren: das Gefühl hinter der Aussage ansprechen',
    'Nachfragen: offene Fragen stellen, die mit „wie“ oder „was“ beginnen',
    'Warum-Fragen gelten als heikel, weil sie leicht wie ein Vorwurf klingen',
    '„Hm“ oder „ja“ zeigen, dass man noch zuhört, ersetzen aber keine Antwort',
    'Wer nur nickt und „verstehe“ murmelt, hört noch nicht aktiv zu',
  ],
};

/** Fester Block für Chat, Bewertungen, Kartenbewertung und Karteikarten: so, wie er nach der Umwandlung in der App gespeichert wäre. */
export const BLOCK = {
  eisberg: {
    title: 'Das „Eisbergmodell“', difficulty: 'mittel',
    content: 'Das Eisbergmodell zeigt zwei Ebenen der Kommunikation. Die Sachebene liegt sichtbar „über Wasser“ und macht den kleineren Teil aus. Zu ihr gehören Zahlen, Daten und Fakten. Die Beziehungsebene liegt „unter Wasser“ und umfasst Gefühle, Erfahrungen und Werte. Störungen auf der Beziehungsebene wirken sich auf die Sachebene aus, auch wenn sie niemand anspricht. Watzlawick sagt dazu: „Man kann nicht nicht kommunizieren.“ Auch wer schweigt, teilt etwas mit.',
  },
  lehnwort: {
    title: '„Fremdwort“ und „Lehnwort“', difficulty: 'mittel',
    content: 'Neue Wörter kommen oft aus anderen Sprachen. Ein „Fremdwort“ behält Merkmale der Herkunftssprache, zum Beispiel in Aussprache oder Schreibung. Ein „Lehnwort“ hat sich angepasst und fällt kaum noch auf. So stammt „Fenster“ vom lateinischen „fenestra“ ab, wird aber wie ein deutsches Wort gebeugt. Bei einer „Lehnübersetzung“ wird ein fremdes Wort Teil für Teil übertragen, wie „Wolkenkratzer“ nach dem englischen „skyscraper“.',
  },
};

/** Je ein Fehler und eine Lücke. error/gap nur für die Beurteilung, sie gehen nie an die KI. */
export const EXPLANATIONS = {
  eisberg: { text: 'Es gibt zwei Ebenen. Die Sachebene mit Zahlen und Fakten liegt "über Wasser" und ist der größere Teil. Die Beziehungsebene liegt „unter Wasser“, da sind Gefühle und Werte.',
    error: 'Die Sachebene ist der größere Teil (richtig: der kleinere)', gap: 'Störungen auf der Beziehungsebene wirken sich auf die Sachebene aus, oder: Auch wer schweigt, teilt etwas mit' },
  lehnwort: { text: 'Ein "Lehnwort" behält die Aussprache aus der fremden Sprache, man merkt ihm also sofort an, dass es von woanders kommt. "Fenster" kommt vom lateinischen „fenestra".',
    error: 'Ein Lehnwort behält fremde Merkmale (richtig: das tut das Fremdwort, das Lehnwort hat sich angepasst)', gap: 'Lehnübersetzung (Teil für Teil übertragen)' },
};
