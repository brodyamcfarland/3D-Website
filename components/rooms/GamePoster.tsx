import { useMemo } from "react";
import { CanvasTexture, SRGBColorSpace } from "three";

const CW = 420;
const CH = 560;
/** Face size in room units. Big — it is read from across a wing, not from arm's length. */
const W = 34;
const H = W * (CH / CW);

const MONO = '"Courier New", Courier, monospace';

export interface PosterSpec {
  /** the game's name, across the top */
  title: string;
  /** one line under it: what the game actually is */
  tagline: string;
  /** the rules, in order. Kept to a handful — a poster nobody finishes reading is a wall. */
  steps: string[];
  /** how the run is scored, in the footer */
  scoring: string;
  accent: string;
}

const draw = (spec: PosterSpec) => {
  const c = document.createElement("canvas");
  c.width = CW;
  c.height = CH;
  const ctx = c.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = "#0a0714";
  ctx.fillRect(0, 0, CW, CH);
  ctx.strokeStyle = spec.accent;
  ctx.lineWidth = 5;
  ctx.strokeRect(12, 12, CW - 24, CH - 24);

  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "center";

  ctx.fillStyle = spec.accent;
  ctx.font = `bold 46px ${MONO}`;
  ctx.fillText(spec.title, CW / 2, 76);

  ctx.fillStyle = "#8d95a8";
  ctx.font = `bold 17px ${MONO}`;
  ctx.fillText(spec.tagline, CW / 2, 106);

  ctx.fillStyle = "#241a33";
  ctx.fillRect(34, 126, CW - 68, 3);

  ctx.fillStyle = "#c3cbd6";
  ctx.font = `bold 19px ${MONO}`;
  ctx.textAlign = "left";
  ctx.fillText("HOW TO PLAY", 34, 164);

  // Steps wrap by hand: canvas has no text wrapping, and a step that runs off the edge of a sign is
  // worse than one split across two lines.
  const maxChars = 30;
  let y = 202;
  spec.steps.forEach((step, i) => {
    ctx.fillStyle = spec.accent;
    ctx.font = `bold 20px ${MONO}`;
    ctx.fillText(`${i + 1}`, 36, y);

    ctx.fillStyle = "#e6ebf2";
    ctx.font = `18px ${MONO}`;
    const words = step.split(" ");
    let line = "";
    for (const word of words) {
      if ((line + word).length > maxChars) {
        ctx.fillText(line.trim(), 62, y);
        y += 24;
        line = "";
      }
      line += word + " ";
    }
    if (line.trim()) {
      ctx.fillText(line.trim(), 62, y);
      y += 24;
    }
    y += 10;
  });

  ctx.fillStyle = "#241a33";
  ctx.fillRect(34, CH - 92, CW - 68, 3);
  ctx.fillStyle = "#8d95a8";
  ctx.font = `bold 15px ${MONO}`;
  ctx.fillText("SCORED BY", 34, CH - 62);
  ctx.fillStyle = spec.accent;
  ctx.font = `bold 19px ${MONO}`;
  ctx.fillText(spec.scoring, 34, CH - 36);

  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
};

/**
 * A freestanding instruction board, planted next to the game it explains.
 *
 * Freestanding rather than wall-mounted on purpose: the wings are large and the walls are a long
 * way from where you actually stand, so a sign on the wall is a sign nobody reads. This one goes
 * where you arrive.
 *
 * No collider. It is a thing to read, and a board you can walk through is a far smaller annoyance
 * than one that blocks the run-up to a jump.
 */
const GamePoster = ({ position, rotationY = 0, spec }: { position: [number, number, number]; rotationY?: number; spec: PosterSpec }) => {
  const tex = useMemo(() => (typeof document === "undefined" ? null : draw(spec)), [spec]);
  if (!tex) return null;
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      {/* Two legs and a plinth. The legs stand OUTSIDE the board's width and behind it: inside, they
          crossed the artwork, and the board's backward lean put its top face behind them so they
          punched through the top third of the text. Framing the board is also simply what a sign
          stand looks like. */}
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * (W / 2 + 1.8), H / 2 - 2, -1.2]}>
          <boxGeometry args={[1.6, H + 4, 1.6]} />
          <meshStandardMaterial color="#241d38" roughness={0.6} metalness={0.3} />
        </mesh>
      ))}
      <mesh position={[0, 0.6, 0]}>
        <boxGeometry args={[W + 4, 1.2, 6]} />
        <meshStandardMaterial color="#1a1428" roughness={0.7} />
      </mesh>

      {/* the board, leaning back a touch so it faces someone standing in front of it */}
      <group position={[0, H / 2 + 6, 0]} rotation={[-0.06, 0, 0]}>
        <mesh position={[0, 0, -0.5]}>
          <boxGeometry args={[W + 2.4, H + 2.4, 1]} />
          <meshStandardMaterial color="#141018" roughness={0.5} metalness={0.2} />
        </mesh>
        <mesh position={[0, 0, 0.14]}>
          <planeGeometry args={[W, H]} />
          <meshStandardMaterial map={tex} emissive="#ffffff" emissiveMap={tex} emissiveIntensity={0.9} toneMapped={false} roughness={0.35} />
        </mesh>
        {/* a lit edge top and bottom, in the game's own colour */}
        {[-1, 1].map((s) => (
          <mesh key={s} position={[0, (s * (H + 1.6)) / 2, 0.2]}>
            <boxGeometry args={[W + 2.4, 0.5, 0.5]} />
            <meshStandardMaterial color={spec.accent} emissive={spec.accent} emissiveIntensity={2} toneMapped={false} />
          </mesh>
        ))}
      </group>
    </group>
  );
};

export default GamePoster;
