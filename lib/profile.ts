import { useSyncExternalStore } from "react";
import { getClientId } from "./clientId";
import { DEFAULT_SKIN, PlayerProfile, validSkin } from "./profileShared";
import { resetQuests } from "./quests";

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
    } else {
      // The server is the source of truth: no character there (never made one, DB wiped, or an
      // admin removed it) → this device starts over, even if it has a cached copy. Quest progress
      // goes too, otherwise a wiped Hall of Fame would just be re-claimed.
      profile = null;
      clearCache();
      resetQuests();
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
  try {
    const res = await fetch("/api/profile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clientId: getClientId(), name, skin }),
    });
    if (res.status === 400) return "that name won't work — try another";
    if (res.status === 429) return "too many new characters from this network — try later";
    if (!res.ok) throw new Error(String(res.status));
    const data = (await res.json()) as { profile: PlayerProfile };
    profile = data.profile;
  } catch {
    profile = local; // offline / 503: keep it local so the game still works
  }
  writeCache(profile);
  status = "ready";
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
let fetchingNames = false;
export const getKnownName = (id: string) => known.get(id)?.name;
export const getKnownSkin = (id: string) => known.get(id)?.skin ?? undefined;
/** Batch-resolve unknown clientIds → names + looks; already-known ids are skipped. */
export const fetchNames = async (ids: string[]) => {
  const missing = [...new Set(ids)].filter((id) => !known.has(id));
  if (!missing.length || fetchingNames) return;
  fetchingNames = true;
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
  } finally {
    fetchingNames = false;
  }
};
