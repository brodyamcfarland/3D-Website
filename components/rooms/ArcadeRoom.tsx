import { useBox, usePlane } from "@react-three/cannon";
import { Mesh } from "three";
import Door from "../Door";
import GamePoster, { type PosterSpec } from "./GamePoster";
import ParkourCourse from "./ParkourCourse";
import {
  ARCADE_DOOR_X,
  ARCADE_LIGHT_Y,
  ARCADE_WALL_H,
  CROSS_HALF_X,
  CROSS_Z0,
  CROSS_Z1,
  STEM_HALF_X,
  STEM_Z0,
  TOWER_H,
} from "../../lib/arcade";
import { GROUND_MAT } from "../../lib/collision";
import type { RoomProps } from "../../lib/rooms";

/**
 * The arcade: a T-shaped hall. You come in at the middle of the crossbar and three wings lead off
 * it — parkour to the left, surf straight ahead down the stem, the bow range to the right.
 *
 * COLLIDERS. A cannon plane is an infinite half-space, not a panel, which decides the whole
 * approach here. Planes are fine for the four outer walls, the floor and the ceiling, because
 * everything they exclude is genuinely outside the building. But the crossbar's back wall and the
 * stem's two side walls are partial — a plane at the stem's mouth would seal the stem, and a plane
 * along the stem's side would swallow a whole wing — so those four are boxes. That is ten bodies
 * for the entire hall, which is the point: this room is the reason the code split exists, and a
 * collider per prop would hand back the frames it bought.
 *
 * LIGHT is the room's own rather than MoodPoint. The bedroom's lights follow the day/night cycle and
 * the mood switch, which is right for a room with windows and wrong for a windowless arcade — this
 * one is always night, and nearly everything you can see is a light source.
 */

const FLOOR = "#221c33";
const WALL = "#2a2340";
const CEIL = "#15101f";
const TRIM = "#3a2f5c";
const WALL_T = 4;

/** The opening left for the door in the near wall. Sized to the frame and no larger: the slab is
 *  25 x 47, its jambs put the casing's outer edge at +/-14.9, and the head casing tops out at 50.
 *  Any slack here reads as a gap of daylight around a closed door. */
const DOOR_GAP = 15; // half-width
const DOOR_OPEN_H = 50;

/** The tower shaft: the left wing, from the crossbar's far end to the stem's left wall. */
const TOWER_W = CROSS_HALF_X - STEM_HALF_X;
const TOWER_CX = -(CROSS_HALF_X + STEM_HALF_X) / 2;
const CEIL_T = 2;

const CROSS_W = CROSS_HALF_X * 2;
const CROSS_D = CROSS_Z1 - CROSS_Z0;
const CROSS_CZ = (CROSS_Z0 + CROSS_Z1) / 2;
const STEM_W = STEM_HALF_X * 2;
const STEM_D = CROSS_Z0 - STEM_Z0;
const STEM_CZ = (STEM_Z0 + CROSS_Z0) / 2;

/**
 * An outer boundary: one infinite static plane for the physics, plus a visible panel sized to the
 * stretch of wall it represents. GROUND_MAT is not optional — without it the player stands on the
 * world's default contact material, the ground probe's downward pull rebounds every step, and a
 * first-person camera reads that as jitter. Same fix the bedroom's floor and walls carry.
 */
const Bound = ({
  position,
  rotation,
  size,
  color,
  panelAt,
}: {
  position: [number, number, number];
  rotation: [number, number, number];
  size: [number, number];
  color: string;
  /** where to draw the visible panel, if not at the plane's own origin */
  panelAt?: [number, number, number];
}) => {
  usePlane(() => ({ type: "Static", position, rotation, material: GROUND_MAT }));
  return (
    <mesh position={panelAt ?? position} rotation={rotation} receiveShadow>
      <planeGeometry args={size} />
      <meshStandardMaterial color={color} roughness={0.85} />
    </mesh>
  );
};

/** A partial wall — one that cannot be a plane because a plane would seal off a wing. */
const WallBox = ({ position, args }: { position: [number, number, number]; args: [number, number, number] }) => {
  const [ref] = useBox<Mesh>(() => ({ type: "Static", position, args, material: GROUND_MAT }));
  return (
    <mesh ref={ref} receiveShadow>
      <boxGeometry args={args} />
      <meshStandardMaterial color={WALL} roughness={0.85} />
    </mesh>
  );
};

/** A lower ceiling, under the shaft's cap. A box because it has to stop somewhere. */
const CeilBox = ({ position, args }: { position: [number, number, number]; args: [number, number, number] }) => {
  const [ref] = useBox<Mesh>(() => ({ type: "Static", position, args, material: GROUND_MAT }));
  return (
    <mesh ref={ref}>
      <boxGeometry args={args} />
      <meshStandardMaterial color={CEIL} roughness={0.85} />
    </mesh>
  );
};

