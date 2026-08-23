import { useBox, usePlane } from "@react-three/cannon";
import { MeshReflectorMaterial, RoundedBox, useGLTF, useTexture } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { Group, Mesh, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace, Vector3 } from "three";
import { registerInteractable } from "../lib/interact";
import { player, startAction } from "../lib/player";
import { completeQuest } from "../lib/quests";
import { useDayNight } from "../lib/daynight";
import { useQuality } from "../lib/quality";

/**
 * Bedroom shell. Orientation (standing in the doorway looking into the room, i.e. facing -z):
 *   left wall  = -x  → window + shutters, centred
 *   far wall   = -z  → window + shutters, centred
 *   right wall = +x  → mirrored sliding closet across most of the wall
 *   near wall  = +z  → the entry door sits in the right-hand corner (see Door.tsx / DOOR_X)
 * Ceiling fan in the middle, four recessed can lights in a square.
 */
export const ROOM = 200;
export const WALL_H = 60;
export const HALF = ROOM / 2;
export const DOOR_X = 70; // entry door centre along the +z wall
export const DOOR_W = 25; // door slab width
const BASEBOARD = 4;
const CROWN = 3.5; // crown molding height

const WALL_COLOR = "#bcd3e6"; // light blue
const TRIM_COLOR = "#f4eee4";
const CEILING_COLOR = "#ffffff";

// ---------- floor / ceiling / walls ----------
const Floor = () => {
  const q = useQuality();
  const [ref] = usePlane<Mesh>(() => ({
    type: "Static",
    rotation: [-Math.PI / 2, 0, 0],
  }));
  const wood = useTexture(`/textures/room/wood_${q.tex}.jpg`, (t) => {
    t.wrapS = t.wrapT = RepeatWrapping;
    t.repeat.set(ROOM / 100, ROOM / 100);
    t.colorSpace = SRGBColorSpace;
    t.anisotropy = q.tier === "low" ? 2 : 8;
  });
  return (
    <mesh ref={ref} receiveShadow>
      <planeGeometry args={[ROOM, ROOM]} />
      <meshStandardMaterial map={wood} roughness={0.5} metalness={0.05} />
    </mesh>
  );
};

const Ceiling = () => (
  <mesh position={[0, WALL_H, 0]} rotation={[Math.PI / 2, 0, 0]}>
    <planeGeometry args={[ROOM, ROOM]} />
    <meshStandardMaterial color={CEILING_COLOR} roughness={1} />
  </mesh>
);

interface WallProps {
  position: [number, number, number];
  rotation: [number, number, number];
  /** rectangular opening in wall-local space [x, y, w, h] (e.g. a window) */
  cutout?: [number, number, number, number];
  /** skip the baseboard across this span [centre x, width] (e.g. behind a floor-to-ceiling closet) */
  baseboardGap?: [number, number];
  children?: React.ReactNode; // decorations in wall-local space (x along the wall, y up, +z into the room)
}

const wallMat = <meshStandardMaterial color={WALL_COLOR} roughness={0.95} />;

