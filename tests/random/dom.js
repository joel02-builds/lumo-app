/**
 * Kleines DOM für react-dom ohne Browser (keine neue Abhängigkeit): genau das, was React und die App benutzen.
 * Kein Layout, kein CSS. Ereignisse laufen wie im Browser erst abwärts (capture), dann aufwärts.
 */
const VOID_STYLE = () => ({ setProperty() {}, removeProperty() {}, getPropertyValue: () => '' });
const LABEL_ATTRS = ['aria-label', 'placeholder'];

class EventTarget {
  constructor() { this.listeners = new Map(); }
  addEventListener(type, fn, options) {
    if (!fn) return;
    const capture = Boolean(options === true || options?.capture);
    const list = this.listeners.get(type) ?? this.listeners.set(type, []).get(type);
    if (!list.some((l) => l.fn === fn && l.capture === capture)) list.push({ fn, capture, once: Boolean(options?.once) });
  }
  removeEventListener(type, fn, options) {
    const capture = Boolean(options === true || options?.capture);
    const list = this.listeners.get(type);
    if (list) this.listeners.set(type, list.filter((l) => l.fn !== fn || l.capture !== capture));
  }
  dispatchEvent(event) { return dispatch(this, event); }
}

/** Ein Ereignis zustellen. `event` ist ein einfaches Objekt mit `type` und beliebigen Feldern. */
function dispatch(target, event) {
  const path = [];
  for (let n = target; n; n = n.parentNode ?? (n.nodeType === 9 ? n.defaultView : null)) path.push(n);
  let stopped = false; let now = false;
  Object.assign(event, {
    target, bubbles: event.bubbles ?? true, defaultPrevented: false, cancelBubble: false,
    preventDefault() { this.defaultPrevented = true; }, stopPropagation() { stopped = true; },
    stopImmediatePropagation() { stopped = true; now = true; }, composedPath: () => path,
  });
  const win = path.at(-1)?.document ? path.at(-1) : null;
  const run = (node, capture) => {
    for (const l of [...(node.listeners.get(event.type) ?? [])]) {
      if (l.capture !== capture || now) continue;
      if (l.once) node.removeEventListener(event.type, l.fn, l.capture);
      event.currentTarget = node;
      if (win) win.event = event;
      try { if (typeof l.fn === 'function') l.fn.call(node, event); else l.fn.handleEvent(event); }
      catch (err) { if (win?.reportError) win.reportError(err); else throw err; }
      if (win) win.event = undefined;
    }
  };
  for (const node of [...path].reverse()) { if (stopped) break; run(node, true); }
  for (const node of event.bubbles ? path : path.slice(0, 1)) { if (stopped) break; run(node, false); }
  return !event.defaultPrevented;
}

class Node extends EventTarget {
  constructor(doc, nodeType, nodeName) {
    super();
    Object.assign(this, { ownerDocument: doc, nodeType, nodeName, childNodes: [], parentNode: null });
  }
  get firstChild() { return this.childNodes[0] ?? null; }
  get lastChild() { return this.childNodes.at(-1) ?? null; }
  get nextSibling() { const s = this.parentNode?.childNodes; return s ? s[s.indexOf(this) + 1] ?? null : null; }
  get parentElement() { return this.parentNode?.nodeType === 1 ? this.parentNode : null; }
  appendChild(child) { return this.insertBefore(child, null); }
  insertBefore(child, ref) {
    child.parentNode?.removeChild(child);
    const at = ref ? this.childNodes.indexOf(ref) : this.childNodes.length;
    this.childNodes.splice(at, 0, child); child.parentNode = this;
    return child;
  }
  removeChild(child) {
    const at = this.childNodes.indexOf(child);
    if (at < 0) throw new Error('NotFoundError: removeChild');
    this.childNodes.splice(at, 1); child.parentNode = null;
    return child;
  }
  remove() { this.parentNode?.removeChild(this); }
  contains(other) { for (let n = other; n; n = n.parentNode) if (n === this) return true; return false; }
  get textContent() { return this.nodeType === 3 ? this.nodeValue : this.nodeName === 'STYLE' ? '' : this.childNodes.map((c) => c.textContent).join(''); }
  set textContent(v) {
    if (this.nodeType === 3) { this.nodeValue = String(v); return; }
    this.childNodes.forEach((c) => { c.parentNode = null; }); this.childNodes = [];
    if (v !== '') this.appendChild(this.ownerDocument.createTextNode(String(v)));
  }
}

