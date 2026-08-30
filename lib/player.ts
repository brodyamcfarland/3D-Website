import { useSyncExternalStore } from "react";
/** Shared player state that props and the HUD can read/write (mutable, read each frame). */
export const player = {
  /** item carried in the left hand */
  held: null as null | "spicy" | "beer" | "phone",
  /** basketball currently in the right hand */
  hasBall: false,
  /**
   * A game has put something the fire button drives in your hands, and WHAT KIND of trigger it is.
   *
   * "draw" charges: hold to wind up, release to loose, and the HUD's power meter means something —
   * that is the bow. "instant" does not: a pistol is a click, so the meter is suppressed for it.
   *
   * A kind rather than a boolean, because the obvious alternative does not work. The gun range tried
   * to keep the meter off by clearing input.charging every frame, and that silently broke the gun:
   * releaseThrow() opens with `if (!input.charging) return`, so wiping the flag destroyed the very
   * press that would have queued the shot. Truthiness is all the boolean callers ever wanted anyway.
   *
   * The draw used to be gated on hasBall or a held phone, which meant the bow could not be drawn
   * at all: no basketball is waiting in the arcade, so mouse-down never started a charge and the
   * touch throw button never appeared either. Player has no business knowing what a bow is, so a
   * game sets this instead and the same path serves all three. The bow reads the charge as a draw;
   * the pistol takes only the rising edge and clears the flag again, because a gun has no draw.
   */
  chargeable: null as null | "draw" | "instant",
  /** performance.now() of the last throw; 0 = never thrown. Recall stays hidden for RECALL_DELAY after one. */
  ballThrownAt: 0,
  /** another player is holding the ball right now — recall must refuse rather than yank it out of their hands */
  ballHeldByOther: false,
  /** one-shot arm animation currently playing */
  action: null as null | "drink" | "pet",
  /** seconds elapsed in the current action */
  actionT: 0,
  /** sitting at the desk driving the on-screen cursor */
  deskMode: false,
  /** false until the character screen is dismissed — movement and game keys stay off */
  started: false,
  /** a text field has the keyboard (chat). Movement and game keys stay off while it does — a flag
   *  rather than stopPropagation because WeenyJump listens in the capture phase. */
  typing: false,
  /** phone: on its stand, in the hand, or lying loose after a throw */
  phoneState: "stand" as "stand" | "held" | "loose",
  /** set by the Phone component: launch the phone from start with velocity vel */
  throwPhone: null as null | ((start: [number, number, number], vel: [number, number, number]) => void),
};

/**
 * A one-shot respawn request. Set it and the Player picks it up on its next frame, moves the body
 * and clears it.
 *
 * A request rather than a direct call because only the Player owns its physics body — the arcade's
 * games are in a different chunk entirely and have no handle on it. Deliberately not named for the
 * one course that uses it today: it is the generic "put the player over there" channel.
 */
export const respawn = {
  to: null as null | [number, number, number],
  /** Velocity to arrive with, for a course that needs you already moving when you land. */
  vel: null as null | [number, number, number],
};
export const requestRespawn = (x: number, y: number, z: number, v?: [number, number, number]) => {
  respawn.to = [x, y, z];
  respawn.vel = v ?? null;
};

/** How long after a throw before the ball may be called back — long enough to watch the shot land. */
export const RECALL_DELAY = 5000;

/**
 * Whether the ball can be called back right now. Refuses while someone else is holding it (recall used to
 * claim it straight out of their hands from across the room) and for RECALL_DELAY after your own throw.
 */
export const canRecallBall = () => !player.hasBall && !player.ballHeldByOther && performance.now() - player.ballThrownAt > RECALL_DELAY;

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
export type Viewing = null | "laptop" | "whiteboard" | "phone";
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
