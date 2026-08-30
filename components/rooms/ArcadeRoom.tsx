import { useBox, usePlane } from "@react-three/cannon";
import { Mesh } from "three";
import Door from "../Door";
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

/** Half-width of the opening left for the door in the near wall (slab 25 wide plus its jambs). */
const DOOR_GAP = 16;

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

const ArcadeRoom = (_props: RoomProps) => (
  <>
    {/* ---------- floor and ceiling ----------
        One plane each does the physics for the whole T; the visible surfaces are two rectangles. */}
    <Bound position={[0, 0, 0]} rotation={[-Math.PI / 2, 0, 0]} size={[CROSS_W, CROSS_D]} color={FLOOR} panelAt={[0, 0, CROSS_CZ]} />
    <mesh position={[0, 0.01, STEM_CZ]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
      <planeGeometry args={[STEM_W, STEM_D]} />
      <meshStandardMaterial color={FLOOR} roughness={0.85} />
    </mesh>
    <Bound
      position={[0, ARCADE_WALL_H, 0]}
      rotation={[Math.PI / 2, 0, 0]}
      size={[CROSS_W, CROSS_D]}
      color={CEIL}
      panelAt={[0, ARCADE_WALL_H, CROSS_CZ]}
    />
    <mesh position={[0, ARCADE_WALL_H - 0.01, STEM_CZ]} rotation={[Math.PI / 2, 0, 0]}>
      <planeGeometry args={[STEM_W, STEM_D]} />
      <meshStandardMaterial color={CEIL} roughness={0.85} />
    </mesh>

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
    {/* lintel over the doorway */}
    <mesh position={[0, ARCADE_WALL_H / 2 + 30, CROSS_Z1]} rotation={[0, Math.PI, 0]}>
      <planeGeometry args={[DOOR_GAP * 2, ARCADE_WALL_H - 60]} />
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
    {[-1, 1].map((s) => (
      <WallBox
        key={`back${s}`}
        position={[(s * (CROSS_HALF_X + STEM_HALF_X)) / 2, ARCADE_WALL_H / 2, CROSS_Z0]}
        args={[CROSS_HALF_X - STEM_HALF_X, ARCADE_WALL_H, WALL_T]}
      />
    ))}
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
    <mesh position={[0, ARCADE_WALL_H - 1, CROSS_CZ]}>
      <boxGeometry args={[CROSS_W - 2, 0.8, CROSS_D - 2]} />
      <meshStandardMaterial color={TRIM} roughness={0.7} />
    </mesh>

    <ParkourCourse />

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