class Element extends Node {
  constructor(doc, name) {
    super(doc, 1, name.toUpperCase());
    Object.assign(this, { tagName: name.toUpperCase(), localName: name.toLowerCase(), namespaceURI: 'http://www.w3.org/1999/xhtml', attrs: {}, style: VOID_STYLE(), scrollTop: 0, scrollHeight: 0 });
    if (['input', 'textarea', 'select'].includes(this.localName)) this.value = '';
    if (this.localName === 'input') this.checked = false;
  }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'value' && this.localName === 'input') this.value = String(v); }
  setAttributeNS(_, k, v) { this.setAttribute(k, v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  hasAttribute(k) { return k in this.attrs; }
  removeAttribute(k) { delete this.attrs[k]; }
  get type() { return this.attrs.type ?? (this.localName === 'input' ? 'text' : ''); }
  set type(v) { this.attrs.type = v; }
  get disabled() { return 'disabled' in this.attrs; }
  set disabled(v) { if (v) this.attrs.disabled = ''; else delete this.attrs.disabled; }
  get options() { return this.find((e) => e.localName === 'option'); }
  set innerHTML(html) { this.textContent = String(html).replace(/<[^>]*>/g, ''); }
  get isConnected() { return this.ownerDocument.contains(this); }
  focus() { if (this.ownerDocument.activeElement !== this) this.ownerDocument.activeElement = this; }
  blur() { this.ownerDocument.activeElement = this.ownerDocument.body; }
  click() { this.ownerDocument.defaultView.onProgrammaticClick?.(this); }
  scrollIntoView() {} scrollTo() {} animate() { return { cancel() {}, finished: Promise.resolve() }; }
  getBoundingClientRect() { return { top: 0, left: 0, width: 0, height: 0, right: 0, bottom: 0 }; }
  matches(sel) { return sel.split(',').some((s) => { const m = /^\s*([a-z]*)(?:\[([\w-]+)(?:="?([^"\]]*)"?)?\])?\s*$/i.exec(s); return Boolean(m) && (!m[1] || m[1] === this.localName) && (!m[2] || (m[2] in this.attrs && (m[3] === undefined || this.attrs[m[2]] === m[3]))); }); }
  closest(sel) { for (let n = this; n?.nodeType === 1; n = n.parentNode) if (n.matches(sel)) return n; return null; }
  find(test, out = []) { for (const c of this.childNodes) if (c.nodeType === 1) { if (test(c)) out.push(c); c.find(test, out); } return out; }
  /** Wie find und textContent, aber ohne ausgeblendete Bereiche (display: none): was der Nutzer wirklich sieht. */
  shown(test, out = []) { if (this.style.display !== 'none') for (const c of this.childNodes) if (c.nodeType === 1) { if (test(c)) out.push(c); c.shown(test, out); } return out; }
  get shownText() { return this.style.display === 'none' || this.nodeName === 'STYLE' ? '' : this.childNodes.map((c) => (c.nodeType === 1 ? c.shownText : c.textContent)).join(''); }
  querySelectorAll(sel) { return this.find((e) => e.matches(sel)); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }
  /** Beschriftung, wie sie ein Mensch oder Screenreader liest. */
  get label() { return (LABEL_ATTRS.map((a) => this.attrs[a]).find(Boolean) ?? this.textContent).replace(/\s+/g, ' ').trim(); }
}

export function createDocument(win) {
  const doc = new Node(null, 9, '#document');
  Object.assign(doc, {
    defaultView: win, visibilityState: 'visible', hidden: false, oninput: null, // React prüft damit, ob es input-Ereignisse gibt
    createElement: (n) => new Element(doc, n),
    createElementNS: (ns, n) => Object.assign(new Element(doc, n), { namespaceURI: ns }),
    createTextNode: (t) => Object.assign(new Node(doc, 3, '#text'), { nodeValue: String(t) }),
    createComment: (t) => Object.assign(new Node(doc, 8, '#comment'), { nodeValue: String(t) }),
    getElementById: (id) => doc.documentElement.find((e) => e.attrs.id === id)[0] ?? null,
    querySelector: (s) => doc.documentElement.querySelector(s), querySelectorAll: (s) => doc.documentElement.querySelectorAll(s),
    hasFocus: () => true,
  });
  doc.documentElement = doc.createElement('html'); doc.appendChild(doc.documentElement);
  doc.head = doc.createElement('head'); doc.body = doc.createElement('body');
  doc.documentElement.appendChild(doc.head); doc.documentElement.appendChild(doc.body);
  doc.activeElement = doc.body;
  const root = doc.createElement('div'); root.setAttribute('id', 'root'); doc.body.appendChild(root);
  return doc;
}

/** Eigenschaften eines Fensters, die Ereignisse zustellen können. */
export function createEventTarget(props) { return Object.assign(new EventTarget(), props); }
export { Element };
