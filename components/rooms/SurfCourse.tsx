import { useBox } from "@react-three/cannon";
import { useFrame } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { Mesh, Vector3 } from "three";
import { playerPos } from "../../lib/input";
import { registerInteractable } from "../../lib/interact";
import { requestRespawn } from "../../lib/player";
import { getArcadeMine } from "../../lib/arcadeScore";
import { failRun, finishRun, getRun, resetRun, startRun } from "../../lib/arcadeRun";
import { setMoveMode } from "../../lib/movement";
import { playSfx } from "../../lib/sfx";
import { GROUND_MAT, PLAYER_R } from "../../lib/collision";
import { ARM_Z1, STEM_FLOOR, STEM_LEDGE_Z } from "../../lib/arcade";

/**
 * Surf: drop into the shaft and ride five frictionless ramps to the bottom.
 *
 * The ramps are the whole game and they are almost nothing in code — tilted frictionless boxes. All
 * the behaviour lives in lib/movement.ts: while a run is going the Player hands its body to the
 * physics engine and only steers, adding speed along the wish direction and never overwriting what
 * the ramp already gave it. Gravity pulls you down the slope, your strafe holds you up it, and the
 * balance between the two is the game.
 *
 * You never touch flat ground during a run, which is deliberate: it means the run needs no notion of
 * "grounded" at all. You are dropped in at the top and the run ends when you land on the pad.
 */

/** A ramp is a slab tilted about the axis of travel; you ride its upper face. */
interface Ramp {
  /** centre of the slab */
  p: [number, number, number];
  /** lean, radians. Sign decides which way gravity pulls you along it. */
  tilt: number;
}

const RAMP_W = 150; // across the slope — wide, because a narrow ramp is a coin flip
const RAMP_T = 8;
const RAMP_L = 190; // along travel

/**
 * Five ramps marching down the stem, leaning alternately so the run zig-zags rather than falling in
 * a straight line. Each is 113 below and 93 further on than the last: far enough that you must
 * carry speed off the end of one to reach the next, close enough that a clean ride always does.
 */
const RAMPS: Ramp[] = [
  { p: [60, 200, -30], tilt: -0.62 },
  { p: [-60, 88, -123], tilt: 0.62 },
  { p: [60, -25, -215], tilt: -0.62 },
  { p: [-60, -138, -308], tilt: 0.62 },
  { p: [60, -250, -400], tilt: -0.62 },
];

/** Where you are put when the run starts: above and behind the first ramp, so you drop onto it. */
const DROP: [number, number, number] = [60, 260, 30];

/** The finish, on the stem floor at the far end. */
const FINISH = { x: 0, y: STEM_FLOOR, z: -400, r: 46 };

/** Below this you have missed everything and the shaft has you. */
const DEAD_Y = STEM_FLOOR + 14;

/** The pad on the ledge you press E on. */
const START_PAD: [number, number, number] = [0, 0, STEM_LEDGE_Z + 22];

const RampSlab = ({ p, tilt }: Ramp) => {
  const [ref] = useBox<Mesh>(() => ({
    type: "Static",
    position: p,
    rotation: [0, 0, tilt],
    args: [RAMP_W, RAMP_T, RAMP_L],
    material: GROUND_MAT, // friction 0, restitution 0 — the ramp must not grab and must not bounce
  }));
  return (
    <group>
      <mesh ref={ref}>
        <boxGeometry args={[RAMP_W, RAMP_T, RAMP_L]} />
        <meshStandardMaterial color="#2b2450" roughness={0.6} metalness={0.2} />
      </mesh>
      {/* a lit strip down each long edge, so you can read the ramp's lean while falling toward it */}
      {[-1, 1].map((s) => (
        <mesh key={s} position={p} rotation={[0, 0, tilt]}>
          <boxGeometry args={[RAMP_W, RAMP_T + 0.6, 3]} />
          <meshStandardMaterial color="#48f0ff" emissive="#48f0ff" emissiveIntensity={0.5 + s * 0} toneMapped={false} transparent opacity={0.25} />
        </mesh>
      ))}
    </group>
  );
};

const SurfCourse = () => {
  const armed = useRef(false);

  useEffect(
    () =>
      registerInteractable({
        id: "surf-start",
        position: new Vector3(START_PAD[0], 0, START_PAD[2]),
        radius: 22,
        anyAngle: true,
        anchor: () => new Vector3(START_PAD[0], 12, START_PAD[2]),
        label: () => (getRun().state === "running" ? null : "drop into the surf"),
        short: () => "drop in",
        onUse: () => {
          armed.current = false;
          startRun("surf");
          setMoveMode("surf");
          requestRespawn(...DROP);
          playSfx("quest");
        },
      }),
    [],
  );

  // Leaving the room mid-run must not strand the player in surf movement — it would follow them
  // into the bedroom, where velocity-is-yours is exactly wrong.
  useEffect(
    () => () => {
      setMoveMode("locked");
      resetRun();
    },
    [],
  );

  useFrame(() => {
    const run = getRun();
    if (run.state !== "running" || run.game !== "surf") return;
    const feet = playerPos.y - PLAYER_R;

    if (!armed.current && feet < DROP[1] - 30) armed.current = true;

    const onFinish = Math.hypot(playerPos.x - FINISH.x, playerPos.z - FINISH.z) < FINISH.r && feet < FINISH.y + 26;
    if (armed.current && onFinish) {
      setMoveMode("locked");
      finishRun(getArcadeMine().surf);
      playSfx("cheer");
      // Straight back to the door, the way a surf map hands you back to spawn rather than making
      // you walk the course in reverse. The stem's only exit is the way you came in, 300 units up.
      requestRespawn(0, PLAYER_R + 2, ARM_Z1 - 40);
      return;
    }

    if (feet < DEAD_Y) {
      setMoveMode("locked");
      failRun();
      playSfx("trapdoor");
      requestRespawn(START_PAD[0], PLAYER_R + 2, START_PAD[2]);
    }
  });

  return (
    <group>
      {/* the pad you start from, on the ledge at the stem's mouth */}
      <mesh position={[START_PAD[0], 1, START_PAD[2]]}>
        <boxGeometry args={[30, 2, 30]} />
        <meshStandardMaterial color="#48f0ff" emissive="#48f0ff" emissiveIntensity={1.4} toneMapped={false} />
      </mesh>

      {RAMPS.map((r, i) => (
        <RampSlab key={i} {...r} />
      ))}

      {/* the finish: a lit disc on the shaft floor, and a beam up it you can see from the top */}
      <mesh position={[FINISH.x, FINISH.y + 0.4, FINISH.z]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[FINISH.r, 40]} />
        <meshStandardMaterial color="#7cff6a" emissive="#7cff6a" emissiveIntensity={1.6} toneMapped={false} />
      </mesh>
      <mesh position={[FINISH.x, FINISH.y + 120, FINISH.z]}>
        <cylinderGeometry args={[3, 3, 240, 12]} />
        <meshStandardMaterial color="#7cff6a" emissive="#7cff6a" emissiveIntensity={0.9} toneMapped={false} transparent opacity={0.28} />
      </mesh>

      {/* light down the shaft, one per ramp, or the drop is into nothing */}
      {RAMPS.map((r, i) => (
        <pointLight key={`l${i}`} position={[r.p[0] * 0.3, r.p[1] + 40, r.p[2]]} intensity={900} distance={340} decay={1} color="#9fd4ff" />
      ))}
      <pointLight position={[FINISH.x, FINISH.y + 50, FINISH.z]} intensity={700} distance={260} decay={1} color="#7cff6a" />
    </group>
  );
};

export default SurfCourse;
