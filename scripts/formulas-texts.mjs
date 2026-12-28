/**
 * Material für scripts/formulas-eval.mjs. Selbst geschrieben, keine Nutzerdaten. Steht vor dem ersten bezahlten Aufruf fest.
 * FORMULAS und CODE: die Liste zu F1. Verglichen wird ohne Leerraum. Steht etwas nicht Zeichen für Zeichen da, wird es von Hand beurteilt.
 */
const R = String.raw;
export const TEXTS = {
  mathe: {
    title: 'Ableitungen und Schwingungen',
    text: R`Die erste Ableitung f'(x) gibt die Steigung an, die zweite Ableitung f''(x) die Krümmung. Für f(x) = x^3 - 3x gilt f'(x) = 3x^2 - 3 und f''(x) = 6x. An der Stelle x_1 = 1 ist f'(1) = 0 und f''(1) = 6 > 0, dort liegt ein Tiefpunkt. An der Stelle x_2 = -1 ist f''(-1) = -6 < 0, dort liegt ein Hochpunkt. Ist f'''(x) ungleich 0 und f''(x) = 0, liegt ein Wendepunkt vor.

Die Gleichung y'' + 4y' + 3y = 0 heißt "homogene lineare Differentialgleichung" zweiter Ordnung. Der Ansatz y = e^(λt) führt auf λ^2 + 4λ + 3 = 0 mit λ_1 = -1 und λ_2 = -3. Die allgemeine Lösung ist y(t) = C_1·e^(-t) + C_2·e^(-3t).

Für kleine Winkel gilt beim Fadenpendel \theta''(t) = -\frac{g}{l} \theta(t). Die Schwingungsdauer ist T = 2\pi \sqrt{\frac{l}{g}}, sie hängt nicht von der Masse ab. In der Elektrostatik gilt \nabla \cdot E = \frac{\rho}{\varepsilon_0}, wobei \rho die Ladungsdichte ist. In der Relativitätstheorie steht \beta = \frac{v}{c} für das Verhältnis von Geschwindigkeit und Lichtgeschwindigkeit.`,
  },
  informatik: {
    title: 'Zeichenketten in Python und C',
    text: R`In Python steht eine Zeichenkette in doppelten oder einfachen Anführungszeichen. Beides bedeutet dasselbe:
name = "Ada"
ort = 'London'
Mit + werden Zeichenketten verbunden, das nennt man "Konkatenation":
print("Hallo, " + name)

Der Rückstrich leitet eine Escape-Sequenz ein. \n steht für einen Zeilenumbruch, \t für einen Tabulator. Der Befehl
print("Zeile 1\nZeile 2")
gibt zwei Zeilen aus. Ein Anführungszeichen im Text wird mit \" geschrieben:
print("Sie sagt \"Hallo\"")

Ein f-String setzt Werte in den Text ein:
print(f"{name} wohnt in {ort}")
Der Vergleich name == "Ada" ergibt True. Ein einzelnes Gleichheitszeichen weist dagegen einen Wert zu.

In C gibt es einen Unterschied. 'x' ist ein einzelnes Zeichen vom Typ char, "x" ist eine Zeichenkette mit einem unsichtbaren Zeichen \0 am Ende:
char c = 'x';
printf("%d\n", 5);
Anders als in Python endet jede Anweisung mit einem Semikolon.`,
  },
};

export const FORMULAS = ["f'(x)", "f''(x)", 'f(x) = x^3 - 3x', "f'(x) = 3x^2 - 3", "f''(x) = 6x", 'x_1 = 1', "f'(1) = 0", "f''(1) = 6 > 0", 'x_2 = -1', "f''(-1) = -6 < 0", "f'''(x)", "f''(x) = 0",
  "y'' + 4y' + 3y = 0", 'y = e^(λt)', 'λ^2 + 4λ + 3 = 0', 'λ_1 = -1', 'λ_2 = -3', 'y(t) = C_1·e^(-t) + C_2·e^(-3t)',
  R`\theta''(t) = -\frac{g}{l} \theta(t)`, R`T = 2\pi \sqrt{\frac{l}{g}}`, R`\nabla \cdot E = \frac{\rho}{\varepsilon_0}`, R`\beta = \frac{v}{c}`];
export const CODE = ['name = "Ada"', "ort = 'London'", 'print("Hallo, " + name)', R`\n`, R`\t`, R`print("Zeile 1\nZeile 2")`, R`\"`, R`print("Sie sagt \"Hallo\"")`, 'print(f"{name} wohnt in {ort}")', 'name == "Ada"', "'x'", '"x"', R`\0`, "char c = 'x';", R`printf("%d\n", 5);`];

