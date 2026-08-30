import { useFrame } from "@react-three/fiber";
import { RefObject, useEffect, useMemo, useRef } from "react";
import { CanvasTexture, DoubleSide, FrontSide, Group, RepeatWrapping, SRGBColorSpace } from "three";
import { AvatarSkin, wearsMiniShades } from "../lib/profileShared";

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
/**
 * The champion jersey's prints. Transparent everywhere except the lettering, because these are decal
 * planes laid over the shirt colour rather than a wrap on the torso box — that way the jersey still
 * takes whatever colour the player picked.
 *
 * Back and front are separate textures: the front carries the number alone, so it can't be the back
 * print scaled down (which squeezed WEENIE into an unreadable smear above the 69).
 */
const jerseyCanvas = (draw: (ctx: CanvasRenderingContext2D) => void) => {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  draw(ctx);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
};

/** Outlined white lettering, the way a real jersey number is printed. */
const jerseyText = (ctx: CanvasRenderingContext2D, text: string, y: number, size: number) => {
  ctx.font = `800 ${size}px Arial Black, Arial, sans-serif`;
  ctx.lineWidth = size * 0.13;
  ctx.strokeStyle = "rgba(0,0,0,0.55)";
  ctx.strokeText(text, 128, y, 232);
  ctx.fillStyle = "#ffffff";
  ctx.fillText(text, 128, y, 232);
};

/** Back: WEENIE across the shoulders over a big 69. */
export const makeJerseyTexture = () =>
  jerseyCanvas((ctx) => {
    jerseyText(ctx, "WEENIE", 56, 46);
    jerseyText(ctx, "69", 160, 150);
  });

/** Front: the number on its own. */
export const makeJerseyFrontTexture = () => jerseyCanvas((ctx) => jerseyText(ctx, "69", 128, 190));

/** Canvas prints an avatar may need. Bundled because a texture must not be shared across WebGL
 *  contexts — the builder-preview <Canvas> makes its own set. */
export interface AvatarMaps {
  hawaiian?: CanvasTexture | null;
  jersey?: CanvasTexture | null;
  jerseyFront?: CanvasTexture | null;
}
export const makeAvatarMaps = (): AvatarMaps => ({
  hawaiian: makeHawaiianTexture(),
  jersey: makeJerseyTexture(),
  jerseyFront: makeJerseyFrontTexture(),
});

const sceneMaps = makeAvatarMaps(); // the main scene's copies
const hawaiianTex = sceneMaps.hawaiian;

/** The hawaiian print, also used by the closet's mini hanger shirts (Room.tsx). */
export const hawaiianTexture = hawaiianTex;

/** Deal-with-it pixel shades on the face (-z side of the head group): chunky 8-bit rows —
 *  full top bar, two stair-stepped lenses, a bridge, and arms along the sides of the head. */
const LENS = "#0a0a0a";
/** the cartoon shine on each lens — a fat pixel high on the outer edge, a small one below it */
const GLINT = "#ffffff";
const ShadePixel = ({ x, y, w, h = 0.62, color = LENS, z = -4.05 }: { x: number; y: number; w: number; h?: number; color?: string; z?: number }) => (
  <mesh position={[x, y, z]} rotation={[0, Math.PI, 0]}>
    <planeGeometry args={[w, h]} />
    {/* the glint stays bright in a dim room — it reads as reflected light, not paint */}
    <meshStandardMaterial color={color} roughness={0.3} emissive={color} emissiveIntensity={color === GLINT ? 0.45 : 0} />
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
    {/* shine: the meme's two-pixel glint on each lens, sitting a hair proud of the black */}
    {[-1, 1].map((s) => (
      <group key={s}>
        <ShadePixel x={s * 2.95} y={0.95} w={0.66} h={0.3} color={GLINT} z={-4.07} />
        <ShadePixel x={s * 2.4} y={0.33} w={0.36} h={0.26} color={GLINT} z={-4.07} />
      </group>
    ))}
    {/* arms along the head sides: single-sided outward planes — invisible from the
        first-person camera inside the head (solid boxes showed up on wide screens) */}
    {[-1, 1].map((s) => (
      <mesh key={s} position={[s * 4.08, 1.45, -1.6]} rotation={[0, (s * Math.PI) / 2, 0]}>
        <planeGeometry args={[4.9, 0.55]} />
        <meshStandardMaterial color={LENS} roughness={0.3} />
      </mesh>
    ))}
  </>
);

/** Mini shades' black plastic and the smoked glass it holds. */
const MINI_FRAME = "#0a0a0a";
const MINI_GLASS = "#26262e";
/** Lens centre in head space — high enough to ride the top of the cheeks, low enough that the eyes
 *  (y -0.2 … 1.4) stay completely uncovered. */
const MINI_Y = -0.68;
/** round glass squashed wide and shallow: the oval the frame is cut to */
const MINI_OVAL: [number, number, number] = [1.3, 0.72, 1];

/** One itty-bitty lens: stacked discs so the glass bulges off the face like a coke bottle. */
const MiniLens = ({ s }: { s: number }) => (
  <group position={[s * 1.05, MINI_Y, -4.06]}>
    <group scale={MINI_OVAL}>
      <mesh position={[0, 0, -0.16]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.5, 0.52, 0.32, 14]} />
        <meshStandardMaterial color={MINI_GLASS} roughness={0.12} transparent opacity={0.78} />
      </mesh>
      <mesh position={[0, 0, -0.38]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.34, 0.46, 0.24, 14]} />
        <meshStandardMaterial color={MINI_GLASS} roughness={0.08} transparent opacity={0.86} />
      </mesh>
      {/* rim around the thick edge */}
      <mesh position={[0, 0, -0.3]}>
        <torusGeometry args={[0.52, 0.1, 6, 16]} />
        <meshStandardMaterial color={MINI_FRAME} roughness={0.35} />
      </mesh>
    </group>
  </group>
);

/** The frame from one lens to the ear: across the cheek, up the corner of the face, then back along
 *  the side of the head — ending on the very same run the meme shades' arms take, since that's where
 *  a temple sits regardless of how small the lenses are. The cheek bar rides below the eyes. */
