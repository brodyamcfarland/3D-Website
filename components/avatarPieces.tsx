import { useMemo } from "react";
import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from "three";
import { AvatarSkin } from "../lib/profileShared";

/** Shared avatar wardrobe pieces — used by BOTH the in-game rig (Player.tsx) and the
 *  character-builder preview (AvatarPreview.tsx). Keep geometry consistent with the rig:
 *  head 8³ @ y28.5 (face is -z), torso 9×12×3.6 @ [0,18,2], legs pivot [±2.4,12,2]. */

// hawaiian shirt: bold generated floral print. 128×128 (power-of-two — NPOT canvases sample
// unreliably with repeat wrapping). Exported as a factory because a texture must not be shared
// across WebGL contexts — the builder-preview <Canvas> makes its own copy.
export const makeHawaiianTexture = () => {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#d1495b";
  ctx.fillRect(0, 0, 128, 128);
  const leaf = (x: number, y: number, s: number, rot: number) => {
    ctx.fillStyle = "#2a9d8f";
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.beginPath();
    ctx.ellipse(0, 0, s, s * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  const flower = (x: number, y: number, s: number) => {
    ctx.fillStyle = "#fdf6e3";
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.3;
      ctx.beginPath();
      ctx.arc(x + Math.cos(a) * s, y + Math.sin(a) * s, s * 0.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = "#eab308";
    ctx.beginPath();
    ctx.arc(x, y, s * 0.62, 0, Math.PI * 2);
    ctx.fill();
  };
  leaf(84, 22, 16, 0.7);
  leaf(28, 78, 16, -0.9);
  leaf(112, 84, 14, 2.1);
  leaf(52, 120, 13, 0.3);
  flower(32, 30, 13);
  flower(96, 62, 14);
  flower(56, 84, 11);
  flower(112, 14, 9);
  flower(12, 116, 10);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  return t;
};
const hawaiianTex = makeHawaiianTexture(); // the main scene's copy

/** The hawaiian print, also used by the closet's mini hanger shirts (Room.tsx). */
export const hawaiianTexture = hawaiianTex;

/** Deal-with-it pixel shades on the face (-z side of the head group): chunky 8-bit rows —
 *  full top bar, two stair-stepped lenses, a bridge, and arms along the sides of the head. */
const ShadePixel = ({ x, y, w, h = 0.62 }: { x: number; y: number; w: number; h?: number }) => (
  <mesh position={[x, y, -4.05]} rotation={[0, Math.PI, 0]}>
    <planeGeometry args={[w, h]} />
    <meshStandardMaterial color="#0a0a0a" roughness={0.3} />
  </mesh>
);

export const MemeShades = () => (
  <>
    {/* top rim: one full-width pixel row */}
    <ShadePixel x={0} y={1.55} w={7.9} />
    {/* bridge */}
    <ShadePixel x={0} y={1.05} w={1} h={0.4} />
    {/* lenses: straight outer edges, stair-stepped inner-bottom (the meme's angled look) */}
    <ShadePixel x={-1.95} y={0.93} w={3.1} />
    <ShadePixel x={1.95} y={0.93} w={3.1} />
    <ShadePixel x={-2.26} y={0.31} w={2.48} />
    <ShadePixel x={2.26} y={0.31} w={2.48} />
    <ShadePixel x={-2.88} y={-0.31} w={1.24} />
    <ShadePixel x={2.88} y={-0.31} w={1.24} />
    {/* arms along the head sides: single-sided outward planes — invisible from the
        first-person camera inside the head (solid boxes showed up on wide screens) */}
    {[-1, 1].map((s) => (
      <mesh key={s} position={[s * 4.08, 1.45, -1.6]} rotation={[0, (s * Math.PI) / 2, 0]}>
        <planeGeometry args={[4.9, 0.55]} />
        <meshStandardMaterial color="#0a0a0a" roughness={0.3} />
      </mesh>
    ))}
  </>
);

/** Torso in the chosen top: plain tee color, the hawaiian print, or a bikini top over bare skin.
 *  `hawaiianMap` overrides the print texture (a canvas rendering in its own WebGL context needs its own copy). */
export const TorsoMesh = ({ skin, hawaiianMap }: { skin: AvatarSkin; hawaiianMap?: CanvasTexture | null }) =>
  skin.top === "bikini" ? (
    <group>
      <mesh position={[0, 18, 2]}>
        <boxGeometry args={[9, 12, 3.6]} />
        <meshStandardMaterial color={skin.tone} />
      </mesh>
      {/* cups on the chest (front is -z) */}
      {[-1.7, 1.7].map((x) => (
        <mesh key={x} position={[x, 21.2, 0.05]}>
          <boxGeometry args={[2.7, 2.1, 0.5]} />
          <meshStandardMaterial color={skin.topColor} />
        </mesh>
      ))}
      {/* neck straps */}
      {[-1.2, 1.2].map((x) => (
        <mesh key={`s${x}`} position={[x, 23.3, 0.15]} rotation={[0, 0, x < 0 ? -0.18 : 0.18]}>
          <boxGeometry args={[0.45, 2.6, 0.3]} />
          <meshStandardMaterial color={skin.topColor} />
        </mesh>
      ))}
      {/* under-band front + band across the back */}
      <mesh position={[0, 19.9, 0.1]}>
        <boxGeometry args={[8.2, 0.6, 0.4]} />
        <meshStandardMaterial color={skin.topColor} />
      </mesh>
      <mesh position={[0, 21.2, 3.9]}>
        <boxGeometry args={[8.2, 0.9, 0.4]} />
        <meshStandardMaterial color={skin.topColor} />
      </mesh>
    </group>
  ) : (
    <mesh position={[0, 18, 2]}>
      <boxGeometry args={[9, 12, 3.6]} />
      {/* keyed: R3F never sets material.needsUpdate when `map` changes, so switching tee ↔ hawaiian on one
          reused material kept the map-less shader (a black shirt on the first pick). Distinct keys = fresh
          material compiled with the print from the start. */}
      {skin.top === "hawaiian" && (hawaiianMap ?? hawaiianTex) ? (
        <meshStandardMaterial key="hawaiian" map={hawaiianMap ?? hawaiianTex} />
      ) : (
        <meshStandardMaterial key="plain" color={skin.topColor} />
      )}
    </mesh>
  );

/** Inner leg meshes for a leg pivot group: pants, short shorts + bare calves, or the Big Boys. */
export const LegMeshes = ({ skin }: { skin: AvatarSkin }) =>
  skin.legs === "baggy" ? (
    <>
      {/* Big Boys: JNCO-grade flare — narrow at the hip, enormous at the floor */}
      <mesh position={[0, -2.4, 0]}>
        <boxGeometry args={[4.8, 4.8, 4.8]} />
        <meshStandardMaterial color={skin.legsColor} />
      </mesh>
      <mesh position={[0, -8.5, 0.4]}>
        <boxGeometry args={[6.8, 7.6, 6.4]} />
        <meshStandardMaterial color={skin.legsColor} />
      </mesh>
      {/* just the toe of the sneaker poking out from under the hem */}
      <mesh position={[0, -11.55, -3.5]}>
        <boxGeometry args={[3, 1.5, 2.2]} />
        <meshStandardMaterial color="#f2f2f2" roughness={0.6} />
      </mesh>
    </>
  ) : skin.legs === "shorts" ? (
    <>
      {/* short shorts: barely-there hem, lots of leg */}
      <mesh position={[0, -1.7, 0]}>
        <boxGeometry args={[4.1, 3.4, 4.1]} />
        <meshStandardMaterial color={skin.legsColor} />
      </mesh>
      <mesh position={[0, -7.7, 0]}>
        <boxGeometry args={[3.3, 8.6, 3.3]} />
        <meshStandardMaterial color={skin.tone} />
      </mesh>
    </>
  ) : skin.legs === "bikini" ? (
    <>
      {/* bikini bottom: a brief at the hip, bare legs below */}
      <mesh position={[0, -1.1, 0]}>
        <boxGeometry args={[4.4, 2.4, 4.4]} />
        <meshStandardMaterial color={skin.legsColor} />
      </mesh>
      <mesh position={[0, -7.1, 0]}>
        <boxGeometry args={[3.3, 9.6, 3.3]} />
        <meshStandardMaterial color={skin.tone} />
      </mesh>
    </>
  ) : (
    <mesh position={[0, -6, 0]}>
      <boxGeometry args={[4, 12, 4]} />
      <meshStandardMaterial color={skin.legsColor} />
    </mesh>
  );

/**
 * Solid knit beanie with a folded cuff. Outward-facing single-sided planes so it is
 * invisible from the camera inside the head but shows in mirrors and the builder preview.
 */
const darken = (hex: string, f = 0.72) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${Math.round(((n >> 16) & 255) * f)},${Math.round(((n >> 8) & 255) * f)},${Math.round((n & 255) * f)})`;
};

export const Beanie = ({ color = "#2b2b30" }: { color?: string }) => {
  const S = 8.5; // slightly bigger than the head (8)
  const H = 3.6; // how far the crown comes down the head
  const TOP = 4.02; // head top is at +4
  const BRIM_H = 1.4; // folded cuff height
  const CROWN = color;
  const CUFF = darken(color); // slightly darker — reads as the fold
  const crownY = TOP - H / 2 + 0.3;
  const cuffY = TOP - H + 0.3 + BRIM_H / 2 - 0.15;
  const sides: { rot: [number, number, number]; pos: (r: number, y: number) => [number, number, number] }[] = [
    { rot: [0, 0, 0], pos: (r, y) => [0, y, r] },
    { rot: [0, Math.PI, 0], pos: (r, y) => [0, y, -r] },
    { rot: [0, Math.PI / 2, 0], pos: (r, y) => [r, y, 0] },
    { rot: [0, -Math.PI / 2, 0], pos: (r, y) => [-r, y, 0] },
  ];
  return (
    <group>
      {/* crown top */}
      <mesh position={[0, TOP + 0.3, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[S, S]} />
        <meshStandardMaterial color={CROWN} roughness={0.95} />
      </mesh>
      {/* crown sides */}
      {sides.map((s, i) => (
        <mesh key={i} position={s.pos(S / 2, crownY)} rotation={s.rot}>
          <planeGeometry args={[S, H]} />
          <meshStandardMaterial color={CROWN} roughness={0.95} />
        </mesh>
      ))}
      {/* folded cuff: a touch proud of the crown, all the way around */}
      {sides.map((s, i) => (
        <mesh key={`c${i}`} position={s.pos(S / 2 + 0.3, cuffY)} rotation={s.rot}>
          <planeGeometry args={[S + 0.6, BRIM_H]} />
          <meshStandardMaterial color={CUFF} roughness={0.9} />
        </mesh>
      ))}
    </group>
  );
};

/** Static full-body character in a given outfit — feet at y=0, ~32.5 tall, faces -z.
 *  Used by the builder preview and the Hall of Fame trophies.
 *  `seated`: legs swing straight forward at the hip (blocky lego-sit) — hips stay at y=12,
 *  so to sit someone on a surface, put the surface at y 12 (× your scale). */
export const AvatarFigure = ({
  skin,
  seated = false,
  detail = "full",
  hawaiianMap,
}: {
  skin: AvatarSkin;
  seated?: boolean;
  detail?: "full" | "low";
  hawaiianMap?: CanvasTexture | null;
}) =>
  detail === "low" ? (
    // distant-trophy version: ~8 boxes, no face/pixel details (invisible at small scale anyway)
    <group>
      <mesh position={[0, 28.5, 0]}>
        <boxGeometry args={[8, 8, 8]} />
        <meshStandardMaterial color={skin.tone} />
      </mesh>
      {skin.hat === "beanie" && (
        <mesh position={[0, 33.2, 0]}>
          <boxGeometry args={[8.5, 2.2, 8.5]} />
          <meshStandardMaterial color={skin.hatColor} />
        </mesh>
      )}
      {skin.shades && (
        <mesh position={[0, 29.6, -4.06]} rotation={[0, Math.PI, 0]}>
          <planeGeometry args={[7.7, 1.9]} />
          <meshStandardMaterial color="#0a0a0a" />
        </mesh>
      )}
      <mesh position={[0, 18, 2]}>
        <boxGeometry args={[9, 12, 3.6]} />
        <meshStandardMaterial color={skin.top === "hawaiian" ? "#d1495b" : skin.top === "bikini" ? skin.tone : skin.topColor} />
      </mesh>
      {skin.top === "bikini" && (
        <mesh position={[0, 21, 2]}>
          <boxGeometry args={[9.2, 2.4, 3.8]} />
          <meshStandardMaterial color={skin.topColor} />
        </mesh>
      )}
      {[-2.4, 2.4].map((x) => (
        <group key={x} position={[x, 12, 2]} rotation={seated ? [Math.PI / 2, 0, 0] : [0, 0, 0]}>
          {skin.legs === "shorts" || skin.legs === "bikini" ? (
            <>
              <mesh position={[0, skin.legs === "bikini" ? -1.2 : -2.2, 0]}>
                <boxGeometry args={[4.1, skin.legs === "bikini" ? 2.4 : 4.4, 4.1]} />
                <meshStandardMaterial color={skin.legsColor} />
              </mesh>
              <mesh position={[0, -8, 0]}>
                <boxGeometry args={[3.4, 8, 3.4]} />
                <meshStandardMaterial color={skin.tone} />
              </mesh>
            </>
          ) : (
            <mesh position={[0, -6, 0]}>
              <boxGeometry args={[4, 12, 4]} />
              <meshStandardMaterial color={skin.legsColor} />
            </mesh>
          )}
        </group>
      ))}
      {[-6.6, 6.6].map((x) => (
        <mesh key={x} position={[x, 17, 1]}>
          <boxGeometry args={[2.8, 12, 2.8]} />
          <meshStandardMaterial color={skin.tone} />
        </mesh>
      ))}
    </group>
  ) : (
  <group>
    <group position={[0, 28.5, 0]}>
      <mesh>
        <boxGeometry args={[8, 8, 8]} />
        <meshStandardMaterial color={skin.tone} />
      </mesh>
      {[-1.8, 1.8].map((ex, i) => (
        <mesh key={i} position={[ex, 0.6, -4.02]} rotation={[0, Math.PI, 0]}>
          <planeGeometry args={[1.2, 1.6]} />
          <meshStandardMaterial color="#111" />
        </mesh>
      ))}
      <mesh position={[0, -2, -4.02]} rotation={[0, Math.PI, 0]}>
        <planeGeometry args={[3, 0.5]} />
        <meshStandardMaterial color="#7a3b2e" />
      </mesh>
      {skin.hat === "beanie" && <Beanie color={skin.hatColor} />}
      {skin.shades && <MemeShades />}
    </group>
    <TorsoMesh skin={skin} hawaiianMap={hawaiianMap} />
    {[-2.4, 2.4].map((x) => (
      <group key={x} position={[x, 12, 2]} rotation={seated ? [Math.PI / 2, 0, 0] : [0, 0, 0]}>
        <LegMeshes skin={skin} />
      </group>
    ))}
    {[-6.6, 6.6].map((x) => (
      <group key={x} position={[x, 23, 1]} rotation={[0, 0, x < 0 ? 0.12 : -0.12]}>
        <mesh position={[0, -6, 0]}>
          <boxGeometry args={[2.8, 12, 2.8]} />
          <meshStandardMaterial color={skin.tone} />
        </mesh>
      </group>
    ))}
  </group>
);

/** Floating name label rendered to a small canvas — occludes properly (unlike DOM overlays).
 *  Optional `sub` adds a smaller second line (e.g. a date). */
export const NamePlate = ({ text, sub, width = 7 }: { text: string; sub?: string; width?: number }) => {
  const tex = useMemo(() => {
    if (typeof document === "undefined") return null;
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = sub ? 96 : 64;
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "rgba(0,0,0,0.7)";
    ctx.beginPath();
    ctx.roundRect(4, 8, 248, c.height - 16, 14);
    ctx.fill();
    ctx.strokeStyle = "rgba(78,194,226,0.6)";
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.font = "700 30px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 128, sub ? 32 : 33, 232);
    if (sub) {
      ctx.fillStyle = "#9fdcee";
      ctx.font = "600 20px Arial, sans-serif";
      ctx.fillText(sub, 128, 66, 232);
    }
    const t = new CanvasTexture(c);
    t.colorSpace = SRGBColorSpace;
    return t;
  }, [text, sub]);
  if (!tex) return null;
  return (
    <mesh>
      <planeGeometry args={[width, width * (sub ? 0.375 : 0.25)]} />
      <meshBasicMaterial map={tex} transparent depthWrite={false} />
    </mesh>
  );
};
