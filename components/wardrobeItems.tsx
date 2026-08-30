import { AvatarSkin, HATS, LEGS, TOPS } from "../lib/profileShared";

/**
 * The wardrobe catalogue: every garment as a flat 2-D sprite, so the picker can show the actual item
 * instead of its name.
 *
 * SVG rather than live 3-D previews on purpose — AvatarPreview's spin state is a module singleton
 * ("only one preview is ever on screen"), and a grid of <Canvas> elements would mean one WebGL
 * context per swatch. These mirror the rig's proportions the same way AvatarFace.tsx does.
 */

export type HatId = (typeof HATS)[number];
export type TopId = (typeof TOPS)[number];
export type LegsId = (typeof LEGS)[number];

export interface WardrobeItem<T> {
  id: T;
  label: string;
  /** draws the item in the given colour; `tone` is the wearer's skin, for bare patches */
  Thumb: (p: { color: string; tone: string }) => React.ReactElement;
  /** this garment has a fixed print, so the colour picker does nothing for it */
  fixedColor?: boolean;
  /** must be earned — see lib/unlocks.ts */
  locked?: boolean;
  /** full sentence, shown under the strip when the locked card is tapped */
  hint?: string;
  /** two words max, stamped across the locked card itself */
  ribbon?: string;
}