const MiniTemple = ({ s }: { s: number }) => (
  <group>
    <mesh position={[s * 2.9, MINI_Y, -4.12]}>
      <boxGeometry args={[2.4, 0.16, 0.16]} />
      <meshStandardMaterial color={MINI_FRAME} roughness={0.35} />
    </mesh>
    <mesh position={[s * 4.06, 0.39, -3.95]}>
      <boxGeometry args={[0.16, 2.3, 0.16]} />
      <meshStandardMaterial color={MINI_FRAME} roughness={0.35} />
    </mesh>
    {/* same x/y/z run as MemeShades' arms */}
    <mesh position={[s * 4.06, 1.45, -1.6]}>
      <boxGeometry args={[0.16, 0.16, 4.9]} />
      <meshStandardMaterial color={MINI_FRAME} roughness={0.35} />
    </mesh>
  </group>
);

/**
 * Mini shades: tiny black oval coke-bottle glasses perched on the nose, just under the eyes —
 * the eyes stay visible above them, which is the whole joke.
 *
 * Solid geometry standing off the front of the head, so like the hat and the cigarette they ride
 * the group hidden from the player's own camera (see Player.tsx) — otherwise the rims float in the
 * middle of your own view. Mirrors and other players render from their own cameras and see them.
 */
export const MiniShades = () => (
  <>
    {[-1, 1].map((s) => (
      <group key={s}>
        <MiniLens s={s} />
        <MiniTemple s={s} />
      </group>
    ))}
    {/* bridge across the nose */}
    <mesh position={[0, MINI_Y, -4.36]}>
      <boxGeometry args={[0.9, 0.14, 0.14]} />
      <meshStandardMaterial color={MINI_FRAME} roughness={0.35} />
    </mesh>
  </>
);

/**
 * Cigarette hanging out of the mouth, angled down: paper, a band of ash, and a lit ember.
 *
 * Solid geometry standing off the front of the head, so like the hat it is mounted in the group that
 * is hidden from the player's own camera (see Player.tsx) — otherwise it hangs in your own view.
 * Other players and the closet mirrors render from their own cameras and see it normally.
 */
export const Cigarette = () => (
  // Pinned to the right corner of the mouth: the mouth plane is 3 wide at y -2, so its corner is
  // (1.5, -2). It used to sit at (1.75, -2.4) — past the lip and low, so it read as stuck to the cheek.
  <group position={[1.5, -2.05, -4.12]} rotation={[-0.42, 0, 0.1]}>
    {/* paper */}
    <mesh position={[0, 0, -1.15]}>
      <boxGeometry args={[0.36, 0.36, 2.3]} />
      <meshStandardMaterial color="#f4f1e8" roughness={0.75} />
    </mesh>
    {/* filter, at the lip end */}
    <mesh position={[0, 0, -0.2]}>
      <boxGeometry args={[0.38, 0.38, 0.6]} />
      <meshStandardMaterial color="#c8a15a" roughness={0.85} />
    </mesh>
    {/* burnt ash */}
    <mesh position={[0, 0, -2.45]}>
      <boxGeometry args={[0.34, 0.34, 0.34]} />
      <meshStandardMaterial color="#4a4a4a" roughness={1} />
    </mesh>
    {/* ember */}
    <mesh position={[0, 0, -2.66]}>
      <boxGeometry args={[0.3, 0.3, 0.12]} />
      <meshStandardMaterial color="#ff6a2a" emissive="#ff4d0d" emissiveIntensity={2.2} roughness={0.4} />
    </mesh>
  </group>
);

/** Pullover hoodie: bulkier body, hood bunched behind the neck, kangaroo pocket and drawstrings. */
const HoodieTorso = ({ skin }: { skin: AvatarSkin }) => {
  const shade = darken(skin.topColor, 0.78);
  return (
    <group>
      <mesh position={[0, 18, 2]}>
        <boxGeometry args={[9.6, 12.2, 4.2]} />
        <meshStandardMaterial color={skin.topColor} roughness={0.9} />
      </mesh>
      {/* the head faces -z, so the hood hangs at +z, behind it */}
      <mesh position={[0, 25, 3.5]}>
        <boxGeometry args={[8.8, 3.6, 3.4]} />
        <meshStandardMaterial color={shade} roughness={0.9} />
      </mesh>
      <mesh position={[0, 24.2, 2]}>
        <boxGeometry args={[9, 1.4, 4.6]} />
        <meshStandardMaterial color={shade} roughness={0.9} />
      </mesh>
      {/* front face sits at z -0.1; pocket, strings and hem ride just proud of it */}
      <mesh position={[0, 15.2, -0.14]} rotation={[0, Math.PI, 0]}>
        <planeGeometry args={[5.6, 3.2]} />
        <meshStandardMaterial color={shade} roughness={0.9} />
      </mesh>
      {[-1.2, 1.2].map((x) => (
        <mesh key={x} position={[x, 22.6, -0.14]} rotation={[0, Math.PI, 0]}>
          <planeGeometry args={[0.35, 2.6]} />
          <meshStandardMaterial color="#e9e6df" roughness={0.8} />
        </mesh>
      ))}
      <mesh position={[0, 12.4, 2]}>
        <boxGeometry args={[9.7, 1.2, 4.3]} />
        <meshStandardMaterial color={shade} roughness={0.95} />
      </mesh>
    </group>
  );
};

/** The plunge on the deep V: a triangle of bare chest, widest at the collar. */
const DEEP_V_ROWS: [y: number, w: number][] = [
  [23.3, 5.4],
  [22.3, 4.3],
  [21.3, 3.2],
  [20.3, 2.1],
  [19.45, 1.1],
];

/** Neckline scoop: a real half-disc, centred on the shoulder line (y 24). */
const NECK_R = 2.8;

/**
 * The champion basketball jersey: sleeveless, wide armholes, contrast trim, WEENIE 69 on the back.
 * Earned by placing top 3 on either leaderboard (lib/unlocks.ts).
 */
