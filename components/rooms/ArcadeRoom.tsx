import Door from "../Door";
import DoorSign from "../DoorSign";
import GamePoster, { type PosterSpec } from "./GamePoster";
import ParkourCourse from "./ParkourCourse";
import GunRange, { DESK_Z } from "./GunRange";
import ArrowRange from "./ArrowRange";
import ArcadeHoop from "./ArcadeHoop";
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
  STEM_H,
  STEM_X0,
  STEM_X1,
  STEM_Z0,
  WALL_T,
} from "../../lib/arcade";
import type { RoomProps } from "../../lib/rooms";

/**
 * The arcade: a T-shaped hall with a game in each arm.
 *
 * Every surface is a finite box (see ArcadeShell) because the arms do not share a ceiling: the lava
 * tower is 300 tall, the bow lane 250, and the gun range a deliberately low 108. The wall list below
 * is exhaustive on purpose — it reads as a boundary you can check down, since every hole this room
 * has had came from a segment nobody listed.
 *
 * The one deliberate opening is the stem's mouth, which is the way into the gun range. It is only as
 * wide as the hub, so the stem's outer thirds sit behind the two arms' far walls — that is not a
 * hole, it is what makes walking in feel like walking through a door rather than into a field.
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
  tagline: "sixty seconds, shoot the cans off the pegs",
  steps: [
    "Press E on the green button. The bow comes with it.",
    "Hold to draw, release to loose. A full draw flies flatter.",
    "Cans stand on a peg for ten seconds, then move.",
    "Spicy water beats beer, and the far pegs pay triple.",
  ],
  scoring: "HIGHEST SCORE IN A ROUND",
  accent: "#7cff6a",
};

const GUNS_POSTER: PosterSpec = {
  title: "GUN RANGE",
  tagline: "sixty seconds, three booths, one pistol",
  steps: [
    "Press E on the green button at the desk. The pistol comes with it.",
    "Take any booth. Every lane is scored, so shoot whichever you like.",
    "Steel shatters, silhouettes fold, and the movers need leading.",
    "Down the lane pays triple, and the red centre pays double.",
  ],
  scoring: "HIGHEST SCORE IN A ROUND",
  accent: "#48f0ff",
};

const ArcadeRoom = (_props: RoomProps) => (
  <>
    {/* ---------- floors ---------- */}
    {/* The hub floor runs the STEM width, not its own: the stem is wider than the hub, which left
        an unfloored pocket either side of the mouth that you could walk into and fall through. It
        now runs the whole length of the range as one slab — the building is all on one level. */}
    <Floor x={[STEM_X0, STEM_X1]} z={[STEM_Z0, ARM_Z1]} y={0} />
    <Floor x={[LEFT_X0, HUB_X0]} z={[ARM_Z0, ARM_Z1]} y={0} />
    <Floor x={[HUB_X1, RIGHT_X1]} z={[ARM_Z0, ARM_Z1]} y={0} />

    {/* ---------- ceilings, one per arm ---------- */}
    <Ceiling x={[HUB_X0, HUB_X1]} z={[ARM_Z0, ARM_Z1]} y={HUB_H} />
    <Ceiling x={[LEFT_X0, HUB_X0]} z={[ARM_Z0, ARM_Z1]} y={LEFT_H} />
    <Ceiling x={[HUB_X1, RIGHT_X1]} z={[ARM_Z0, ARM_Z1]} y={RIGHT_H} />
    <Ceiling x={[STEM_X0, STEM_X1]} z={[STEM_Z0, ARM_Z0]} y={STEM_H} />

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
    {/* The range roof is the low one, so this closes the band between it and the hub ceiling — the
        opposite way round from the arms, and the reason walking in feels like ducking through. */}
    <WallZ x={[STEM_X0, STEM_X1]} y={[STEM_H, HUB_H]} z={ARM_Z0} t={WALL_T} />

    {/* ---------- the stem: the range hall, walls floor to its own low roof ---------- */}
    <WallX z={[STEM_Z0, ARM_Z0]} y={[0, STEM_H]} x={STEM_X0} t={WALL_T} />
    <WallX z={[STEM_Z0, ARM_Z0]} y={[0, STEM_H]} x={STEM_X1} t={WALL_T} />
    {/* the far end: what the range is shooting into */}
    <WallZ x={[STEM_X0, STEM_X1]} y={[0, STEM_H]} z={STEM_Z0} t={WALL_T} />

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

    <ParkourCourse />
    <ArrowRange />
    <GunRange />

    {/* the second hoop, over the door home — same ball, same points as the bedroom's */}
    <ArcadeHoop />

    {/* ---------- signage: square to the room, one per arm ---------- */}
    <GamePoster position={[-104, 0, 200]} rotationY={Math.PI / 2} spec={PARKOUR_POSTER} />
    <GamePoster position={[104, 0, 200]} rotationY={-Math.PI / 2} spec={RANGE_POSTER} />
    {/* The range's board goes inside it, on the left-hand wall of the walkway BEHIND the firing
        line: the stem mouth has no wall to hang a sign on, a sign in the hub would face the wrong
        arm, and a freestanding board downrange would be a thing you shoot rather than read. */}
    {/* beside the range desk and square to the door, so the rules are next to the button that
        starts them rather than down the wall where you read them after the fact */}
    <GamePoster position={[-44, 0, DESK_Z + 2]} rotationY={0} spec={GUNS_POSTER} />

    {/* the twin of the ARCADE plaque on the bedroom's side of this door, naming where it goes */}
    <DoorSign position={[ARCADE_DOOR_X, 40, ARM_Z1 - 2.5]} word="BRODY'S ROOM" />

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