/** A neon strip. Emissive and unlit, so it holds its colour whatever the room is doing. */
const Strip = ({
  position,
  args,
  color,
  rotation,
}: {
  position: [number, number, number];
  args: [number, number, number];
  color: string;
  rotation?: [number, number, number];
}) => (
  <mesh position={position} rotation={rotation}>
    <boxGeometry args={args} />
    <meshStandardMaterial color={color} emissive={color} emissiveIntensity={2} toneMapped={false} />
  </mesh>
);

/**
 * One board per wing, planted where you arrive rather than hung on a distant wall. Two of these
 * describe games that are not built yet — which is deliberate: the sign is what tells you the wing
 * is a wing rather than an empty corner, and the rules do not change when the game lands.
 */
const PARKOUR_POSTER: PosterSpec = {
  title: "LAVA RUN",
  tagline: "climb the tower, don't fall",
  steps: [
    "Stand on the blue pad and press E to start the clock.",
    "Sprint. The gaps need a run-up — a standing jump will not reach.",
    "Follow the spiral up. Eighteen steps to the summit.",
    "Touch the lava and the run is over. Walk back to the pad.",
  ],
  scoring: "FASTEST TIME TO THE TOP",
  accent: "#ff8a3d",
};

const RANGE_POSTER: PosterSpec = {
  title: "BOW RANGE",
  tagline: "coming soon",
  steps: [
    "Take the bow from the rack at the shooting line.",
    "Hold to draw. The longer the draw, the flatter the arrow.",
    "Release to loose. Arrows drop over distance — aim high for the far targets.",
    "Rings score more toward the centre. Sixty seconds a round.",
  ],
  scoring: "HIGHEST SCORE IN A ROUND",
  accent: "#7cff6a",
};

const SURF_POSTER: PosterSpec = {
  title: "SURF",
  tagline: "coming soon",
  steps: [
    "Drop onto the ramp from the platform at the top.",
    "The ramps are frictionless — you will not stop, so do not try.",
    "Hold a strafe key and turn into it. That is what builds speed.",
    "Fall off and you restart from the top.",
  ],
  scoring: "FASTEST TIME DOWN",
  accent: "#48f0ff",
};