const Wall = ({ position, rotation, cutout, baseboardGap, children }: WallProps) => {
  // the physics plane is invisible; the visible wall is one plane, or four panels around the cutout
  const [ref] = usePlane<Mesh>(() => ({ type: "Static", position, rotation }));
  const panels: [number, number, number, number][] = cutout
    ? (() => {
        const [cx, cy, cw, ch] = cutout;
        const l = cx - cw / 2,
          r = cx + cw / 2,
          b = cy - ch / 2,
          t = cy + ch / 2;
        return [
          [(-ROOM / 2 + l) / 2, 0, l + ROOM / 2, WALL_H], // left of the opening
          [(ROOM / 2 + r) / 2, 0, ROOM / 2 - r, WALL_H], // right
          [cx, (t + WALL_H / 2) / 2, cw, WALL_H / 2 - t], // above
          [cx, (b - WALL_H / 2) / 2, cw, b + WALL_H / 2], // below
        ];
      })()
    : [[0, 0, ROOM, WALL_H]];
  return (
    <>
      <mesh ref={ref} name="wall" visible={false}>
        <planeGeometry args={[ROOM, WALL_H]} />
      </mesh>
      <group position={position} rotation={rotation}>
        {panels.map(([x, y, w, h], i) => (
          <mesh key={i} position={[x, y, 0]} receiveShadow>
            <planeGeometry args={[w, h]} />
            {wallMat}
          </mesh>
        ))}
        {(baseboardGap
          ? [
              [(-ROOM / 2 + (baseboardGap[0] - baseboardGap[1] / 2)) / 2, baseboardGap[0] - baseboardGap[1] / 2 + ROOM / 2],
              [(ROOM / 2 + (baseboardGap[0] + baseboardGap[1] / 2)) / 2, ROOM / 2 - (baseboardGap[0] + baseboardGap[1] / 2)],
            ]
          : [[0, ROOM]]
        ).map(([x, w], i) => (
          <mesh key={i} position={[x, -WALL_H / 2 + BASEBOARD / 2, 0.6]}>
            <boxGeometry args={[w, BASEBOARD, 1.2]} />
            <meshStandardMaterial color={TRIM_COLOR} roughness={0.6} />
          </mesh>
        ))}
        {/* crown molding: a cove profile along the top — flat band on the wall, an angled cove, and a lip on the ceiling */}
        <mesh position={[0, WALL_H / 2 - CROWN / 2, 0.5]}>
          <boxGeometry args={[ROOM, CROWN, 1]} />
          <meshStandardMaterial color="#ffffff" roughness={0.6} />
        </mesh>
        <mesh position={[0, WALL_H / 2 - CROWN / 2 + 0.4, 1.6]} rotation={[Math.PI / 4, 0, 0]}>
          <boxGeometry args={[ROOM, CROWN * 0.9, 0.8]} />
          <meshStandardMaterial color="#ffffff" roughness={0.6} />
        </mesh>
        <mesh position={[0, WALL_H / 2 - 0.4, CROWN / 2 + 0.8]}>
          <boxGeometry args={[ROOM, 0.8, CROWN]} />
          <meshStandardMaterial color="#ffffff" roughness={0.6} />
        </mesh>
        {children}
      </group>
    </>
  );
};

// ---------- window with shutters (wall-local space, wall centre is the origin) ----------
const WIN_W = 56;
const WIN_H = 34;
const WIN_Y = 4; // centre height relative to wall centre (wall centre is WALL_H/2 = 30 → window centre at 34)

/**
 * Plantation shutter: a frame with louvers. Open louvers sit edge-on so you can see through them.
 * `swing` hinges the whole panel on its outer edge and folds it back against the wall.
 */
const Shutter = ({ x, open, swing = 0 }: { x: number; open: boolean; swing?: number }) => {
  const w = WIN_W / 2 - 1;
  const slats = 9;
  return (
    <group position={[x + (Math.sign(x) * (WIN_W / 2 - 1)) / 2, WIN_Y, 1.2]} rotation={[0, swing, 0]}>
      <group position={[(-Math.sign(x) * (WIN_W / 2 - 1)) / 2, 0, 0]}>
        {/* frame: four rails around an open middle */}
        {[
          [0, WIN_H / 2 - 1, w, 2],
          [0, -WIN_H / 2 + 1, w, 2],
          [-w / 2 + 1, 0, 2, WIN_H],
          [w / 2 - 1, 0, 2, WIN_H],
        ].map(([fx, fy, fw, fh], i) => (
          <mesh key={i} position={[fx, fy, 0]}>
            <boxGeometry args={[fw, fh, 1]} />
            <meshStandardMaterial color="#fbfaf6" roughness={0.7} />
          </mesh>
        ))}
        {Array.from({ length: slats }, (_, i) => (
          <mesh key={i} position={[0, -WIN_H / 2 + 2.5 + (i * (WIN_H - 5)) / (slats - 1), 0.2]} rotation={[open ? Math.PI / 2 - 0.12 : 0.5, 0, 0]}>
            <boxGeometry args={[w - 4, 2.6, 0.4]} />
            <meshStandardMaterial color="#ece8de" roughness={0.6} />
          </mesh>
        ))}
      </group>
    </group>
  );
};

