import { useBox, usePlane } from "@react-three/cannon";
import { RoundedBox, useGLTF, useTexture } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { CanvasTexture, Group, Mesh, MeshStandardMaterial, Object3D, RepeatWrapping, SRGBColorSpace, Vector2, Vector3 } from "three";
import { DOOR_W, DOOR_X, HALF, ROOM, TRAP, TRAP_POS, WALL_H } from "../lib/bedroom";
import { GROUND_MAT } from "../lib/collision";
import { playerPos } from "../lib/input";
import { registerInteractable } from "../lib/interact";
import { getViewing, player, startAction } from "../lib/player";
import { getEditing, openCharacterEditor } from "../lib/profile";
import { completeQuest, questAvailable } from "../lib/quests";
import { loadLeaderboard, scoreTexture } from "../lib/score";
import { useDisco } from "../lib/disco";
import { Mirror, MirrorFace, SharedMirror } from "./Mirror";
import { loadHof, useHof } from "../lib/hof";
import { playSfx } from "../lib/sfx";
import { bump } from "../lib/stats";
import StatsPoster from "./StatsPoster";
import { AvatarFigure, hawaiianTexture, NamePlate } from "./avatarPieces";
import EasyButton from "./EasyButton";
import { useDayNight } from "../lib/daynight";
import { useQuality } from "../lib/quality";
import { MoodBulb, MoodPoint } from "./MoodLights";
import MoodSwitch from "./MoodSwitch";

/**
 * Bedroom shell. Orientation (standing in the doorway looking into the room, i.e. facing -z):
 *   left wall  = -x  → window + shutters, centred
 *   far wall   = -z  → window + shutters, centred
 *   right wall = +x  → mirrored sliding closet across most of the wall
 *   near wall  = +z  → the entry door sits in the right-hand corner (see Door.tsx / DOOR_X)
 * Ceiling fan in the middle, four recessed can lights in a square.
 */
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
    material: GROUND_MAT, // no bounce and no drag under the player; the ball still uses the world default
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

// four panels leaving a real hole at the trapdoor
const Ceiling = () => {
  const [tx, tz] = TRAP_POS;
  const [tw, td] = TRAP;
  const half = ROOM / 2;
  const panels: [number, number, number, number][] = [
    [(-half + (tx - tw / 2)) / 2, 0, tx - tw / 2 + half, ROOM],
    [(half + (tx + tw / 2)) / 2, 0, half - (tx + tw / 2), ROOM],
    [tx, (-half + (tz - td / 2)) / 2, tw, tz - td / 2 + half],
    [tx, (half + (tz + td / 2)) / 2, tw, half - (tz + td / 2)],
  ];
  return (
    <>
      {panels.map(([x, z, w, d], i) => (
        <mesh key={i} position={[x, WALL_H, z]} rotation={[Math.PI / 2, 0, 0]}>
          <planeGeometry args={[w, d]} />
          <meshStandardMaterial color={CEILING_COLOR} roughness={1} />
        </mesh>
      ))}
    </>
  );
};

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
  const [ref] = usePlane<Mesh>(() => ({ type: "Static", position, rotation, material: GROUND_MAT })); // see GROUND_MAT: slide along walls, don't stick or bounce off them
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
/** Where Aria naps at night: on the bed's green throw. Keep in sync with the bed +
 *  throw constants in Furniture.tsx (hardcoded to avoid a Room↔Furniture import cycle). */
const CAT_BED_WORLD = { x: -78.5, y: 17.4, z: 53 };

