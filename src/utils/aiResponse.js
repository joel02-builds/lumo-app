// Prüft die Antwort jeder KI-Route, bevor ein Bildschirm sie benutzt. Der Server hält sich über das
// JSON-Schema an die Form, aber ein Schema schützt nicht vor einer leeren, abgeschnittenen oder
// fehlerhaften Antwort: Ein fehlendes Feld ließ Bildschirme beim Zeichnen abstürzen (Nr. 15).
// Jede Prüfung gibt die (bereinigte) Antwort zurück oder null. Bei null wirft der Client die ruhige
// Standardmeldung; jeder Bildschirm hat dafür schon seinen Fehlerweg mit „Nochmal“ und Ausweg.
// Es wird nichts erfunden: Bewertungen ohne gültiges Urteil gelten als Fehler, nie als „gut“.
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => typeof v === 'string' && v.trim() !== '';
const strList = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim() !== '') : []);

const STATUS = ['sicher', 'unsicher', 'grosse_luecken'];

export const checkReply = (d) => (isObj(d) && str(d.reply) ? d : null);
export const checkHint = (d) => (isObj(d) && str(d.hint) ? d : null);
export const checkTerm = (d) => (isObj(d) && str(d.explanation) ? d : null);
const VERDICTS = ['stimmt', 'teilweise', 'noch_nicht_ganz'];
// Ohne gültiges Urteil (verdict oder isGood) gäbe es sonst still „noch nicht ganz“ (cardVerdict.js): ein
// technischer Fehler ist kein Urteil, also Fehler.
export const checkCardAnswer = (d) => (isObj(d) && str(d.feedback) && (VERDICTS.includes(d.verdict) || typeof d.isGood === 'boolean') ? d : null);

/** So viele Punkte zeigt ein Vergleich je Seite; dieselbe Zahl steht im Prompt (CARD_SYSTEM, comparison). */
export const MAX_SIDE_ITEMS = 3;

/**
 * Bild-Daten einer Karte (CardVisual.jsx) in die erwartete Form bringen: Listen sind Listen von Texten,
 * Markierungen sind Objekte. Fehlt etwas Brauchbares, fällt das Bild weg, die Karte bleibt.
 * Gibt dieselbe Karte zurück, wenn nichts zu ändern war (Speicherstand bleibt unberührt).
 */
export function safeVisual(card) {
  const vd = card.visual_data;
  if (vd === undefined || vd === null) return card;
  if (!isObj(vd)) return { ...card, visual_type: 'none', visual_data: {} };
  const items = vd.items === undefined ? undefined : strList(vd.items);
  const steps = vd.steps === undefined ? undefined : strList(vd.steps);
  const left_items = vd.left_items === undefined ? undefined : strList(vd.left_items).slice(0, MAX_SIDE_ITEMS);
  const right_items = vd.right_items === undefined ? undefined : strList(vd.right_items).slice(0, MAX_SIDE_ITEMS);
  const markers = vd.markers === undefined ? undefined : (Array.isArray(vd.markers) ? vd.markers.filter(isObj) : []);
  const same = (a, b) => a === b || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]));
  if (same(items, vd.items) && same(left_items, vd.left_items) && same(right_items, vd.right_items) && same(steps, vd.steps) && same(markers, vd.markers)) return card;
  return { ...card, visual_data: { ...vd, ...(items && { items }), ...(left_items && { left_items }), ...(right_items && { right_items }), ...(steps && { steps }), ...(markers && { markers }) } };
}

export function checkUnderstanding(d) {
  if (!isObj(d) || !STATUS.includes(d.status)) return null;
  return {
    ...d,
    summaryText: typeof d.summaryText === 'string' ? d.summaryText : '',
    goodPoints: strList(d.goodPoints),
    uncertainPoints: strList(d.uncertainPoints),
    misconceptions: strList(d.misconceptions),
  };
}

export function checkCards(d) {
  if (!isObj(d) || !Array.isArray(d.cards)) return null;
  const cards = d.cards.filter((c) => isObj(c) && str(c.concept) && str(c.explanation) && str(c.question)).map(safeVisual);
  return cards.length > 0 ? { ...d, cards } : null;
}

export function checkLernzettel(d) {
  if (!isObj(d) || !Array.isArray(d.points)) return null;
  const points = d.points.filter((p) => isObj(p) && str(p.keyword) && str(p.explanation));
  if (points.length === 0) return null;
  return { ...d, title: typeof d.title === 'string' ? d.title : '', merksatz: typeof d.merksatz === 'string' ? d.merksatz : '', points };
}

export function checkConceptMap(d) {
  if (!isObj(d) || !Array.isArray(d.nodes)) return null;
  const nodes = d.nodes.filter((n) => isObj(n) && str(n.id) && str(n.label));
  if (nodes.length === 0) return null;
  const ids = new Set(nodes.map((n) => n.id));
  const edges = (Array.isArray(d.edges) ? d.edges : []).filter((e) => isObj(e) && ids.has(e.from) && ids.has(e.to));
  return { ...d, nodes, edges };
}

export function checkAnalysis(d) {
  if (!isObj(d) || !Array.isArray(d.blocks)) return null;
  const blocks = d.blocks.filter((b) => isObj(b) && Number.isFinite(b.id) && str(b.title) && str(b.content));
  return blocks.length > 0 ? { ...d, blocks } : null;
}
