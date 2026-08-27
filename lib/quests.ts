import { useSyncExternalStore } from "react";
import { claimHallOfFame } from "./hof";
import { claimUnlocks } from "./unlocks";
import { playSfx } from "./sfx";
import { bump } from "./stats";

export type QuestId = "vibe" | "drink" | "pet" | "draw" | "basket" | "desk" | "hof" | "sleep" | "fan";

export interface Quest {
  id: QuestId;
  title: string;
  /** what to do and where to go — shown under the title while the quest is current */
  desc: string;
  done: boolean;
}

let quests: Quest[] = [
  { id: "vibe", title: "Set the vibe", desc: "Flip the switch on the wall to change the room's vibe.", done: false },
  { id: "drink", title: "Grab and Drink Bev", desc: "Open the mini fridge by the door, grab a bev and chug it.", done: false },
  { id: "pet", title: "Pet Aria", desc: "Aria is waiting by the window — go give some pets.", done: false },
  { id: "draw", title: "Draw on the whiteboard", desc: "Grab a marker off the whiteboard tray and draw something for everyone to see.", done: false },
  { id: "basket", title: "Make a basket", desc: "Pick up the basketball and sink a shot in the hoop.", done: false },
  { id: "desk", title: "Raise the standing desk", desc: "Head over to the standing desk and raise it up.", done: false },
  { id: "hof", title: "Check the Hall of Fame", desc: "Open the right side of the closet to visit the Hall of Fame.", done: false },
  { id: "sleep", title: "Go to sleep", desc: "Hop into bed and take a quick nap.", done: false },
  { id: "fan", title: "Pull the fan chain", desc: "Pull the chain hanging from the ceiling fan and see what happens.", done: false },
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

/** The finale quests: each one waits until everything before it in the list is done, so the room
 *  ends on the nap and the fan chain. Every other quest is free — doable in any order, whenever
 *  the visitor stumbles onto it — though all of them are still required for the Hall of Fame. */
const ORDERED_QUESTS: QuestId[] = ["sleep", "fan"];
const isFree = (id: QuestId) => !ORDERED_QUESTS.includes(id);
const priorAllDone = (list: Quest[], idx: number) => list.slice(0, idx).every((q) => q.done);

export const completeQuest = (id: QuestId) => {
  const idx = quests.findIndex((q) => q.id === id);
  if (idx < 0 || quests[idx].done) return;
  // the finale quests only check once every quest ahead of them is done
  if (!isFree(id) && !priorAllDone(quests, idx)) return;
  quests = quests.map((q) => (q.id === id ? { ...q, done: true } : q));
  emit();
  persist();
  playSfx("quest"); // 8-bit chime; the quest log pings to match (components/Hud.tsx)
  bump("quests");
  bump(`quest:${id}`);
  // all quests in one visit → into the Hall of Fame (the server snapshots the character)
  // enshrined → the shades unlock becomes claimable, so ask right away rather than next load
  if (quests.every((q) => q.done)) void claimHallOfFame().then(() => claimUnlocks());
};

export const isQuestDone = (id: QuestId) => !!quests.find((q) => q.id === id)?.done;

/** Availability computed from a GIVEN list — pure, so UI can derive it from its own
 *  useQuests snapshot (during SSR hydration that's the pristine list, keeping the server
 *  and client renders identical; the store re-syncs right after mount). */
export const availableIn = (list: Quest[], id: QuestId) => {
  const idx = list.findIndex((q) => q.id === id);
  if (idx < 0) return false;
  return isFree(id) || list[idx].done || priorAllDone(list, idx);
};

/** true when this quest's interaction should be offered: it's free, done, or a finale quest whose
 *  prerequisites are all finished (easter eggs bypass this). */
export const questAvailable = (id: QuestId) => availableIn(quests, id);

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const get = () => quests;

export const useQuests = () => useSyncExternalStore(subscribe, get, () => INITIAL_QUESTS);
