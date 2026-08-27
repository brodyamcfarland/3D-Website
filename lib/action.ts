import { useSyncExternalStore } from "react";

/**
 * What the on-screen buttons should offer right now.
 *
 * The Player already walks a priority tree every frame to decide what E does and what the floating
 * prompt says; this publishes the same decision in button-sized form so the mobile UI can collapse
 * "use", "close", "drink" and "recall the ball" into one button that relabels itself, rather than
 * showing four buttons that are each wrong most of the time.
 *
 * Written every frame, so it dedupes by value — only a real change re-renders the HUD.
 */
export type ActionKind = "close" | "desk" | "use" | "drink" | "phone" | "recall";

export interface ContextAction {
  kind: ActionKind;
  /** short verb for the button face, e.g. "pick up" */
  label: string;
}

export interface HudActions {
  /** the single context button, or null to hide it */
  action: ContextAction | null;
  /** whether there is anything in hand worth throwing (ball or phone) */
  throwable: boolean;
}

const EMPTY: HudActions = { action: null, throwable: false };
let state: HudActions = EMPTY;
const listeners = new Set<() => void>();

const sameAction = (a: ContextAction | null, b: ContextAction | null) =>
  a === b || (a !== null && b !== null && a.kind === b.kind && a.label === b.label);

/**
 * Called every frame from the Player's decision tree, so it takes primitives rather than an object:
 * building a `{kind, label}` literal per frame just to compare and throw it away was ~60 needless
 * allocations a second. The object is only constructed when something actually changed.
 */
export const setHudActions = (kind: ActionKind | null, label: string, throwable: boolean) => {
  const a = state.action;
  const same = throwable === state.throwable && (kind === null ? a === null : a !== null && a.kind === kind && a.label === label);
  if (same) return;
  state = { action: kind === null ? null : { kind, label }, throwable };
  listeners.forEach((l) => l());
};

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const get = () => state;
const getServer = () => EMPTY;
export const useHudActions = () => useSyncExternalStore(subscribe, get, getServer);

/** Words that start the "object" half of a prompt — everything from here on is dropped for the button face. */
const TAIL = new Set(["the", "a", "an", "your", "onto", "into", "of", "to", "back", "·"]);

/**
 * Button-sized version of a prompt sentence: "pick up the basketball" → "pick up", "open the fridge" → "open".
 * Interactables can override this with an explicit `short`.
 *
 * Memoised on the last input because the caller runs it every frame while you stand near something,
 * and the split/scan is otherwise pure per-frame garbage for a string that almost never changes.
 */
let lastFull = "";
let lastShort = "";
export const shortLabel = (full: string) => {
  if (full === lastFull) return lastShort;
  const words = full.split(/\s+/);
  const stop = words.findIndex((w, i) => i > 0 && TAIL.has(w));
  lastFull = full;
  lastShort = (stop > 0 ? words.slice(0, stop) : words.slice(0, 2)).join(" ");
  return lastShort;
};
