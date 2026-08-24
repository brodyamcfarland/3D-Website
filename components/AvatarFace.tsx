import { AvatarSkin } from "../lib/profileShared";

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

const TOQUE = "#f6f5f1";
const COWL = "#23252b";
/** Hats that stand well above the head need a taller crop, or they'd be cut off in the portrait. */
const TALL_HATS = new Set(["chef", "batman"]);

const AvatarFace = ({ skin, className }: { skin: AvatarSkin; className?: string }) => (
  <svg viewBox={TALL_HATS.has(skin.hat) ? "-6.4 -8.6 12.8 12.8" : "-4.9 -4.9 9.8 9.8"} className={className} aria-hidden="true">
    <Box cx={0} cy={0} w={8} h={8} fill={skin.tone} />
    {[-1.8, 1.8].map((ex) => (
      <Box key={ex} cx={ex} cy={0.6} w={1.2} h={1.6} fill="#111" />
    ))}
    <Box cx={0} cy={-2} w={3} h={0.5} fill="#7a3b2e" />
    {skin.shades && SHADE_ROWS.map(([cx, cy, w, h], i) => <Box key={i} cx={cx} cy={cy} w={w} h={h} fill="#0a0a0a" />)}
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
  </svg>
);

export default AvatarFace;
