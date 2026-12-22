// hooksStateful plus das, was App.jsx zusätzlich aus React braucht. Lazy-Ansichten werden nicht geladen; im Baum
// steht nur ein Platzhalter, der seinen Ladeweg kennt (path).
import { useRef, useState } from './hooksStateful.js';
export * from './hooksStateful.js';
export function useReducer(reducer, arg, init) {
  const [state, setState] = useState(() => (init ? init(arg) : arg));
  const dispatch = useRef((action) => setState((s) => reducer(s, action))).current;
  return [state, dispatch];
}
export const lazy = (load) => Object.assign(() => null, { path: String(load).match(/screens\/[\w/]+\.jsx/)?.[0] });
export const Suspense = () => null;
export const useRegisterSW = () => ({ needRefresh: [false, () => {}], updateServiceWorker() {} }); // virtual:pwa-register/react
