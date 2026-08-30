import { useMemo } from "react";
import { CanvasTexture, SRGBColorSpace } from "three";

const CW = 512;
const CH = 128;

/** Sign face size in room units. The gap between the door's head casing (~50) and the ceiling
 *  (WALL_H = 60) is about 10 units, so the face has to stay short. */
const W = 20;
const H = W * (CH / CW);

const draw = () => {
  const c = document.createElement("canvas");
  c.width = CW;
  c.height = CH;
  const ctx = c.getContext("2d");
  if (!ctx) return null;

  // near-black face, so the lit letters are the only thing the eye finds in a dim room
  ctx.fillStyle = "#0a0510";
  ctx.fillRect(0, 0, CW, CH);

  // magenta/cyan pinstripe border — arcade cabinet, not office signage
  ctx.strokeStyle = "#ff4fd8";
  ctx.lineWidth = 6;
  ctx.strokeRect(11, 11, CW - 22, CH - 22);
  ctx.strokeStyle = "#48f0ff";
  ctx.lineWidth = 2;
  ctx.strokeRect(21, 21, CW - 42, CH - 42);

  // ARCADE, wide-tracked. Drawn glyph by glyph because canvas has no letter-spacing.
  const word = "ARCADE";
  const track = 15;
  ctx.font = `900 62px "Arial Black", Arial, sans-serif`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  const widths = [...word].map((ch) => ctx.measureText(ch).width);
  const total = widths.reduce((a, b) => a + b, 0) + track * (word.length - 1);
  let x = (CW - total) / 2;
  const y = CH / 2 + 2;
  [...word].forEach((ch, i) => {
    // cyan halo under white letters reads as a tube behind acrylic once emissive picks it up
    ctx.fillStyle = "#48f0ff";
    ctx.fillText(ch, x + 2, y + 2);
    ctx.fillStyle = "#ffffff";
    ctx.fillText(ch, x, y);
    x += widths[i] + track;
  });

  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
};

/**
 * Lit marquee over the arcade door, so the door reads as going somewhere rather than out.
 *
 * The face is emissive and unlit by the room, which is what makes it legible at night and under a
 * mood colour — the same trick the dresser TV and the stats poster use, turned up, because this one
 * is meant to catch your eye from across the room.
 */
const ArcadeSign = ({ position, rotationY = Math.PI }: { position: [number, number, number]; rotationY?: number }) => {
  const tex = useMemo(() => (typeof document === "undefined" ? null : draw()), []);
  if (!tex) return null;
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      {/* black plastic housing, a little proud of the face */}
      <mesh position={[0, 0, -0.5]}>
        <boxGeometry args={[W + 1.6, H + 1.6, 1]} />
        <meshStandardMaterial color="#141018" roughness={0.5} metalness={0.2} />
      </mesh>
      <mesh position={[0, 0, 0.06]}>
        <planeGeometry args={[W, H]} />
        <meshStandardMaterial map={tex} emissive="#ffffff" emissiveMap={tex} emissiveIntensity={1.15} toneMapped={false} roughness={0.3} />
      </mesh>
      {/* neon tubes along the top and bottom edges */}
      {[-1, 1].map((s) => (
        <mesh key={s} position={[0, (s * (H + 1.1)) / 2, 0.2]}>
          <boxGeometry args={[W + 1.6, 0.45, 0.45]} />
          <meshStandardMaterial color="#ff4fd8" emissive="#ff4fd8" emissiveIntensity={2.2} toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
};

export default ArcadeSign;
