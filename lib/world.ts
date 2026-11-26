import { useSyncExternalStore } from "react";
import { Vector3 } from "three";
import { ARCH, archAt, SLOTS, toScene, type Arch } from "./layout";
import { projects } from "./portfolio";

/**
 * The world's layout and its two kinds of state:
 *
 *  - `pilot` / `controls` are plain mutable objects written and read every frame. Nothing renders
 *    from them, so touching them costs no React work at all.
 *  - `ui` is the small amount of state the DOM overlay shows (open panel, what you're near).
 *    It goes through useSyncExternalStore and only emits when a value actually changes.
 */

// ---------- layout ----------
export type LandmarkKind = "hero" | "project" | "skills" | "contact" | "exit";

export interface Landmark {
  id: string;
  kind: LandmarkKind;
  /** short label for the waypoint list and the prompt */
  label: string;
  /** where it hangs (scene units) */
  pos: Vector3;
  /** how close you need to be for the prompt to appear (scene units) */
  reach: number;
  /** where it stands on the square (metres; see lib/layout.ts) */
  ground: { x: number; z: number };
}

/** A project's card: hung just behind its archway, over the top of it (lib/layout.ts). */
const behind = (a: Arch) => toScene(a.x + a.nx * CARD_BACK, ARCH.card, a.z + a.nz * CARD_BACK);
/** How far behind the coping the card hangs (metres). */
const CARD_BACK = 1.9;

/** Hung over its place on the square, `up` metres above the ground. */
const over = (slot: number, up: number) => toScene(SLOTS[slot].x, up, SLOTS[slot].z);

/** The portrait hangs over the middle of the square. */
export const HERO_POS = toScene(0, 15.45, 0);

export const landmarks: Landmark[] = [
  { id: "hero", kind: "hero", label: "About", pos: HERO_POS.clone(), reach: 46, ground: { x: 0, z: 0 } },
  ...projects.map((p, i) => ({
    id: p.id,
    kind: "project" as const,
    label: p.title,
    pos: behind(archAt(i)),
    reach: 58,
    ground: SLOTS[i],
  })),
  { id: "skills", kind: "skills", label: "Skills", pos: over(projects.length, 14), reach: 46, ground: SLOTS[projects.length] },
  { id: "contact", kind: "contact", label: "Contact", pos: over(projects.length + 1, 8), reach: 42, ground: SLOTS[projects.length + 1] },
  { id: "exit", kind: "exit", label: "2-D site", pos: over(projects.length + 2, 6), reach: 36, ground: SLOTS[projects.length + 2] },
];

export const landmarkById = (id: string) => landmarks.find((l) => l.id === id);

// ---------- per-frame state ----------
/** Where you are, written by the rider every frame (scene units), for what reacts to you. */
export const pilot = {
  pos: toScene(0, 1, 0),
  vel: new Vector3(),
  /** heading in the scene (0 looks down -Z) */
  yaw: 0,
  /** speed, metres a second */
  speed: 0,
  /** off the board, flying (Bitboard's no clip mode) */
  flying: false,
};

export const controls = {
  /** the chat box has the keyboard */
  typing: false,
  /** asked to go to a landmark (the tour): you're put down on the square there */
  goto: null as string | null,
};

/** Unit vector the pilot is looking along. */
export const forwardOf = (yaw: number, pitch: number, out = new Vector3()) =>
  out.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));

// ---------- UI store ----------

export interface UiState {
  /** landmark id whose panel is open */
  panel: string | null;
  /** landmark id close enough to interact with */
  near: string | null;
  /** pointer lock held (desktop) */
  locked: boolean;
  chat: boolean;
  /** off the board, flying (Bitboard's no clip mode) */
  flying: boolean;
}

let ui: UiState = { panel: null, near: null, locked: false, chat: false, flying: false };
const listeners = new Set<() => void>();

export const getUi = () => ui;
export const setUi = (patch: Partial<UiState>) => {
  let changed = false;
  for (const k in patch) {
    const key = k as keyof UiState;
    if (ui[key] !== patch[key]) changed = true;
  }
  if (!changed) return;
  ui = { ...ui, ...patch };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const SERVER: UiState = ui;
export const useUi = () => useSyncExternalStore(subscribe, getUi, () => SERVER);

/** Open a landmark's panel (or follow its link, for the exit). Releases the pointer so the panel can be clicked. */
export const openPanel = (id: string) => {
  setUi({ panel: id });
  if (typeof document !== "undefined") document.exitPointerLock?.();
};
export const closePanel = () => setUi({ panel: null });

/** Go to a landmark: back on the board on the square just in from it. */
export const flyTo = (id: string) => {
  if (!landmarkById(id)) return;
  controls.goto = id;
  setUi({ panel: null });
};
