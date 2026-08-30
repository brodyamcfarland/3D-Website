import Door from "../Door";
import GamePoster, { type PosterSpec } from "./GamePoster";
import ParkourCourse from "./ParkourCourse";
import SurfCourse from "./SurfCourse";
import ArrowRange from "./ArrowRange";
import { Ceiling, Floor, WallX, WallZ } from "./ArcadeShell";
import {
  ARCADE_DOOR_X,
  ARCADE_LIGHT_Y,
  ARM_Z0,
  ARM_Z1,
  HUB_H,
  HUB_X0,
  HUB_X1,
  LEFT_H,
  LEFT_X0,
  RIGHT_H,
  RIGHT_X1,
  STEM_CEIL,
  STEM_FLOOR,
  STEM_LEDGE_Z,
  STEM_X0,
  STEM_X1,
  STEM_Z0,
  WALL_T,
} from "../../lib/arcade";
import type { RoomProps } from "../../lib/rooms";

/**
 * The arcade: a T-shaped hall with a game in each arm.
 *
 * Every surface is a finite box (see ArcadeShell) because the arms do not share a ceiling and the
 * surf stem does not share a floor. The wall list below is exhaustive on purpose — it reads as a
 * boundary you can check down, since every hole this room has had came from a segment nobody listed.
 *
 * The one deliberate opening is the stem's mouth above the ledge. That is where you drop into surf.
 */

/** The doorway opening, sized to the door frame and no larger. */
const DOOR_GAP = 15;
const DOOR_OPEN_H = 50;

const PARKOUR_POSTER: PosterSpec = {
  title: "LAVA RUN",
  tagline: "climb the tower, don't fall",
  steps: [
    "Stand on the blue pad and press E to start the clock.",
    "Sprint. The gaps need a run-up — a standing jump will not reach.",
    "Follow the spiral up. The pads get smaller as you climb.",
    "Touch the lava and you go back to the pad.",
  ],
  scoring: "FASTEST TIME TO THE TOP",
  accent: "#ff8a3d",
};

const RANGE_POSTER: PosterSpec = {
  title: "BOW RANGE",
  tagline: "sixty seconds, as many points as you can",
  steps: [
    "Press E at the line to take the bow and start the round.",
    "Hold to draw, release to loose. A full draw flies flatter.",
    "Arrows drop over distance. Aim high for the far targets.",
    "The gold centre scores most, and distance is worth more.",
  ],
  scoring: "HIGHEST SCORE IN A ROUND",
  accent: "#7cff6a",
};

const SURF_POSTER: PosterSpec = {
  title: "SURF",
  tagline: "ride the ramps to the bottom",
  steps: [
    "Press E on the pad to drop into the shaft.",
    "The ramps are frictionless. You will not stop, so do not try.",
    "Hold a strafe key and turn into it — that is what holds you up.",
    "Land on the pad at the bottom. Miss it and you start again.",
  ],
  scoring: "FASTEST TIME DOWN",
  accent: "#48f0ff",
};