const JerseyTorso = ({ skin, map, frontMap }: { skin: AvatarSkin; map?: CanvasTexture | null; frontMap?: CanvasTexture | null }) => {
  const trim = darken(skin.topColor, 0.6);
  return (
    <group>
      {/* Same 9×12×3.6 box as every other top, at the same y. It used to be 10.8 tall, which left a
          strip of bare neck between the collar and the head. */}
      <mesh position={[0, 18, 2]}>
        <boxGeometry args={[9, 12, 3.6]} />
        <meshStandardMaterial color={skin.topColor} roughness={0.85} />
      </mesh>
      {/* armholes: bare shoulder either side, so it reads sleeveless */}
      {[-4, 4].map((x) => (
        <mesh key={x} position={[x, 23.2, 2]}>
          <boxGeometry args={[1.2, 2.4, 3.7]} />
          <meshStandardMaterial color={skin.tone} roughness={0.9} />
        </mesh>
      ))}
      {/* Deep round neck: one half-disc of skin tone on the front face (the face is -z, so -z is the
          front). An actual circle, not a stack of rows — rows read as a pile of squares here. */}
      <mesh position={[0, 24, 0.14]} rotation={[0, Math.PI, 0]}>
        <circleGeometry args={[NECK_R, 32, Math.PI, Math.PI]} />
        <meshStandardMaterial color={skin.tone} roughness={0.9} />
      </mesh>
      <mesh position={[0, 12.5, 2]}>
        <boxGeometry args={[9.1, 0.8, 3.65]} />
        <meshStandardMaterial color={trim} roughness={0.85} />
      </mesh>
      {/* back print — the character faces -z, so +z is the back */}
      {map && (
        <mesh position={[0, 18, 3.87]}>
          <planeGeometry args={[7.6, 8.4]} />
          <meshStandardMaterial key="jerseyprint" map={map} transparent depthWrite={false} roughness={0.85} />
        </mesh>
      )}
      {/* front: the number only, sitting under the scoop */}
      {frontMap && (
        <mesh position={[0, 16.6, 0.12]} rotation={[0, Math.PI, 0]}>
          <planeGeometry args={[4.4, 4.4]} />
          <meshStandardMaterial key="jerseyfront" map={frontMap} transparent depthWrite={false} roughness={0.85} />
        </mesh>
      )}
    </group>
  );
};

/** Torso in the chosen top: plain tee colour, hoodie, deep V, the hawaiian print, a bikini top, or
 *  the champion jersey. `maps` overrides the canvas prints (a separate WebGL context needs its own). */
