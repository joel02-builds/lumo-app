/**
 * Texte und halb richtige Antworten für scripts/card-content-eval.mjs. Selbst geschrieben, keine Nutzerdaten.
 * Geschichte und Biologie stammen aus golden-set-cards.json (M03, M02). Steht vor dem ersten bezahlten Aufruf fest.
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
  biologie: from('M02'),
};

/** Je Karte eine halb richtige Antwort. `missing`: der Punkt, den die Rückmeldung nennen muss (nur für die Beurteilung, geht nicht an die KI). */
export const ANSWERS = [
  { block: 'gedaechtnis', concept: 'Ablenkung', explanation: 'Ablenkende Reize kommen ins Arbeitsgedächtnis und belegen dort Platz. Es kann nur etwa vier Einheiten gleichzeitig halten, deshalb fehlt der Platz für die eigentliche Aufgabe. Das ist wie ein kleiner Schreibtisch, auf dem fremde Papiere liegen.',
    question: 'Warum fällt dir eine Aufgabe schwerer, wenn nebenbei dein Handy aufleuchtet?', model_answer: 'Der Reiz belegt Platz im Arbeitsgedächtnis. Weil es nur etwa vier Einheiten halten kann, fehlt dieser Platz für die Aufgabe.',
    answer: 'Weil das Handy mich ablenkt und das dann auch in meinem Arbeitsgedächtnis landet.', missing: 'Der Platz im Arbeitsgedächtnis ist begrenzt (etwa vier Einheiten) und fehlt dann für die Aufgabe.' },
  { block: 'gedaechtnis', concept: 'Vergessen', explanation: 'Vergessen hat zwei wichtige Ursachen: Gedächtnisspuren zerfallen mit der Zeit, und ähnliche Inhalte überlagern sich gegenseitig. Das zweite heißt Interferenz. Zum Beispiel verwechselst du zwei ähnliche Vokabeln.',
    question: 'Warum vergisst du Gelerntes, obwohl du es einmal gut konntest?', model_answer: 'Die Gedächtnisspur zerfällt mit der Zeit. Außerdem überlagern ähnliche Inhalte das Gelernte, das nennt man Interferenz.',
    answer: 'Weil die Spur im Gedächtnis mit der Zeit schwächer wird und zerfällt.', missing: 'Ähnliche Inhalte überlagern sich (Interferenz).' },
  { block: 'gedaechtnis', concept: 'Chunking', explanation: 'Beim Chunking fasst du mehrere Informationen zu einer sinnvollen Einheit zusammen. Das Arbeitsgedächtnis zählt Einheiten, nicht Einzelteile, deshalb passt so mehr hinein. Zum Beispiel merkst du dir 1-9-8-9 als das Jahr 1989.',
    question: 'Wie hilft dir Chunking, dir eine lange Nummer zu merken?', model_answer: 'Du fasst mehrere Ziffern zu einer sinnvollen Einheit zusammen. So brauchen sie im Arbeitsgedächtnis nur einen Platz statt vieler.',
    answer: 'Man fasst mehrere Ziffern zu einer Gruppe zusammen, die für einen Sinn ergibt.', missing: 'Die Gruppe braucht im Arbeitsgedächtnis nur einen Platz (es passt mehr hinein).' },
  { block: 'geschichte', concept: 'Ursachen der Revolution', explanation: 'Drei Ursachen kamen zusammen: eine Finanzkrise des Staates, steigende Brotpreise und die ständische Ordnung. Der 3. Stand trug die Steuerlast, hatte aber wenig politischen Einfluss.',
    question: 'Warum war gerade der 3. Stand mit der ständischen Ordnung unzufrieden?', model_answer: 'Der 3. Stand trug die Steuerlast, hatte aber wenig politischen Einfluss.',
    answer: 'Weil die Leute im 3. Stand die ganzen Steuern zahlen mussten.', missing: 'Er hatte wenig politischen Einfluss.' },
  { block: 'geschichte', concept: 'Ende der Monarchie', explanation: '1791 wurde Frankreich eine konstitutionelle Monarchie. Nach dem Fluchtversuch des Königs und dem Krieg gegen Österreich wurde die Monarchie am 21. September 1792 abgeschafft und die Republik ausgerufen.',
    question: 'Wodurch kam es dazu, dass die Monarchie 1792 abgeschafft wurde?', model_answer: 'Der König hatte versucht zu fliehen, und Frankreich führte Krieg gegen Österreich. Danach wurde die Monarchie abgeschafft und die Republik ausgerufen.',
    answer: 'Der König wollte abhauen und wurde in Varennes erwischt, danach wollte ihn keiner mehr.', missing: 'Der Krieg gegen Österreich.' },
  { block: 'geschichte', concept: 'Ideen der Aufklärung', explanation: 'Aufklärer lieferten die Ideen für die Revolution. Montesquieu stand für die Gewaltenteilung, Rousseau für die Volkssouveränität.',
    question: 'Worin unterscheiden sich die Ideen von Montesquieu und Rousseau?', model_answer: 'Montesquieu forderte, die Gewalten zu teilen. Bei Rousseau ging es um die Volkssouveränität.',
    answer: 'Montesquieu wollte, dass die Macht aufgeteilt wird, also Gewaltenteilung.', missing: 'Rousseau steht für die Volkssouveränität.' },
  { block: 'biologie', concept: 'Lichtreaktion', explanation: 'In der Lichtreaktion absorbiert Chlorophyll Licht, und Wasser wird gespalten. Dabei entstehen Sauerstoff, Protonen und Elektronen. Am Ende stehen ATP und NADPH, die der Calvin-Zyklus braucht.',
    question: 'Warum käme der Calvin-Zyklus ohne die Lichtreaktion zum Stillstand?', model_answer: 'Der Calvin-Zyklus braucht ATP und NADPH. Beides entsteht nur in der Lichtreaktion.',
    answer: 'Weil ihm dann das ATP fehlt, das in der Lichtreaktion gebildet wird.', missing: 'NADPH fehlt ebenfalls.' },
  { block: 'biologie', concept: 'Protonengradient', explanation: 'Während die Elektronen über die Transportkette wandern, werden Protonen in den Thylakoidraum gepumpt. Der entstehende Protonengradient treibt die ATP-Synthase an, die ATP bildet. Das ist wie Wasser hinter einem Staudamm, das eine Turbine antreibt.',
    question: 'Wie wird aus der Wanderung der Elektronen am Ende ATP?', model_answer: 'Dabei werden Protonen in den Thylakoidraum gepumpt. Der Protonengradient treibt die ATP-Synthase an, und sie bildet ATP.',
    answer: 'Wenn die Elektronen durch die Kette wandern, werden Protonen in den Thylakoidraum gepumpt.', missing: 'Der Protonengradient treibt die ATP-Synthase an, die ATP bildet.' },
];
