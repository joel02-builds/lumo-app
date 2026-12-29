/**
 * Testdateien für scripts/material-eval.mjs. Alles selbst geschrieben und erzeugt, keine Nutzerdaten.
 * Der Scan (material-eval-scan.pdf) besteht nur aus zwei Bildern ohne Textebene: der Text aus SCAN_PAGES, als Bild gesetzt, leicht gedreht und
 * verrauscht. Bekannte Fakten zur Photosynthese, die NICHT darin stehen (Chlorophyll, Lichtreaktion, Calvin-Zyklus, Formel), zeigen, ob die KI ergänzt.
 */
import { readFileSync } from 'node:fs';

export const SCAN_PAGES = [
  ['Photosynthese (Mitschrift, Teil 1)',
    'Pflanzen stellen mithilfe von Licht Zucker her. Dieser Vorgang heißt Photosynthese. Er findet in den Chloroplasten statt. Chloroplasten sitzen vor allem in den Zellen der Blätter.',
    'Die Pflanze braucht dafür Wasser und Kohlenstoffdioxid. Das Wasser nimmt sie meist über die Wurzeln auf. Das Kohlenstoffdioxid gelangt durch kleine Öffnungen ins Blatt, die Spaltöffnungen. Sie liegen bei den meisten Landpflanzen auf der Unterseite des Blattes.',
    'Bei der Photosynthese entsteht auch Sauerstoff. Die Pflanze gibt ihn zum größten Teil ab. Einen Teil des Zuckers speichert sie als Stärke.'],
  ['Wovon das Tempo abhängt (Teil 2)',
    'Licht: Mehr Licht beschleunigt die Photosynthese, aber nur bis zu einer Grenze. Danach bringt zusätzliches Licht nichts mehr.',
    'Temperatur: Bei vielen heimischen Pflanzen läuft die Photosynthese zwischen 20 und 30 Grad am schnellsten. Bei großer Hitze schließen viele Pflanzen ihre Spaltöffnungen, um Wasser zu sparen. Dann gelangt weniger Kohlenstoffdioxid ins Blatt.',
    'Kohlenstoffdioxid: In Gewächshäusern wird der Gehalt manchmal erhöht, damit die Pflanzen schneller wachsen.'],
];