const Cat = ({ position }: { position: [number, number, number] }) => {
  const { scene } = useGLTF("/models/cat.glb");
  const body = useRef<Group>(null);
  const { night } = useDayNight();
  // this wall group has no rotation, so world → perch-local is a plain subtraction
  const bedLocal: [number, number, number] = [
    CAT_BED_WORLD.x - PERCH_X,
    CAT_BED_WORLD.y - (WALL_H / 2 + SILL_TOP + 0.8),
    CAT_BED_WORLD.z - (-HALF + SILL_FRONT + PERCH_D / 2 - 1),
  ];
  const spot = night ? bedLocal : position;
  useEffect(
    () =>
      registerInteractable({
        id: "cat",
        position: night ? new Vector3(CAT_BED_WORLD.x, 0, CAT_BED_WORLD.z) : new Vector3(PERCH_X, 0, -HALF + SILL_FRONT + PERCH_D / 2),
        radius: 30,
        anchor: () =>
          night
            ? new Vector3(CAT_BED_WORLD.x, CAT_BED_WORLD.y + 9, CAT_BED_WORLD.z)
            : new Vector3(PERCH_X, WALL_H / 2 + SILL_TOP + 9, -HALF + SILL_FRONT + PERCH_D / 2),
        label: () => (player.action || !questAvailable("pet") ? null : "pet Aria"),
        onUse: () => {
          if (startAction("pet")) {
            playSfx("purr");
            bump("pets");
            setTimeout(() => completeQuest("pet"), 1200);
          }
        },
      }),
    [night],
  );
  useFrame((state) => {
    // purr wiggle while being petted
    if (!body.current) return;
    const petting = player.action === "pet";
    body.current.position.y = spot[1] + (petting ? Math.abs(Math.sin(state.clock.elapsedTime * 14)) * 0.35 : 0);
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
  return <primitive ref={body} object={cat} position={spot} rotation={[0, night ? 2.4 : 0.6, 0]} scale={7.5} />;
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
      <group position={[0, 0, 0.65]}>
        <Mirror width={MIRROR_W} height={MIRROR_H} res={q.mirrorRes} />
      </group>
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

const DresserAndTv = () => {
  // the TV screen shows the live leaderboards — Top Hoopers + Top Weenies (texture lives in lib/score.ts)
  useEffect(() => {
    void loadLeaderboard();
  }, []);
  return (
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
      {/* the "dave yo" easy button on the dresser's free end, next to the TV */}
      <EasyButton position={[DRESSER_X + TV_W / 2 + 4.8, -WALL_H / 2 + DRESSER_H, TV_Z]} world={[DRESSER_X + TV_W / 2 + 4.8, DRESSER_H, -HALF + TV_Z]} />
      {/* TV: slim bezel + screen, standing on the dresser on two V-shaped feet */}
      <group position={[DRESSER_X, TV_Y, TV_Z]}>
        <mesh>
          <boxGeometry args={[TV_W, TV_H, 1.4]} />
          <meshStandardMaterial color="#0c0c0e" roughness={0.4} metalness={0.3} />
        </mesh>
        <mesh position={[0, 0, 0.75]}>
          <planeGeometry args={[TV_W - 1.2, TV_H - 1.2]} />
          {scoreTexture ? (
            <meshStandardMaterial map={scoreTexture} emissive="#ffffff" emissiveMap={scoreTexture} emissiveIntensity={0.6} roughness={0.25} />
          ) : (
            <meshStandardMaterial color="#07101c" emissive="#1c3e6e" emissiveIntensity={0.5} roughness={0.25} />
          )}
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
};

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
// Left and right mirror doors slide over the fixed middle panel. Behind the right door:
// a wardrobe (your character's fits — E opens the character editor). Behind the left:
// stadium seating. The interior has its own recessed ceiling lights.
const CLOSET_W = ROOM * 0.62; // ends before the desk in the -z corner (desk reaches z≈-70; closet now spans ±62)
const CLOSET_H = WALL_H - 8; // runs to the floor (the baseboard is cut out behind it)
const PANELS = 3;
const PANEL_W = CLOSET_W / PANELS;
const CLOSET_D = 62; // interior depth, recessed INTO the wall (the wall has a cutout) — deep enough for 16 stadium tiers
const DOOR_Z = 1.5; // the sliding doors run just proud of the wall face, like the old mirror

/** door state — module scope so the interactables and the frame loop share it */
const closetDoors = { left: false, right: false };
// reactive mirror of the door state, so the interior (hangers, stadium, lights) only mounts when visible
let doorSnap = { left: false, right: false };
const doorListeners = new Set<() => void>();
const setDoor = (side: "left" | "right", open: boolean) => {
  if (closetDoors[side] === open) return;
  closetDoors[side] = open;
  doorSnap = { left: closetDoors.left, right: closetDoors.right };
  doorListeners.forEach((l) => l());
};
const subscribeDoors = (l: () => void) => {
  doorListeners.add(l);
  return () => {
    doorListeners.delete(l);
  };
};
const useClosetDoors = () =>
  useSyncExternalStore(
    subscribeDoors,
    () => doorSnap,
    () => doorSnap,
  );
/** stays true for `ms` after `on` goes false — lets the door slide shut before the contents unmount */
const useLingering = (on: boolean, ms = 1300) => {
  const [shown, setShown] = useState(on);
  useEffect(() => {
    const t = setTimeout(() => setShown(on), on ? 0 : ms);
    return () => clearTimeout(t);
  }, [on, ms]);
  return shown || on;
};

/**
 * One pane of the closet's mirror wall. The real panes all read the single reflection pass of the
 * <SharedMirror> around them; `fake` renders a cheap glossy stand-in instead (only during the disco).
 */
const MirrorPanel = ({ fake }: { fake?: boolean }) =>
  fake ? (
    <mesh>
      <planeGeometry args={[PANEL_W, CLOSET_H - 2]} />
      <meshStandardMaterial color="#cfd6dd" metalness={1} roughness={0.08} />
    </mesh>
  ) : (
    <MirrorFace width={PANEL_W} height={CLOSET_H - 2} />
  );

const PanelFrame = () => (
  <group position={[0, 0, 0.35]}>
    {[
      [-PANEL_W / 2 + 0.6, 0, 1.2, CLOSET_H - 2],
      [PANEL_W / 2 - 0.6, 0, 1.2, CLOSET_H - 2],
      [0, CLOSET_H / 2 - 1.4, PANEL_W - 1.5, 1.2],
      [0, -CLOSET_H / 2 + 1.4, PANEL_W - 1.5, 1.2],
    ].map(([fx, fy, fw, fh], j) => (
      <mesh key={j} position={[fx, fy, 0]}>
        <boxGeometry args={[fw, fh, 0.6]} />
        <meshStandardMaterial color="#c9c9c9" metalness={0.8} roughness={0.35} />
      </mesh>
    ))}
  </group>
);

/** Six hangers — shirts and pants matching the character builder's outfits. */
const HANGER_ITEMS = [
  { kind: "shirt", color: "#3b82f6", haw: false },
  { kind: "pants", color: "#1f2937", haw: false },
  { kind: "shirt", color: "#d1495b", haw: true },
  { kind: "pants", color: "#701a75", haw: false },
  { kind: "shirt", color: "#eab308", haw: false },
  { kind: "pants", color: "#1f5d3a", haw: false },
];

const HangerMaterial = ({ color, haw }: { color: string; haw: boolean }) =>
  haw && hawaiianTexture ? <meshStandardMaterial map={hawaiianTexture} roughness={0.7} /> : <meshStandardMaterial color={color} roughness={0.7} />;

const ClothesRack = () => (
  <group>
    {/* rail */}
    <mesh position={[0, CLOSET_H / 2 - 7, CLOSET_D - 6.5]} rotation={[0, 0, Math.PI / 2]}>
      <cylinderGeometry args={[0.4, 0.4, PANEL_W - 6, 10]} />
      <meshStandardMaterial color="#c9c9c9" metalness={0.8} roughness={0.3} />
    </mesh>
    {HANGER_ITEMS.map((it, i) => (
      <group key={i} position={[-15 + i * 6, CLOSET_H / 2 - 7, CLOSET_D - 6.5]} rotation={[0, 0, ((i % 3) - 1) * 0.04]}>
        {/* hook + wooden shoulder bar */}
        <mesh position={[0, -0.9, 0]}>
          <cylinderGeometry args={[0.12, 0.12, 1.8, 6]} />
          <meshStandardMaterial color="#b9b9bd" metalness={0.8} roughness={0.3} />
        </mesh>
        <mesh position={[0, -2, 0]}>
          <boxGeometry args={[5, 0.5, 0.5]} />
          <meshStandardMaterial color="#8a6b4a" roughness={0.7} />
        </mesh>
        {it.kind === "shirt" ? (
          <group position={[0, -5.6, 0]}>
            <mesh>
              <boxGeometry args={[6.2, 6.6, 0.9]} />
              <HangerMaterial color={it.color} haw={it.haw} />
            </mesh>
            <mesh position={[-3.7, 2, 0]} rotation={[0, 0, 0.5]}>
              <boxGeometry args={[2.6, 2.2, 0.85]} />
              <HangerMaterial color={it.color} haw={it.haw} />
            </mesh>
            <mesh position={[3.7, 2, 0]} rotation={[0, 0, -0.5]}>
              <boxGeometry args={[2.6, 2.2, 0.85]} />
              <HangerMaterial color={it.color} haw={it.haw} />
            </mesh>
          </group>
        ) : (
          <group position={[0, -2.7, 0]}>
            <mesh position={[0, -0.4, 0]}>
              <boxGeometry args={[4.6, 0.9, 0.85]} />
              <HangerMaterial color={it.color} haw={false} />
            </mesh>
            {[-1.25, 1.25].map((lx) => (
              <mesh key={lx} position={[lx, -5.2, 0]}>
                <boxGeometry args={[1.9, 8.8, 0.8]} />
                <HangerMaterial color={it.color} haw={false} />
              </mesh>
            ))}
          </group>
        )}
      </group>
    ))}
  </group>
);

/** Simple all-black tiered stadium steps behind the left door — the trophy risers.
 *  16 tiers; the lower rise keeps the top rows + trophies under the closet ceiling. */
const TIERS = 16;
const TIER_RISE = 2.6;
const TIER_PITCH = 3.1;
const Bleachers = () => (
  <group>
    {Array.from({ length: TIERS }, (_, t) => (
      <group key={t} position={[0, -CLOSET_H / 2 + TIER_RISE / 2 + t * TIER_RISE, CLOSET_D - 2.2 - t * TIER_PITCH]}>
        <mesh>
          <boxGeometry args={[PANEL_W - 4, TIER_RISE, TIER_PITCH]} />
          <meshStandardMaterial color="#17181c" roughness={0.75} />
        </mesh>
        {/* subtle lighter tread on top of each step */}
        <mesh position={[0, TIER_RISE / 2 + 0.06, 0]}>
          <boxGeometry args={[PANEL_W - 4, 0.12, TIER_PITCH]} />
          <meshStandardMaterial color="#26282d" roughness={0.6} />
        </mesh>
      </group>
    ))}
  </group>
);

/** Gold-on-walnut plaque above the stands: how you earn a spot. */
const HofPlaque = () => {
  const tex = useMemo(() => {
    if (typeof document === "undefined") return null;
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 160;
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#2a2118";
    ctx.fillRect(0, 0, 512, 160);
    ctx.strokeStyle = "#d4af37";
    ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, 496, 144);
    ctx.lineWidth = 2;
    ctx.strokeRect(18, 18, 476, 124);
    ctx.fillStyle = "#d4af37";
    ctx.font = '800 44px Georgia, "Times New Roman", serif';
    ctx.textAlign = "center";
    ctx.fillText("HALL OF FAME", 256, 70);
    ctx.fillStyle = "#e8dcc2";
    ctx.font = '400 22px Georgia, "Times New Roman", serif';
    ctx.fillText("Complete Every Quest to Earn Your Place", 256, 116);
    const t = new CanvasTexture(c);
    t.colorSpace = SRGBColorSpace;
    return t;
  }, []);
  if (!tex) return null;
  return (
    <group position={[0, 19.8, 42]}>
      {/* backing board */}
      <mesh position={[0, 0, -0.35]}>
        <boxGeometry args={[31.5, 10.8, 0.6]} />
        <meshStandardMaterial color="#1b1410" roughness={0.7} />
      </mesh>
      <mesh>
        <planeGeometry args={[30, 9.4]} />
        <meshStandardMaterial map={tex} emissive="#ffffff" emissiveMap={tex} emissiveIntensity={0.25} roughness={0.5} />
      </mesh>
    </group>
  );
};

/** Hall of Fame: everyone who finished all the quests, as trophies on golden pedestals —
 *  six per tier, filling the black stadium steps from the front. Name floats above each. */
const HOF_SCALE = 0.2;
const hofRay = new Vector2(0, 0);

const HallOfFame = () => {
  const inductees = useHof();
  const g = useRef<Group>(null);
  const [aimed, setAimed] = useState<string | null>(null);
  const aimedRef = useRef<string | null>(null);
  const lastRay = useRef(0);
  const get = useThree((s) => s.get);
  useEffect(() => {
    void loadHof();
  }, []);
  useFrame(() => {
    if (!g.current) return;
    // the whole trophy crowd disappears when the player is nowhere near the closet
    const near = Math.hypot(playerPos.x - HALF, playerPos.z) < 140;
    g.current.visible = near;
    // the name plate belongs to whichever trophy the crosshair is directly on. A recursive raycast
    // over the whole crowd is the priciest thing in this room's frame, and ten times a second is
    // plenty for a label that follows where you look.
    const now = performance.now();
    if (near && now - lastRay.current < 100) return;
    lastRay.current = now;
    let id: string | null = null;
    if (near) {
      const { raycaster, camera } = get();
      raycaster.setFromCamera(hofRay, camera);
      let o: Object3D | null = raycaster.intersectObject(g.current, true)[0]?.object ?? null;
      while (o && !o.name.startsWith("hof:")) o = o.parent;
      if (o) id = o.name.slice(4);
    }
    if (id !== aimedRef.current) {
      aimedRef.current = id;
      setAimed(id);
    }
  });
  return (
    <group ref={g}>
      {inductees.slice(0, TIERS * 6).map((e, i) => {
        const row = Math.floor(i / 6);
        const spot = i % 6;
        const x = -PANEL_W / 2 + 5 + spot * ((PANEL_W - 10) / 5);
        const y = -CLOSET_H / 2 + TIER_RISE / 2 + row * TIER_RISE + TIER_RISE / 2 + 0.12; // on the step tread
        const z = CLOSET_D - 2.2 - row * TIER_PITCH;
        return (
          <group key={e.clientId} name={`hof:${e.clientId}`} position={[x, y, z]}>
            {/* golden pedestal */}
            <mesh position={[0, 0.25, 0]}>
              <cylinderGeometry args={[1.5, 1.8, 0.5, 16]} />
              <meshStandardMaterial color="#d4af37" metalness={0.7} roughness={0.3} />
            </mesh>
            {/* the character, exactly as they dressed it — full detail, same as the whiteboard cards */}
            <group position={[0, 0.5, 0]} scale={HOF_SCALE} rotation={[0, Math.PI, 0]}>
              <AvatarFigure skin={e.skin} />
            </group>
            {/* one big name plate, only on the trophy you're looking at */}
            {aimed === e.clientId && (
              <group position={[0, 0.5 + 32.5 * HOF_SCALE + 2, 0]}>
                <NamePlate text={e.name} sub={new Date(e.at).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })} width={8} />
              </group>
            )}
          </group>
        );
      })}
    </group>
  );
};

const ClosetInterior = () => {
  const doors = useClosetDoors();
  const wardrobeVisible = useLingering(doors.right);
  const stadiumVisible = useLingering(doors.left);
  return (
    <group>
      {/* shell: back, floor, ceiling, end caps, section dividers */}
      <mesh position={[0, 0, 0.4]}>
        <boxGeometry args={[CLOSET_W, CLOSET_H, 0.8]} />
        <meshStandardMaterial color="#1b1c20" roughness={0.8} />
      </mesh>
      <mesh position={[0, -CLOSET_H / 2 + 0.4, CLOSET_D / 2]}>
        <boxGeometry args={[CLOSET_W, 0.8, CLOSET_D]} />
        <meshStandardMaterial color="#232428" roughness={0.8} />
      </mesh>
      <mesh position={[0, CLOSET_H / 2 - 0.4, CLOSET_D / 2]}>
        <boxGeometry args={[CLOSET_W, 0.8, CLOSET_D]} />
        <meshStandardMaterial color="#1b1c20" roughness={0.8} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * (CLOSET_W / 2 + 1), 0, (CLOSET_D + 2.4) / 2]}>
          <boxGeometry args={[2, CLOSET_H, CLOSET_D + 2.4]} />
          <meshStandardMaterial color={TRIM_COLOR} roughness={0.6} />
        </mesh>
      ))}
      {[-1, 1].map((s) => (
        <mesh key={`d${s}`} position={[s * (PANEL_W / 2), 0, CLOSET_D / 2]}>
          <boxGeometry args={[1, CLOSET_H, CLOSET_D]} />
          <meshStandardMaterial color="#1b1c20" roughness={0.8} />
        </mesh>
      ))}
      {/* recessed lights on the closet ceiling: a row near the doors and a row deep over the stadium */}
      {[-PANEL_W, 0, PANEL_W].map((x) => (
        <MoodBulb key={x} position={[x, CLOSET_H / 2 - 0.9, CLOSET_D - 6]}>
          <cylinderGeometry args={[1.8, 1.8, 0.4, 16]} />
        </MoodBulb>
      ))}
      {[14, 36].map((z) =>
        [0, PANEL_W].map((x) => (
          <MoodBulb key={`deep${x}-${z}`} position={[x, CLOSET_H / 2 - 0.9, z]}>
            <cylinderGeometry args={[1.8, 1.8, 0.4, 16]} />
          </MoodBulb>
        )),
      )}
      {/* interior lights + contents only exist while their door is open (plus a linger for the
        closing slide) — a shut closet costs almost nothing */}
      {wardrobeVisible && <MoodPoint position={[-PANEL_W, CLOSET_H / 2 - 4, CLOSET_D - 6]} intensity={14} />}
      {stadiumVisible && (
        <>
          <MoodPoint position={[PANEL_W, CLOSET_H / 2 - 4, 14]} intensity={16} />
          <MoodPoint position={[PANEL_W, CLOSET_H / 2 - 4, 38]} intensity={16} />
        </>
      )}
      {/* the wardrobe bay is shallow — its own back wall, so only the stadium runs deep */}
      <mesh position={[-PANEL_W, 0, CLOSET_D - 14]}>
        <boxGeometry args={[PANEL_W, CLOSET_H, 0.8]} />
        <meshStandardMaterial color="#1b1c20" roughness={0.8} />
      </mesh>
      {/* wardrobe behind the right door (viewer-right = wall-local -x), stadium behind the left */}
      {wardrobeVisible && (
        <group position={[-PANEL_W, 0, 0]}>
          <ClothesRack />
        </group>
      )}
      {stadiumVisible && (
        <group position={[PANEL_W, 0, 0]}>
          <Bleachers />
          <HallOfFame />
          <HofPlaque />
        </group>
      )}
    </group>
  );
};

