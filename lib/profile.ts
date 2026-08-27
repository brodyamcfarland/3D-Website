import { useSyncExternalStore } from "react";
import { getClientId } from "./clientId";
import { bump } from "./stats";
import { updateHofLook } from "./hof";
import { DEFAULT_SKIN, PlayerProfile, validSkin } from "./profileShared";
import { resetQuests } from "./quests";
import { loadUnlocks, resetUnlocks } from "./unlocks";

/** Client-side profile store (house pattern: module state + listeners + useSyncExternalStore).
 *  status: "loading" until we know whether this device has a character;
 *  "new" → show the character builder; "ready" → play. */

export type ProfileStatus = "loading" | "new" | "ready";

let profile: PlayerProfile | null = null;
let status: ProfileStatus = "loading";
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

const readCache = (): PlayerProfile | null => {
  try {
    const raw = localStorage.getItem("wb:profile");
    const p = raw ? (JSON.parse(raw) as PlayerProfile) : null;
    // an old/invalid cached shape (e.g. from a schema change) counts as no character
    return p && typeof p.name === "string" && validSkin(p.skin) ? p : null;
  } catch {
    return null;
  }
};
const writeCache = (p: PlayerProfile) => {
  try {
    localStorage.setItem("wb:profile", JSON.stringify(p));
  } catch {
    /* private mode */
  }
};
const clearCache = () => {
  try {
    localStorage.removeItem("wb:profile");
  } catch {
    /* private mode */
  }
};

export const defaultSkin = (): PlayerProfile["skin"] => ({ ...DEFAULT_SKIN });

/** Resolve this device's character: cached copy first (instant start), then refresh from the server. */
export const loadProfile = async () => {
  if (status !== "loading") return;
  const cached = readCache();
  if (cached) {
    profile = cached;
    status = "ready";
    emit();
  }
  try {
    const res = await fetch(`/api/profile?clientId=${getClientId()}`, { cache: "no-store" });
    if (!res.ok) throw new Error(String(res.status));
    const data = (await res.json()) as { profile: PlayerProfile | null };
    if (data.profile && validSkin(data.profile.skin)) {
      profile = data.profile;
      writeCache(data.profile);
      status = "ready";
      void loadUnlocks(); // earned cosmetics, so the wardrobe knows what to offer
    } else {
      // The server is the source of truth: no character there (never made one, DB wiped, or an
      // admin removed it) → this device starts over, even if it has a cached copy. Quest progress
      // goes too, otherwise a wiped Hall of Fame would just be re-claimed.
      profile = null;
      clearCache();
      resetQuests();
      resetUnlocks();
      status = "new"; // builder screen
    }
  } catch {
    // offline / storage not configured: play with the cache, or build a local-only character
    if (!cached) status = "new";
  }
  emit();
};

/** Create or update this device's character. Returns an error message, or null on success. */
export const saveProfile = async (name: string, skin: PlayerProfile["skin"]): Promise<string | null> => {
  const local: PlayerProfile = { name, skin, createdAt: profile?.createdAt ?? Date.now() };
  const edit = !!profile; // the first save is a new character, which the server counts itself
  try {
    const res = await fetch("/api/profile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clientId: getClientId(), name, skin }),
    });
    if (res.status === 400) return "that name won't work — try another";
    if (res.status === 429) return "too many new characters from this network — try later";
    // Locked cosmetics the server says this device hasn't earned. Must be handled before the
    // catch-all below, or it lands in the offline branch: the fit looks saved, is kept locally, and
    // silently reverts on the next load.
    if (res.status === 403) {
      const { locked } = (await res.json().catch(() => ({}))) as { locked?: string[] };
      return locked?.length ? `not unlocked yet: ${locked.join(", ")}` : "that outfit isn't unlocked on this device yet";
    }
    if (!res.ok) throw new Error(String(res.status));
    const data = (await res.json()) as { profile: PlayerProfile };
    profile = data.profile;
  } catch {
    profile = local; // offline / 503: keep it local so the game still works
  }
  writeCache(profile);
  status = "ready";
  // Everywhere else in the room that draws THIS device's character reads a cache keyed by
  // clientId, and those caches would still be holding the old outfit. Refresh them here so a
  // wardrobe change shows up at once on the whiteboard artist popups and the closet trophy.
  if (edit) bump("outfitChanges");
  const id = getClientId();
  known.set(id, { name: profile.name, skin: profile.skin });
  updateHofLook(id, profile.name, profile.skin);
  emit();
  return null;
};

export const getProfile = () => profile;
export const getStatus = () => status;
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
export const useProfile = () => useSyncExternalStore(subscribe, getProfile, getProfile);
export const useProfileStatus = () => useSyncExternalStore(subscribe, getStatus, () => "loading" as ProfileStatus);

// ---------- "edit character" (reopens the builder from the nav) ----------
let editing = false;
export const openCharacterEditor = () => {
  editing = true;
  emit();
};
export const closeCharacterEditor = () => {
  editing = false;
  emit();
};
export const getEditing = () => editing;
export const useEditingCharacter = () => useSyncExternalStore(subscribe, getEditing, getEditing);

// ---------- other players (for stroke attribution + floating artist models) ----------
const known = new Map<string, { name: string; skin: PlayerProfile["skin"] | null }>();
let namesInFlight: Promise<void> | null = null;
export const getKnownName = (id: string) => known.get(id)?.name;
export const getKnownSkin = (id: string) => known.get(id)?.skin ?? undefined;
/** Batch-resolve unknown clientIds → names + looks; already-known ids are skipped.
 *  Calls made while a batch is in flight wait for it and then fetch what's still
 *  missing (previously they were silently dropped, so a look could never arrive). */
export const fetchNames = async (ids: string[]) => {
  while (namesInFlight) await namesInFlight;
  const missing = [...new Set(ids)].filter((id) => !known.has(id));
  if (!missing.length) return;
  const run = (async () => {
    try {
      const res = await fetch(`/api/profile?ids=${missing.slice(0, 100).join(",")}`, { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as { names: Record<string, string>; profiles?: Record<string, { name: string; skin: unknown }> };
        missing.forEach((id) => {
          const p = data.profiles?.[id];
          known.set(id, { name: p?.name ?? data.names[id] ?? "anonymous", skin: p && validSkin(p.skin) ? p.skin : null });
        });
      }
    } catch {
      /* leave unknown — retried on the next call */
    }
  })();
  namesInFlight = run;
  try {
    await run;
  } finally {
    if (namesInFlight === run) namesInFlight = null;
  }
};
