import { useSyncExternalStore } from "react";

/** Day / night state plus the sleep fade. Sleeping toggles night <-> day. */
const state = { night: false, asleep: false };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

let snapshot = { ...state };
const get = () => snapshot;
const set = (patch: Partial<typeof state>) => {
  Object.assign(state, patch);
  snapshot = { ...state };
  emit();
};

export const useDayNight = () => useSyncExternalStore(subscribe, get, get);
export const isNight = () => state.night;
export const isAsleep = () => state.asleep;

export const SLEEP_FADE_MS = 900;

/** Fade to black, flip day/night, fade back. Resolves when awake again. */
export const sleep = (): Promise<void> => {
  if (state.asleep) return Promise.resolve();
  set({ asleep: true });
  return new Promise((resolve) => {
    setTimeout(() => {
      set({ night: !state.night });
      setTimeout(() => {
        set({ asleep: false });
        resolve();
      }, 700);
    }, SLEEP_FADE_MS + 300);
  });
};