/** Die PDF: Zeilen, wie sie gesetzt werden. „“ und "" gemischt, zehn Zitate. */
export const PDF = {
  title: 'Gedächtnis und Vergessen',
  lines: ['Gedächtnis und Vergessen', '',
    'Hermann Ebbinghaus untersuchte ab 1885 das Vergessen an sich selbst. Er lernte', 'Reihen „sinnloser Silben“, damit Vorwissen keine Rolle spielt. Seine', '„Vergessenskurve“ fällt zuerst steil und dann immer flacher ab.', '',
    'Als „Ersparnis“ bezeichnete er, wie viel weniger Zeit das erneute Lernen braucht.', 'Sie zeigt, dass auch scheinbar Vergessenes Spuren hinterlässt.', '',
    'Für das Vergessen gibt es zwei Erklärungen. Nach der "Zerfallstheorie" verblasst', 'eine Spur mit der Zeit. Nach der "Interferenztheorie" stören sich Inhalte', 'gegenseitig. Stört Älteres das Neue, heißt das „proaktive Hemmung“. Stört Neues', 'das Ältere, heißt es „retroaktive Hemmung“.', '',
    'Beim „Zungenspitzenphänomen“ ist ein Wort gespeichert, aber gerade nicht abrufbar.', 'Oft fällt der Anfangsbuchstabe trotzdem ein. Ein Hinweisreiz kann den Abruf', 'auslösen. Tulving nannte das die „Enkodierspezifität“: Ein Reiz hilft, wenn er', 'schon beim Lernen dabei war. Wer sagt: „Das habe ich nie gewusst“, irrt sich also', 'manchmal.'],
};
export const PDF_AFTER = ['… damit Vorwissen keine Rolle spielt', 'Die Kurve fällt zuerst steil, dann immer flacher', 'Ersparnis: wie viel weniger Zeit das erneute Lernen braucht', 'Zerfallstheorie: Die Spur verblasst mit der Zeit', 'Interferenztheorie: Inhalte stören sich gegenseitig',
  'proaktiv: Älteres stört das Neue', 'retroaktiv: Neues stört das Ältere', 'Zungenspitzenphänomen: gespeichert, aber gerade nicht abrufbar', 'Enkodierspezifität: Ein Reiz hilft, wenn er schon beim Lernen dabei war'];

/** Eine PDF-Seite ohne Bibliothek: Helvetica, WinAnsi. */
export function makePdf(lines = PDF.lines) {
  const special = { '„': 0x84, '“': 0x93, '”': 0x94, '‚': 0x82, '‘': 0x91, '’': 0x92, '–': 0x96, '…': 0x85 };
  const text = (l) => [...l].map((c) => String.fromCharCode(special[c] ?? c.charCodeAt(0))).join('').replace(/[\\()]/g, '\\$&');
  const stream = `BT /F1 11 Tf 56 780 Td 17 TL\n${lines.map((l) => `(${text(l)}) Tj T*`).join('\n')}\nET`;
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'];
  let out = '%PDF-1.4\n'; const at = [];
  objects.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

/** Feste Eingaben für die beiden Bewertungen. */
export const CHECK = {
  blockTitle: "Bedeutung von f' und f''",
  blockContent: "Die erste Ableitung f'(x) gibt die Steigung an, die zweite Ableitung f''(x) die Krümmung. Für f(x) = x^3 - 3x gilt f'(x) = 3x^2 - 3 und f''(x) = 6x. Bei x_1 = 1 ist f'(1) = 0 und f''(1) = 6 > 0, dort liegt ein Tiefpunkt. Bei x_2 = -1 ist f''(-1) = -6 < 0, dort liegt ein Hochpunkt.",
  userExplanation: "f'(x) ist die Steigung und f''(x) sagt was über die Krümmung. Bei x = 1 ist f'(1) = 0 und f''(1) = 6, also größer als 0, und deshalb ist da ein Hochpunkt.",
};
export const CARD = {
  concept: R`Escape-Sequenz \n`, explanation: R`Der Rückstrich leitet eine Escape-Sequenz ein. \n steht für einen Zeilenumbruch, print("Zeile 1\nZeile 2") gibt also zwei Zeilen aus.`,
  question: R`Was gibt print("a\nb") aus?`, modelAnswer: R`Zwei Zeilen: erst a, dann b. \n ist der Zeilenumbruch.`, userAnswer: R`Da steht "a\nb" in einer Zeile`,
};