/** Outdoor view placed behind the wall; a single backdrop plane with a sky/lawn image, lit by its own emissive. */
const Outside = () => {
  const { night } = useDayNight();
  const [day, dark] = useTexture(["/textures/room/outside.jpg", "/textures/room/outside_night.jpg"], (ts) => {
    (Array.isArray(ts) ? ts : [ts]).forEach((t) => {
      t.colorSpace = SRGBColorSpace;
    });
  });
  const tex = night ? dark : day;
  return (
    <mesh position={[0, WIN_Y + 6, -46]}>
      <planeGeometry args={[180, 90]} />
      <meshStandardMaterial map={tex} emissive="#ffffff" emissiveMap={tex} emissiveIntensity={night ? 0.55 : 0.9} roughness={1} />
    </mesh>
  );
};

// ---------- cat perch: pillowy rectangular bed on a bracket shelf fixed to the sill molding (wall-local) ----------
const PERCH_W = 22;
const PERCH_D = 13;
const PERCH_T = 3.2;
const SILL_TOP = WIN_Y - WIN_H / 2 - 2.5 + 0.7; // top of the sill
const SILL_FRONT = 1.6 + 1.6; // front face of the sill
const PERCH_X = -WIN_W / 4;

const CatPerch = () => (
  <group position={[PERCH_X, SILL_TOP, SILL_FRONT]}>
    {/* shelf board */}
    <mesh position={[0, 0.4, PERCH_D / 2 - 1]}>
      <boxGeometry args={[PERCH_W - 3, 0.8, PERCH_D - 2]} />
      <meshStandardMaterial color={TRIM_COLOR} roughness={0.6} />
    </mesh>
    {/* angled support brackets under the board, screwed to the wall */}
    {[-1, 1].map((s) => (
      <mesh key={s} position={[s * (PERCH_W / 2 - 2), -3.2, 3.2]} rotation={[Math.PI / 4, 0, 0]}>
        <boxGeometry args={[1, 9.5, 1]} />
        <meshStandardMaterial color="#e8e4da" roughness={0.6} />
      </mesh>
    ))}
    {/* pillowy bolster rim around a recessed centre pad */}
    <group position={[0, 0.8, PERCH_D / 2 - 1]}>
      {(() => {
        const rim = 3; // bolster thickness
        const bolster = <meshStandardMaterial color="#c9bfae" roughness={1} />;
        return (
          <>
            {/* front / back bolsters */}
            {[-1, 1].map((s) => (
              <RoundedBox key={`fb${s}`} args={[PERCH_W, PERCH_T, rim]} radius={1} smoothness={4} position={[0, PERCH_T / 2, s * (PERCH_D / 2 - rim / 2)]}>
                {bolster}
              </RoundedBox>
            ))}
            {/* left / right bolsters */}
            {[-1, 1].map((s) => (
              <RoundedBox
                key={`lr${s}`}
                args={[rim, PERCH_T, PERCH_D - rim * 2 + 0.4]}
                radius={1}
                smoothness={4}
                position={[s * (PERCH_W / 2 - rim / 2), PERCH_T / 2, 0]}
              >
                {bolster}
              </RoundedBox>
            ))}
            {/* recessed quilted pad, well below the rim */}
            <RoundedBox args={[PERCH_W - rim * 2 + 0.6, 1, PERCH_D - rim * 2 + 0.6]} radius={0.3} smoothness={3} position={[0, 0.5, 0]}>
              <meshStandardMaterial color="#8f8472" roughness={1} />
            </RoundedBox>
            <Cat position={[0, 1, 0]} />
          </>
        );
      })()}
    </group>
  </group>
);

