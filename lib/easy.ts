import { useSyncExternalStore } from "react";
import { getClientId } from "./clientId";
import { claimUnlocks } from "./unlocks";

/** Easy-button stats: global press count + unique pressers (Redis via pages/api/easy.ts).
 *  Presses are counted optimistically and flushed to the server in batches, mash-friendly. */

let count = 0;
let people = 0;
let loaded = false;
let snap = { count, people };
const listeners = new Set<() => void>();
const emit = () => {
  snap = { count, people };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export const loadEasyStats = async () => {
  if (loaded) return;
  loaded = true;
  try {
    const res = await fetch("/api/easy", { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as { count: number; people: number };
    count = data.count;
    people = data.people;
    emit();
  } catch {
    loaded = false; // retry next time
  }
};

let pending = 0;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
const flush = async () => {
  flushTimer = null;
  const n = Math.min(pending, 50);
  pending -= n;
  try {
    const res = await fetch("/api/easy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clientId: getClientId(), n }),
    });
    if (res.ok) {
      const data = (await res.json()) as { count: number; people: number };
      count = data.count;
      people = data.people;
      emit();
      void claimUnlocks(); // the server now knows this device pressed it — that earns the cigarette
    }
  } catch {
    /* offline — the optimistic count stands locally */
  }
  if (pending > 0 && !flushTimer) flushTimer = setTimeout(flush, 1500);
};

export const pressEasy = () => {
  count += 1; // optimistic
  emit();
  pending += 1;
  if (!flushTimer) flushTimer = setTimeout(flush, 1200);
};

export const useEasyStats = () => useSyncExternalStore(subscribe, () => snap, () => snap);