const darken = (hex: string, f = 0.72) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${Math.round(((n >> 16) & 255) * f)},${Math.round(((n >> 8) & 255) * f)},${Math.round((n & 255) * f)})`;
};

const Svg = ({ children }: { children: React.ReactNode }) => (
  <svg viewBox="0 0 32 32" className="h-full w-full" aria-hidden="true">
    {children}
  </svg>
);

const HAWAII = "#d1495b";
const TOQUE = "#f6f5f1";
const COWL = "#23252b";
const HELM = "#33191a";
const FLAME_OUT = "#ff4d1a";
const FLAME_MID = "#ff9f1c";
const FLAME_TIP = "#ffe9a8";
const LINCOLN = "#2f6b3a";
const FEATHER = "#d1495b";
const MASK = "#14161c";
const MASK_TRIM = "#48f0ff";
// Each reward has its own source, so each locked card names only the thing that earns it.
export const WEENIE_HINT = "Weeny Jump Top 3 to Unlock";
export const JERSEY_HINT = "Shooters Top 3 to Unlock";
export const CIG_HINT = 'Press the "Dave Yo" Button to Unlock';
export const SHADES_HINT = 'Reach the Hall of Fame to Unlock';
export const FLAME_HINT = "Beat the Lava Run to Unlock";
export const ROBIN_HINT = "Shoot a Round on the Bow Range to Unlock";
export const SURFGOD_HINT = "Shoot a Round at the Gun Range to Unlock";
/** The short version, stamped across the locked card itself. */
export const CHAMP_RIBBON = "TOP 3";
export const CIG_RIBBON = "DAVE YO";
export const FLAME_RIBBON = "LAVA RUN";
export const ROBIN_RIBBON = "BOW RANGE";
export const SURFGOD_RIBBON = "GUN RANGE";
export const SHADES_RIBBON = "HALL OF FAME";

// ---------- hats ----------
export const HAT_ITEMS: WardrobeItem<HatId>[] = [
  {
    id: "beanie",
    label: "Beanie",
    Thumb: ({ color }) => (
      <Svg>
        <path d="M6 19a10 9 0 0 1 20 0z" fill={color} />
        <rect x="4" y="19" width="24" height="5" rx="1.5" fill={darken(color)} />
      </Svg>
    ),
  },
  {
    id: "chef",
    label: "Chef",
    Thumb: () => (
      <Svg>
        <circle cx="10" cy="12" r="5.4" fill={TOQUE} />
        <circle cx="22" cy="12" r="5.4" fill={TOQUE} />
        <circle cx="16" cy="9.5" r="6" fill={TOQUE} />
        <rect x="9" y="17" width="14" height="8" rx="1.5" fill={TOQUE} />
        <rect x="9" y="21" width="14" height="1.4" fill="#dcd9d2" />
      </Svg>
    ),
    fixedColor: true,
  },
  {
    id: "batman",
    label: "Batman",
    Thumb: () => (
      <Svg>
        <path d="M8 8l2.5 7H8z" fill={COWL} />
        <path d="M24 8l-2.5 7H24z" fill={COWL} />
        <path d="M6 16a10 8 0 0 1 20 0v7H6z" fill={COWL} />
        <path d="M10 18l4 1.6-4 1.6z" fill="#e8f6ff" />
        <path d="M22 18l-4 1.6 4 1.6z" fill="#e8f6ff" />
      </Svg>
    ),
    fixedColor: true,
  },
  {
    id: "weenie",
    label: "Weenie",
    locked: true,
    hint: WEENIE_HINT,
    ribbon: CHAMP_RIBBON,
    // side profile: the only view where "long, fat dog" reads instantly
    Thumb: ({ color }) => (
      <Svg>
        {/* tail */}
        <rect x="3.4" y="8.5" width="2.2" height="6" rx="1.1" fill={color} transform="rotate(-32 4.5 11.5)" />
        {/* legs + paws, stubby on purpose */}
        {[8, 19].map((x) => (
          <g key={x}>
            <rect x={x} y="19" width="2.6" height="4.2" rx="1.1" fill={color} />
            <rect x={x - 0.5} y="22.4" width="3.6" height="2" rx="1" fill={darken(color, 0.86)} />
          </g>
        ))}
        {/* the sausage */}
        <rect x="4" y="11.5" width="21" height="9" rx="4.5" fill={color} />
        {/* head, lifted at the front */}
        <rect x="20" y="7.5" width="9" height="8.5" rx="3.4" fill={color} />
        {/* muzzle + nose */}
        <rect x="26" y="11.5" width="5.5" height="4.2" rx="1.7" fill={darken(color, 0.86)} />
        <circle cx="30.6" cy="13.2" r="1.2" fill="#1b1b1f" />
        {/* floppy ear */}
        <rect x="20.2" y="9.5" width="3.4" height="9" rx="1.7" fill={darken(color, 0.6)} />
        <circle cx="25.6" cy="11.4" r="1" fill="#1b1b1f" />
      </Svg>
    ),
  },
  {
    id: "flame",
    label: "Flame",
    locked: true,
    hint: FLAME_HINT,
    ribbon: FLAME_RIBBON,
    fixedColor: true,
    // head-on, like the batman card: closed helm, lit visor, flame off the crown
    Thumb: () => (
      <Svg>
        <path d="M16 1.5c2.6 3 1.2 5 2.6 6.6 1.2 1.4 3.2 1 3.2 3.4 0 3-2.6 4.5-5.8 4.5S10 14.5 10 11.5c0-3.2 3-3.4 4-5.6.7-1.6.6-3 2-4.4z" fill={FLAME_OUT} />
        <path d="M16 4.5c1.6 2.4.4 4 1.6 5.4.9 1 2 .9 2 2.6 0 2.1-1.6 3.2-3.6 3.2s-3.6-1.1-3.6-3.2c0-2.2 2-2.4 2.7-4 .5-1.1.4-2.4.9-4z" fill={FLAME_MID} />
        <path d="M16 8c.9 1.6.2 2.7.9 3.6.4.6.9.6.9 1.4 0 1.1-.8 1.8-1.8 1.8s-1.8-.7-1.8-1.8c0-1.2 1-1.4 1.4-2.3.3-.7.2-1.6.4-2.7z" fill={FLAME_TIP} />
        <path d="M6 20a10 8 0 0 1 20 0v6H6z" fill={HELM} />
        <rect x="8.6" y="19.4" width="5.4" height="2.6" rx="0.6" fill="#ffb347" />
        <rect x="18" y="19.4" width="5.4" height="2.6" rx="0.6" fill="#ffb347" />
      </Svg>
    ),
  },
  {
    id: "robin",
    label: "Robinhood",
    locked: true,
    hint: ROBIN_HINT,
    ribbon: ROBIN_RIBBON,
    fixedColor: true,
    // three-quarter view: the swept point and the feather are what name this hat
    Thumb: () => (
      <Svg>
        <path d="M9 6l2.5 9-3.5-1z" fill={FEATHER} />
        <path d="M10.5 13.5c6-1 10 1.5 12.5 5.5H9z" fill={LINCOLN} />
        <path d="M8 18a8 6.5 0 0 1 16 0v3H8z" fill={LINCOLN} />
        <rect x="5.5" y="20" width="21" height="3.4" rx="1.7" fill={darken(LINCOLN)} />
        <path d="M5.5 21.6h21v1.8a10 4 0 0 1-21 0z" fill={darken(LINCOLN, 0.6)} />
      </Svg>
    ),
  },
  {
    // The id is what is stored against a player, so it outlived the game that used to grant it:
    // this was surf's reward before the gun range took that arm. Renaming it would have taken the
    // mask off everyone who already owned one.
    id: "surfgod",
    label: "Gunslinger",
    locked: true,
    hint: SURFGOD_HINT,
    ribbon: SURFGOD_RIBBON,
    fixedColor: true,
    // the mask as worn: dark knit, cyan band, two eye holes and a mouth
    Thumb: ({ tone }) => (
      <Svg>
        <rect x="6" y="4" width="20" height="24" rx="4" fill={MASK} />
        <rect x="6" y="11" width="20" height="2.4" fill={MASK_TRIM} />
        {[10.2, 17.4].map((x) => (
          <g key={x}>
            <rect x={x} y="15.4" width="4.4" height="3" rx="1.5" fill={tone} />
            <rect x={x + 1.1} y="15.8" width="2.2" height="2.2" rx="1.1" fill="#111111" />
          </g>
        ))}
        <rect x="12.4" y="22.2" width="7.2" height="3" rx="1.5" fill={tone} />
        <rect x="14" y="23.4" width="4" height="1.1" rx="0.5" fill="#7a3b2e" />
      </Svg>
    ),
  },
  {
    id: "none",
    label: "No Hat",
    Thumb: ({ tone }) => (
      <Svg>
        <rect x="9" y="9" width="14" height="14" rx="2" fill={tone} />
        <rect x="12" y="14" width="2" height="2.6" fill="#111" />
        <rect x="18" y="14" width="2" height="2.6" fill="#111" />
        <rect x="13.5" y="19" width="5" height="1.2" fill="#7a3b2e" />
      </Svg>
    ),
    fixedColor: true,
  },
];

// ---------- tops ----------
/** Shared shirt outline so every top reads as the same garment in different trim. */
const Shirt = ({ color, sleeves = true }: { color: string; sleeves?: boolean }) => (
  <>
    {sleeves && <path d="M4 11l6-3v5l-6 2z" fill={color} />}
    {sleeves && <path d="M28 11l-6-3v5l6 2z" fill={color} />}
    <path d="M10 8h12v17H10z" fill={color} />
  </>
);

export const TOP_ITEMS: WardrobeItem<TopId>[] = [
  {
    id: "tee",
    label: "Tee",
    Thumb: ({ color }) => (
      <Svg>
        <Shirt color={color} />
        <path d="M13 8h6l-3 3z" fill="#0006" />
      </Svg>
    ),
  },
  {
    id: "hoodie",
    label: "Hoodie",
    Thumb: ({ color }) => (
      <Svg>
        <Shirt color={color} />
        <path d="M11 8h10v3a5 5 0 0 1-10 0z" fill={darken(color, 0.78)} />
        <rect x="12" y="17" width="8" height="4" rx="1" fill={darken(color, 0.78)} />
        <rect x="13.6" y="10" width="0.9" height="4" fill="#e9e6df" />
        <rect x="17.5" y="10" width="0.9" height="4" fill="#e9e6df" />
      </Svg>
    ),
  },
  {
    id: "deepv",
    label: "Deep V",
    Thumb: ({ color, tone }) => (
      <Svg>
        <Shirt color={color} />
        <path d="M12 8h8l-4 9z" fill={tone} />
      </Svg>
    ),
  },
  {
    id: "hawaiian",
    label: "Hawaiian",
    fixedColor: true,
    Thumb: () => (
      <Svg>
        <Shirt color={HAWAII} />
        <circle cx="13" cy="13" r="2" fill="#fdf6e3" />
        <circle cx="19.5" cy="18" r="2.2" fill="#fdf6e3" />
        <circle cx="13" cy="13" r="0.9" fill="#eab308" />
        <circle cx="19.5" cy="18" r="1" fill="#eab308" />
        <ellipse cx="19" cy="11" rx="2.4" ry="1" fill="#2a9d8f" transform="rotate(-30 19 11)" />
        <ellipse cx="12.5" cy="21" rx="2.2" ry="0.9" fill="#2a9d8f" transform="rotate(25 12.5 21)" />
      </Svg>
    ),
  },
  {
    id: "bikini",
    label: "Bikini",
    Thumb: ({ color, tone }) => (
      <Svg>
        <path d="M10 8h12v17H10z" fill={tone} />
        <path d="M11 10l4 3-4 2z" fill={color} />
        <path d="M21 10l-4 3 4 2z" fill={color} />
        <rect x="10" y="16" width="12" height="1.4" fill={color} />
      </Svg>
    ),
  },
  {
    id: "jersey",
    label: "Jersey",
    locked: true,
    hint: JERSEY_HINT,
    ribbon: CHAMP_RIBBON,
    Thumb: ({ color, tone }) => (
      <Svg>
        <Shirt color={color} sleeves={false} />
        {/* deep round scoop, with the collar band showing as a rim around it */}
        <path d="M11.2 8 A4.8 5.4 0 0 0 20.8 8 Z" fill={darken(color, 0.6)} />
        <path d="M12.2 8 A3.8 4.4 0 0 0 19.8 8 Z" fill={tone} />
        <rect x="10" y="23" width="12" height="1.6" fill={darken(color, 0.6)} />
        <text x="16" y="18.5" textAnchor="middle" fontSize="8.5" fontWeight="800" fill="#fff" fontFamily="Arial Black, Arial, sans-serif">
          69
        </text>
      </Svg>
    ),
  },
];

// ---------- face ----------
/** Face accessories toggle independently, so this slot multi-selects rather than picking one. */
export type FaceId = "shades" | "mini" | "cig";

export const FACE_ITEMS: WardrobeItem<FaceId>[] = [
  {
    id: "shades",
    label: "Shades",
    fixedColor: true,
    locked: true,
    hint: SHADES_HINT,
    ribbon: SHADES_RIBBON,
    Thumb: ({ tone }) => (
      <Svg>
        <rect x="6" y="9" width="20" height="14" rx="2" fill={tone} />
        {/* the meme's stair-stepped pixel lenses, same silhouette as MemeShades */}
        <rect x="6" y="12" width="20" height="1.8" fill="#0a0a0a" />
        <rect x="7.5" y="13.8" width="7" height="1.8" fill="#0a0a0a" />
        <rect x="17.5" y="13.8" width="7" height="1.8" fill="#0a0a0a" />
        <rect x="7.5" y="15.6" width="5.4" height="1.8" fill="#0a0a0a" />
        <rect x="19.1" y="15.6" width="5.4" height="1.8" fill="#0a0a0a" />
        <rect x="7.5" y="17.4" width="3" height="1.8" fill="#0a0a0a" />
        <rect x="21.5" y="17.4" width="3" height="1.8" fill="#0a0a0a" />
        {/* the shine on each lens */}
        <rect x="11.6" y="13.9" width="2.2" height="0.9" fill="#fff" />
        <rect x="10.1" y="15.7" width="1.2" height="0.8" fill="#fff" />
        <rect x="22.2" y="13.9" width="2.2" height="0.9" fill="#fff" />
        <rect x="20.7" y="15.7" width="1.2" height="0.8" fill="#fff" />
        <rect x="14" y="20" width="4" height="1" fill="#7a3b2e" />
      </Svg>
    ),
  },
  {
    id: "mini",
    label: "Mini Shades",
    fixedColor: true,
    Thumb: ({ tone }) => (
      <Svg>
        <rect x="6" y="9" width="20" height="14" rx="2" fill={tone} />
        {/* eyes stay uncovered — the tiny oval lenses perch just below them */}
        <rect x="11.5" y="11.2" width="2.4" height="3" fill="#111" />
        <rect x="18.1" y="11.2" width="2.4" height="3" fill="#111" />
        <rect x="14.7" y="16.7" width="2.6" height="0.9" fill="#0a0a0a" />
        {[12.8, 19.2].map((cx) => (
          <g key={cx}>
            <ellipse cx={cx} cy={17.1} rx="2.8" ry="1.6" fill="#26262e" />
            <ellipse cx={cx} cy={17.1} rx="2.8" ry="1.6" fill="none" stroke="#0a0a0a" strokeWidth="1" />
          </g>
        ))}
        <rect x="14" y="20.8" width="4" height="1" fill="#7a3b2e" />
      </Svg>
    ),
  },
  {
    id: "cig",
    label: "Cigarette",
    fixedColor: true,
    locked: true,
    hint: CIG_HINT,
    ribbon: CIG_RIBBON,
    Thumb: () => (
      <Svg>
        {/* angled down-right, ember at the tip — read at a glance even at 36px */}
        <g transform="rotate(14 16 16)">
          <rect x="5" y="14.4" width="16" height="3.2" rx="1.2" fill="#f4f1e8" />
          <rect x="19.5" y="14.4" width="4.5" height="3.2" rx="1.2" fill="#c8a15a" />
          <rect x="5" y="14.4" width="2.6" height="3.2" rx="1.2" fill="#4a4a4a" />
          <circle cx="4.6" cy="16" r="1.9" fill="#ff4d0d" />
          <circle cx="4.6" cy="16" r="0.9" fill="#ffd08a" />
        </g>
        {/* smoke */}
        <path d="M6 11c1.6-1 .2-2.4 1.6-3.4" stroke="#ffffff55" strokeWidth="1.2" strokeLinecap="round" fill="none" />
      </Svg>
    ),
  },
];

// ---------- legs ----------
const Legs = ({ color, top = 9, len = 15, w = 4.6, gap = 2 }: { color: string; top?: number; len?: number; w?: number; gap?: number }) => (
  <>
    <rect x={16 - gap / 2 - w} y={top} width={w} height={len} fill={color} />
    <rect x={16 + gap / 2} y={top} width={w} height={len} fill={color} />
  </>
);

export const LEG_ITEMS: WardrobeItem<LegsId>[] = [
  { id: "pants", label: "Pants", Thumb: ({ color }) => <Svg>{Legs({ color })}</Svg> },
  {
    id: "shorts",
    label: "Short Shorts",
    Thumb: ({ color, tone }) => (
      <Svg>
        {Legs({ color, len: 6 })}
        {Legs({ color: tone, top: 15, len: 9, w: 3.6 })}
      </Svg>
    ),
  },
  {
    id: "baggy",
    label: "Big Boys",
    Thumb: ({ color }) => (
      <Svg>
        <path d="M6.5 9h8v15h-9z" fill={color} />
        <path d="M25.5 9h-8v15h9z" fill={color} />
      </Svg>
    ),
  },
  {
    id: "beach",
    label: "Beach Boy",
    fixedColor: true,
    Thumb: ({ tone }) => (
      <Svg>
        {Legs({ color: HAWAII, len: 7 })}
        <circle cx="12" cy="12" r="1.4" fill="#fdf6e3" />
        <circle cx="20" cy="13.5" r="1.4" fill="#fdf6e3" />
        {Legs({ color: tone, top: 16, len: 7, w: 3.6 })}
        <rect x="9.5" y="23" width="5.6" height="1.6" rx="0.8" fill="#8d5524" />
        <rect x="16.9" y="23" width="5.6" height="1.6" rx="0.8" fill="#8d5524" />
      </Svg>
    ),
  },
  {
    id: "bikini",
    label: "Bikini",
    Thumb: ({ color, tone }) => (
      <Svg>
        <rect x="11" y="9" width="10" height="3.4" fill={color} />
        {Legs({ color: tone, top: 12.4, len: 11.6, w: 3.6 })}
      </Svg>
    ),
  },
];

/** Which colour field on the skin a given slot edits. */
export const SLOT_COLOR: Record<"hat" | "top" | "legs", keyof AvatarSkin> = {
  hat: "hatColor",
  top: "topColor",
  legs: "legsColor",
};