/**
 * "cat loaf" by Hiroyuki Kajiwara (poly.pizza, CC-BY 3.0), tinted as an orange tabby.
 * The model is ~1.5 m long in metres; scaled to sit in the perch.
 */
const Cat = ({ position }: { position: [number, number, number] }) => {
  const { scene } = useGLTF("/models/cat.glb");
  const body = useRef<Group>(null);
  useEffect(
    () =>
      registerInteractable({
        id: "cat",
        position: new Vector3(PERCH_X, 0, -HALF + SILL_FRONT + PERCH_D / 2),
        radius: 30,
        anchor: () => new Vector3(PERCH_X, WALL_H / 2 + SILL_TOP + 9, -HALF + SILL_FRONT + PERCH_D / 2),
        label: () => (player.action ? null : "pet Aria"),
        onUse: () => {
          if (startAction("pet")) setTimeout(() => completeQuest("pet"), 1200);
        },
      }),
    [],
  );
  useFrame((state) => {
    // purr wiggle while being petted
    if (!body.current) return;
    const petting = player.action === "pet";
    body.current.position.y = position[1] + (petting ? Math.abs(Math.sin(state.clock.elapsedTime * 14)) * 0.35 : 0);
  });
  const cat = useMemo(() => {
    const c = scene.clone(true);
    c.traverse((o) => {
      const m = o as Mesh;
      if (!m.isMesh) return;
      const mat = (m.material as MeshStandardMaterial).clone();
      mat.color.set("#e08a2e"); // orange tabby tint over the vertex colours
      mat.roughness = 0.95;
      m.material = mat;
      m.castShadow = true;
    });
    return c;
  }, [scene]);
  return <primitive object={cat} position={position} rotation={[0, 0.6, 0]} scale={7.5} />;
};
useGLTF.preload("/models/cat.glb");

/** collider for the perch, in world space on the far wall */
const CatPerchBody = () => {
  useBox(() => ({
    type: "Static",
    position: [PERCH_X, WALL_H / 2 + SILL_TOP + 0.4 + PERCH_T / 2, -HALF + SILL_FRONT + PERCH_D / 2 - 1],
    args: [PERCH_W + 2, PERCH_T + 0.8, PERCH_D + 1],
  }));
  return null;
};

const Window = ({ swingLeft = false }: { swingLeft?: boolean }) => (
  <group>
    <Outside />
    {swingLeft && <CatPerch />}
    {/* glass */}
    <mesh position={[0, WIN_Y, 0.3]}>
      <planeGeometry args={[WIN_W, WIN_H]} />
      <meshPhysicalMaterial color="#dfeeff" transparent opacity={0.18} roughness={0.05} metalness={0} />
    </mesh>
    {/* frame */}
    {[
      [0, WIN_Y + WIN_H / 2 + 1, WIN_W + 4, 2],
      [0, WIN_Y - WIN_H / 2 - 1, WIN_W + 4, 2],
      [-WIN_W / 2 - 1, WIN_Y, 2, WIN_H],
      [WIN_W / 2 + 1, WIN_Y, 2, WIN_H],
      [0, WIN_Y, 1.2, WIN_H], // centre mullion
    ].map(([x, y, w, h], i) => (
      <mesh key={i} position={[x, y, 0.8]}>
        <boxGeometry args={[w, h, 1.6]} />
        <meshStandardMaterial color={TRIM_COLOR} roughness={0.6} />
      </mesh>
    ))}
    {/* sill */}
    <mesh position={[0, WIN_Y - WIN_H / 2 - 2.5, 1.6]}>
      <boxGeometry args={[WIN_W + 8, 1.4, 3.2]} />
      <meshStandardMaterial color={TRIM_COLOR} roughness={0.6} />
    </mesh>
    <Shutter x={-WIN_W / 4} open={!swingLeft} swing={swingLeft ? -Math.PI * 0.55 : 0} />
    <Shutter x={WIN_W / 4} open />
  </group>
);

