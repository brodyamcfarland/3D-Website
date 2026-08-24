// Player profile types + validation shared by the client and the API routes.
// Server-safe: no three/DOM imports.

export const CLIENT_ID_RE = /^[\w-]{8,40}$/;

// ---------- avatar looks (palettes + styles are allowlists — the server rejects anything else) ----------
export const SKIN_TONES = ["#f3c89a", "#e0ac69", "#c68642", "#8d5524", "#5c3a1e", "#a8b2ba"] as const;
export const TOP_COLORS = ["#3b82f6", "#dc2626", "#16a34a", "#eab308", "#7c3aed", "#f97316", "#e5e7eb", "#1f2937"] as const;
export const LEG_COLORS = ["#1f5d3a", "#1f2937", "#334155", "#7c2d12", "#e5e7eb", "#701a75"] as const;
export const HATS = ["beanie", "chef", "batman", "none"] as const; // chef toque and bat-cowl are fixed-colour
export const HAT_COLORS = ["#2b2b30", "#b3261e", "#1d4ed8", "#14532d", "#eab308", "#e5e7eb"] as const;
export const TOPS = ["tee", "hoodie", "deepv", "hawaiian", "bikini"] as const; // "deepv" = deep V-neck
// "baggy" = the Big Boys (extremely wide JNCO-style legs); "beach" = hawaiian shorts + sandals
export const LEGS = ["pants", "shorts", "baggy", "beach", "bikini"] as const;

export interface AvatarSkin {
  /** skin tone (SKIN_TONES) */
  tone: string;
  hat: (typeof HATS)[number];
  /** beanie color (HAT_COLORS) */
  hatColor: string;
  /** deal-with-it pixel shades */
  shades: boolean;
  top: (typeof TOPS)[number];
  /** used by "tee" and "bikini" (hawaiian has a fixed floral print) */
  topColor: string;
  legs: (typeof LEGS)[number];
  legsColor: string;
}

/** What the avatar wears before a character is created (matches the original look). */
export const DEFAULT_SKIN: AvatarSkin = {
  tone: SKIN_TONES[0],
  hat: "beanie",
  hatColor: HAT_COLORS[0],
  shades: false,
  top: "tee",
  topColor: TOP_COLORS[0],
  legs: "pants",
  legsColor: LEG_COLORS[0],
};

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