const ArcadeRoom = (_props: RoomProps) => (
  <>
    {/* ---------- floors ---------- */}
    {/* The hub floor runs the STEM width, not its own: the stem is wider than the hub, which left
        an unfloored pocket either side of the ledge that you could walk into and fall through. */}
    <Floor x={[STEM_X0, STEM_X1]} z={[STEM_LEDGE_Z, ARM_Z1]} y={0} />
    <Floor x={[LEFT_X0, HUB_X0]} z={[ARM_Z0, ARM_Z1]} y={0} />
    <Floor x={[HUB_X1, RIGHT_X1]} z={[ARM_Z0, ARM_Z1]} y={0} />
    <Floor x={[STEM_X0, STEM_X1]} z={[STEM_Z0, STEM_LEDGE_Z]} y={STEM_FLOOR} />

    {/* ---------- ceilings, one per arm ---------- */}
    <Ceiling x={[HUB_X0, HUB_X1]} z={[ARM_Z0, ARM_Z1]} y={HUB_H} />
    <Ceiling x={[LEFT_X0, HUB_X0]} z={[ARM_Z0, ARM_Z1]} y={LEFT_H} />
    <Ceiling x={[HUB_X1, RIGHT_X1]} z={[ARM_Z0, ARM_Z1]} y={RIGHT_H} />
    <Ceiling x={[STEM_X0, STEM_X1]} z={[STEM_Z0, ARM_Z0]} y={STEM_CEIL} />

    {/* ---------- the near wall, with the doorway ---------- */}
    <WallZ x={[LEFT_X0, -DOOR_GAP]} y={[0, LEFT_H]} z={ARM_Z1} t={WALL_T} />
    <WallZ x={[DOOR_GAP, RIGHT_X1]} y={[0, RIGHT_H]} z={ARM_Z1} t={WALL_T} />
    <WallZ x={[-DOOR_GAP, DOOR_GAP]} y={[DOOR_OPEN_H, HUB_H]} z={ARM_Z1} t={WALL_T} />

    {/* ---------- the far wall, either side of the stem's mouth ---------- */}
    <WallZ x={[LEFT_X0, HUB_X0]} y={[0, LEFT_H]} z={ARM_Z0} t={WALL_T} />
    <WallZ x={[HUB_X1, RIGHT_X1]} y={[0, RIGHT_H]} z={ARM_Z0} t={WALL_T} />

    {/* ---------- the far ends of the two arms ---------- */}
    <WallX z={[ARM_Z0, ARM_Z1]} y={[0, LEFT_H]} x={LEFT_X0} t={WALL_T} />
    <WallX z={[ARM_Z0, ARM_Z1]} y={[0, RIGHT_H]} x={RIGHT_X1} t={WALL_T} />

    {/* ---------- junctions: arms meeting at different heights ----------
        Above the hub's ceiling the arms are separate shafts, so each gets a wall. Without these you
        climb the lava tower, step out over the hub's roof and walk into the range. */}
    <WallX z={[ARM_Z0, ARM_Z1]} y={[HUB_H, LEFT_H]} x={HUB_X0} t={WALL_T} />
    <WallX z={[ARM_Z0, ARM_Z1]} y={[HUB_H, RIGHT_H]} x={HUB_X1} t={WALL_T} />
    <WallZ x={[STEM_X0, STEM_X1]} y={[HUB_H, STEM_CEIL]} z={ARM_Z0} t={WALL_T} />

    {/* ---------- the stem: a deep shaft, walls floor to roof ---------- */}
    <WallX z={[STEM_Z0, ARM_Z0]} y={[STEM_FLOOR, STEM_CEIL]} x={STEM_X0} t={WALL_T} />
    <WallX z={[STEM_Z0, ARM_Z0]} y={[STEM_FLOOR, STEM_CEIL]} x={STEM_X1} t={WALL_T} />
    <WallZ x={[STEM_X0, STEM_X1]} y={[STEM_FLOOR, STEM_CEIL]} z={STEM_Z0} t={WALL_T} />
    {/* the cliff under the ledge — the hub's floor has to stop somewhere, and this is its face */}
    <WallZ x={[STEM_X0, STEM_X1]} y={[STEM_FLOOR, 0]} z={STEM_LEDGE_Z} t={WALL_T} />

    {/* ---------- light ---------- */}
    {[-1, 0, 1].map((s) => (
      <pointLight key={`hub${s}`} position={[s * 90, ARCADE_LIGHT_Y, 150]} intensity={800} distance={360} decay={1} color="#cfd8ff" />
    ))}
    {[0.2, 0.5, 0.8].map((t) => (
      <pointLight
        key={`right${t}`}
        position={[HUB_X1 + (RIGHT_X1 - HUB_X1) * t, ARCADE_LIGHT_Y + 50, 150]}
        intensity={1700}
        distance={560}
        decay={1}
        color="#cfd8ff"
      />
    ))}
    {[120, 210, 276].map((y) => (
      <pointLight key={`shaft${y}`} position={[-230, y, 150]} intensity={700} distance={320} decay={1} color="#ffb27a" />
    ))}
    <hemisphereLight args={["#6a5aa0", "#1a1428", 0.5]} />

    {/* a skirting line round the hub, which is most of what stops a dark hall reading as a void */}
    <mesh position={[0, 2, ARM_Z1 - 3]}>
      <boxGeometry args={[HUB_X1 - HUB_X0, 1.2, 0.5]} />
      <meshStandardMaterial color="#ff4fd8" emissive="#ff4fd8" emissiveIntensity={2} toneMapped={false} />
    </mesh>

    <ParkourCourse />
    <ArrowRange />
    <SurfCourse />

    {/* ---------- signage: square to the room, one per arm ---------- */}
    <GamePoster position={[-104, 0, 200]} rotationY={Math.PI / 2} spec={PARKOUR_POSTER} />
    <GamePoster position={[104, 0, 200]} rotationY={-Math.PI / 2} spec={RANGE_POSTER} />
    <GamePoster position={[-60, 0, 26]} rotationY={0} spec={SURF_POSTER} />

    <Door
      name="bedroom_door"
      id="bedroom-door"
      position={[ARCADE_DOOR_X, 0, ARM_Z1 - 1.5]}
      target={{ kind: "room", room: "bedroom" }}
      label="go back to the bedroom"
      short="leave"
    />
  </>
);

export default ArcadeRoom;