// ---------- tall wall mirror with a thick black frame (wall-local) ----------
const MIRROR_W = 18;
const MIRROR_H = WALL_H * (2 / 3);
const MIRROR_BORDER = 2;

const WallMirror = ({ x }: { x: number }) => {
  const q = useQuality();
  return (
    <group position={[x, 0, 0.6]}>
      <mesh>
        <boxGeometry args={[MIRROR_W + MIRROR_BORDER * 2, MIRROR_H + MIRROR_BORDER * 2, 1.2]} />
        <meshStandardMaterial color="#0f0f11" roughness={0.5} />
      </mesh>
      <mesh position={[0, 0, 0.65]}>
        <planeGeometry args={[MIRROR_W, MIRROR_H]} />
        {q.reflections ? (
          <MeshReflectorMaterial
            mirror={1}
            resolution={1024}
            blur={[0, 0]}
            mixBlur={0}
            mixStrength={1}
            depthScale={0}
            color="#ffffff"
            metalness={0.2}
            roughness={0.05}
          />
        ) : (
          <meshStandardMaterial color="#b9c3cc" metalness={0.9} roughness={0.15} />
        )}
      </mesh>
    </group>
  );
};

// ---------- black dresser + wall TV, far wall, from the left corner to the window (wall-local) ----------
const DRESSER_W = HALF - WIN_W / 2 - 6; // corner → window, minus small gaps
const DRESSER_H = 17;
const DRESSER_D = 15;
const DRESSER_X = -HALF + 2 + DRESSER_W / 2;
const TV_W = DRESSER_W * 0.72; // a bit narrower than the dresser
const TV_H = TV_W * 0.5625; // 16:9
const FOOT_H = 3.5; // V-foot height
const FOOT_SPREAD = 4; // half-length of the V along the dresser depth
const TV_Z = DRESSER_D / 2 + 0.5; // centred on the dresser top
const TV_Y = -WALL_H / 2 + DRESSER_H + FOOT_H + TV_H / 2;

