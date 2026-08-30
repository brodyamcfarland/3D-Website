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
 * Surf: ride 45-degree faces down a canyon.
 *
 * HOW IT WORKS, because the first attempt got this wrong in a way worth writing down. The physics
 * was never the problem — lib/movement.ts was already right. The geometry was.
 *
 * A surf ramp is a 45-degree face with nothing under its bottom edge. Gravity pulls you down that
 * face at g*sin(45) = 85 u/s^2, which alone would drop you off it in a couple of seconds. What keeps
 * you up is the strafe: each tick it SETS your speed along the wish direction to AIR_WISH, and
 * gravity only takes ~1.4 u/s back before the next tick restores it. So you hold A on a left-hand
 * face and D on a right-hand face, and steer with where you look — aim the wish direction up-slope
 * and you hold your line or climb; let it drift down-slope and you slide off. That is the game.
 *
 * The first version failed because its ramps were flat along the direction of travel. Gravity gave
 * no forward drive at all, so you dropped in at a standstill, slid 150 units sideways and fell off
 * having gone nowhere. These ramps PITCH DOWN along the run — 18 degrees, worth 37 u/s^2 of forward
 * acceleration — and you are dropped in already moving, because ramps convert speed rather than
 * create it.
 *
 * THE SHAPE is a ridge, not a wall. A real surf ramp is a long prism standing in open space with a
 * spine along the top and a 45-degree face falling away on each side, and nothing at all underneath
 * — you ride one face, and its bottom edge is a cliff. A square box rolled 45 degrees about its own
 * long axis is exactly that solid, which makes the whole thing one body per ramp.
 *
 * The ramps alternate across the canyon and descend as they go, so the run is a sequence of
 * transfers rather than one long slide.
 */

const RUN_COUNT = 5;
const RUN_LEN = 340; // travel along z per face
const RUN_DROP = 110; // descent per face -> ~18 degrees of pitch
/** Side of the square prism. Rolled 45 degrees this gives each face RIDGE units of slope, and puts
 *  the spine RIDGE/sqrt(2) above the centre. */
const RIDGE = 170;
/** How far off the canyon's centre line each ramp sits, so the run crosses back and forth. */
const LANE_OFFSET = 78;
/** Set so the first ramp's spine comes out ~9 units above the ledge: high enough to read as a
 *  target, low enough that a sprint jump (17 of rise, 144 of reach) clears it comfortably. */
const TOP_Y = -111;

/** Where the ramps begin, just inside the stem. */
const Z0 = -60;

/**
 * There is no teleport into this. You start on the ledge and jump onto the first spine, which is
 * placed a stride below the ledge and 60 units out — a sprint jump, and a run that begins with one
 * reads as a course you enter rather than a cutscene you are placed into.
 *
 * Which means the movement mode cannot flip on the button: surf steering caps you at AIR_WISH, and
 * you cannot take a run-up at 30 units/s. It flips when you actually leave the ledge.
 */

const FINISH = { x: 0, y: STEM_FLOOR, z: Z0 - RUN_COUNT * RUN_LEN - 40, r: 70 };
/** Below this you have missed everything and the canyon has you. */
const DEAD_Y = STEM_FLOOR + 16;

const START_PAD: [number, number, number] = [0, 0, STEM_LEDGE_Z + 22];

interface Face {
  i: number;
  /** -1 for a face on the left wall, +1 for the right */
  side: -1 | 1;
}

/** The faces, alternating sides down the canyon. */
const FACES: Face[] = Array.from({ length: RUN_COUNT }, (_, i) => ({ i, side: (i % 2 === 0 ? -1 : 1) as -1 | 1 }));

/** Centre height of ramp i at its start. The spine is RIDGE/sqrt(2) above this. */
const faceBaseY = (i: number) => TOP_Y - i * RUN_DROP;
const faceZ0 = (i: number) => Z0 - i * RUN_LEN;

/**
 * One ramp: a square prism rolled 45 degrees about the direction of travel, so its cross-section is
 * a diamond — a spine along the top and a 45-degree face falling away on each side. You ride whichever
 * face you land on: hold A on the left one, D on the right, and steer with where you look.
 *
 * Rolled by exactly PI/4, so both faces are 45 degrees by construction rather than by a number that
 * has to be kept in step with the geometry. Pitched down along the run so gravity drives you forward
 * as well as sideways, which is the part the first version was missing entirely.
 */