export const TorsoMesh = ({ skin, maps }: { skin: AvatarSkin; maps?: AvatarMaps }) => {
  const hawaiianMap = maps?.hawaiian ?? sceneMaps.hawaiian;
  return skin.top === "jersey" ? (
    <JerseyTorso skin={skin} map={maps?.jersey ?? sceneMaps.jersey} frontMap={maps?.jerseyFront ?? sceneMaps.jerseyFront} />
  ) : skin.top === "hoodie" ? (
    <HoodieTorso skin={skin} />
  ) : skin.top === "deepv" ? (
    <group>
      <mesh position={[0, 18, 2]}>
        <boxGeometry args={[9, 12, 3.6]} />
        <meshStandardMaterial color={skin.topColor} />
      </mesh>
      {DEEP_V_ROWS.map(([y, w], i) => (
        <mesh key={i} position={[0, y, 0.14]} rotation={[0, Math.PI, 0]}>
          <planeGeometry args={[w, i === DEEP_V_ROWS.length - 1 ? 0.85 : 1.04]} />
          <meshStandardMaterial color={skin.tone} />
        </mesh>
      ))}
    </group>
  ) : skin.top === "bikini" ? (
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
};

/** Inner leg meshes for a leg pivot group: pants, short shorts, the Big Boys, beach-boy or bikini. */
export const LegMeshes = ({ skin, maps }: { skin: AvatarSkin; maps?: AvatarMaps }) => {
  const hawaiianMap = maps?.hawaiian ?? sceneMaps.hawaiian;
  return skin.legs === "beach" ? (
    <>
      {/* hawaiian board shorts (same print as the shirt) */}
      <mesh position={[0, -2, 0]}>
        <boxGeometry args={[4.4, 4.4, 4.4]} />
        {hawaiianMap ?? hawaiianTex ? (
          <meshStandardMaterial key="beach" map={hawaiianMap ?? hawaiianTex} />
        ) : (
          <meshStandardMaterial key="beachplain" color="#d1495b" />
        )}
      </mesh>
      <mesh position={[0, -7.6, 0]}>
        <boxGeometry args={[3.3, 7.2, 3.3]} />
        <meshStandardMaterial color={skin.tone} />
      </mesh>
      {/* sandal: sole plus a toe strap (the foot points -z) */}
      <mesh position={[0, -11.6, -0.4]}>
        <boxGeometry args={[3.8, 0.8, 5]} />
        <meshStandardMaterial color="#8a5a2b" roughness={0.85} />
      </mesh>
      <mesh position={[0, -10.9, -1.7]}>
        <boxGeometry args={[3.4, 0.7, 0.8]} />
        <meshStandardMaterial color="#4a2f16" roughness={0.8} />
      </mesh>
    </>
  ) : skin.legs === "baggy" ? (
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
};

const darken = (hex: string, f = 0.72) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${Math.round(((n >> 16) & 255) * f)},${Math.round(((n >> 8) & 255) * f)},${Math.round((n & 255) * f)})`;
};

// The four faces of a band around the head, each an outward-facing single-sided plane. Anything
// that wraps the head at eye level MUST be built this way: the first-person camera sits inside
// the head, and back-face culling is what keeps headwear out of your own view.
const SIDES: { rot: [number, number, number]; pos: (r: number, y: number) => [number, number, number] }[] = [
  { rot: [0, 0, 0], pos: (r, y) => [0, y, r] },
  { rot: [0, Math.PI, 0], pos: (r, y) => [0, y, -r] },
  { rot: [0, Math.PI / 2, 0], pos: (r, y) => [r, y, 0] },
  { rot: [0, -Math.PI / 2, 0], pos: (r, y) => [-r, y, 0] },
];
/** `only` limits the band to some faces (e.g. leaving the face open on the bat-cowl). */
const Band = ({ w, h, y, color, roughness = 0.9, only }: { w: number; h: number; y: number; color: string; roughness?: number; only?: number[] }) => (
  <>
    {SIDES.map((s, i) =>
      only && !only.includes(i) ? null : (
        <mesh key={i} position={s.pos(w / 2, y)} rotation={s.rot}>
          <planeGeometry args={[w, h]} />
          <meshStandardMaterial color={color} roughness={roughness} />
        </mesh>
      ),
    )}
  </>
);
const HEAD_TOP = 4.02; // head is an 8-cube centred on the group origin
/** flat lid closing the top of a band */
const Lid = ({ w, y, color, roughness = 0.9 }: { w: number; y: number; color: string; roughness?: number }) => (
  <mesh position={[0, y, 0]} rotation={[-Math.PI / 2, 0, 0]}>
    <planeGeometry args={[w, w]} />
    <meshStandardMaterial color={color} roughness={roughness} />
  </mesh>
);

/** Solid knit beanie with a folded cuff. */
export const Beanie = ({ color = "#2b2b30" }: { color?: string }) => {
  const S = 8.5; // slightly bigger than the head (8)
  const H = 3.6; // how far the crown comes down the head
  const BRIM_H = 1.4; // folded cuff height
  return (
    <group>
      <Lid w={S} y={HEAD_TOP + 0.3} color={color} roughness={0.95} />
      <Band w={S} h={H} y={HEAD_TOP - H / 2 + 0.3} color={color} roughness={0.95} />
      {/* folded cuff: a touch proud of the crown, all the way around */}
      <Band w={S + 0.6} h={BRIM_H} y={HEAD_TOP - H + 0.3 + BRIM_H / 2 - 0.15} color={darken(color)} />
    </group>
  );
};

const TOQUE = "#f6f5f1";
/** Chef's toque: stiff band around the head, puffy crown mushrooming above it. */
export const ChefHat = () => (
  <group>
    <Band w={8.5} h={1.8} y={3.4} color={TOQUE} roughness={0.85} />
    {/* the puff sits entirely above the head, so plain boxes are safe from the inside camera */}
    <mesh position={[0, 5.3, 0]}>
      <boxGeometry args={[7.6, 2.2, 7.6]} />
      <meshStandardMaterial color={TOQUE} roughness={0.85} />
    </mesh>
    <mesh position={[0, 7.5, 0]}>
      <boxGeometry args={[9.2, 2.6, 9.2]} />
      <meshStandardMaterial color={TOQUE} roughness={0.85} />
    </mesh>
    <mesh position={[0, 9.5, 0]}>
      <boxGeometry args={[8, 1.8, 8]} />
      <meshStandardMaterial color={TOQUE} roughness={0.85} />
    </mesh>
  </group>
);

/**
 * The weenie hat: a fat little dachshund lying nose-to-tail along the top of the head — muzzle out
 * over the brow, ears down either side of the skull, tail up at the back.
 * Champion gear — earned by placing top 3 on the Weeny Jump board.
 *
 * Laid out along z on purpose. The dog used to run left-to-right across the head while its face
 * pointed forward, so it read as a sausage with a head glued to the side of it.
 *
 * Every piece sits above HEAD_TOP, so (like the toque) plain solid boxes are safe: the first-person
 * camera lives inside the head cube and never sees the underside.
 */
export const WeenieHat = ({ color = "#8d5524" }: { color?: string }) => {
  const ear = darken(color, 0.6);
  const snout = darken(color, 0.86);
  const Y = HEAD_TOP + 2.1; // body centre, sitting on the skull
  const W = 4.2; // how fat he is
  return (
    <group>
      {/* the sausage: long front-to-back, and deliberately chunky */}
      <mesh position={[0, Y, 0.6]}>
        <boxGeometry args={[W, 4, 10.4]} />
        <meshStandardMaterial color={color} roughness={0.85} />
      </mesh>
      {/* chest, a touch deeper where the neck meets the body */}
      <mesh position={[0, Y - 0.35, -3.6]}>
        <boxGeometry args={[W + 0.3, 4.1, 3.4]} />
        <meshStandardMaterial color={color} roughness={0.85} />
      </mesh>
      {/* head, out over the brow and lifted a little */}
      <mesh position={[0, Y + 1.5, -6]}>
        <boxGeometry args={[3.7, 3.5, 3.4]} />
        <meshStandardMaterial color={color} roughness={0.85} />
      </mesh>
      {/* muzzle */}
      <mesh position={[0, Y + 0.75, -8]}>
        <boxGeometry args={[2.1, 1.8, 2.2]} />
        <meshStandardMaterial color={snout} roughness={0.8} />
      </mesh>
      {/* nose on the very end of it */}
      <mesh position={[0, Y + 1.05, -9.2]}>
        <boxGeometry args={[1.1, 0.85, 0.45]} />
        <meshStandardMaterial color="#1b1b1f" roughness={0.35} />
      </mesh>
      {/* eyes, on the front of the head above the muzzle */}
      {[-1, 1].map((x) => (
        <mesh key={x} position={[x, Y + 2, -7.72]} rotation={[0, Math.PI, 0]}>
          <planeGeometry args={[0.6, 0.6]} />
          <meshStandardMaterial color="#1b1b1f" />
        </mesh>
      ))}
      {/* long floppy ears hanging past the jaw, hugging the sides of the skull */}
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * 2.15, Y + 0.35, -6]} rotation={[0.12, 0, s * 0.06]}>
          <boxGeometry args={[1, 4.4, 2.8]} />
          <meshStandardMaterial color={ear} roughness={0.9} />
        </mesh>
      ))}
      {/* stubby legs poking out of the sides — he is far too long to reach the ground */}
      {[-1, 1].map((s) =>
        [-2.6, 3.4].map((z) => (
          <mesh key={`${s}${z}`} position={[s * (W / 2 + 0.35), Y - 1.5, z]}>
            <boxGeometry args={[0.9, 1.5, 1.7]} />
            <meshStandardMaterial color={color} roughness={0.9} />
          </mesh>
        )),
      )}
      {/* paws */}
      {[-1, 1].map((s) =>
        [-2.6, 3.4].map((z) => (
          <mesh key={`p${s}${z}`} position={[s * (W / 2 + 0.35), Y - 2.35, z - 0.25]}>
            <boxGeometry args={[1, 0.7, 2]} />
            <meshStandardMaterial color={snout} roughness={0.9} />
          </mesh>
        )),
      )}
      {/* rump, then the tail curling up off the back */}
      <mesh position={[0, Y + 0.15, 5.4]}>
        <boxGeometry args={[W - 0.2, 3.6, 2.4]} />
        <meshStandardMaterial color={color} roughness={0.85} />
      </mesh>
      <mesh position={[0, Y + 2.1, 6.5]} rotation={[0.6, 0, 0]}>
        <boxGeometry args={[0.85, 3, 0.85]} />
        <meshStandardMaterial color={color} roughness={0.85} />
      </mesh>
    </group>
  );
};

const COWL = "#23252b";
/** Bat-cowl: helmet over the head with white eye slits and two tall ears; chin and mouth stay bare. */
export const BatCowl = () => (
  <group>
    <Lid w={8.6} y={HEAD_TOP + 0.16} color={COWL} roughness={0.55} />
    {/* back + both sides run full depth; the face (index 1) is a shorter brow so the mouth shows */}
    <Band w={8.6} h={5.4} y={1.5} color={COWL} roughness={0.55} only={[0, 2, 3]} />
    <Band w={8.6} h={4.6} y={1.9} color={COWL} roughness={0.55} only={[1]} />
    {/* eye slits, just proud of the brow (they replace the eyes, which the cowl now hides) */}
    {[-1.8, 1.8].map((x) => (
      <mesh key={x} position={[x, 0.6, -4.36]} rotation={[0, Math.PI, 0]}>
        <planeGeometry args={[1.7, 0.95]} />
        <meshStandardMaterial color="#e8f6ff" emissive="#cfe9f7" emissiveIntensity={0.35} />
      </mesh>
    ))}
    {/* ears: two tapered stacks, above the head so solid boxes are fine */}
    {[-2.4, 2.4].map((x) => (
      <group key={x} position={[x, 0, 0.6]}>
        <mesh position={[0, 5.1, 0]}>
          <boxGeometry args={[1.2, 2, 1.3]} />
          <meshStandardMaterial color={COWL} roughness={0.55} />
        </mesh>
        <mesh position={[0, 6.8, 0]}>
          <boxGeometry args={[0.7, 1.9, 0.8]} />
          <meshStandardMaterial color={COWL} roughness={0.55} />
        </mesh>
      </group>
    ))}
  </group>
);

const HELM = "#33191a";
const FLAME_OUT = "#ff4d1a";
const FLAME_MID = "#ff9f1c";
const FLAME_TIP = "#ffe9a8";

/**
 * Flame helmet: the same closed helm as the bat-cowl — full crown, brow down over the eyes, chin
 * bare — in scorched iron, with a glowing visor and a little flame burning off the crown instead of
 * ears. Earned by beating the arcade's Lava Run, which is where the colours come from.
 *
 * The flame is four boxes narrowing to a tip plus two short licks off the sides: enough to read as
 * fire in a room built out of cubes, and cheap enough to wear on every peer in a busy lobby. Like
 * the toque and the cowl, every piece of it sits above HEAD_TOP, so solid boxes are safe from the
 * first-person camera inside the head.
 */
export const FlameHelm = () => (
  <group>
    <Lid w={8.6} y={HEAD_TOP + 0.16} color={HELM} roughness={0.5} />
    <Band w={8.6} h={5.4} y={1.5} color={HELM} roughness={0.5} only={[0, 2, 3]} />
    <Band w={8.6} h={4.6} y={1.9} color={HELM} roughness={0.5} only={[1]} />
    {/* visor slits, lit like embers — they replace the eyes, which the helm hides */}
    {[-1.8, 1.8].map((x) => (
      <mesh key={x} position={[x, 0.6, -4.36]} rotation={[0, Math.PI, 0]}>
        <planeGeometry args={[1.7, 0.95]} />
        <meshStandardMaterial color="#ffb347" emissive="#ff6a12" emissiveIntensity={0.9} />
      </mesh>
    ))}
    {/* the flame, tapering up off the crown */}
    <mesh position={[0, 5.7, 0]}>
      <boxGeometry args={[3.6, 2.8, 3.6]} />
      <meshStandardMaterial color={FLAME_OUT} emissive={FLAME_OUT} emissiveIntensity={0.55} roughness={0.4} />
    </mesh>
    <mesh position={[0, 7.7, 0]} rotation={[0, 0.5, 0]}>
      <boxGeometry args={[2.3, 2.2, 2.3]} />
      <meshStandardMaterial color={FLAME_MID} emissive={FLAME_MID} emissiveIntensity={0.6} roughness={0.4} />
    </mesh>
    <mesh position={[0, 9.3, 0]} rotation={[0, 0.9, 0]}>
      <boxGeometry args={[1.2, 1.6, 1.2]} />
      <meshStandardMaterial color={FLAME_TIP} emissive={FLAME_TIP} emissiveIntensity={0.7} roughness={0.4} />
    </mesh>
    {/* two shorter licks either side, so the fire is not one neat column */}
    {[-1, 1].map((s) => (
      <mesh key={s} position={[s * 2.1, 5.9, 0.2]} rotation={[0, 0, s * -0.32]}>
        <boxGeometry args={[1.1, 2.2, 1.5]} />
        <meshStandardMaterial color={FLAME_OUT} emissive={FLAME_OUT} emissiveIntensity={0.5} roughness={0.45} />
      </mesh>
    ))}
  </group>
);

const LINCOLN = "#2f6b3a";
const FEATHER = "#d1495b";

/**
 * Robinhood cap: Lincoln green, brim turned up at the front, the crown drawn back into a point with
 * a red feather off the side. Earned by shooting a round on the bow range.
 *
 * The point leans back rather than standing up, which is the whole silhouette — a cap with a
 * straight spike on it reads as a garden gnome.
 */
export const RobinCap = () => (
  <group>
    <Lid w={8.4} y={HEAD_TOP + 0.3} color={LINCOLN} roughness={0.9} />
    <Band w={8.4} h={3.4} y={HEAD_TOP - 1.4} color={LINCOLN} roughness={0.9} />
    {/* brim, a touch proud of the crown all the way round, then turned up across the front */}
    <Band w={9} h={1.3} y={1.5} color={darken(LINCOLN)} />
    <mesh position={[0, 2.4, -4.55]} rotation={[0.4, 0, 0]}>
      <boxGeometry args={[8.8, 2.1, 0.7]} />
      <meshStandardMaterial color={darken(LINCOLN)} roughness={0.9} />
    </mesh>
    {/* the point, swept off the back of the crown */}
    <mesh position={[0, HEAD_TOP + 1.5, 1.7]} rotation={[0.55, 0, 0]}>
      <boxGeometry args={[3.2, 2.6, 3.2]} />
      <meshStandardMaterial color={LINCOLN} roughness={0.9} />
    </mesh>
    <mesh position={[0, HEAD_TOP + 2.7, 3.5]} rotation={[0.8, 0, 0]}>
      <boxGeometry args={[1.7, 2.2, 1.7]} />
      <meshStandardMaterial color={LINCOLN} roughness={0.9} />
    </mesh>
    {/* feather, tucked into the brim on the left and swept up */}
    <mesh position={[-2.5, HEAD_TOP + 2.4, 1]} rotation={[0.3, 0, -0.45]}>
      <boxGeometry args={[0.4, 5, 1.1]} />
      <meshStandardMaterial color={FEATHER} roughness={0.8} />
    </mesh>
    <mesh position={[-3.2, HEAD_TOP + 4.1, 1.4]} rotation={[0.3, 0, -0.65]}>
      <boxGeometry args={[0.35, 1.8, 0.8]} />
      <meshStandardMaterial color={darken(FEATHER, 0.8)} roughness={0.8} />
    </mesh>
  </group>
);

const MASK = "#14161c";
const MASK_TRIM = "#48f0ff";

/**
 * The Gunslinger: a ski mask, the whole head wrapped in dark knit with two eye holes and a mouth
 * hole cut in it, banded in the gun range's own cyan. Earned by shooting a round at the range — it
 * kept the id "surfgod" from the game that used to hang in that arm, because an id is what a player
 * owns, and a rename is not a reason to take someone's hat away.
 *
 * The holes are planes in the wearer's skin tone sitting a hair in front of the mask, not gaps: the
 * head cube underneath is 8 wide and the mask band is 8.3, so anything cut out of the mask would
 * show the head's own painted-on face through it, which is a face wearing a mask over its face.
 */
export const GunslingerMask = ({ tone }: { tone: string }) => (
  <group>
    <Lid w={8.3} y={HEAD_TOP + 0.14} color={MASK} roughness={0.85} />
    <Band w={8.3} h={8.2} y={0.05} color={MASK} roughness={0.85} />
    {/* eye holes, with the eyes redrawn on top of the skin showing through */}
    {[-1.8, 1.8].map((x) => (
      <group key={x}>
        <mesh position={[x, 0.6, -4.2]} rotation={[0, Math.PI, 0]}>
          <planeGeometry args={[2.3, 1.5]} />
          <meshStandardMaterial color={tone} roughness={0.9} />
        </mesh>
        <mesh position={[x, 0.5, -4.24]} rotation={[0, Math.PI, 0]}>
          <planeGeometry args={[1.2, 1.1]} />
          <meshStandardMaterial color="#111111" />
        </mesh>
      </group>
    ))}
    {/* mouth hole */}
    <mesh position={[0, -2.1, -4.2]} rotation={[0, Math.PI, 0]}>
      <planeGeometry args={[2.8, 1.4]} />
      <meshStandardMaterial color={tone} roughness={0.9} />
    </mesh>
    <mesh position={[0, -2.3, -4.24]} rotation={[0, Math.PI, 0]}>
      <planeGeometry args={[2, 0.5]} />
      <meshStandardMaterial color="#7a3b2e" />
    </mesh>
    {/* the cyan band across the brow, and a stripe over the crown — the range's own colour */}
    <Band w={8.34} h={0.8} y={2.5} color={MASK_TRIM} roughness={0.6} />
    <mesh position={[0, HEAD_TOP + 0.16, 0]} rotation={[-Math.PI / 2, 0, 0]}>
      <planeGeometry args={[1.6, 8.3]} />
      <meshStandardMaterial color={MASK_TRIM} roughness={0.6} />
    </mesh>
  </group>
);

/** Whatever is on this character's head. One place, so the rig, the preview and the
 *  Hall of Fame trophies can never drift apart when a hat is added. */
export const HatMesh = ({ skin }: { skin: AvatarSkin }) =>
  skin.hat === "beanie" ? (
    <Beanie color={skin.hatColor} />
  ) : skin.hat === "chef" ? (
    <ChefHat />
  ) : skin.hat === "batman" ? (
    <BatCowl />
  ) : skin.hat === "weenie" ? (
    <WeenieHat color={skin.hatColor} />
  ) : skin.hat === "flame" ? (
    <FlameHelm />
  ) : skin.hat === "robin" ? (
    <RobinCap />
  ) : skin.hat === "surfgod" ? (
    <GunslingerMask tone={skin.tone} />
  ) : null;

/** Static full-body character in a given outfit — feet at y=0, ~32.5 tall, faces -z.
 *  Used by the builder preview and the Hall of Fame trophies.
 *  `seated`: legs swing straight forward at the hip (blocky lego-sit) — hips stay at y=12,
 *  so to sit someone on a surface, put the surface at y 12 (× your scale). */
export const AvatarFigure = ({
  skin,
  seated = false,
  detail = "full",
  maps,
}: {
  skin: AvatarSkin;
  seated?: boolean;
  detail?: "full" | "low";
  maps?: AvatarMaps;
}) =>
  detail === "low" ? (
    // distant-trophy version: ~8 boxes, no face/pixel details (invisible at small scale anyway)
    <group>
      <mesh position={[0, 28.5, 0]}>
        <boxGeometry args={[8, 8, 8]} />
        <meshStandardMaterial color={skin.tone} />
      </mesh>
      {/* headwear reduced to its silhouette — that's all that reads at trophy scale */}
      {skin.hat === "beanie" && (
        <mesh position={[0, 33.2, 0]}>
          <boxGeometry args={[8.5, 2.2, 8.5]} />
          <meshStandardMaterial color={skin.hatColor} />
        </mesh>
      )}
      {skin.hat === "chef" && (
        <>
          <mesh position={[0, 32.4, 0]}>
            <boxGeometry args={[8.5, 1.8, 8.5]} />
            <meshStandardMaterial color={TOQUE} />
          </mesh>
          <mesh position={[0, 35.5, 0]}>
            <boxGeometry args={[9.2, 4.6, 9.2]} />
            <meshStandardMaterial color={TOQUE} />
          </mesh>
        </>
      )}
      {skin.hat === "batman" && (
        <>
          <mesh position={[0, 30, 0]}>
            <boxGeometry args={[8.6, 5.4, 8.6]} />
            <meshStandardMaterial color={COWL} />
          </mesh>
          {[-2.4, 2.4].map((x) => (
            <mesh key={x} position={[x, 34.5, 0.6]}>
              <boxGeometry args={[1.2, 4, 1.3]} />
              <meshStandardMaterial color={COWL} />
            </mesh>
          ))}
        </>
      )}
      {skin.hat === "robin" && (
        <>
          {/* crown plus the swept point — the cap's whole outline at trophy scale */}
          <mesh position={[0, 31.1, 0]}>
            <boxGeometry args={[8.4, 3.4, 8.4]} />
            <meshStandardMaterial color={LINCOLN} />
          </mesh>
          <mesh position={[0, 34, 1.7]} rotation={[0.55, 0, 0]}>
            <boxGeometry args={[3.2, 3.6, 3.2]} />
            <meshStandardMaterial color={LINCOLN} />
          </mesh>
        </>
      )}
      {skin.hat === "surfgod" && (
        <>
          {/* the mask is the head at this scale — dark cube, cyan band */}
          <mesh position={[0, 28.5, 0]}>
            <boxGeometry args={[8.3, 8.2, 8.3]} />
            <meshStandardMaterial color={MASK} />
          </mesh>
          <mesh position={[0, 31, 0]}>
            <boxGeometry args={[8.36, 0.8, 8.36]} />
            <meshStandardMaterial color={MASK_TRIM} />
          </mesh>
        </>
      )}
      {skin.hat === "flame" && (
        <>
          {/* helm plus the flame's column — the fire is the whole silhouette at this scale */}
          <mesh position={[0, 30, 0]}>
            <boxGeometry args={[8.6, 5.4, 8.6]} />
            <meshStandardMaterial color={HELM} />
          </mesh>
          <mesh position={[0, 34.2, 0]}>
            <boxGeometry args={[3.6, 2.8, 3.6]} />
            <meshStandardMaterial color={FLAME_OUT} emissive={FLAME_OUT} emissiveIntensity={0.5} />
          </mesh>
          <mesh position={[0, 36.5, 0]}>
            <boxGeometry args={[2, 3.4, 2]} />
            <meshStandardMaterial color={FLAME_MID} emissive={FLAME_MID} emissiveIntensity={0.5} />
          </mesh>
        </>
      )}
      {skin.hat === "weenie" && (
        <>
          {/* body, head and ears — the long-dog silhouette is all that reads at trophy scale */}
          <mesh position={[0, 34.6, 0.6]}>
            <boxGeometry args={[4.2, 4, 10.4]} />
            <meshStandardMaterial color={skin.hatColor} />
          </mesh>
          <mesh position={[0, 36.1, -6]}>
            <boxGeometry args={[3.7, 3.5, 3.4]} />
            <meshStandardMaterial color={skin.hatColor} />
          </mesh>
          {[-2.15, 2.15].map((x) => (
            <mesh key={x} position={[x, 34.95, -6]}>
              <boxGeometry args={[1, 4.4, 2.8]} />
              <meshStandardMaterial color={darken(skin.hatColor, 0.6)} />
            </mesh>
          ))}
        </>
      )}
      {skin.shades && (
        <mesh position={[0, 29.6, -4.06]} rotation={[0, Math.PI, 0]}>
          <planeGeometry args={[7.7, 1.9]} />
          <meshStandardMaterial color="#0a0a0a" />
        </mesh>
      )}
      {wearsMiniShades(skin) && (
        // at trophy scale the tiny lenses collapse to one dark stub just under the eyes
        <mesh position={[0, 28.5 + MINI_Y, -4.06]} rotation={[0, Math.PI, 0]}>
          <planeGeometry args={[3.4, 0.8]} />
          <meshStandardMaterial color={MINI_FRAME} />
        </mesh>
      )}
      {skin.cig && (
        // at trophy scale only the lit tip carries; the paper is a single stub
        <group position={[1.5, 26.45, -4.12]} rotation={[-0.42, 0, 0.1]}>
          <mesh position={[0, 0, -1.2]}>
            <boxGeometry args={[0.36, 0.36, 2.4]} />
            <meshStandardMaterial color="#f4f1e8" />
          </mesh>
          <mesh position={[0, 0, -2.6]}>
            <boxGeometry args={[0.32, 0.32, 0.4]} />
            <meshStandardMaterial color="#ff6a2a" emissive="#ff4d0d" emissiveIntensity={2.2} />
          </mesh>
        </group>
      )}
      <mesh position={[0, 18, 2]}>
        <boxGeometry args={[skin.top === "hoodie" ? 9.6 : 9, 12, skin.top === "hoodie" ? 4.2 : 3.6]} />
        <meshStandardMaterial color={skin.top === "hawaiian" ? "#d1495b" : skin.top === "bikini" ? skin.tone : skin.topColor} />
      </mesh>
      {skin.top === "hoodie" && (
        <mesh position={[0, 25, 3.5]}>
          <boxGeometry args={[8.8, 3.6, 3.4]} />
          <meshStandardMaterial color={darken(skin.topColor, 0.78)} />
        </mesh>
      )}
      {skin.top === "jersey" && (
        // bare shoulders are what makes a vest read as a vest, even this far away
        <>
          {[-3.85, 3.85].map((x) => (
            <mesh key={x} position={[x, 23.1, 2]}>
              <boxGeometry args={[1.5, 2.2, 3.7]} />
              <meshStandardMaterial color={skin.tone} />
            </mesh>
          ))}
        </>
      )}
      {skin.top === "bikini" && (
        <mesh position={[0, 21, 2]}>
          <boxGeometry args={[9.2, 2.4, 3.8]} />
          <meshStandardMaterial color={skin.topColor} />
        </mesh>
      )}
      {[-2.4, 2.4].map((x) => (
        <group key={x} position={[x, 12, 2]} rotation={seated ? [Math.PI / 2, 0, 0] : [0, 0, 0]}>
          {skin.legs === "shorts" || skin.legs === "bikini" || skin.legs === "beach" ? (
            <>
              <mesh position={[0, skin.legs === "bikini" ? -1.2 : -2.2, 0]}>
                <boxGeometry args={[4.1, skin.legs === "bikini" ? 2.4 : 4.4, 4.1]} />
                <meshStandardMaterial color={skin.legs === "beach" ? "#d1495b" : skin.legsColor} />
              </mesh>
              <mesh position={[0, -8, 0]}>
                <boxGeometry args={[3.4, 8, 3.4]} />
                <meshStandardMaterial color={skin.tone} />
              </mesh>
              {skin.legs === "beach" && (
                <mesh position={[0, -11.6, -0.4]}>
                  <boxGeometry args={[3.8, 0.8, 5]} />
                  <meshStandardMaterial color="#8a5a2b" />
                </mesh>
              )}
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
      <HatMesh skin={skin} />
      {skin.shades && <MemeShades />}
      {wearsMiniShades(skin) && <MiniShades />}
      {skin.cig && <Cigarette />}
    </group>
    <TorsoMesh skin={skin} maps={maps} />
    {[-2.4, 2.4].map((x) => (
      <group key={x} position={[x, 12, 2]} rotation={seated ? [Math.PI / 2, 0, 0] : [0, 0, 0]}>
        <LegMeshes skin={skin} maps={maps} />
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

/**
 * Speech bubble above a peer's head. Same canvas trick as NamePlate (occludes properly, costs one
 * texture) but wrapped to a few lines with a tail pointing down at the speaker.
 *
 * Unlike NamePlate, the text here changes with every message, so the old texture is disposed on
 * change — otherwise a chatty room would leak a canvas per line.
 */
const BUBBLE_W = 320;
const BUBBLE_PAD = 18;
const BUBBLE_LINE = 30;
const BUBBLE_MAX_LINES = 3;

export const ChatBubble = ({ text, width = 13, mirrored = false }: { text: string; width?: number; mirrored?: boolean }) => {
  const tex = useMemo(() => {
    if (typeof document === "undefined") return null;
    const measure = document.createElement("canvas").getContext("2d");
    if (!measure) return null;
    const font = "600 26px Arial, sans-serif";
    measure.font = font;

    // greedy wrap, then hard-truncate so one very long word can't run off the bubble
    const lines: string[] = [];
    let line = "";
    for (const word of text.split(" ")) {
      const next = line ? `${line} ${word}` : word;
      if (measure.measureText(next).width > BUBBLE_W - BUBBLE_PAD * 2 && line) {
        lines.push(line);
        line = word;
        if (lines.length === BUBBLE_MAX_LINES) break;
      } else line = next;
    }
    if (lines.length < BUBBLE_MAX_LINES && line) lines.push(line);

    const tail = 16;
    const body = lines.length * BUBBLE_LINE + BUBBLE_PAD * 2;
    const c = document.createElement("canvas");
    c.width = BUBBLE_W;
    c.height = body + tail;
    const ctx = c.getContext("2d");
    if (!ctx) return null;

    ctx.fillStyle = "rgba(0,0,0,0.78)";
    ctx.strokeStyle = "rgba(78,194,226,0.6)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(4, 4, BUBBLE_W - 8, body - 8, 16);
    ctx.fill();
    ctx.stroke();
    // tail
    ctx.beginPath();
    ctx.moveTo(BUBBLE_W / 2 - 13, body - 10);
    ctx.lineTo(BUBBLE_W / 2, body + tail - 6);
    ctx.lineTo(BUBBLE_W / 2 + 13, body - 10);
    ctx.closePath();
    ctx.fillStyle = "rgba(0,0,0,0.78)";
    ctx.fill();

    ctx.fillStyle = "#ffffff";
    ctx.font = font;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    lines.forEach((l, i) => ctx.fillText(l, BUBBLE_W / 2, BUBBLE_PAD + BUBBLE_LINE * (i + 0.5), BUBBLE_W - BUBBLE_PAD * 2));

    const t = new CanvasTexture(c);
    t.colorSpace = SRGBColorSpace;
    return t;
  }, [text]);

  useEffect(() => () => tex?.dispose(), [tex]);

  if (!tex) return null;
  return (
    // `mirrored` pre-flips the text so it reads the right way round in a reflection — a mirror pass
    // reverses left-to-right, and the local player's bubble is only ever seen in one. The negative
    // scale flips the winding too, hence DoubleSide.
    <mesh scale={mirrored ? [-1, 1, 1] : [1, 1, 1]}>
      <planeGeometry args={[width, (width * tex.image.height) / tex.image.width]} />
      <meshBasicMaterial map={tex} transparent depthWrite={false} side={mirrored ? DoubleSide : FrontSide} />
    </mesh>
  );
};

/**
 * Third-person avatar for other people in the room. Identical wardrobe pieces and identical
 * joint positions to AvatarFigure — it lives next to it so a redesign touches both at once —
 * but the arms and legs swing. A remote player gliding around with stiff legs reads as a bug,
 * and the walk cycle is most of what sells presence.
 *
 * `swing` is advanced by the caller from the peer's apparent speed (see RemotePlayers.tsx), so
 * the cycle stays in step with how fast they are really moving without the wire ever carrying it.
 * The caller also decays it toward zero when they stop, which settles the limbs into a stand.
 */
export const WalkingAvatar = ({
  skin,
  swing,
  carrying,
  maps,
}: {
  skin: AvatarSkin;
  swing: RefObject<number>;
  /** holding the basketball: the right arm tucks up and forward instead of swinging */
  carrying?: RefObject<boolean>;
  maps?: AvatarMaps;
}) => {
  const legL = useRef<Group>(null);
  const legR = useRef<Group>(null);
  const armL = useRef<Group>(null);
  const armR = useRef<Group>(null);

  useFrame(() => {
    const a = Math.sin(swing.current) * 0.7;
    if (legL.current) legL.current.rotation.x = a;
    if (legR.current) legR.current.rotation.x = -a;
    const hold = carrying?.current ? 1 : 0;
    // arms counter-swing the legs; the right one lifts and holds when carrying the ball
    if (armL.current) armL.current.rotation.x = -a * 0.8;
    if (armR.current) armR.current.rotation.x = -a * 0.8 * (1 - hold) - hold * 1.35;
  });

  return (
    <group>
      <group position={[0, 28.5, 0]}>
        <mesh castShadow>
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
        <HatMesh skin={skin} />
        {skin.shades && <MemeShades />}
        {wearsMiniShades(skin) && <MiniShades />}
        {skin.cig && <Cigarette />}
      </group>
      <TorsoMesh skin={skin} maps={maps} />
      <group ref={legL} position={[-2.4, 12, 2]}>
        <LegMeshes skin={skin} maps={maps} />
      </group>
      <group ref={legR} position={[2.4, 12, 2]}>
        <LegMeshes skin={skin} maps={maps} />
      </group>
      <group ref={armL} position={[-6.6, 23, 1]} rotation={[0, 0, 0.12]}>
        <mesh position={[0, -6, 0]} castShadow>
          <boxGeometry args={[2.8, 12, 2.8]} />
          <meshStandardMaterial color={skin.tone} />
        </mesh>
      </group>
      <group ref={armR} position={[6.6, 23, 1]} rotation={[0, 0, -0.12]}>
        <mesh position={[0, -6, 0]} castShadow>
          <boxGeometry args={[2.8, 12, 2.8]} />
          <meshStandardMaterial color={skin.tone} />
        </mesh>
      </group>
    </group>
  );
};