const DresserAndTv = () => (
  <group>
    {/* dresser body */}
    <group position={[DRESSER_X, -WALL_H / 2 + DRESSER_H / 2, DRESSER_D / 2 + 0.5]}>
      <mesh castShadow>
        <boxGeometry args={[DRESSER_W, DRESSER_H, DRESSER_D]} />
        <meshStandardMaterial color="#121214" roughness={0.55} metalness={0.1} />
      </mesh>
      {/* 2 rows × 3 drawers with slim metal pulls on the front (+z into the room) */}
      {[0, 1].map((row) =>
        [0, 1, 2].map((col) => {
          const dw = DRESSER_W / 3 - 2;
          const dh = DRESSER_H / 2 - 2;
          const x = -DRESSER_W / 2 + DRESSER_W / 6 + col * (DRESSER_W / 3);
          const y = DRESSER_H / 4 - row * (DRESSER_H / 2);
          return (
            <group key={`${row}-${col}`} position={[x, y, DRESSER_D / 2 + 0.05]}>
              <mesh>
                <boxGeometry args={[dw, dh, 0.3]} />
                <meshStandardMaterial color="#1a1a1d" roughness={0.5} />
              </mesh>
              <mesh position={[0, 0, 0.5]}>
                <boxGeometry args={[dw * 0.4, 0.5, 0.6]} />
                <meshStandardMaterial color="#b9b9bd" metalness={0.8} roughness={0.3} />
              </mesh>
            </group>
          );
        }),
      )}
    </group>
    {/* TV: slim bezel + screen, standing on the dresser on two V-shaped feet */}
    <group position={[DRESSER_X, TV_Y, TV_Z]}>
      <mesh>
        <boxGeometry args={[TV_W, TV_H, 1.4]} />
        <meshStandardMaterial color="#0c0c0e" roughness={0.4} metalness={0.3} />
      </mesh>
      <mesh position={[0, 0, 0.75]}>
        <planeGeometry args={[TV_W - 1.2, TV_H - 1.2]} />
        <meshStandardMaterial color="#07101c" emissive="#1c3e6e" emissiveIntensity={0.5} roughness={0.25} />
      </mesh>
      {/* V feet: each is two bars meeting at the TV's bottom edge and spreading front/back onto the dresser */}
      {[-1, 1].map((s) => (
        <group key={s} position={[s * (TV_W / 2 - 9), -TV_H / 2, 0]}>
          {[-1, 1].map((d) => (
            <mesh key={d} position={[0, -FOOT_H / 2, (d * FOOT_SPREAD) / 2]} rotation={[-d * Math.atan2(FOOT_SPREAD, FOOT_H), 0, 0]}>
              <boxGeometry args={[1.6, Math.hypot(FOOT_H, FOOT_SPREAD), 1]} />
              <meshStandardMaterial color="#1a1a1d" metalness={0.6} roughness={0.35} />
            </mesh>
          ))}
          {/* rubber pads */}
          {[-1, 1].map((d) => (
            <mesh key={`p${d}`} position={[0, -FOOT_H + 0.2, d * FOOT_SPREAD]}>
              <boxGeometry args={[2.4, 0.4, 2]} />
              <meshStandardMaterial color="#0a0a0a" roughness={0.9} />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  </group>
);

// physics so the ball bounces off the dresser and TV (world space, far wall)
const DresserBodies = () => {
  useBox(() => ({
    type: "Static",
    position: [DRESSER_X, DRESSER_H / 2, -HALF + DRESSER_D / 2 + 0.5],
    args: [DRESSER_W, DRESSER_H, DRESSER_D],
  }));
  useBox(() => ({
    type: "Static",
    position: [DRESSER_X, WALL_H / 2 + TV_Y, -HALF + TV_Z],
    args: [TV_W, TV_H, 1.4],
  }));
  return null;
};

// ---------- mirrored sliding closet (wall-local) ----------
const CLOSET_W = ROOM * 0.72;
const CLOSET_H = WALL_H - 8; // runs to the floor (the baseboard is cut out behind it)
const PANELS = 3;

const Closet = () => {
  const q = useQuality();
  const panelW = CLOSET_W / PANELS;
  return (
    <group position={[0, -WALL_H / 2 + CLOSET_H / 2, 0]}>
      {/* track / header */}
      <mesh position={[0, CLOSET_H / 2 + 1, 1.5]}>
        <boxGeometry args={[CLOSET_W + 6, 2.4, 3]} />
        <meshStandardMaterial color={TRIM_COLOR} roughness={0.6} />
      </mesh>
      {/* one continuous mirror: a single reflection pass, no seams between panels */}
      <mesh position={[0, 0, 1.2]}>
        <planeGeometry args={[CLOSET_W, CLOSET_H - 2]} />
        {q.reflections ? (
          <MeshReflectorMaterial
            mirror={1}
            resolution={1024}
            blur={[0, 0]}
            mixBlur={0}
            mixStrength={1}
            depthScale={0}
            color="#ffffff"
            metalness={0.2}
            roughness={0.05}
          />
        ) : (
          <meshStandardMaterial color="#b9c3cc" metalness={0.9} roughness={0.15} />
        )}
      </mesh>
      {/* metal frames drawn over the mirror to suggest the sliding panels */}
      {Array.from({ length: PANELS }, (_, i) => {
        const x = -CLOSET_W / 2 + panelW / 2 + i * panelW;
        return (
          <group key={i} position={[x, 0, 1.3]}>
            {[
              [-panelW / 2 + 0.6, 0, 1.2, CLOSET_H - 2],
              [panelW / 2 - 0.6, 0, 1.2, CLOSET_H - 2],
              [0, CLOSET_H / 2 - 1.4, panelW - 1.5, 1.2],
              [0, -CLOSET_H / 2 + 1.4, panelW - 1.5, 1.2],
            ].map(([fx, fy, fw, fh], j) => (
              <mesh key={j} position={[fx, fy, 0.3]}>
                <boxGeometry args={[fw, fh, 0.6]} />
                <meshStandardMaterial color="#c9c9c9" metalness={0.8} roughness={0.35} />
              </mesh>
            ))}
          </group>
        );
      })}
    </group>
  );
};

// Physics for the closet so the ball bounces off the mirror plane slightly proud of the wall.
const ClosetBody = () => {
  useBox(() => ({
    type: "Static",
    position: [HALF - 1.5, CLOSET_H / 2, 0],
    args: [3, CLOSET_H, CLOSET_W],
  }));
  return null;
};

// ---------- recessed lights ----------
const CAN_OFFSET = ROOM / 4;
const CAN_POSITIONS: [number, number][] = [
  [-CAN_OFFSET, -CAN_OFFSET],
  [CAN_OFFSET, -CAN_OFFSET],
  [-CAN_OFFSET, CAN_OFFSET],
  [CAN_OFFSET, CAN_OFFSET],
];

const RecessedLights = () => (
  <>
    {CAN_POSITIONS.map(([x, z], i) => (
      <group key={i} position={[x, WALL_H, z]}>
        <mesh position={[0, -0.3, 0]}>
          <cylinderGeometry args={[4, 4, 0.6, 24]} />
          <meshStandardMaterial color="#e8e2d6" roughness={0.8} />
        </mesh>
        <mesh position={[0, -0.7, 0]}>
          <cylinderGeometry args={[3, 3, 0.3, 24]} />
          <meshStandardMaterial color="#fff4dc" emissive="#ffe7bd" emissiveIntensity={2} />
        </mesh>
        {/* physically-based units: with linear decay, ~45 cd gives a warm, evenly lit room */}
        <pointLight position={[0, -3, 0]} intensity={45} color="#ffe0b8" decay={1} />
      </group>
    ))}
  </>
);

// ---------- assemble ----------
const Room = () => (
  <>
    <Floor />
    <Ceiling />
    {/* far wall (-z): window, with the dresser + TV between the left corner and the window */}
    <Wall position={[0, WALL_H / 2, -HALF]} rotation={[0, 0, 0]} cutout={[0, WIN_Y, WIN_W, WIN_H]}>
      <Window swingLeft />
      <DresserAndTv />
    </Wall>
    <DresserBodies />
    <CatPerchBody />
    {/* left wall (-x): window */}
    <Wall position={[-HALF, WALL_H / 2, 0]} rotation={[0, Math.PI / 2, 0]} cutout={[0, WIN_Y, WIN_W, WIN_H]}>
      <Window />
      {/* mirror between the window and the far corner (wall-local +x is toward the far wall) */}
      <WallMirror x={(WIN_W / 2 + HALF) / 2} />
    </Wall>
    {/* right wall (+x): mirrored closet */}
    <Wall position={[HALF, WALL_H / 2, 0]} rotation={[0, -Math.PI / 2, 0]} baseboardGap={[0, CLOSET_W + 6]}>
      <Closet />
    </Wall>
    <ClosetBody />
    {/* near wall (+z): entry door lives here, placed by the page via <Door /> */}
    <Wall position={[0, WALL_H / 2, HALF]} rotation={[0, Math.PI, 0]} baseboardGap={[-DOOR_X, DOOR_W + 5.4]} />
    <RecessedLights />
  </>
);

export default Room;
