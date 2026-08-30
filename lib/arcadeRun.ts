import { useSyncExternalStore } from "react";
import { recordArcadeScore, type ArcadeGame } from "./arcadeScore";

/**
 * The clock for a timed arcade run — parkour and surf.
 *
 * Module singleton in the house style, because two very different things read it: the arcade's HUD
 * overlay (React, once per change) and the course geometry (per frame, from useFrame). Keeping the
 * elapsed time out of React state entirely is deliberate — a running clock re-rendering the HUD
 * sixty times a second is exactly the kind of thing that costs a phone its frame rate. The HUD
 * reads `elapsed()` in its own frame callback and writes to a DOM node directly.
 */

export type RunState = "idle" | "running" | "done" | "failed";

interface Snapshot {
  game: ArcadeGame | null;
  state: RunState;
  /** milliseconds of the last completed run, for the "you finished in ..." readout */
  result: number | null;
  /** your personal best at the moment the run ended, so the HUD can shout about a new one */
  beatBest: boolean;
}

const IDLE: Snapshot = { game: null, state: "idle", result: null, beatBest: false };
let snap: Snapshot = IDLE;
let startedAt = 0;

/** How long an end-of-run card stays up before the HUD clears itself. A wipeout is bad news you
 *  have already seen — it goes quickly. A finish carries a number worth reading, so it lingers. */
const FAIL_SHOW_MS = 2600;
const DONE_SHOW_MS = 6500;
let clearTimer: ReturnType<typeof setTimeout> | null = null;
const clearLater = (ms: number) => {
  if (clearTimer) clearTimeout(clearTimer);
  clearTimer = setTimeout(resetRun, ms);
};

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export const useRun = () => useSyncExternalStore(subscribe, () => snap, () => IDLE);
export const getRun = () => snap;

/** Milliseconds since the run started, or 0. Read per frame; never causes a render. */
export const elapsed = () => (snap.state === "running" ? performance.now() - startedAt : snap.result ?? 0);

export const startRun = (game: ArcadeGame) => {
  if (clearTimer) clearTimeout(clearTimer);
  clearTimer = null;
  startedAt = performance.now();
  snap = { game, state: "running", result: null, beatBest: false };
  emit();
};

/** Crossed the finish. Submits the time — the server keeps the lower of the two, so a slower run
 *  never overwrites a personal best. */
export const finishRun = (best: number | undefined) => {
  if (snap.state !== "running" || !snap.game) return;
  const ms = Math.round(performance.now() - startedAt);
  const beatBest = best === undefined || ms < best;
  recordArcadeScore(snap.game, ms);
  snap = { game: snap.game, state: "done", result: ms, beatBest };
  emit();
  clearLater(DONE_SHOW_MS);
};

/** Fell in the lava, left the ramp, ran out of course. Nothing is submitted. */
export const failRun = () => {
  if (snap.state !== "running") return;
  snap = { game: snap.game, state: "failed", result: null, beatBest: false };
  emit();
  clearLater(FAIL_SHOW_MS);
};

/** Back to nothing — called when you step on a start pad again, and on leaving the room. */
export const resetRun = () => {
  if (clearTimer) clearTimeout(clearTimer);
  clearTimer = null;
  if (snap.state === "idle") return;
  snap = IDLE;
  emit();
};
