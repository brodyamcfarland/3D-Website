import { useSyncExternalStore } from "react";
import { getClientId } from "./clientId";
import { CounterKey, EMPTY_STATS, SiteStats } from "./statsShared";

/**
 * Client side of the stats poster. `bump()` counts an event optimistically (site-wide + "mine"),
 * batches it, and flushes to /api/stats every couple of seconds (or on page hide via sendBeacon).
 * "Mine" counters persist in localStorage so the poster's "you" column survives reloads.
 */

let site: SiteStats = EMPTY_STATS;
let mine: Record<string, number> = {};
let loaded = false;
let snap = { site, mine, loaded };
const listeners = new Set<() => void>();
const emit = () => {
  snap = { site, mine, loaded };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

const MINE_KEY = "stats:mine";
if (typeof window !== "undefined") {
  try {
    mine = JSON.parse(localStorage.getItem(MINE_KEY) ?? "{}") as Record<string, number>;
    snap = { site, mine, loaded };
  } catch {
    mine = {};
  }
}

let lastLoad = 0;
let failures = 0;
export const loadStats = async (force = false) => {
  if (typeof window === "undefined") return;
  // once loaded, at most one refresh a minute; until then quick retries (a fetch can hit a dev rebuild),
  // backing off to a minute after a few failures so an unconfigured store isn't polled hard (phones especially)
  const minGap = loaded || failures >= 3 ? 60_000 : 0;
  if (!force && Date.now() - lastLoad < minGap) return;
  lastLoad = Date.now();
  try {
    const res = await fetch("/api/stats", { cache: "no-store" });
    if (!res.ok) {
      failures++;
      return;
    }
    site = (await res.json()) as SiteStats;
    loaded = true;
    failures = 0;
    emit();
  } catch {
    failures++; // offline / storage not configured — the poster shows what it has and retries
  }
};

let pending: Partial<Record<CounterKey, number>> = {};
let flushTimer: ReturnType<typeof setTimeout> | null = null;

const flush = async () => {
  flushTimer = null;
  const inc = pending;
  pending = {};
  if (!Object.keys(inc).length) return;
  try {
    const res = await fetch("/api/stats", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clientId: getClientId(), inc }),
    });
    // The route answers { ok: true } — the optimistic numbers already on screen stand until the
    // next GET, which is cheap because that response is CDN-cached.
    if (!res.ok) return;
  } catch {
    /* offline — the optimistic numbers stand locally */
  }
};

/** Count one (or n) of an event. Safe to call from render loops; the network side is batched. */
export const bump = (key: CounterKey, n = 1) => {
  if (typeof window === "undefined") return;
  mine = { ...mine, [key]: (mine[key] ?? 0) + n };
  try {
    localStorage.setItem(MINE_KEY, JSON.stringify(mine));
  } catch {
    /* storage full / private mode */
  }
  site = { ...site, counters: { ...site.counters, [key]: (site.counters[key] ?? 0) + n } };
  emit();
  pending[key] = (pending[key] ?? 0) + n;
  // batched loosely: a busy minute of pets, jumps and chat becomes ~12 writes, not 30
  if (!flushTimer) flushTimer = setTimeout(flush, 5000);
};

/** One visit per tab session; also registers this device as a visitor. */
export const trackVisit = () => {
  if (typeof window === "undefined") return;
  try {
    if (sessionStorage.getItem("stats:visited")) return;
    sessionStorage.setItem("stats:visited", "1");
  } catch {
    /* fall through: count it anyway */
  }
  bump("visits");
};

// don't lose the last few seconds of counting when the tab closes
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => {
    if (!Object.keys(pending).length) return;
    const body = JSON.stringify({ clientId: getClientId(), inc: pending });
    pending = {};
    try {
      navigator.sendBeacon("/api/stats", new Blob([body], { type: "application/json" }));
    } catch {
      /* best effort */
    }
  });
}

export const useStats = () => useSyncExternalStore(subscribe, () => snap, () => snap);
