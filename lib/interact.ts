import { useSyncExternalStore } from "react";
import { Vector3 } from "three";

/**
 * Interactables register a world position, a use radius and a prompt label.
 * Each frame the Player finds the nearest one in range, publishes its prompt for the HUD,
 * and calls `onUse` when the player presses E (or the touch "use" button).
 */
export interface Interactable {
  id: string;
  position: Vector3;
  radius: number;
  /** prompt verb + object, e.g. "open the fridge"; null hides the prompt (e.g. while busy) */
  label: () => string | null;
  /** button-sized override for the mobile context button; defaults to shortLabel(label()) */
  short?: () => string;
  onUse: () => void;
  /** where the floating prompt should sit (world); defaults to position + promptHeight */
  anchor?: () => Vector3;
  promptHeight?: number;
  /** secret: usable with E but never shows a prompt */
  hidden?: boolean;
}

const items = new Map<string, Interactable>();

export const registerInteractable = (item: Interactable) => {
  items.set(item.id, item);
  return () => {
    items.delete(item.id);
  };
};

/** Look one up by id (the compass resolves quest targets this way). */
export const getInteractable = (id: string) => items.get(id);

/** Nearest registered interactable within its radius of `p` (ignoring height), or null. */
export const nearestInteractable = (p: Vector3) => {
  let best = null as Interactable | null;
  let bestD = Infinity;
  items.forEach((it) => {
    const d = Math.hypot(it.position.x - p.x, it.position.z - p.z);
    if (d < it.radius && d < bestD && it.label() !== null) {
      best = it;
      bestD = d;
    }
  });
  return best as Interactable | null;
};

// ---------- floating prompt (rendered in the scene above the object) ----------
export interface Prompt {
  text: string;
  anchor: Vector3;
}
let prompt: Prompt | null = null;
const listeners = new Set<() => void>();

export const setPrompt = (text: string | null, anchor?: Vector3) => {
  if (text === null) {
    if (prompt === null) return;
    prompt = null;
  } else {
    if (prompt && prompt.text === text && anchor && prompt.anchor.equals(anchor)) return;
    prompt = { text, anchor: (anchor ?? new Vector3()).clone() };
  }
  listeners.forEach((l) => l());
};

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const get = () => prompt;
export const usePrompt = () => useSyncExternalStore(subscribe, get, get);