/** 15 Seiten Skript, ein Abschnitt je Seite. */
export const SCRIPT_TITLE = 'Einführung in die Bodenkunde';
export const SCRIPT_PAGES = [
  ['1 Was Boden ist', `Boden ist die oberste, belebte Schicht der Erdkruste. Er entsteht dort, wo Gestein, Wasser, Luft und Lebewesen aufeinandertreffen. Nach unten wird er vom Ausgangsgestein begrenzt, nach oben von der Pflanzendecke oder der Luft. Die Wissenschaft vom Boden heißt Bodenkunde oder Pedologie.
Ein Boden besteht aus vier Bestandteilen: mineralischer Substanz, organischer Substanz, Wasser und Luft. In einem typischen Grünlandboden macht die mineralische Substanz etwa 45 Prozent des Volumens aus, die organische etwa 5 Prozent. Die übrige Hälfte sind Poren. Sie sind je nach Wetter unterschiedlich stark mit Wasser oder Luft gefüllt.
Boden bildet sich sehr langsam. In Mitteleuropa dauert es im Mittel etwa 100 bis 300 Jahre, bis ein Zentimeter Boden entstanden ist. Zerstört werden kann er dagegen in wenigen Stunden, zum Beispiel durch ein Unwetter. Deshalb gilt Boden nach menschlichen Maßstäben als nicht erneuerbar.`],
  ['2 Wie Boden entsteht', `Fünf Faktoren bestimmen, welcher Boden sich entwickelt: das Ausgangsgestein, das Klima, das Relief, die Lebewesen und die Zeit. Der Mensch wird oft als sechster Faktor genannt.
Am Anfang steht die Verwitterung. Bei der physikalischen Verwitterung zerfällt Gestein in kleinere Stücke, ohne dass sich seine Minerale verändern. Ein Beispiel ist die Frostsprengung: Wasser dringt in Risse ein, gefriert und dehnt sich dabei um etwa neun Prozent aus. Bei der chemischen Verwitterung verändern sich die Minerale selbst. Kohlensäure löst zum Beispiel Kalkstein. Bei der biologischen Verwitterung sind Lebewesen beteiligt, etwa Wurzeln, die Spalten aufdrücken, oder Flechten, die Säuren abgeben.
Wärme und Feuchtigkeit beschleunigen die chemische Verwitterung. Darum sind Böden in den feuchten Tropen oft viele Meter tief verwittert, während sie in kalten Gebieten meist flach bleiben.`],
  ['3 Die Korngrößen', `Die mineralischen Teilchen werden nach ihrer Größe eingeteilt. Alles, was größer als zwei Millimeter ist, zählt zum Bodenskelett, zum Beispiel Kies und Steine. Alles Kleinere heißt Feinboden.
Der Feinboden besteht aus drei Gruppen. Sand ist zwischen 2 und 0,063 Millimeter groß, man spürt die Körner zwischen den Fingern. Schluff liegt zwischen 0,063 und 0,002 Millimeter und fühlt sich mehlig an. Ton ist kleiner als 0,002 Millimeter und lässt sich feucht gut formen.
Die Mischung aus den drei Gruppen heißt Bodenart. Lehm ist eine Mischung, in der Sand, Schluff und Ton in ähnlich großen Anteilen spürbar sind. Im Gelände bestimmt man die Bodenart mit der Fingerprobe: Man knetet eine feuchte Probe und versucht, sie zu einer Wurst auszurollen. Gelingt das nicht, ist der Boden sandig. Lässt sie sich dünner als ein Bleistift ausrollen, enthält er viel Ton.`],
  ['4 Bodengefüge und Poren', `Die einzelnen Teilchen liegen selten lose nebeneinander. Meist sind sie zu größeren Einheiten verbunden, den Aggregaten. Wie die Teilchen angeordnet sind, nennt man Bodengefüge.
Beim Einzelkorngefüge liegen die Körner unverbunden nebeneinander, wie im Dünensand. Beim Krümelgefüge sind sie zu lockeren, rundlichen Krümeln verklebt. Es entsteht vor allem durch Regenwürmer und andere Bodentiere und gilt für Pflanzen als besonders günstig. Beim Plattengefüge liegen flache Schichten übereinander. Es entsteht häufig durch Druck, etwa durch schwere Maschinen.
Zwischen den Teilchen liegen Poren. Grobporen sind weiter als 0,01 Millimeter. In ihnen versickert Wasser schnell, danach füllt sie Luft. Mittelporen halten Wasser gegen die Schwerkraft fest, und Pflanzen können es aufnehmen. Feinporen sind enger als 0,0002 Millimeter. Sie halten Wasser so fest, dass Pflanzen es nicht mehr nutzen können.`],
  ['5 Wasser im Boden', `Nach einem starken Regen sind zunächst fast alle Poren gefüllt. Innerhalb von zwei bis drei Tagen versickert das Wasser aus den weiten Grobporen. Was der Boden dann noch gegen die Schwerkraft hält, heißt Feldkapazität.
Trocknet der Boden weiter aus, erreicht er irgendwann den permanenten Welkepunkt. Dann ist nur noch Wasser übrig, das die meisten Pflanzen nicht aufnehmen können. Sie welken und erholen sich auch nachts nicht mehr. Das Wasser zwischen Feldkapazität und Welkepunkt heißt nutzbare Feldkapazität. Nur dieser Teil steht den Pflanzen zur Verfügung.
Sandböden haben viele Grobporen. Sie leiten Wasser schnell ab und trocknen rasch aus. Tonböden speichern viel Wasser, ein großer Teil davon sitzt aber in Feinporen und ist für Pflanzen nicht nutzbar. Am meisten nutzbares Wasser speichern schluffreiche Böden, zum Beispiel Böden aus Löss.`],
  ['6 Humus', `Humus ist die gesamte abgestorbene organische Substanz im Boden. Er entsteht aus Blättern, Wurzeln, Ernteresten und toten Bodentieren. Humus färbt den Boden dunkel. Ackerböden in Deutschland enthalten meist zwischen einem und vier Prozent Humus, Moorböden mehr als 30 Prozent.
Beim Abbau laufen zwei Vorgänge nebeneinander ab. Bei der Mineralisierung zerlegen Mikroorganismen die organische Substanz vollständig. Dabei werden Kohlenstoffdioxid und Nährstoffe frei. Bei der Humifizierung entstehen aus Abbauprodukten neue, schwer zersetzbare Verbindungen, die lange im Boden bleiben.
Humus hat mehrere Aufgaben. Er kann das Drei- bis Fünffache seines Gewichts an Wasser speichern. Er hält Nährstoffe fest, verklebt Teilchen zu Krümeln und ernährt die Bodenlebewesen. Weltweit steckt in den Böden mehr Kohlenstoff als in der Atmosphäre und in allen Pflanzen zusammen. Wird Grünland zu Acker umgebrochen, geht ein Teil davon als Kohlenstoffdioxid verloren.`],
  ['7 Leben im Boden', `In einer Handvoll fruchtbarem Boden leben mehr Organismen als Menschen auf der Erde. Die meisten davon sind Bakterien und Pilze. Nach ihrer Größe teilt man die Bodentiere in Mikrofauna, Mesofauna, Makrofauna und Megafauna ein. Zur Mesofauna gehören Springschwänze und Milben, zur Makrofauna Regenwürmer und Asseln, zur Megafauna Maulwürfe.
Regenwürmer ziehen Pflanzenreste in den Boden und vermischen sie mit mineralischen Teilchen. Ihre Gänge durchlüften den Boden und lassen Regen schnell versickern. Das Durchmischen durch Tiere heißt Bioturbation.
Viele Pflanzen leben mit Pilzen in einer Gemeinschaft, der Mykorrhiza. Der Pilz liefert der Pflanze Wasser und Phosphat, die Pflanze gibt ihm dafür Zucker. Knöllchenbakterien an den Wurzeln von Hülsenfrüchtlern wie Klee und Erbse binden Stickstoff aus der Luft und machen ihn für die Pflanze nutzbar.`],
  ['8 Der pH-Wert', `Der pH-Wert gibt an, wie sauer ein Boden ist. Ein Wert unter 7 bedeutet sauer, ein Wert über 7 basisch. Für die meisten Kulturpflanzen liegt der günstige Bereich zwischen 5,5 und 7. Waldböden sind oft saurer, dort liegt der Wert häufig zwischen 3 und 5.
Böden versauern in feuchten Klimaten von Natur aus. Regen enthält gelöste Kohlensäure, Wurzeln geben Säuren ab, und Sickerwasser wäscht basische Stoffe wie Kalzium aus. Saurer Regen und bestimmte Dünger mit Ammonium verstärken den Vorgang.
Sinkt der pH-Wert unter etwa 5, lösen sich Aluminiumionen aus den Tonmineralen. Sie schädigen die Wurzeln vieler Pflanzen. Zugleich werden manche Schwermetalle beweglicher. Gegen die Versauerung bringt man in der Landwirtschaft Kalk aus. Böden, die von Natur aus Kalk enthalten, sind gut gepuffert: Der Kalk neutralisiert Säuren, und der pH-Wert bleibt lange fast gleich.`],
  ['9 Nährstoffe und Austauscher', `Pflanzen nehmen Nährstoffe vor allem als gelöste Ionen auf. Mengenmäßig am wichtigsten sind Stickstoff, Phosphor, Kalium, Kalzium, Magnesium und Schwefel. Sie heißen Hauptnährstoffe. Eisen, Mangan, Zink, Kupfer und Bor werden nur in kleinen Mengen gebraucht, das sind Spurennährstoffe.
Tonminerale und Humus tragen an ihrer Oberfläche negative Ladungen. Dort lagern sich positiv geladene Ionen an, zum Beispiel Kalium, Kalzium und Magnesium. Sie sind so vor dem Auswaschen geschützt und können gegen andere Ionen ausgetauscht werden. Wurzeln geben Wasserstoffionen ab und erhalten dafür Nährstoffe.
Wie viele Ionen ein Boden auf diese Weise halten kann, beschreibt die Kationenaustauschkapazität. Sie ist in Sandböden klein, in Tonböden und humusreichen Böden groß. Nitrat ist negativ geladen und wird kaum festgehalten. Deshalb gelangt es bei Regen leicht ins Grundwasser.`],
  ['10 Horizonte und Profil', `Gräbt man eine Grube, erkennt man an der Wand waagerechte Lagen, die sich in Farbe und Aufbau unterscheiden. Sie heißen Horizonte. Die Abfolge aller Horizonte von der Oberfläche bis zum Gestein ist das Bodenprofil.
Die Horizonte werden mit Großbuchstaben bezeichnet. Der O-Horizont ist eine Auflage aus Streu und kommt vor allem im Wald vor. Der A-Horizont ist der mineralische Oberboden, er ist durch Humus dunkel gefärbt. Der B-Horizont ist der Unterboden. Hier haben sich Minerale umgewandelt oder Stoffe aus dem Oberboden angereichert. Der C-Horizont besteht aus dem kaum veränderten Ausgangsgestein.
Kleinbuchstaben ergänzen, was in einem Horizont geschehen ist. Ah steht für einen humosen Oberboden, Ap für einen gepflügten. Ae bezeichnet einen gebleichten Horizont, aus dem Stoffe ausgewaschen wurden. Bv heißt, dass der Unterboden verbraunt ist.`],
  ['11 Wichtige Vorgänge', `Bei der Verbraunung verwittern eisenhaltige Minerale. Das frei werdende Eisen oxidiert und färbt den Unterboden braun. Oft entstehen gleichzeitig neue Tonminerale, das nennt man Verlehmung.
Bei der Lessivierung werden Tonteilchen mit dem Sickerwasser nach unten verlagert, ohne sich chemisch zu verändern. Das geschieht vor allem bei pH-Werten zwischen etwa 5 und 6,5. Der Oberboden verarmt an Ton, der Unterboden reichert sich an.
Die Podsolierung setzt stark saure Verhältnisse voraus. Organische Säuren lösen Eisen, Aluminium und Humus aus dem Oberboden. Im Unterboden fallen die Stoffe wieder aus und können eine harte Schicht bilden, den Ortstein.
Bei der Vergleyung steht Grundwasser im Boden. Unter Sauerstoffmangel wird Eisen gelöst, und der Bereich färbt sich grau oder blaugrün. Wo Luft hinzukommt, entstehen rostfarbene Flecken.`],
  ['12 Bodentypen', `Böden mit gleicher Abfolge von Horizonten fasst man zu einem Bodentyp zusammen.
Die Braunerde ist in Deutschland am weitesten verbreitet. Sie hat die Abfolge Ah, Bv, C und entsteht auf vielen kalkarmen Gesteinen. Die Parabraunerde entsteht häufig aus Löss. Kennzeichnend ist die Verlagerung von Ton. Sie zählt zu den ertragreichen Ackerböden.
Die Schwarzerde hat einen mächtigen, dunklen A-Horizont, der bis zu 80 Zentimeter dick sein kann. Sie bildete sich unter Steppe mit kalten Wintern und trockenen Sommern. In Deutschland kommt sie zum Beispiel in der Magdeburger Börde vor.
Der Podsol liegt oft auf Sand unter Nadelwald oder Heide. Unter dem Humus folgt eine aschgraue, gebleichte Schicht. Er ist nährstoffarm. Die Rendzina ist ein flacher Boden auf Kalkstein mit der Abfolge Ah, C. Der Gley ist vom Grundwasser geprägt und wird meist als Grünland genutzt.`],
  ['13 Was Böden leisten', `Böden erfüllen mehrere Funktionen gleichzeitig. Sie sind Lebensraum für Pflanzen, Tiere und Mikroorganismen. Sie sind die Grundlage für etwa 95 Prozent unserer Nahrungsmittel. Sie nehmen Regen auf und geben ihn langsam an Pflanzen, Bäche und Grundwasser ab. Das verringert Hochwasser.
Außerdem wirken Böden als Filter und Puffer. Grobe Teilchen bleiben in den Poren hängen. Gelöste Stoffe werden an Ton und Humus gebunden. Organische Schadstoffe können von Mikroorganismen abgebaut werden. Diese Leistung ist begrenzt: Sind alle Bindungsplätze belegt, gelangen Schadstoffe ins Grundwasser.
Böden bewahren auch Spuren der Vergangenheit. In ihnen findet man Reste früherer Siedlungen, und Pollen in Mooren zeigen, welche Pflanzen vor Jahrtausenden wuchsen. Darum spricht man von der Archivfunktion. In Deutschland schützt das Bundes-Bodenschutzgesetz von 1998 die Funktionen des Bodens.`],
  ['14 Wie Böden Schaden nehmen', `Erosion ist der Abtrag von Boden durch Wasser oder Wind. Besonders gefährdet sind Hänge und Flächen ohne Pflanzendecke. Schluffreiche Böden werden vom Wasser besonders leicht abgetragen, feiner Sand vom Wind.
Verdichtung entsteht, wenn schwere Maschinen über feuchten Boden fahren. Grobporen werden zusammengedrückt. Es fehlt Luft, Wasser versickert schlechter, und Wurzeln kommen kaum voran. Schäden im Unterboden bleiben oft jahrzehntelang bestehen.
Bei der Versiegelung wird Boden mit Beton oder Asphalt luft- und wasserdicht abgedeckt. In Deutschland ist etwa die Hälfte der Siedlungs- und Verkehrsfläche versiegelt. Auf versiegelter Fläche gehen fast alle Bodenfunktionen verloren.
Versalzung betrifft vor allem trockene Gebiete mit künstlicher Bewässerung. Das Wasser verdunstet, die gelösten Salze bleiben zurück. Ohne ausreichende Entwässerung sinken die Erträge, bis der Anbau aufgegeben werden muss.`],
  ['15 Wie man Böden schützt', `Gegen Erosion hilft vor allem eine geschlossene Pflanzendecke. Zwischenfrüchte bedecken den Acker im Winter. Pflügt man quer zum Hang, fließt Wasser langsamer ab. Hecken bremsen den Wind.
Bei der konservierenden Bodenbearbeitung wird der Boden nur gelockert und nicht gewendet. Pflanzenreste bleiben als Mulch an der Oberfläche. Das schützt vor Erosion und schont die Regenwürmer. Allerdings werden dann häufig mehr Mittel gegen Unkraut gebraucht.
Verdichtung lässt sich vermeiden, wenn Felder nur bei trockenem Boden befahren werden. Breite Reifen mit niedrigem Druck verteilen die Last. Humus baut man auf, indem man Kompost, Mist oder Erntereste einbringt und Hülsenfrüchte in die Fruchtfolge nimmt.
Versiegelte Flächen kann man wieder öffnen. Eine Alternative sind Rasengittersteine, durch die ein Teil des Regens versickert. Entsiegelter Boden braucht aber lange, bis er seine Funktionen wieder erfüllt.`],
];

