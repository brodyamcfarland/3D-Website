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

/** GET /api/hof is CDN-cached (s-maxage + stale-while-revalidate ≈ 90s) for everyone else, so a
 *  freshly inducted device remembers its induction time and asks for `?fresh=<at>` for a couple of
 *  minutes: a URL the CDN has never seen goes to origin (and is then cached itself — reloads stay
 *  cheap). Older inductions ride the shared cache like any other visitor. */
const FRESH_KEY = "wb:hof-at";
const FRESH_WINDOW = 2 * 60_000;
const freshParam = () => {
  try {
    const at = Number(localStorage.getItem(FRESH_KEY));
    return at && Date.now() - at < FRESH_WINDOW ? `?fresh=${at}` : "";
  } catch {
    return "";
  }
};

export const loadHof = async (force = false) => {
  if (loaded && !force) return;
  loaded = true;
  try {
    const res = await fetch(`/api/hof${freshParam()}`, { cache: "no-store" });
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
      const data = (await res.json()) as { already?: boolean; entry?: HofEntry };
      if (!data.already) {
        // freshly enshrined → the HUD shows the banner (repeat visits skip it)
        inducted = true;
        // the trophy appears in the stands right now, straight from the POST response
        if (data.entry && validSkin(data.entry.skin) && !entries.some((e) => e.clientId === data.entry!.clientId)) {
          entries = [...entries, data.entry];
        }
        try {
          localStorage.setItem(FRESH_KEY, String(data.entry?.at ?? Date.now()));
        } catch {
          /* private mode — the in-memory merge above still covers this visit */
        }
        emit();
      }
      void loadHof(true);
    }
  } catch {
    /* offline — no trophy this run */
  }
};

/** Restyle an already-enshrined trophy after a wardrobe change. The server does the same on
 *  save (see pages/api/profile.ts), so this is just the instant local echo — the CDN caches
 *  /api/hof for ~30s, and waiting that out to see your own new outfit would feel broken. */
export const updateHofLook = (clientId: string, name: string, skin: HofEntry["skin"]) => {
  if (!entries.some((e) => e.clientId === clientId)) return;
  entries = entries.map((e) => (e.clientId === clientId ? { ...e, name, skin } : e));
  emit();
};

export const useHof = () => useSyncExternalStore(subscribe, () => entries, () => entries);
export const useInducted = () => useSyncExternalStore(subscribe, () => inducted, () => inducted);