const Closet = () => {
  const q = useQuality();
  const disco = useDisco(); // during the party the closet drops its reflection passes entirely
  const leftRef = useRef<Group>(null);
  const rightRef = useRef<Group>(null);
  const wasEditing = useRef(false);
  useEffect(() => {
    const busy = () => !!(player.held || player.action || getViewing());
    const unLeft = registerInteractable({
      id: "closet-left",
      position: new Vector3(HALF - 10, 0, PANEL_W),
      radius: 44,
      anchor: () => new Vector3(HALF - 6, CLOSET_H - 14, PANEL_W),
      label: () => (busy() || !questAvailable("hof") ? null : closetDoors.left ? "close the closet" : "open the closet"),
      onUse: () => {
        setDoor("left", !closetDoors.left);
        playSfx("slide");
        if (closetDoors.left) {
          bump("closetOpens");
          completeQuest("hof"); // peeking at the stadium checks the quest
        }
      },
    });
    const unRight = registerInteractable({
      id: "closet-right",
      position: new Vector3(HALF - 10, 0, -PANEL_W),
      radius: 44,
      anchor: () => new Vector3(HALF - 6, CLOSET_H - 14, -PANEL_W),
      label: () => (busy() ? null : closetDoors.right ? "change your fit" : "open your wardrobe"),
      short: () => "wardrobe",
      onUse: () => {
        if (!closetDoors.right) {
          setDoor("right", true);
          playSfx("slide");
          bump("closetOpens");
        } else openCharacterEditor();
      },
    });
    return () => {
      unLeft();
      unRight();
    };
  }, []);
  useFrame((_, dt) => {
    // the wardrobe door closes itself when you finish dressing, or when you leave the area;
    // the left door is a manual toggle and stays how you left it
    const editing = getEditing();
    if (wasEditing.current && !editing && closetDoors.right) {
      setDoor("right", false);
      playSfx("slide");
    }
    wasEditing.current = editing;
    const k = Math.min(1, dt * 3.5);
    if (leftRef.current) {
      const target = closetDoors.left ? PANEL_W * 0.08 : PANEL_W;
      leftRef.current.position.x += (target - leftRef.current.position.x) * k;
    }
    if (rightRef.current) {
      const target = closetDoors.right ? -PANEL_W * 0.08 : -PANEL_W;
      rightRef.current.position.x += (target - rightRef.current.position.x) * k;
    }
  });
  return (
    <group position={[0, -WALL_H / 2 + CLOSET_H / 2, 0]}>
      {/* track / header over the front */}
      <mesh position={[0, CLOSET_H / 2 + 1, DOOR_Z]}>
        <boxGeometry args={[CLOSET_W + 6, 2.4, 3]} />
        <meshStandardMaterial color={TRIM_COLOR} roughness={0.6} />
      </mesh>
      {/* interior sits behind the wall plane (recessed) */}
      <group position={[0, 0, -CLOSET_D]}>
        <ClosetInterior />
      </group>
      {/* one reflection for all three panes: the doors sit 0.9 in front of the middle panel's plane,
          close enough that nobody can see the parallax. Off during the disco (the panes go fake). */}
      <SharedMirror width={PANEL_W * 3} height={CLOSET_H - 2} res={q.mirrorRes} position={[0, 0, DOOR_Z - 0.9]} enabled={!disco}>
        {/* fixed middle panel on the recessed track */}
        <group position={[0, 0, DOOR_Z - 0.9]}>
          <MirrorPanel fake={disco} />
          <PanelFrame />
        </group>
        {/* sliding doors on the front track */}
        <group ref={leftRef} position={[PANEL_W, 0, DOOR_Z]}>
          <MirrorPanel fake={disco} />
          <PanelFrame />
        </group>
        <group ref={rightRef} position={[-PANEL_W, 0, DOOR_Z]}>
          <MirrorPanel fake={disco} />
          <PanelFrame />
        </group>
      </SharedMirror>
    </group>
  );
};

