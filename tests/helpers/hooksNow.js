// Ersatz für Reacts Hooks, nur für Tests ohne DOM: Die Komponente wird als Funktion aufgerufen,
// Effekte laufen sofort. Kein Neuzeichnen.
export const useState = (v) => [typeof v === 'function' ? v() : v, () => {}];
export const useEffect = (fn) => { fn(); };
export const useRef = (v) => ({ current: v });
export const useMemo = (fn) => fn();
export const useCallback = (fn) => fn;
