import { useMemo } from "react";
import { CanvasTexture, SRGBColorSpace } from "three";

const CW = 512;
const CH = 128;

/** Sign face size in room units. It hangs on the door slab (DOOR_W = 25 wide) and is meant to read
 *  as a small plaque on it, not a marquee, so it takes up well under half the door. */
const W = 12;
const H = W * (CH / CW);
const PAD = 0.7; // black plate showing around the face
const HH = H + PAD;

/** How the sign hangs: a nail in the door, a cord to each top corner, the plate just off the slab
 *  and tipped out at the bottom the way anything hung by a wire actually sits. */
const HANG = 1; // nail down to the top edge of the plate — right under it, so the cords read as holding it
const XE = 2.6; // eyelets, pulled well in from the corners so the short cords still hang steep
const GAP = 0.3; // plate back to the door face
const NAIL_OUT = 0.7; // how far the nail stands off the door
const NAIL_Z = 0.42; // where the cord sits on the shaft, under the head
const TILT = 0.06; // radians the bottom leans into the room
const CORD_Z = GAP + 0.3; // cord meets the plate at its mid-depth
const cord = { len: Math.hypot(XE, HANG), angle: Math.atan2(XE, HANG) };

/**
 * The face. The word is drawn glyph by glyph because canvas has no letter-spacing, and the size is
 * fitted rather than fixed: "ARCADE" at 62px fills a 512-wide face, and "BRODY'S ROOM" at the same
 * size would run off both ends of the plate. Shrinking until it fits keeps every sign the same
 * object with the same plate — only the lettering changes size, which is what a real plaque does.
 */
const draw = (word: string) => {
  const c = document.createElement("canvas");
  c.width = CW;
  c.height = CH;
  const ctx = c.getContext("2d");
  if (!ctx) return null;

  // flat black face, so the lit letters are the only thing on it
  ctx.fillStyle = "#08070a";
  ctx.fillRect(0, 0, CW, CH);

  ctx.textBaseline = "middle";
  ctx.textAlign = "left";

  // widest the lettering may run, leaving a margin of plate either side
  const MAX = CW - 40;
  let size = 62;
  let track = 15;
  let widths: number[] = [];
  let total = 0;
  const measure = () => {
    ctx.font = `900 ${size}px "Arial Black", Arial, sans-serif`;
    widths = [...word].map((ch) => ctx.measureText(ch).width);
    total = widths.reduce((a, b) => a + b, 0) + track * (word.length - 1);
  };
  measure();
  while (total > MAX && size > 12) {
    size -= 2;
    track = Math.max(4, Math.round(track * 0.94));
    measure();
  }

  let x = (CW - total) / 2;
  const y = CH / 2 + 2;
  ctx.fillStyle = "#ffffff";
  [...word].forEach((ch, i) => {
    ctx.fillText(ch, x, y);
    x += widths[i] + track;
  });

  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
};

/**
 * The small plaque hung on a door, naming the room on the other side of it: ARCADE on the bedroom's
 * door, BRODY'S ROOM on the arcade's. One nail, a cord to each top corner and the plate tipped out
 * at the bottom, so it reads as something stuck on the door rather than built into the wall above
 * it. Black face, white letters, no trim: the word is the whole sign.
 *
 * The face is emissive and unlit by the room, which is what makes it legible at night and under a
 * mood colour — the same trick the dresser TV and the stats poster use.
 *
 * `position` is the nail: a point on the door's room-facing surface, and everything hangs off it.
 */
const DoorSign = ({ position, rotationY = Math.PI, word = "ARCADE" }: { position: [number, number, number]; rotationY?: number; word?: string }) => {
  const tex = useMemo(() => (typeof document === "undefined" ? null : draw(word)), [word]);
  if (!tex) return null;
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      {/* the nail: a shaft out of the door and a flat head to catch the cord */}
      <mesh position={[0, 0, NAIL_OUT / 2]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.22, 0.22, NAIL_OUT, 8]} />
        <meshStandardMaterial color="#8a8d92" metalness={0.9} roughness={0.35} />
      </mesh>
      <mesh position={[0, 0, NAIL_OUT]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.42, 0.42, 0.25, 12]} />
        <meshStandardMaterial color="#9a9da2" metalness={0.9} roughness={0.3} />
      </mesh>
      {/* two cords from the nail down to the top corners */}
      {[-1, 1].map((s) => (
        <mesh key={s} position={[(s * XE) / 2, -HANG / 2, (NAIL_Z + CORD_Z) / 2]} rotation={[0, 0, s * cord.angle]}>
          <cylinderGeometry args={[0.16, 0.16, cord.len, 6]} />
          <meshStandardMaterial color="#221e28" roughness={0.9} />
        </mesh>
      ))}
      {/* the sign, swinging from the top edge so the tilt pivots where the cords hold it */}
      <group position={[0, -HANG, CORD_Z]} rotation={[-TILT, 0, 0]}>
        <group position={[0, -HH / 2, 0]}>
          {/* flat black plate */}
          <mesh>
            <boxGeometry args={[W + PAD, HH, 0.6]} />
            <meshStandardMaterial color="#0d0b10" roughness={0.6} metalness={0.1} />
          </mesh>
          <mesh position={[0, 0, 0.36]}>
            <planeGeometry args={[W, H]} />
            <meshStandardMaterial map={tex} emissive="#ffffff" emissiveMap={tex} emissiveIntensity={1.15} toneMapped={false} roughness={0.3} />
          </mesh>
          {/* eyelets the cords hook into */}
          {[-1, 1].map((s) => (
            <mesh key={s} position={[s * XE, HH / 2, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[0.28, 0.08, 6, 12]} />
              <meshStandardMaterial color="#9a9da2" metalness={0.9} roughness={0.35} />
            </mesh>
          ))}
        </group>
      </group>
    </group>
  );
};

export default DoorSign;
