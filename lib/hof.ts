import { useSyncExternalStore } from "react";
import { getClientId } from "./clientId";
import { HofEntry, validSkin } from "./profileShared";

/** Hall of Fame store: complete all quests → your character becomes a trophy in the closet stadium. */

let entries: HofEntry[] = [];
let loaded = false;
let inducted = false; // set the moment this visit's induction lands (drives the HUD banner)
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export const loadHof = async (force = false) => {
  if (loaded && !force) return;
  loaded = true;
  try {
    const res = await fetch("/api/hof", { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as { entries: HofEntry[] };
    // skip entries whose outfit no longer matches the schema (old inductions after a redesign)
    entries = (data.entries ?? []).filter((e) => typeof e.name === "string" && validSkin(e.skin));
    emit();
  } catch {
    loaded = false; // retry on the next load
  }
};

/** Called when the last quest completes — server snapshots this device's character. */
export const claimHallOfFame = async () => {
  try {
    const res = await fetch("/api/hof", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clientId: getClientId() }),
    });
    if (res.ok) {
      const data = (await res.json()) as { already?: boolean };
      if (!data.already) {
        // freshly enshrined → the HUD shows the banner (repeat visits skip it)
        inducted = true;
        emit();
      }
      void loadHof(true);
    }
  } catch {
    /* offline — no trophy this run */
  }
};

export const useHof = () => useSyncExternalStore(subscribe, () => entries, () => entries);
export const useInducted = () => useSyncExternalStore(subscribe, () => inducted, () => inducted);