const ArcadeRoom = (_props: RoomProps) => (
  <>
    {/* ---------- floor and ceiling ----------
        One plane each does the physics for the whole T; the visible surfaces are two rectangles. */}
    {/* The physics floor is one infinite plane under the whole T, but the VISIBLE floor stops at the
        stem's wall line: everything left of that is the lava wing, and its floor is the lava. Two
        stacked planes would be a sheet hanging over a floor, which is exactly what it looked like. */}
    <Bound
      position={[0, 0, 0]}
      rotation={[-Math.PI / 2, 0, 0]}
      size={[CROSS_HALF_X + STEM_HALF_X, CROSS_D]}
      color={FLOOR}
      panelAt={[(CROSS_HALF_X - STEM_HALF_X) / 2, 0, CROSS_CZ]}
    />
    <mesh position={[0, 0.01, STEM_CZ]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
      <planeGeometry args={[STEM_W, STEM_D]} />
      <meshStandardMaterial color={FLOOR} roughness={0.85} />
    </mesh>
    {/* Ceilings are per region, because the left wing is a shaft. One infinite plane cannot be tall
        over the tower and low everywhere else, so the ultimate cap is a plane at TOWER_H and the
        lower ceilings are boxes under it. */}
    <Bound position={[0, TOWER_H, 0]} rotation={[Math.PI / 2, 0, 0]} size={[TOWER_W, CROSS_D]} color={CEIL} panelAt={[TOWER_CX, TOWER_H, CROSS_CZ]} />
    <CeilBox position={[(STEM_HALF_X + CROSS_HALF_X) / 2 - STEM_HALF_X, ARCADE_WALL_H, CROSS_CZ]} args={[CROSS_HALF_X + STEM_HALF_X, CEIL_T, CROSS_D]} />
    <CeilBox position={[0, ARCADE_WALL_H, STEM_CZ]} args={[STEM_W, CEIL_T, STEM_D]} />
    {/* the shaft's open side, above the crossbar's ceiling — otherwise you climb out of the tower
        and step onto the roof of the room next door */}
    <WallBox position={[-STEM_HALF_X, (ARCADE_WALL_H + TOWER_H) / 2, CROSS_CZ]} args={[WALL_T, TOWER_H - ARCADE_WALL_H, CROSS_D]} />

    {/* ---------- outer walls (planes) ---------- */}
    {/* near wall, with the door: drawn as two panels either side of the opening */}
    <Bound
      position={[0, ARCADE_WALL_H / 2, CROSS_Z1]}
      rotation={[0, Math.PI, 0]}
      size={[CROSS_HALF_X - DOOR_GAP, ARCADE_WALL_H]}
      color={WALL}
      panelAt={[-(CROSS_HALF_X + DOOR_GAP) / 2, ARCADE_WALL_H / 2, CROSS_Z1]}
    />
    <mesh position={[(CROSS_HALF_X + DOOR_GAP) / 2, ARCADE_WALL_H / 2, CROSS_Z1]} rotation={[0, Math.PI, 0]}>
      <planeGeometry args={[CROSS_HALF_X - DOOR_GAP, ARCADE_WALL_H]} />
      <meshStandardMaterial color={WALL} roughness={0.85} />
    </mesh>
    {/* lintel: fills the wall from the top of the head casing to the ceiling */}
    <mesh position={[0, (DOOR_OPEN_H + ARCADE_WALL_H) / 2, CROSS_Z1]} rotation={[0, Math.PI, 0]}>
      <planeGeometry args={[DOOR_GAP * 2, ARCADE_WALL_H - DOOR_OPEN_H]} />
      <meshStandardMaterial color={WALL} roughness={0.85} />
    </mesh>

    {/* crossbar ends */}
    <Bound
      position={[-CROSS_HALF_X, ARCADE_WALL_H / 2, 0]}
      rotation={[0, Math.PI / 2, 0]}
      size={[CROSS_D, ARCADE_WALL_H]}
      color={WALL}
      panelAt={[-CROSS_HALF_X, ARCADE_WALL_H / 2, CROSS_CZ]}
    />
    <Bound
      position={[CROSS_HALF_X, ARCADE_WALL_H / 2, 0]}
      rotation={[0, -Math.PI / 2, 0]}
      size={[CROSS_D, ARCADE_WALL_H]}
      color={WALL}
      panelAt={[CROSS_HALF_X, ARCADE_WALL_H / 2, CROSS_CZ]}
    />
    {/* The shaft's upper walls. The physics up here is already closed — the crossbar's left end and
        the near wall are infinite planes, and the boxes handle the rest — but the visible panels
        stop at ARCADE_WALL_H, so without these you look straight out of the tower above 190. */}
    <mesh position={[TOWER_CX, (ARCADE_WALL_H + TOWER_H) / 2, CROSS_Z1]} rotation={[0, Math.PI, 0]}>
      <planeGeometry args={[TOWER_W, TOWER_H - ARCADE_WALL_H]} />
      <meshStandardMaterial color={WALL} roughness={0.85} />
    </mesh>
    <mesh position={[-CROSS_HALF_X, (ARCADE_WALL_H + TOWER_H) / 2, CROSS_CZ]} rotation={[0, Math.PI / 2, 0]}>
      <planeGeometry args={[CROSS_D, TOWER_H - ARCADE_WALL_H]} />
      <meshStandardMaterial color={WALL} roughness={0.85} />
    </mesh>
    {/* and the inner face of the divider, seen from inside the shaft */}
    <mesh position={[-STEM_HALF_X - WALL_T / 2 - 0.1, (ARCADE_WALL_H + TOWER_H) / 2, CROSS_CZ]} rotation={[0, -Math.PI / 2, 0]}>
      <planeGeometry args={[CROSS_D, TOWER_H - ARCADE_WALL_H]} />
      <meshStandardMaterial color={WALL} roughness={0.85} />
    </mesh>

    {/* the stem's far end */}
    <Bound
      position={[0, ARCADE_WALL_H / 2, STEM_Z0]}
      rotation={[0, 0, 0]}
      size={[STEM_W, ARCADE_WALL_H]}
      color={WALL}
      panelAt={[0, ARCADE_WALL_H / 2, STEM_Z0]}
    />

    {/* ---------- partial walls (boxes — a plane here would seal a wing) ---------- */}
    {/* the crossbar's back wall, left and right of the stem's mouth */}
    {[-1, 1].map((s) => {
      const h = s < 0 ? TOWER_H : ARCADE_WALL_H; // the left one closes the tower shaft, so it is taller
      return (
        <WallBox
          key={`back${s}`}
          position={[(s * (CROSS_HALF_X + STEM_HALF_X)) / 2, h / 2, CROSS_Z0]}
          args={[CROSS_HALF_X - STEM_HALF_X, h, WALL_T]}
        />
      );
    })}
    {/* the stem's two sides */}
    {[-1, 1].map((s) => (
      <WallBox key={`stem${s}`} position={[s * STEM_HALF_X, ARCADE_WALL_H / 2, STEM_CZ]} args={[WALL_T, ARCADE_WALL_H, STEM_D]} />
    ))}

    {/* ---------- light ----------
        Overheads on pendants rather than at the ceiling: the hall is deliberately tall, and light
        thrown from 190 units up would never reach the floor. Linear decay, so intensity reads
        roughly as candela at a metre. */}
    {[-1, 1].map((s) => (
      <pointLight
        key={`cross${s}`}
        position={[(s * CROSS_HALF_X) / 1.6, ARCADE_LIGHT_Y, CROSS_CZ]}
        intensity={1100}
        distance={420}
        decay={1}
        color="#cfd8ff"
      />
    ))}
    <pointLight position={[0, ARCADE_LIGHT_Y, CROSS_CZ]} intensity={800} distance={360} decay={1} color="#cfd8ff" />
    {[-0.5, 0.15, 0.8].map((t) => (
      <pointLight
        key={`stemL${t}`}
        position={[0, ARCADE_LIGHT_Y, STEM_Z0 + STEM_D * (t + 0.5)]}
        intensity={900}
        distance={380}
        decay={1}
        color="#cfd8ff"
      />
    ))}
    {/* coloured washes low down, to give the floor some depth */}
    <pointLight position={[-CROSS_HALF_X / 2, 26, CROSS_CZ]} intensity={420} distance={260} decay={1} color="#ff4fd8" />
    <pointLight position={[CROSS_HALF_X / 2, 26, CROSS_CZ]} intensity={420} distance={260} decay={1} color="#48f0ff" />
    <hemisphereLight args={["#6a5aa0", "#1a1428", 0.5]} />

    {/* ---------- neon ----------
        Skirting at ankle height and a second line at head height, which is most of what makes a big
        dark hall read as a room rather than a void. */}
    <Strip position={[0, 2, CROSS_Z1 - 0.6]} args={[CROSS_W, 1.2, 0.5]} color="#ff4fd8" />
    <Strip position={[0, 34, CROSS_Z1 - 0.6]} args={[CROSS_W, 0.8, 0.4]} color="#48f0ff" />
    {[-1, 1].map((s) => (
      <Strip
        key={`ce${s}`}
        position={[s * (CROSS_HALF_X - 0.6), 2, CROSS_CZ]}
        args={[CROSS_D, 1.2, 0.5]}
        color="#48f0ff"
        rotation={[0, Math.PI / 2, 0]}
      />
    ))}
    {[-1, 1].map((s) => (
      <Strip
        key={`sw${s}`}
        position={[s * (STEM_HALF_X - 0.6), 2, STEM_CZ]}
        args={[STEM_D, 1.2, 0.5]}
        color="#ff4fd8"
        rotation={[0, Math.PI / 2, 0]}
      />
    ))}
    <Strip position={[0, 2, STEM_Z0 + 0.6]} args={[STEM_W, 1.2, 0.5]} color="#48f0ff" />

    {/* ceiling trim over the crossbar, so the hall has a top edge instead of fading out */}
    <mesh position={[(CROSS_HALF_X - STEM_HALF_X) / 2, ARCADE_WALL_H - 1, CROSS_CZ]}>
      <boxGeometry args={[CROSS_HALF_X + STEM_HALF_X - 2, 0.8, CROSS_D - 2]} />
      <meshStandardMaterial color={TRIM} roughness={0.7} />
    </mesh>

    <ParkourCourse />

    {/* ---------- signage ----------
        One board at the mouth of each wing, angled toward someone walking in from the door. */}
    {/* The two wing boards are mirrors of each other: each stands perpendicular to its wing, facing
        inward across the T and turned a little toward the door, so you read them head-on as you
        walk in. Turned side-on like this a board barely reaches in x, which is what lets this one
        stand right at the lava's edge without overhanging it. */}
    <GamePoster position={[-104, 0, 200]} rotationY={1.44} spec={PARKOUR_POSTER} />
    <GamePoster position={[165, 0, 232]} rotationY={-1.44} spec={RANGE_POSTER} />
    <GamePoster position={[-96, 0, 62]} rotationY={0.9} spec={SURF_POSTER} />

    {/* light up the shaft, so the top of the tower is not a climb into the dark */}
    {[120, 200, 268].map((y) => (
      <pointLight key={y} position={[TOWER_CX, y, CROSS_CZ]} intensity={700} distance={320} decay={1} color="#ffb27a" />
    ))}

    <Door
      name="bedroom_door"
      id="bedroom-door"
      position={[ARCADE_DOOR_X, 0, CROSS_Z1 - 1.5]}
      target={{ kind: "room", room: "bedroom" }}
      label="go back to the bedroom"
      short="leave"
    />
  </>
);

export default ArcadeRoom;
