import { AvatarSkin, wearsMiniShades } from "../lib/profileShared";

/**
 * Flat head-on portrait of a character, for the HUD. Mirrors the 3-D rig in avatarPieces.tsx
 * (head 8³ with the face on -z) flattened to SVG, using the same coordinates: eyes at ±1.8,
 * mouth at -2, meme shades in chunky pixel rows, beanie crown down to y 0.7 over a folded cuff.
 * Paint order follows the rig's z-order — the beanie and shades sit in FRONT of the face.
 */

/** the beanie's cuff shade, same factor as the 3-D Beanie */
const darken = (hex: string, f = 0.72) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${Math.round(((n >> 16) & 255) * f)},${Math.round(((n >> 8) & 255) * f)},${Math.round((n & 255) * f)})`;
};

/** avatar space (origin at the head centre, y up) → SVG (y down) */
const Box = ({ cx, cy, w, h, fill }: { cx: number; cy: number; w: number; h: number; fill: string }) => (
  <rect x={cx - w / 2} y={-cy - h / 2} width={w} height={h} fill={fill} />
);

/** MemeShades' pixel rows: top rim, bridge, then the stair-stepped lenses */
const SHADE_ROWS: [cx: number, cy: number, w: number, h: number][] = [
  [0, 1.55, 7.9, 0.62],
  [0, 1.05, 1, 0.4],
  [-1.95, 0.93, 3.1, 0.62],
  [1.95, 0.93, 3.1, 0.62],
  [-2.26, 0.31, 2.48, 0.62],
  [2.26, 0.31, 2.48, 0.62],
  [-2.88, -0.31, 1.24, 0.62],
  [2.88, -0.31, 1.24, 0.62],
];

/** MemeShades' lens shine, drawn over the black rows */
const GLINT_ROWS: [cx: number, cy: number, w: number, h: number][] = [
  [-2.95, 0.95, 0.66, 0.3],
  [2.95, 0.95, 0.66, 0.3],
  [-2.4, 0.33, 0.36, 0.26],
  [2.4, 0.33, 0.36, 0.26],
];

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
/** Hats that stand well above the head need a taller crop, or they'd be cut off in the portrait. */
const TALL_HATS = new Set(["chef", "batman", "weenie", "flame", "robin"]);

const AvatarFace = ({ skin, className }: { skin: AvatarSkin; className?: string }) => (
  <svg viewBox={TALL_HATS.has(skin.hat) ? "-6.4 -8.6 12.8 12.8" : "-4.9 -4.9 9.8 9.8"} className={className} aria-hidden="true">
    <Box cx={0} cy={0} w={8} h={8} fill={skin.tone} />
    {[-1.8, 1.8].map((ex) => (
      <Box key={ex} cx={ex} cy={0.6} w={1.2} h={1.6} fill="#111" />
    ))}
    <Box cx={0} cy={-2} w={3} h={0.5} fill="#7a3b2e" />
    {/* cigarette: drawn head-on it foreshortens to a stub at the lip, so it's the ember that reads */}
    {skin.cig && (
      <g transform="rotate(14 1.5 2.05)">
        <Box cx={1.5} cy={-2.05} w={1.5} h={0.42} fill="#f4f1e8" />
        <Box cx={2.35} cy={-2.05} w={0.5} h={0.44} fill="#4a4a4a" />
        <circle cx={2.7} cy={2.05} r={0.34} fill="#ff4d0d" />
      </g>
    )}
    {/* mini shades: tiny black ovals just under the eyes, so the eyes still read in the portrait.
        The ellipses are raw SVG (y down), so the rig's y -0.68 is cy +0.68 here. */}
    {wearsMiniShades(skin) && (
      <>
        {[-1.05, 1.05].map((cx) => (
          <g key={cx}>
            <ellipse cx={cx} cy={0.68} rx={0.65} ry={0.36} fill="#26262e" />
            <ellipse cx={cx} cy={0.68} rx={0.68} ry={0.39} fill="none" stroke="#0a0a0a" strokeWidth={0.16} />
          </g>
        ))}
        <Box cx={0} cy={-0.68} w={0.9} h={0.14} fill="#0a0a0a" />
      </>
    )}
    {skin.shades && SHADE_ROWS.map(([cx, cy, w, h], i) => <Box key={i} cx={cx} cy={cy} w={w} h={h} fill="#0a0a0a" />)}
    {skin.shades && GLINT_ROWS.map(([cx, cy, w, h], i) => <Box key={i} cx={cx} cy={cy} w={w} h={h} fill="#ffffff" />)}
    {/* headwear last — in the rig it sits in front of the face, so it hides the eyes / shades */}
    {skin.hat === "beanie" && (
      <>
        <Box cx={0} cy={2.5} w={8.5} h={3.6} fill={skin.hatColor} />
        <Box cx={0} cy={1.25} w={9.1} h={1.4} fill={darken(skin.hatColor)} />
      </>
    )}
    {skin.hat === "chef" && (
      <>
        <Box cx={0} cy={3.4} w={8.5} h={1.8} fill={TOQUE} />
        <Box cx={0} cy={5.3} w={7.6} h={2.2} fill={TOQUE} />
        <Box cx={0} cy={7.5} w={9.2} h={2.6} fill={TOQUE} />
        <Box cx={0} cy={9.5} w={8} h={1.8} fill={TOQUE} />
      </>
    )}
    {skin.hat === "batman" && (
      <>
        {[-2.4, 2.4].map((ex) => (
          <g key={ex}>
            <Box cx={ex} cy={5.1} w={1.2} h={2} fill={COWL} />
            <Box cx={ex} cy={6.8} w={0.7} h={1.9} fill={COWL} />
          </g>
        ))}
        <Box cx={0} cy={1.9} w={8.6} h={4.6} fill={COWL} />
        {[-1.8, 1.8].map((ex) => (
          <Box key={ex} cx={ex} cy={0.6} w={1.7} h={0.95} fill="#e8f6ff" />
        ))}
      </>
    )}
    {/* head-on the cap's point is behind the crown, so what reads is the brim and the feather */}
    {skin.hat === "robin" && (
      <>
        <Box cx={-2.5} cy={4.4} w={0.5} h={5} fill={FEATHER} />
        <Box cx={-3.2} cy={7.6} w={0.45} h={1.9} fill={darken(FEATHER, 0.8)} />
        <Box cx={0} cy={2.6} w={8.4} h={3.4} fill={LINCOLN} />
        <Box cx={0} cy={1.5} w={9} h={1.3} fill={darken(LINCOLN)} />
        <Box cx={0} cy={2.6} w={8.8} h={1.6} fill={darken(LINCOLN)} />
      </>
    )}
    {/* the mask covers the whole face, so it is drawn over everything with its own holes */}
    {skin.hat === "surfgod" && (
      <>
        <Box cx={0} cy={0.05} w={8.3} h={8.2} fill={MASK} />
        {[-1.8, 1.8].map((ex) => (
          <g key={ex}>
            <Box cx={ex} cy={0.6} w={2.3} h={1.5} fill={skin.tone} />
            <Box cx={ex} cy={0.5} w={1.2} h={1.1} fill="#111111" />
          </g>
        ))}
        <Box cx={0} cy={-2.1} w={2.8} h={1.4} fill={skin.tone} />
        <Box cx={0} cy={-2.3} w={2} h={0.5} fill="#7a3b2e" />
        <Box cx={0} cy={2.5} w={8.34} h={0.8} fill={MASK_TRIM} />
      </>
    )}
    {skin.hat === "flame" && (
      <>
        {/* the flame first, so the helm's crown sits over the bottom of it */}
        {[-2.1, 2.1].map((ex) => (
          <Box key={ex} cx={ex} cy={5.9} w={1.1} h={2.2} fill={FLAME_OUT} />
        ))}
        <Box cx={0} cy={5.7} w={3.6} h={2.8} fill={FLAME_OUT} />
        <Box cx={0} cy={7.7} w={2.3} h={2.2} fill={FLAME_MID} />
        <Box cx={0} cy={9.3} w={1.2} h={1.6} fill={FLAME_TIP} />
        <Box cx={0} cy={1.9} w={8.6} h={4.6} fill={HELM} />
        {[-1.8, 1.8].map((ex) => (
          <Box key={ex} cx={ex} cy={0.6} w={1.7} h={0.95} fill="#ffb347" />
        ))}
      </>
    )}
    {skin.hat === "weenie" && (
      <>
        {/* Head-on the dog is pointing straight at you, so the long body is foreshortened to a stub
            behind his head — what reads is the face, the ears, and the muzzle. */}
        <Box cx={0} cy={5.4} w={4.2} h={4} fill={darken(skin.hatColor, 0.86)} />
        {[-2.15, 2.15].map((ex) => (
          <Box key={ex} cx={ex} cy={5.6} w={1} h={4.4} fill={darken(skin.hatColor, 0.6)} />
        ))}
        <Box cx={0} cy={6.4} w={3.7} h={3.5} fill={skin.hatColor} />
        {[-1, 1].map((ex) => (
          <Box key={`e${ex}`} cx={ex} cy={6.9} w={0.6} h={0.6} fill="#1b1b1f" />
        ))}
        <Box cx={0} cy={5.15} w={2.1} h={1.8} fill={darken(skin.hatColor, 0.86)} />
        <Box cx={0} cy={5.45} w={1.1} h={0.85} fill="#1b1b1f" />
      </>
    )}
  </svg>
);

export default AvatarFace;
