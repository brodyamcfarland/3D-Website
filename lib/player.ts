import { useSyncExternalStore } from "react";
/** Shared player state that props and the HUD can read/write (mutable, read each frame). */
export const player = {
  /** item carried in the left hand */
  held: null as null | "spicy" | "beer" | "phone",
  /** basketball currently in the right hand */
  hasBall: false,
  /** one-shot arm animation currently playing */
  action: null as null | "drink" | "pet",
  /** seconds elapsed in the current action */
  actionT: 0,
  /** sitting at the desk driving the on-screen cursor */
  deskMode: false,
  /** false until the character screen is dismissed — movement and game keys stay off */
  started: false,
  /** phone: on its stand, in the hand, or lying loose after a throw */
  phoneState: "stand" as "stand" | "held" | "loose",
  /** set by the Phone component: launch the phone from start with velocity vel */
  throwPhone: null as null | ((start: [number, number, number], vel: [number, number, number]) => void),
};

export const startAction = (a: "drink" | "pet") => {
  if (player.action) return false;
  player.action = a;
  player.actionT = 0;
  return true;
};

// ---------- "viewing" a screen (laptop projects): reactive so the HUD can open its panel ----------
import { Vector3 } from "three";

export interface ViewTarget {
  /** where the camera glides to */
  pos: Vector3;
  /** what it looks at */
  look: Vector3;
}
export type Viewing = null | "laptop" | "whiteboard" | "email";
let viewing: Viewing = null;
export let viewTarget: ViewTarget | null = null;
const viewListeners = new Set<() => void>();
export const setViewing = (v: Viewing, target?: ViewTarget) => {
  viewing = v;
  viewTarget = v ? (target ?? viewTarget) : null;
  // show the real cursor while a panel is open; grab the mouse again when it closes
  if (typeof document !== "undefined") {
    if (v) document.exitPointerLock?.();
    else document.querySelector("canvas")?.requestPointerLock?.();
  }
  viewListeners.forEach((l) => l());
};
export const getViewing = () => viewing;
const subscribeView = (l: () => void) => {
  viewListeners.add(l);
  return () => {
    viewListeners.delete(l);
  };
};
export const useViewing = () => useSyncExternalStore(subscribeView, getViewing, getViewing);
