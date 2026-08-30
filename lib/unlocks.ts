import { useSyncExternalStore } from "react";
import { getClientId } from "./clientId";
import { type ChampGame, NO_UNLOCKS, unlockedHats, unlockedTops, type Unlocks } from "./profileShared";
import { playSfx } from "./sfx";
import { bump } from "./stats";

/**
 * Earned cosmetics (house pattern: module state + listeners + useSyncExternalStore).
 *
 * Local storage is a cache for an instant first paint; the server is the source of truth, and it is
 * the server that decides whether a claim is deserved (it re-checks the leaderboard — see
 * pages/api/unlocks.ts). Nothing here can grant an item on its own.
 *
 * Each item has its own source — the dachshund hat comes from Weeny Jump, the jersey from hoops, the
 * flame helmet from beating the Lava Run — which is what the locked wardrobe cards promise.
 *
 * Unlocks are permanent. Placing top 3 once earns the item for good; being knocked off the board
 * later never takes it back.
 */

const CKEY = "unlocks";
/** Which unlocks this device has already put on. Local-only: it's a UI affordance, not an award. */
const SEEN_KEY = "unlocks:seen";
/** Placing this high (0-based rank < 3) on an all-time board wins that board's reward. */
export const CHAMP_RANK = 3;
/** Backstop on the NEW badge. Wearing the item clears it immediately; this stops one you never
 *  bothered with from nagging forever. */
const NEW_MS = 3 * 24 * 60 * 60 * 1000;

let unlocks: Unlocks = read();
let loaded = false;
const listeners = new Set<() => void>();

function read(): Unlocks {
  if (typeof localStorage === "undefined") return NO_UNLOCKS;
  try {
    const raw = localStorage.getItem(CKEY);
    const v: unknown = raw ? JSON.parse(raw) : null;
    return v && typeof v === "object" ? (v as Unlocks) : NO_UNLOCKS;
  } catch {
    return NO_UNLOCKS;
  }
}

const persist = () => {
  try {
    localStorage.setItem(CKEY, JSON.stringify(unlocks));
  } catch {
    /* private mode */
  }
};

const emit = () => listeners.forEach((l) => l());

const apply = (next: Unlocks) => {
  if (JSON.stringify(next) === JSON.stringify(unlocks)) return false;
  unlocks = next;
  persist();
  emit();
  return true;
};

// ---------- the "you won something" banner ----------
/** Which reward the banner is currently announcing. */
export type EarnedId = "weenie" | "jersey" | "cig" | "flame" | "robin" | "surfgod" | "shades";
/** The banner takes over the top of the screen, so it clears itself rather than sitting there.
 *  Matches the Hall of Fame banner in Hud.tsx. */
const BANNER_MS = 7_000;

let justEarned: EarnedId | null = null;
let bannerTimer: ReturnType<typeof setTimeout> | null = null;
const earnedListeners = new Set<() => void>();

const announce = (what: EarnedId | null) => {
  justEarned = what;
  if (bannerTimer) clearTimeout(bannerTimer);
  bannerTimer = what ? setTimeout(() => announce(null), BANNER_MS) : null;
  earnedListeners.forEach((l) => l());
};

/** Dismiss the unlock banner early (tapping it opens the wardrobe). */
export const clearEarned = () => announce(null);

export const getUnlocks = () => unlocks;

// ---------- the NEW badge ----------
const readSeen = (): string[] => {
  if (typeof localStorage === "undefined") return [];
  try {
    const v: unknown = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]");
    return Array.isArray(v) ? (v as string[]) : [];
  } catch {
    return [];
  }
};
let seen = new Set(readSeen());

/**
 * Whether an item should still wear a NEW badge. It clears the moment you put the item on — NEW
 * means "you haven't tried this yet", so wearing it is the thing that answers the question — with a
 * NEW_MS backstop so an item you never touch stops nagging on its own.
 */
export const isNewUnlock = (id: EarnedId) => {
  const at = unlocks[id];
  return !!at && !seen.has(id) && Date.now() - at < NEW_MS;
};

/** Called when the item is equipped. */
export const markUnlockSeen = (id: EarnedId) => {
  if (seen.has(id)) return;
  seen = new Set(seen).add(id);
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...seen]));
  } catch {
    /* private mode */
  }
  emit();
};

export const availableHats = () => unlockedHats(unlocks);
export const availableTops = () => unlockedTops(unlocks);

/** True once every reward has been earned — nothing left to ask the server about. */
const allEarned = () =>
  !!unlocks.weenie && !!unlocks.jersey && !!unlocks.cig && !!unlocks.flame && !!unlocks.robin && !!unlocks.surfgod && !!unlocks.shades;

/**
 * The load-time catch-up claim is throttled, because most visitors will never earn anything: without
 * this, `allEarned()` stays false forever and every single visit spends a POST plus its Redis reads
 * against the daily API budget. Twice a day is plenty — earning something in-session claims
 * immediately through checkRank / checkArcadeFinish / the Hall of Fame hook, so this only exists to
 * catch a player who qualified before the unlock existed.
 */
