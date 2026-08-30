import { useSyncExternalStore } from "react";
import { LOWER_IS_BETTER, recordArcadeScore, type ArcadeGame } from "./arcadeScore";

/**
 * The clock and the scoreboard for a run, shared by all three games.
 *
 * Two shapes of game go through here. Parkour and surf are races: the run ends when you cross
 * something and the score IS the elapsed time. The range is a round: it ends on its own clock and
 * the score is the points you put up before it did. LOWER_IS_BETTER in lib/arcadeScore.ts already
 * knows which is which, so this reads it rather than keeping a second copy that could disagree.
 *
 * Elapsed time is deliberately not React state. A running clock in state re-renders the overlay
 * sixty times a second and costs frames in the very game it is measuring; the HUD reads elapsed()
 * from its own animation frame and writes to a DOM node. Only the run's state — idle, running,
 * done, failed — goes through React, and that changes twice a minute.
 */

export type RunState = "idle" | "running" | "done" | "failed";

/** How long a scored round lasts. */
export const ROUND_MS = 60_000;

interface Snapshot {
  game: ArcadeGame | null;
  state: RunState;
  /** ms for a race, points for a round */
  result: number | null;
  /** points so far, for a round in progress */
  points: number;
  beatBest: boolean;
}

const IDLE: Snapshot = { game: null, state: "idle", result: null, points: 0, beatBest: false };
let snap: Snapshot = IDLE;
let startedAt = 0;

/** How long an end-of-run card stays up before the HUD clears itself. A wipeout is bad news you
 *  have already seen, so it goes quickly; a result carries a number worth reading. */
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

/** Milliseconds since the run started, or the finished result. Read per frame; never renders. */
export const elapsed = () => (snap.state === "running" ? performance.now() - startedAt : snap.result ?? 0);

/** Milliseconds left in a scored round. Meaningless for a race. */
export const roundLeft = () => (snap.state === "running" ? Math.max(0, ROUND_MS - (performance.now() - startedAt)) : 0);

/** Points on the board right now. Read per frame by the HUD. */
export const points = () => snap.points;

export const startRun = (game: ArcadeGame) => {
  if (clearTimer) clearTimeout(clearTimer);
  clearTimer = null;
  startedAt = performance.now();
  snap = { game, state: "running", result: null, points: 0, beatBest: false };
  emit();
};

/**
 * Score a hit. Mutates the snapshot object rather than replacing it, because a target hit should
 * not re-render the whole overlay — the HUD reads points() from its own frame loop, exactly like
 * the clock.
 */
export const addPoints = (n: number) => {
  if (snap.state !== "running") return;
  snap.points += n;
};

/**
 * End a run. A race submits its time, a round submits its points; the server keeps whichever is
 * better for that board, so an optimistic local write is always safe.
 */
export const finishRun = (best: number | undefined) => {
  if (snap.state !== "running" || !snap.game) return;
  const game = snap.game;
  const value = LOWER_IS_BETTER[game] ? Math.round(performance.now() - startedAt) : snap.points;
  const beatBest = best === undefined || (LOWER_IS_BETTER[game] ? value < best : value > best);
  recordArcadeScore(game, value);
  snap = { game, state: "done", result: value, points: snap.points, beatBest };
  emit();
  clearLater(DONE_SHOW_MS);
};

/** Fell in the lava, missed the ramp. Nothing is submitted. */
export const failRun = () => {
  if (snap.state !== "running") return;
  snap = { game: snap.game, state: "failed", result: null, points: 0, beatBest: false };
  emit();
  clearLater(FAIL_SHOW_MS);
};

/** Back to nothing — on starting again, and on leaving the room. */
export const resetRun = () => {
  if (clearTimer) clearTimeout(clearTimer);
  clearTimer = null;
  if (snap.state === "idle") return;
  snap = IDLE;
  emit();
};
