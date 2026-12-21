// Kleiner Ersatz für Reacts Hooks mit Zustand, für Tests ohne DOM (kein Testrenderer im Projekt): `mount`
// ruft die Komponente als Funktion auf, merkt sich State und Refs und zeichnet nach jedem setState neu.
// Kindkomponenten werden nicht ausgeführt; sie stehen als Elemente im Baum und lassen sich dort bedienen.
let current = null;

const slot = (init) => {
  const c = current; const i = c.cursor++;
  if (!(i in c.slots)) c.slots[i] = init();
  return [c, i];
};
const changed = (a, b) => !a || !b || a.length !== b.length || a.some((v, i) => !Object.is(v, b[i]));

export function useState(initial) {
  const [c, i] = slot(() => (typeof initial === 'function' ? initial() : initial));
  return [c.slots[i], (next) => {
    const value = typeof next === 'function' ? next(c.slots[i]) : next;
    if (Object.is(value, c.slots[i])) return;
    c.slots[i] = value; c.render();
  }];
}
export function useRef(initial) { const [c, i] = slot(() => ({ current: initial })); return c.slots[i]; }
export function useEffect(fn, deps) {
  const [c, i] = slot(() => ({}));
  const s = c.slots[i];
  if (s.ran && deps && !changed(s.deps, deps)) return;
  c.effects.push(() => { s.cleanup?.(); s.ran = true; s.deps = deps; const r = fn(); s.cleanup = typeof r === 'function' ? r : null; });
}
export function useMemo(fn, deps) {
  const [c, i] = slot(() => ({}));
  const s = c.slots[i];
  if (!('value' in s) || changed(s.deps, deps)) { s.value = fn(); s.deps = deps; }
  return s.value;
}
export const useCallback = (fn, deps) => useMemo(() => fn, deps);

/** Komponente „einhängen“. `props` ist ein Objekt oder eine Funktion, die bei jedem Zeichnen neu gefragt wird. */
export function mount(Component, props) {
  const c = { slots: [], cursor: 0, effects: [], tree: null, rendering: false, again: false };
  c.render = () => {
    if (c.rendering) { c.again = true; return; }
    c.rendering = true;
    do {
      c.again = false; c.cursor = 0; const outer = current; current = c;
      c.tree = Component(typeof props === 'function' ? props() : props);
      current = outer;
      c.effects.splice(0).forEach((run) => run());
    } while (c.again);
    c.rendering = false;
  };
  c.render();
  return {
    get tree() { return c.tree; },
    render: () => c.render(),
    unmount: () => c.slots.forEach((s) => s?.cleanup?.()),
  };
}

/** Alle Elemente eines Baums. */
export function elements(node, out = []) {
  if (Array.isArray(node)) node.forEach((n) => elements(n, out));
  else if (node && typeof node === 'object') { out.push(node); elements(node.props?.children, out); }
  return out;
}
/** Sichtbarer Text eines Baums. */
export function textOf(node) {
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  return node && typeof node === 'object' ? textOf(node.props?.children) : '';
}