// Physics for the closet so the ball bounces off the (closed) doors, flush with the wall.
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
        <MoodBulb position={[0, -0.7, 0]}>
          <cylinderGeometry args={[3, 3, 0.3, 24]} />
        </MoodBulb>
        {/* physically-based units: with linear decay, ~45 cd gives a warm, evenly lit room; the mood switch dims / tints it */}
        <MoodPoint position={[0, -3, 0]} intensity={45} />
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
      {/* mood-lighting switch just left of the mirror (toward the window), at hand height */}
      <MoodSwitch x={(WIN_W / 2 + HALF) / 2 - MIRROR_W / 2 - MIRROR_BORDER - 6} />
    </Wall>
    {/* right wall (+x): mirrored closet */}
    <Wall
      position={[HALF, WALL_H / 2, 0]}
      rotation={[0, -Math.PI / 2, 0]}
      cutout={[0, -WALL_H / 2 + CLOSET_H / 2, CLOSET_W, CLOSET_H]}
      baseboardGap={[0, CLOSET_W + 4]}
    >
      <Closet />
      {/* stats poster on the free stretch between the closet and the door-side corner (wall-local +x = world +z) */}
      <StatsPoster x={81} />
    </Wall>
    <ClosetBody />
    {/* near wall (+z): entry door lives here, placed by the page via <Door /> */}
    <Wall position={[0, WALL_H / 2, HALF]} rotation={[0, Math.PI, 0]} baseboardGap={[-DOOR_X, DOOR_W + 4.8]} />
    {/* corner blocks: slightly taller/prouder posts so the four baseboard runs meet cleanly */}
    {[-1, 1].map((sx) =>
      [-1, 1].map((sz) => (
        <mesh key={`bb${sx}${sz}`} position={[sx * (HALF - 0.8), (BASEBOARD + 0.5) / 2, sz * (HALF - 0.8)]}>
          <boxGeometry args={[2, BASEBOARD + 0.5, 2]} />
          <meshStandardMaterial color={TRIM_COLOR} roughness={0.6} />
        </mesh>
      )),
    )}
    <RecessedLights />
  </>
);

export default Room;
