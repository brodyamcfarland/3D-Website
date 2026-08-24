import { useSyncExternalStore } from "react";
import { claimHallOfFame } from "./hof";
import { bump } from "./stats";

export type QuestId = "vibe" | "drink" | "pet" | "draw" | "basket" | "desk" | "hof" | "sleep" | "fan";

export interface Quest {
  id: QuestId;
  title: string;
  /** where in the room to do it — shown as "(hint)" after the title */
  hint?: string;
  done: boolean;
}

let quests: Quest[] = [
  { id: "vibe", title: "Set the vibe", hint: "on the wall", done: false },
  { id: "drink", title: "Grab and Drink Bev", hint: "mini fridge", done: false },
  { id: "pet", title: "Pet Aria", hint: "window", done: false },
  { id: "draw", title: "Draw on the whiteboard", done: false },
  { id: "basket", title: "Make a basket", done: false },
  { id: "desk", title: "Raise the standing desk", done: false },
  { id: "hof", title: "Check the Hall of Fame", hint: "right side of closet", done: false },
  { id: "sleep", title: "Go to sleep", done: false },
  { id: "fan", title: "Pull the fan chain", done: false },
];
const INITIAL_QUESTS = quests; // pristine list — the SSR/hydration snapshot (before localStorage hydration mutates `quests`)

// progress persists per-device, so a returning visitor (hall-of-famer or mid-run) picks up
// exactly where they left off — everything they unlocked stays unlocked.
// Hydration safety comes from useQuests' server snapshot (the pristine list below), so this
// can run synchronously at module load.
// Deliberately NO Hall of Fame re-claim here: the server is the source of truth. If the DB is
// wiped, the device's character disappears server-side and resetQuests() (via lib/profile.ts)
// starts this device over — the trophy has to be earned again.
const QKEY = "quests:done";
if (typeof window !== "undefined") {
  try {
    const saved = JSON.parse(localStorage.getItem(QKEY) ?? "[]") as unknown;
    if (Array.isArray(saved) && saved.length) quests = quests.map((q) => (saved.includes(q.id) ? { ...q, done: true } : q));
  } catch {
    /* fresh start */
  }
}
const persist = () => {
  try {
    localStorage.setItem(QKEY, JSON.stringify(quests.filter((q) => q.done).map((q) => q.id)));
  } catch {
    /* private mode — progress lasts this visit only */
  }
};

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Fresh start for this device (called when the server no longer knows its character — e.g. after
 *  a DB wipe or an admin removal). Local progress is what would otherwise resurrect the trophy. */
export const resetQuests = () => {
  if (quests.every((q) => !q.done)) return;
  quests = INITIAL_QUESTS;
  persist();
  emit();
};

/** Quests tied to always-available items (basketball, standing desk): required for the Hall of
 *  Fame, but completable in any order. Everything else completes strictly in list order. */
const FREE_QUESTS: QuestId[] = ["basket", "desk"];
const priorOrderedDone = (idx: number) => quests.slice(0, idx).every((q) => q.done || FREE_QUESTS.includes(q.id));

export const completeQuest = (id: QuestId) => {
  const idx = quests.findIndex((q) => q.id === id);
  if (idx < 0 || quests[idx].done) return;
  // ordered quests only check once everything before them (ignoring free quests) is done
  if (!FREE_QUESTS.includes(id) && !priorOrderedDone(idx)) return;
  quests = quests.map((q) => (q.id === id ? { ...q, done: true } : q));
  emit();
  persist();
  bump("quests");
  bump(`quest:${id}`);
  // all quests in one visit → into the Hall of Fame (the server snapshots the character)
  if (quests.every((q) => q.done)) void claimHallOfFame();
};

export const isQuestDone = (id: QuestId) => !!quests.find((q) => q.id === id)?.done;

/** true when this quest's interaction should be offered: it's done, or it's the current one in order.
 *  Future quests stay hidden so the room unlocks sequentially (easter eggs bypass this). */
export const questAvailable = (id: QuestId) => {
  const idx = quests.findIndex((q) => q.id === id);
  if (idx < 0) return false;
  return FREE_QUESTS.includes(id) || quests[idx].done || priorOrderedDone(idx);
};

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const get = () => quests;

export const useQuests = () => useSyncExternalStore(subscribe, get, () => INITIAL_QUESTS);
