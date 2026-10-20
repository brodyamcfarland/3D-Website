import { useSyncExternalStore } from "react";
import { Vector3 } from "three";
import { playerView } from "./input";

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
  /** skip the facing check — for things you use from anywhere in range (e.g. standing on/under one) */
  anyAngle?: boolean;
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

/** How far off-centre a thing may be and still count as something you're facing — the cosine of the
 *  half-angle, so this is a ~130° cone in front of you. Generous on purpose: it exists to stop you
 *  picking up a ball behind your back, not to demand you aim precisely. */
const FACING_DOT = 0.42;
/** Inside this radius the direction to a thing is unstable (you're basically standing on it), so
 *  facing stops being meaningful and is not required. */
const FACING_MIN_DIST = 6;

/**
 * Nearest registered interactable within its radius of `p` (ignoring height), or null.
 *
 * Also has to be roughly in front of you: proximity alone meant you could pick up the basketball,
 * open the fridge or pet the cat while facing the other way.
 */
export const nearestInteractable = (p: Vector3) => {
  // world forward from the camera yaw, matching lib/input.ts
  const fx = -Math.sin(playerView.yaw);
  const fz = -Math.cos(playerView.yaw);
  let best = null as Interactable | null;
  let bestD = Infinity;
  items.forEach((it) => {
    const dx = it.position.x - p.x;
    const dz = it.position.z - p.z;
    const d = Math.hypot(dx, dz);
    if (d >= it.radius || d >= bestD) return;
    if (!it.anyAngle && d > FACING_MIN_DIST && (dx / d) * fx + (dz / d) * fz < FACING_DOT) return;
    if (it.label() === null) return;
    best = it;
    bestD = d;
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
    // Same words, new spot (it follows something you're holding): move it in place. PromptLabel
    // tracks the anchor every frame, so only a change of TEXT needs a React render — before, a
    // moving anchor re-rendered the label sixty times a second.
    if (prompt && prompt.text === text) {
      if (anchor) prompt.anchor.copy(anchor);
      return;
    }
    prompt = { text, anchor: (anchor ?? new Vector3()).clone() };
  }
  listeners.forEach((l) => l());
};
/** The live prompt, for per-frame readers (its anchor moves without a render). */
export const getPrompt = () => prompt;

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const get = () => prompt;
export const usePrompt = () => useSyncExternalStore(subscribe, get, get);
