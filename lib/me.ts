import { useSyncExternalStore } from "react";
import { cleanName, DEFAULT_SKIN, type AvatarSkin } from "./profileShared";

/**
 * Who you are in the world: a name and a glow colour, kept in localStorage. No server round-trip —
 * the name and colour ride the multiplayer join packet, which is the only place anyone else sees them.
 *
 * The relay still validates a full AvatarSkin on join (realtime/src/room.ts), so the colour travels
 * as the skin's `topColor` — one of the shared garment colours — and everything else stays default.
 * That keeps the deployed worker speaking exactly the protocol it already knows.
 */

/** garment colour (what the wire carries) → the glow it renders as */
// yellow first: it's the Bitboard beanie, so it's what a new visitor gets
export const GLOWS: Record<string, string> = {
  "#eab308": "#ffd23f",
  "#3b82f6": "#5b9cff",
  "#e5e7eb": "#eef1f6",
  "#7c3aed": "#a78bfa",
  "#16a34a": "#3ee08a",
  "#f97316": "#ff9a3d",
  "#dc2626": "#ff5d6c",
};
export const COLOR_CHOICES = Object.keys(GLOWS);
export const glowOf = (skin: AvatarSkin | undefined) => (skin && GLOWS[skin.topColor]) || "#c8ccd6";

export interface Me {
  name: string;
  color: string;
}

const KEY = "me";
const guest = () => `guest-${Math.floor(1000 + Math.random() * 9000)}`;

const read = (): Me => {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(KEY) : null;
    if (raw) {
      const o = JSON.parse(raw) as Partial<Me>;
      const name = cleanName(o.name);
      if (name) return { name, color: o.color && GLOWS[o.color] ? o.color : COLOR_CHOICES[0] };
    }
  } catch {
    /* fall through */
  }
  return { name: guest(), color: COLOR_CHOICES[0] };
};

let me: Me | null = null;
const listeners = new Set<() => void>();
const get = () => (me ??= read());

export const getMe = get;

/** Returns an error message, or null when saved. */
export const setMe = (patch: Partial<Me>): string | null => {
  const cur = get();
  const name = patch.name !== undefined ? cleanName(patch.name) : cur.name;
  if (!name) return "2–16 letters, numbers, spaces, - or _";
  const color = patch.color && GLOWS[patch.color] ? patch.color : cur.color;
  me = { name, color };
  try {
    localStorage.setItem(KEY, JSON.stringify(me));
  } catch {
    /* private mode */
  }
  listeners.forEach((l) => l());
  return null;
};

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const SERVER: Me = { name: "guest", color: COLOR_CHOICES[0] };
export const useMe = () => useSyncExternalStore(subscribe, get, () => SERVER);

/** The shape the relay expects on join. */
export const skinFor = (m: Me): AvatarSkin => ({ ...DEFAULT_SKIN, topColor: m.color });
