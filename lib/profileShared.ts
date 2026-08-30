// Player profile types + validation shared by the client and the API routes.
// Server-safe: no three/DOM imports.

export const CLIENT_ID_RE = /^[\w-]{8,40}$/;

// ---------- avatar looks (palettes + styles are allowlists — the server rejects anything else) ----------
export const SKIN_TONES = ["#f3c89a", "#e0ac69", "#c68642", "#8d5524", "#5c3a1e", "#a8b2ba"] as const;

/**
 * One palette for every garment — hats, tops and legs all pick from this, so "the same colours can be
 * done for everything" and the picker never changes size between slots.
 *
 * It is a strict SUPERSET of the three palettes this replaced. That matters: validSkin is an allowlist
 * run against every stored profile, so dropping a colour anyone is already wearing would fail their
 * skin and read as "this device has no character".
 */
export const GARMENT_COLORS = [
  "#e5e7eb", // white
  "#1f2937", // charcoal
  "#2b2b30", // black
  "#334155", // slate
  "#3b82f6", // blue
  "#1d4ed8", // deep blue
  "#dc2626", // red
  "#b3261e", // brick
  "#16a34a", // green
  "#14532d", // forest
  "#1f5d3a", // pine
  "#eab308", // gold
  "#f97316", // orange
  "#7c3aed", // violet
  "#701a75", // plum
  "#7c2d12", // rust
] as const;

// Kept as aliases so existing call sites and stored profiles keep working; every slot now shares one palette.
export const TOP_COLORS = GARMENT_COLORS;
export const LEG_COLORS = GARMENT_COLORS;
export const HAT_COLORS = GARMENT_COLORS;

// "weenie" is the champion dachshund hat — unlocked by placing top 3 on either leaderboard
// "flame" is the flame helmet — unlocked by beating the arcade's Lava Run
// "robin" is the Robinhood cap — unlocked by scoring a round on the arcade's bow range
// "surfgod" is the Gunslinger, a ski mask — unlocked by shooting a round at the arcade's gun
// range. The id is older than both its name and its source: it belonged to the surf game the range
// replaced, and is kept because an id is what is stored against a player.
export const HATS = ["beanie", "chef", "batman", "weenie", "flame", "robin", "surfgod", "none"] as const;
// "deepv" = deep V-neck; "jersey" = the champion WEENIE #69 basketball jersey
export const TOPS = ["tee", "hoodie", "deepv", "hawaiian", "bikini", "jersey"] as const;
// "baggy" = the Big Boys (extremely wide JNCO-style legs); "beach" = hawaiian shorts + sandals
export const LEGS = ["pants", "shorts", "baggy", "beach", "bikini"] as const;

/** Cosmetics that must be earned. Everything else is free from the start. */
export const LOCKED_HATS: readonly string[] = ["weenie", "flame", "robin", "surfgod"];
export const LOCKED_TOPS: readonly string[] = ["jersey"];

/**
 * Earned cosmetics. Values are the ms-epoch the item was won, so "NEW" badges can expire.
 * Each item comes from its own board — which is exactly what the wardrobe's locked banner promises.
 */
export interface Unlocks {
  /** dachshund hat: top 3 on the Weeny Jump board */
  weenie?: number;
  /** WEENIE #69 jersey: top 3 on the hoops board */
  jersey?: number;
  /** cigarette: press the "dave yo" easy button */
  cig?: number;
  /** flame helmet: finish the arcade's Lava Run. Reaching the top is the whole ask — this one is
   *  won by beating the course, not by placing on its board. */
  flame?: number;
  /** Robinhood cap: put up a score on the bow range. Playing the round is the ask, not winning it. */
  robin?: number;
  /** Gunslinger ski mask: shoot a round at the gun range. */
  surfgod?: number;
  /** both pairs of shades: finish every quest and get into the Hall of Fame */
  shades?: number;
}
export const NO_UNLOCKS: Unlocks = {};

/** The board each reward is won on. Server and client both read this, so they can't drift. */
export const CHAMP_SOURCE = { weenie: "weeny", jersey: "hoops" } as const;
export type ChampGame = (typeof CHAMP_SOURCE)[keyof typeof CHAMP_SOURCE];

/** Which reward ids a set of unlocks grants. Kept next to the ids so client and server agree. */
export const unlockedHats = (u: Unlocks): readonly string[] => [
  ...(u.weenie ? ["weenie"] : []),
  ...(u.flame ? ["flame"] : []),
  ...(u.robin ? ["robin"] : []),
  ...(u.surfgod ? ["surfgod"] : []),
];
export const unlockedTops = (u: Unlocks): readonly string[] => (u.jersey ? ["jersey"] : []);

/** True when this skin only uses cosmetics the player has actually earned. */
export const skinAllowed = (skin: AvatarSkin, u: Unlocks) =>
  (!LOCKED_HATS.includes(skin.hat) || unlockedHats(u).includes(skin.hat)) &&
  (!LOCKED_TOPS.includes(skin.top) || unlockedTops(u).includes(skin.top)) &&
  (!skin.cig || !!u.cig) &&
  // one unlock covers both pairs of eyewear
  (!skin.shades || !!u.shades) &&
  (!skin.miniShades || !!u.shades);