const SurfRamp = ({ i, side }: Face) => {
  const pitch = -Math.atan(RUN_DROP / RUN_LEN);
  const cx = side * LANE_OFFSET;
  const cy = faceBaseY(i) - RUN_DROP / 2;
  const cz = faceZ0(i) - RUN_LEN / 2;
  const args: [number, number, number] = [RIDGE, RIDGE, RUN_LEN];

  const [ref] = useBox<Mesh>(() => ({
    type: "Static",
    position: [cx, cy, cz],
    rotation: [pitch, 0, Math.PI / 4],
    args,
    material: GROUND_MAT, // friction 0, restitution 0 — a ramp that grabs or bounces is not a ramp
  }));

  const glow = side < 0 ? "#48f0ff" : "#ff4fd8";
  return (
    <group>
      <mesh ref={ref}>
        <boxGeometry args={args} />
        <meshStandardMaterial color="#d8cfa8" roughness={0.75} />
      </mesh>
      {/* a lit line along the spine, which is the thing you aim for on the way down */}
      <mesh position={[cx, cy + RIDGE / Math.SQRT2 + 1, cz]} rotation={[pitch, 0, 0]}>
        <boxGeometry args={[3, 2, RUN_LEN]} />
        <meshStandardMaterial color={glow} emissive={glow} emissiveIntensity={2} toneMapped={false} />
      </mesh>
    </group>
  );
};

const SurfCourse = () => {
  const armed = useRef(false);

  const stop = (mode: "finish" | "fail") => {
    setMoveMode("locked");
    if (mode === "finish") {
      finishRun(getArcadeMine().surf);
      playSfx("cheer");
      // back to the door, the way a surf map returns you to spawn rather than making you climb out
      requestRespawn(0, PLAYER_R + 2, ARM_Z1 - 40);
    } else {
      failRun();
      playSfx("trapdoor");
      requestRespawn(START_PAD[0], PLAYER_R + 2, START_PAD[2]);
    }
  };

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
          startRun("surf"); // the clock starts here, so the run-up is part of your time
          playSfx("quest");
        },
      }),
    [],
  );

  // surf movement must never follow you out of the room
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

    // Off the ledge and into the canyon: hand the body to the physics engine. Doing this on the
    // button instead would cap your run-up at the air-strafe speed and make the entry jump
    // impossible — you would walk off the edge at 30 units/s and drop straight past the ramp.
    if (!armed.current && playerPos.z < STEM_LEDGE_Z - 6) {
      armed.current = true;
      setMoveMode("surf");
    }

    if (armed.current && Math.hypot(playerPos.x - FINISH.x, playerPos.z - FINISH.z) < FINISH.r && feet < FINISH.y + 30) {
      stop("finish");
      return;
    }
    if (feet < DEAD_Y) stop("fail");
  });

  return (
    <group>
      <mesh position={[START_PAD[0], 1, START_PAD[2]]}>
        <boxGeometry args={[30, 2, 30]} />
        <meshStandardMaterial color="#48f0ff" emissive="#48f0ff" emissiveIntensity={1.4} toneMapped={false} />
      </mesh>

      {FACES.map((f) => (
        <SurfRamp key={f.i} {...f} />
      ))}

      {/* the finish: a lit pad on the canyon floor with a beam you can see from the top */}
      <mesh position={[FINISH.x, FINISH.y + 0.5, FINISH.z]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[FINISH.r, 40]} />
        <meshStandardMaterial color="#7cff6a" emissive="#7cff6a" emissiveIntensity={1.6} toneMapped={false} />
      </mesh>
      <mesh position={[FINISH.x, FINISH.y + 160, FINISH.z]}>
        <cylinderGeometry args={[4, 4, 320, 12]} />
        <meshStandardMaterial color="#7cff6a" emissive="#7cff6a" emissiveIntensity={0.9} toneMapped={false} transparent opacity={0.25} />
      </mesh>

      {/* light per face, or the whole run is a fall into nothing */}
      {FACES.map((f) => (
        <pointLight
          key={`l${f.i}`}
          position={[0, faceBaseY(f.i) + 90, faceZ0(f.i) - RUN_LEN / 2]}
          intensity={1400}
          distance={520}
          decay={1}
          color="#9fd4ff"
        />
      ))}
      <pointLight position={[FINISH.x, FINISH.y + 60, FINISH.z]} intensity={900} distance={320} decay={1} color="#7cff6a" />
    </group>
  );
};

export default SurfCourse;
