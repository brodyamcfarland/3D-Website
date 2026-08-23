import { useSyncExternalStore } from "react";

export type QuestId = "drink" | "pet" | "fan" | "basket" | "sleep" | "desk";

export interface Quest {
  id: QuestId;
  title: string;
  done: boolean;
}

let quests: Quest[] = [
  { id: "drink", title: "Grab a drink", done: false },
  { id: "pet", title: "Pet Aria", done: false },
  { id: "fan", title: "Turn off the fan", done: false },
  { id: "basket", title: "Make a basket", done: false },
  { id: "sleep", title: "Go to sleep", done: false },
  { id: "desk", title: "Lift the standing desk", done: false },
];

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const completeQuest = (id: QuestId) => {
  if (quests.find((q) => q.id === id)?.done) return;
  quests = quests.map((q) => (q.id === id ? { ...q, done: true } : q));
  emit();
};

export const isQuestDone = (id: QuestId) => !!quests.find((q) => q.id === id)?.done;

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const get = () => quests;

export const useQuests = () => useSyncExternalStore(subscribe, get, get);