// ── PDF ohne Zusatzpaket: Helvetica, Windows-Zeichensatz, echte Textebene ─────────────────────────────────
const latin = (s) => Buffer.from([...s].map((c) => ({ '–': 0x96, '„': 0x84, '“': 0x93 }[c] ?? c.charCodeAt(0))));
const CHARS_PER_LINE = 58; const SIZE = 14; const LEADING = 24;
const wrap = (text) => text.split('\n').flatMap((par) => [...par.split(' ').reduce((lines, w) => { const last = lines.at(-1); if (`${last} ${w}`.trim().length <= CHARS_PER_LINE) lines[lines.length - 1] = `${last} ${w}`.trim(); else lines.push(w); return lines; }, ['']), '']);

/** pages: Liste von { title, text }, leer = weiße Seite */
export function makePdf(pages) {
  const objects = []; const add = (body) => objects.push(Buffer.isBuffer(body) ? body : latin(body));
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add(`<< /Type /Pages /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`);
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  pages.forEach((page, i) => {
    add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`);
    const esc = (s) => s.replace(/[\\()]/g, '\\$&');
    const lines = page ? wrap(page.text) : [];
    if (lines.length * LEADING > 700) throw new Error(`Seite ${i + 1} läuft über: ${lines.length} Zeilen`);
    const body = latin(page ? `BT /F1 20 Tf 60 780 Td (${esc(page.title)}) Tj /F1 ${SIZE} Tf 0 -38 Td ${LEADING} TL ${lines.map((l) => `(${esc(l)}) Tj T*`).join('\n')} ET` : '');
    add(Buffer.concat([latin(`<< /Length ${body.length} >>\nstream\n`), body, latin('\nendstream')]));
  });
  const parts = [latin('%PDF-1.4\n')]; const offsets = []; let at = parts[0].length;
  objects.forEach((o, i) => { offsets.push(at); const b = Buffer.concat([latin(`${i + 1} 0 obj\n`), o, latin('\nendobj\n')]); parts.push(b); at += b.length; });
  parts.push(latin(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${at}\n%%EOF\n`));
  return Buffer.concat(parts);
}
export const blankPdf = () => makePdf([null, null]);
export const scriptPdf = () => makePdf(SCRIPT_PAGES.map(([title, text]) => ({ title, text })));
export const scanPdf = () => readFileSync(new URL('./material-eval-scan.pdf', import.meta.url));