const CATCH_UP_KEY = "unlocks:tried";
const CATCH_UP_MS = 12 * 60 * 60 * 1000;

const dueForCatchUp = () => {
  try {
    return Date.now() - Number(localStorage.getItem(CATCH_UP_KEY) ?? 0) > CATCH_UP_MS;
  } catch {
    return false; // no storage means no throttle, so don't start a per-load request loop
  }
};

const noteCatchUp = () => {
  try {
    localStorage.setItem(CATCH_UP_KEY, String(Date.now()));
  } catch {
    /* private mode */
  }
};

/**
 * Pull the server's copy once per session, then claim anything still outstanding.
 *
 * The claim matters: checkRank only runs when a *new* score is submitted, so someone who was already
 * top 3 before any of this existed would never be granted their gear — they'd have to go and score
 * again. This catches them up on the next load instead. It's idempotent and server-verified, and it
 * stops asking once all three are held.
 */
export const loadUnlocks = async () => {
  if (loaded) return unlocks;
  loaded = true;
  try {
    const res = await fetch(`/api/unlocks?clientId=${encodeURIComponent(getClientId())}`, { cache: "no-store" });
    if (!res.ok) return unlocks;
    const data = (await res.json()) as { unlocks?: Unlocks };
    if (data.unlocks) apply(data.unlocks);
  } catch {
    /* offline: the cached copy stands */
  }
  if (!allEarned() && dueForCatchUp()) {
    noteCatchUp();
    await claimUnlocks();
  }
  return unlocks;
};

/**
 * Ask the server whether anything has been earned. The server re-checks both boards itself, so this
 * never grants anything on its own — but callers should still gate on a promising rank, so a normal
 * basket doesn't cost a round trip.
 */
export const claimUnlocks = async () => {
  if (allEarned()) return false;
  try {
    const res = await fetch("/api/unlocks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clientId: getClientId() }),
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { unlocks?: Unlocks; earned?: EarnedId[] };
    if (!data.unlocks) return false;
    const changed = apply(data.unlocks);
    if (changed && data.earned?.length) {
      playSfx("cheer");
      bump("unlocks", data.earned.length);
      announce(data.earned[0]);
    }
    return changed;
  } catch {
    return false;
  }
};

/**
 * Called after a score is recorded. Each item comes from its own board, so a great hoops run only
 * bothers the server if the jersey is still outstanding (and vice versa).
 */
export const checkRank = (game: ChampGame, rank: number | null | undefined) => {
  if (typeof rank !== "number" || rank >= CHAMP_RANK) return;
  if (game === "weeny" ? unlocks.weenie : unlocks.jersey) return;
  void claimUnlocks();
};

/**
 * Gear won by *playing* an arcade game rather than placing on its board: one reward per game, so
 * the arcade dresses you as you clear it. Keyed by BOARD ID, because the board is also the proof —
 * a time or a score only lands there when the game was actually completed.
 *
 * Which means a board that gets renamed has to be renamed here too, and nothing will tell you if it
 * is not: checkArcadeFinish takes a string and quietly no-ops on an id it does not recognise, so a
 * stale key here is a reward that simply stops being granted. The Gunslinger kept its "surfgod" id
 * when surf became the gun range — an id is what is stored against a player, and nobody should lose
 * an item to a rename — but its SOURCE moved to the "guns" board.
 */
const FINISH_REWARD = { parkour: "flame", range: "robin", guns: "surfgod" } as const;

/**
 * Called once a run's result has been accepted by its board. No rank test, but the server still
 * re-checks the board itself, so this has to run AFTER the score is in (see recordArcadeScore's
 * response handler, not the finish itself).
 */
export const checkArcadeFinish = (game: string) => {
  const id = FINISH_REWARD[game as keyof typeof FINISH_REWARD];
  if (!id || unlocks[id]) return;
  void claimUnlocks();
};

/** Wipe local unlocks when the server no longer knows this device (mirrors resetQuests). */
export const resetUnlocks = () => {
  loaded = false;
  seen = new Set();
  try {
    localStorage.removeItem(SEEN_KEY);
  } catch {
    /* private mode */
  }
  try {
    localStorage.removeItem(CATCH_UP_KEY);
  } catch {
    /* private mode */
  }
  apply(NO_UNLOCKS);
};

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const get = () => unlocks;
export const useUnlocks = () => useSyncExternalStore(subscribe, get, () => NO_UNLOCKS);

const subscribeEarned = (l: () => void) => {
  earnedListeners.add(l);
  return () => {
    earnedListeners.delete(l);
  };
};
const getEarned = () => justEarned;
export const useJustEarned = () => useSyncExternalStore(subscribeEarned, getEarned, () => null);
