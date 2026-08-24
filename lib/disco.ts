import { useSyncExternalStore } from "react";

/** Whether disco mode is on (the Fan toggles it). Other systems can cheapen themselves
 *  during the party — e.g. the closet mirrors drop their reflection passes. */
let on = false;
const listeners = new Set<() => void>();
export const setDiscoOn = (v: boolean) => {
  if (on === v) return;
  on = v;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
export const useDisco = () => useSyncExternalStore(subscribe, () => on, () => on);