/**
 * Strip anything this device hasn't earned. The wardrobe seeds its editor with this, so a fit saved
 * before an item was gated (or before the unlock existed) can't wedge you into a permanent 403 on
 * every save — the server check stays as an anti-tamper backstop rather than something a normal
 * player ever meets.
 */
export const sanitizeSkin = (skin: AvatarSkin, u: Unlocks): AvatarSkin =>
  skinAllowed(skin, u)
    ? skin
    : {
        ...skin,
        hat: LOCKED_HATS.includes(skin.hat) && !unlockedHats(u).includes(skin.hat) ? DEFAULT_SKIN.hat : skin.hat,
        top: LOCKED_TOPS.includes(skin.top) && !unlockedTops(u).includes(skin.top) ? DEFAULT_SKIN.top : skin.top,
        cig: skin.cig && !u.cig ? false : skin.cig,
        shades: skin.shades && !u.shades ? false : skin.shades,
        miniShades: skin.miniShades && !u.shades ? false : skin.miniShades,
      };

export interface AvatarSkin {
  /** skin tone (SKIN_TONES) */
  tone: string;
  hat: (typeof HATS)[number];
  /** beanie color (HAT_COLORS) */
  hatColor: string;
  /** deal-with-it pixel shades */
  shades: boolean;
  /** tiny black coke-bottle glasses that sit below the eyes — worn INSTEAD of `shades`, never with
   *  them (see wearsMiniShades). Optional for the same reason as `cig`. */
  miniShades?: boolean;
  /** cigarette in the mouth. Optional: profiles saved before it existed simply don't have the field,
   *  and validSkin is an allowlist run over every stored skin — requiring it would fail all of them. */
  cig?: boolean;
  top: (typeof TOPS)[number];
  /** used by "tee" and "bikini" (hawaiian has a fixed floral print) */
  topColor: string;
  legs: (typeof LEGS)[number];
  legsColor: string;
}

/**
 * What the avatar wears before a character is created.
 *
 * The colours are spelled out rather than indexed off the palettes: those used to be three separate
 * per-slot lists whose first entries were a black beanie, a blue tee and pine trousers. They are now
 * one shared list starting at white, so `HAT_COLORS[0]` and friends would silently dress every new
 * character head-to-toe in white.
 */
export const DEFAULT_SKIN: AvatarSkin = {
  tone: SKIN_TONES[0],
  hat: "beanie",
  hatColor: "#2b2b30",
  shades: false,
  top: "tee",
  topColor: "#3b82f6",
  legs: "pants",
  legsColor: "#1f5d3a",
};

/** Shades and mini shades are one pair or the other: the editor clears one when the other goes on,
 *  and this keeps a hand-rolled skin off the wire from wearing both at once. */
export const wearsMiniShades = (skin: AvatarSkin) => !!skin.miniShades && !skin.shades;

export interface PlayerProfile {
  name: string;
  skin: AvatarSkin;
  /** ms epoch, set by the server on create */
  createdAt: number;
}

/** Hall of Fame induction: a snapshot of the character at the moment all quests were done. */
export interface HofEntry {
  clientId: string;
  name: string;
  skin: AvatarSkin;
  at: number;
}

export const NAME_MIN = 2;
export const NAME_MAX = 16;
const NAME_RE = /^[A-Za-z0-9 _-]+$/;
// keep this light — it's a portfolio, not a moderation platform
const BLOCKED = ["fuck", "shit", "cunt", "nigg", "fagg", "bitch", "penis", "hitler", "rape"];

/** Returns the cleaned name, or null when invalid. */
export const cleanName = (raw: unknown): string | null => {
  if (typeof raw !== "string") return null;
  const name = raw.trim().replace(/\s+/g, " ");
  if (name.length < NAME_MIN || name.length > NAME_MAX || !NAME_RE.test(name)) return null;
  const low = name.toLowerCase().replace(/[^a-z]/g, "");
  if (BLOCKED.some((w) => low.includes(w))) return null;
  return name;
};

export const validSkin = (raw: unknown): raw is AvatarSkin => {
  if (typeof raw !== "object" || raw === null) return false;
  const o = raw as Record<string, unknown>;
  return (
    typeof o.tone === "string" &&
    (SKIN_TONES as readonly string[]).includes(o.tone) &&
    typeof o.hat === "string" &&
    (HATS as readonly string[]).includes(o.hat) &&
    typeof o.hatColor === "string" &&
    (HAT_COLORS as readonly string[]).includes(o.hatColor) &&
    typeof o.shades === "boolean" &&
    (o.miniShades === undefined || typeof o.miniShades === "boolean") &&
    (o.cig === undefined || typeof o.cig === "boolean") &&
    typeof o.top === "string" &&
    (TOPS as readonly string[]).includes(o.top) &&
    typeof o.topColor === "string" &&
    (TOP_COLORS as readonly string[]).includes(o.topColor) &&
    typeof o.legs === "string" &&
    (LEGS as readonly string[]).includes(o.legs) &&
    typeof o.legsColor === "string" &&
    (LEG_COLORS as readonly string[]).includes(o.legsColor)
  );
};
