/**
 * Formeln und Programmcode überstehen den Weg zur KI und zurück (server/quotes.js)
 * ─────────────────────────────────────────────────────────────────────────────
 * Gefunden vom Eigentümer am 28.12.2026, vor dem Merge von #146: Aus f''(x) wurde f(x), aus y'' + 4y' wurde y + 4y'.
 *   FC-01  Die gemeldeten Fälle und ihre Verwandten
 *   FC-02  Klar geöffnete Zitate mit '' schließen weiter
 *   FC-03  Kein Zeichen an Buchstabe, Zahl oder Klammer verschwindet ersatzlos
 *   FC-04  Eigenschaft: 3000 Sätze aus Formeln, Wörtern und Zitaten kommen Zeichen für Zeichen an
 *   FC-05  Code zeigt der App wieder gerade Zeichen, Zitate in Sätzen bleiben „…“
 *   FC-06  f'(x) und f''(x) sind nicht dieselbe Frage und nicht derselbe Begriff; alte Schreibweisen bleiben gleich
 *   FC-07  Sätze und Belegstellen lassen Formeln ganz
 *   FC-08  Abbruch wird auch neben Formeln erkannt, eine Formel allein ist keiner
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cutAt, forModel, fromModel } from '../server/quotes.js';
import { splitSentences } from '../server/materialGuard.js';
import { cardsUserContent, sentencesOf } from '../server/cardSources.js';
import { applyCoverage } from '../server/flashcardPrompt.js';
import { normalizeQuestion, pickNewCards } from '../src/utils/cardLimits.js';
import { findRateTarget } from '../src/utils/rateTarget.js';

const back = (text) => fromModel({ text }).data.text;
const same = (text) => { assert.equal(forModel(text), text); assert.equal(back(text), text); };

const FORMULAS = [
  "f''(x) = 6x", "y'' + 4y' + 3y = 0", "f'''(x)", "x''(t)", 'f’’(x)', 'f´´(x)', "12°30'15''", "Adenosin-5''-Test", "5'-ATP-3'", "(uv)'' = u''v + 2u'v' + uv''",
  "θ''(t) + ω²·θ(t) = 0", "y_1'' - 2y_1' = x^2", "x₁''", "[f(g(x))]'' ≥ 0", "f'(x) < g''(x)", "(fg)'x + g'", 'f‘(x)', '(fg)‘(x) = f’(x)·g(x)', "f''", "sin''(x) = -sin(x)",
  "\\theta'' = \\frac{a}{b}", '\\nabla \\cdot E = \\rho/\\varepsilon_0', 'a_{n+1} = \\frac{1}{2}·a_n', "f''(x_0) > 0", '3/4 + 1/2', "m·x'' = F",
];

describe('Formeln', () => {
  it('FC-01 bleiben gleich', () => {
    for (const f of FORMULAS) { same(f); same(`Es gilt ${f}, also gut.`); same(`Die Lösung (${f}) stimmt.`); }
    for (const [from, to] of [['f"(x) = 2', 'f″(x) = 2'], ['y" + 4y\' = 0', "y″ + 4y' = 0"], ['f”(x) und g“(x)', 'f″(x) und g″(x)'], ['Winkel 12°30\'15" genau', 'Winkel 12°30\'15″ genau']]) {
      assert.equal(forModel(from), to); assert.equal(back(forModel(from)), to); same(to);
    }
  });

  it("FC-02 ''Hallo'' und ,,Hallo'' sind Zitate, auch mit Formeln darin", () => {
    for (const [from, to] of [
      ["Er sagt ''Hallo'' laut.", 'Er sagt »Hallo« laut.'], [",,Hallo'' und ``Welt''.", '»Hallo« und »Welt«.'], ["Das „Vier-Ohren''-Modell", 'Das »Vier-Ohren«-Modell'],
      [",,Die Ableitung f'' ist positiv'', sagt sie.", "»Die Ableitung f'' ist positiv«, sagt sie."], [",,Es gilt y'' = 0'' und x'' = 1.", "»Es gilt y'' = 0« und x'' = 1."],
      ["„Die Ableitung f'' ist positiv“, sagt sie.", "»Die Ableitung f'' ist positiv«, sagt sie."], ["\"Löse y'' + 4y' = 0\" steht da.", "»Löse y'' + 4y' = 0« steht da."],
      ['"Löse y" + 4y\' = 0" steht da.', "»Löse y″ + 4y' = 0« steht da."], ['Die Größe "f" und "g"', 'Die Größe »f« und »g«'], ["Die Größe 'f' und f''", "Die Größe ›f‹ und f''"],
    ]) assert.equal(forModel(from), to);
  });

  it('FC-03 nichts verschwindet ersatzlos', () => {
    for (const [from, to] of [['Wort" ohne Anfang', 'Wort″ ohne Anfang'], ['"Wort ohne Ende', '″Wort ohne Ende'], ["''Wort ohne Ende", "''Wort ohne Ende"], ['(a+b)" gilt', '(a+b)″ gilt'], ['a»b', 'a≫b'], ["'\"'", "'″'"]]) {
      assert.equal(forModel(from), to);
    }
    let seed = 11; const next = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    const bits = ['"', '”', "''", '’’', "'", '´´', 'f', 'x', 'Wort', '24', '(', ')', ']', ' ', ' ', ' + ', '=', '. '];
    for (let i = 0; i < 3000; i += 1) {
      const text = `${Array.from({ length: 3 + next(14) }, () => bits[next(bits.length)]).join('')} Ende`;
      const out = forModel(text); const info = JSON.stringify([text, out]);
      assert.doesNotMatch(out, /["”“„]/, info);
      // Jedes Zeichen außer Anführungszeichen steht noch da, und kein gerades " ist weg: Es ist ″ oder Teil eines Paars
      const strip = (t) => t.replace(/["”'’´»«›‹″]/g, ''); assert.equal(strip(out), strip(text), info);
      const left = out.match(/[»«›‹″'’´]/g)?.length ?? 0; const soft = (text.match(/''|’’|´´/g) ?? []).length;
      assert.ok(left >= (text.match(/["'’´]/g)?.length ?? 0) - soft, info);
      assert.equal(back(out).replace(/[„“"]/g, '').replace(/[‚‘]/g, ''), out.replace(/[»«›‹]/g, '').replace(/″″″/g, ''), info);
    }
  });

  it('FC-03 auch ein Text aus lauter Zitaten hält den Server nicht auf', () => {
    for (const bit of ['"Wort x" ', ",,f'' = 1 ", '"x ', "f'' + ", 'x" ']) {
      const text = bit.repeat(32000 / bit.length); const start = performance.now(); fromModel(forModel(text)); assert.ok(performance.now() - start < 1500, bit);
    }
  });

  it('FC-04 Eigenschaft: Formeln, Wörter und Zitate gemischt', () => {
    let seed = 23; const next = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return (seed >> 8) % n; };
    const words = ['Die Ableitung', 'gilt', 'und', 'laut Lehrbuch', 'für', 'Dann ist', "geht's", 'der Term', 'Hans’ Regel'];
    const MARKS = [['„', '“'], ['"', '"'], ['“', '”'], ['»', '«'], ['«', '»'], ['„', '"'], [',,', "''"], ["''", "''"]];
    const piece = () => (next(2) ? FORMULAS[next(FORMULAS.length)] : words[next(words.length)]);
    for (let i = 0; i < 3000; i += 1) {
      const parts = Array.from({ length: 2 + next(6) }, () => {
        if (next(3)) { const p = piece(); return [p, p, p]; }
        // Ein Wort am Ende: Bei ,,…'' wäre f'''' sonst auch für Menschen nicht zu trennen
        // Und ''( bleibt mit Absicht stehen: Es kann auch ein Strich sein.
        const [o, c] = MARKS[next(MARKS.length)]; const inner = `${o === "''" ? 'Also ' : ''}${piece()} ${piece()} Ende`;
        return [`${o}${inner}${c}`, `»${inner}«`, `„${inner}“`];
      });
      const [from, wire, app] = [0, 1, 2].map((k) => `${parts.map((p) => p[k]).join(' ')}.`);
      assert.equal(forModel(from), wire); assert.equal(back(wire), app); assert.equal(forModel(app), wire, 'gespeichert und wieder gesendet');
      assert.equal(cutAt(wire).at, -1, wire);
    }
  });
});

describe('Programmcode', () => {
  it('FC-05 wieder gerade Zeichen', () => {
    for (const code of [
      'print("x")', 'print("Hallo", name, "!")', 'Mit print("Hallo\\n") gibt man Text aus.', 'if (name == "Ada") { return "ja"; }', 'printf("%d\\n", x);', 'const s = "Hallo";', 'namen = ["Ada", "Alan"]\nprint(namen[0])',
      'person = {"name": "Ada", "alter": 36}', 'print(f"Hallo {name}")', 's = f"{a} und {b}"', '<a href="seite.html">', '`"x"`', '#include "liste.h"', 'def f():\n    """Hilfe"""\n    return ""',
      "print('x')", "namen = ['Ada', 'Alan']", "char c = '\\n';", 'print("Sie sagt \'ja\'")', 'print("Sie sagt \\"Hallo\\" laut")', 'sch\\"on',
    ]) {
      const wire = forModel(code); assert.doesNotMatch(wire, /["„“”]/, code); assert.equal(back(wire), code); assert.equal(back(code), code, 'schon gespeichert');
    }
    for (const text of ['Er nennt es („Eisberg“).', 'Das lateinische domus = „Haus“.', '„Rot“ und „Blau“', 'Die Funktion print("x") heißt „Ausgabe“.', 'Wörter wie „ja“, „nein“ und [„so“ im Original].']) assert.equal(back(forModel(text)), text);
  });
});

describe('Programmcode aus dem Material', () => {
  it('FC-05 dieselben Wörter bekommen ihre geraden Zeichen zurück, auch mitten im Satz', () => {
    const source = 'Mit name = "Ada" legt man einen Text an.\n\nchar c = \'a\'; if (c == \'b\') { puts("Hallo Welt"); }\n\nDas nennt man "Zuweisung".';
    const answer = (text) => fromModel({ text }, true, source).data.text;
    assert.equal(answer('Der Text »Ada« steht in name, dann kommt »Hallo Welt«.'), 'Der Text "Ada" steht in name, dann kommt "Hallo Welt".');
    assert.equal(answer('Das Zeichen ›a‹ oder »b« heißt char, ein \'a\' auch.'), "Das Zeichen 'a' oder 'b' heißt char, ein 'a' auch.");
    assert.equal(answer('Das heißt »Zuweisung«, nicht »Vergleich«.'), 'Das heißt „Zuweisung“, nicht „Vergleich“.');
    assert.equal(fromModel({ text: '»Ada«' }, true, [{ type: 'document' }, { type: 'text', text: source }]).data.text, '"Ada"');
    assert.equal(fromModel({ text: '»Ada«' }, false, [{ type: 'document' }]).data.text, '„Ada“');
  });
});

describe('Vergleiche', () => {
  it("FC-06 f'(x) ist nicht f''(x)", () => {
    const list = ["Was ist f(x)?", "Was ist f'(x)?", "Was ist f''(x)?", "Was ist f'''(x)?"].map(normalizeQuestion); assert.equal(new Set(list).size, 4);
    for (const [a, b] of [["Was sagt f' aus?", 'Was sagt f aus?'], ["sin'(x)", 'sin(x)'], ['C++', 'C'], ['n + 1', 'n - 1'], ['Was heißt a < b?', 'Was heißt a > b?']]) assert.notEqual(normalizeQuestion(a), normalizeQuestion(b), a);
    // Schreibweisen derselben Sache bleiben gleich, auch auf alten Karten
    for (const group of [["f''(x)", 'f’’(x)', 'f″(x)', 'f"(x)', 'f′′(x)'], ["f'(x)", 'f’(x)', 'f‘(x)', 'f′(x)', 'f´(x)'], ['Was heißt „Eisberg“?', 'Was heißt "Eisberg"?', "Was heißt 'Eisberg'?", 'Was heißt »Eisberg«?', 'was heißt Eisberg'],
      ['Was heißt „f“?', 'Was heißt "f"?', "Was heißt 'f'?", 'Was heißt ‚f‘?'], ["Hans' Buch", 'Hans’ Buch', 'Hans Buch'], ["Wie geht's?", 'Wie geht’s?'], ['Vier-Ohren-Modell', 'Vier Ohren Modell'], ['a+b', 'a + b']]) {
      assert.equal(new Set(group.map(normalizeQuestion)).size, 1, group.join(' | '));
    }
    const card = (id, concept, question, more) => ({ id, concept, question, blockId: 1, blockTitle: 'Ableitungen', projectId: 'p', aspect: 'verstehen', status: 'new', ...more });
    const first = card('a', "f'(x)", "Was sagt f'(x) aus?");
    assert.equal(pickNewCards([first], [card('b', "f''(x)", "Was sagt f''(x) aus?")], 'p').cards.length, 1);
    assert.equal(pickNewCards([first], [card('c', 'f’(x)', 'Was sagt f’(x) aus?')], 'p').skippedSameQuestion, 1);
    const where = { blockId: 1, blockTitle: 'Ableitungen', projectId: 'p' }; const cards = [first, card('b', 'f"(x)', 'x'), card('d', 'f(x)', 'y')];
    assert.equal(findRateTarget(cards, "f'(x)", where).id, 'a'); assert.equal(findRateTarget(cards, "f''(x)", where).id, 'b'); assert.equal(findRateTarget(cards, 'f(x)', where).id, 'd');
    const covered = { concept: 'neu', question: 'q', answer: 'a', aspect: 'verstehen', covers_concept: "f''(x)" };
    assert.equal(applyCoverage([covered], [{ concept: "f'(x)", aspect: 'verstehen' }]).flashcards.length, 1); assert.equal(applyCoverage([covered], [{ concept: "f''(x)", aspect: 'verstehen' }]).flashcards.length, 0);
  });

  it('FC-07 Sätze und Belegstellen', () => {
    const text = "Es gilt f''(x) > 0. Dann ist f' wachsend. Bei y'' + 4y' = 0 hilft ein Ansatz.";
    assert.equal(splitSentences(text).join(''), text); assert.ok(sentencesOf(text).length >= 2);
    assert.ok(forModel(cardsUserContent({ blockTitle: "f''", difficulty: 'leicht', blockContent: text })).includes("Bei y'' + 4y' = 0 hilft"));
  });

  it('FC-08 Abbruch neben Formeln', () => {
    for (const f of FORMULAS) assert.equal(cutAt(`Es gilt ${f}`).at, -1, f);
    assert.equal(back("Dann ist f'' positiv. Das nennt man »f'' ist"), "Dann ist f'' positiv.");
    assert.equal(back("Dann ist f'' positiv. Sie heißt „Krümmung f''"), "Dann ist f'' positiv.");
  });
});

describe('Messskript scripts/formulas-eval.mjs', () => {
  it('FC-09 höchstens sieben Aufrufe, und es findet verfälschte Stellen; Material, Listen und Code kommen heil hin und zurück', async () => {
    const { PLAN, MAX_CALLS, exactIn, mangled } = await import('../scripts/formulas-eval.mjs'); const { TEXTS, FORMULAS: list, CODE, CHECK, CARD } = await import('../scripts/formulas-texts.mjs');
    assert.ok(PLAN.length <= MAX_CALLS && MAX_CALLS === 7);
    for (const bad of ['\theta', '\frac{a}{b}', '\nabla E', 'mit \rho', '\beta', 'rac{a}{b}', 'heta(t)']) assert.equal(mangled({ t: bad }).length, 1, JSON.stringify(bad));
    for (const good of ['\\theta und \\frac{a}{b}', 'Zeile\nneu', 'Theta', 'Aufbau', 'und so']) assert.equal(mangled({ t: good }).length, 0, good);
    for (const [key, items] of [['mathe', list], ['informatik', CODE]]) {
      const { text } = TEXTS[key]; const there = fromModel({ text: forModel(text) }, true, text).data.text;
      assert.deepEqual(exactIn([{ content: there }], items).filter(([, ok]) => !ok), [], key); assert.doesNotMatch(forModel(text), /["„“”]/);
    }
    for (const v of [...Object.values(CHECK), ...Object.values(CARD)]) assert.equal(fromModel({ v: forModel(v) }, true, v).data.v, v);
  });
});
