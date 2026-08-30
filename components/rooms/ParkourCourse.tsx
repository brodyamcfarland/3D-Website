import { useBox } from "@react-three/cannon";
import { useFrame } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { Mesh, Vector3 } from "three";
import { playerPos } from "../../lib/input";
import { registerInteractable } from "../../lib/interact";
import { requestRespawn } from "../../lib/player";
import { getArcadeMine } from "../../lib/arcadeScore";
import { failRun, finishRun, getRun, resetRun, startRun } from "../../lib/arcadeRun";
import { playSfx } from "../../lib/sfx";
import { GROUND_MAT, PLAYER_R } from "../../lib/collision";
import { LEFT_WING } from "../../lib/arcade";

/**
 * The lava course: a timed climb across floating platforms. Touch the lava and the run dies.
 *
 * Everything here is static geometry plus two volume tests done in JS — no triggers, no sensors, no
 * dynamic bodies. The tests are cheap (box containments against playerPos, which Player publishes
 * every frame at priority -1) and the alternative would be a pile of collider callbacks for
 * something that is fundamentally "is the player inside this box".
 *
 * SCALE. Everything here is sized off the movement rather than guessed. A sprint jump covers ~144
 * units and rises 17: WALK 80 x 1.8 sprint, against JUMP 64 and GRAVITY 120 with FALL_G 1.3, which
 * is a shade over a second of airtime. So gaps sit at 55-78 — a committed run-up at a sprint, and
 * flatly impossible at a walk (80 units) — and no step climbs more than 6, because height eats
 * reach. The first draft used 18-26 unit gaps, which was not a course so much as a wide pavement.
 *
 * It occupies the T's LEFT wing (see lib/arcade.ts) and climbs as it zigzags, so from the doorway
 * you read it as a tower rather than a floor plan. The wing is 200 x 220, which at these gaps is
 * about three jumps across — the turns are what make it a course.
 */

const PAD = 26; // start / finish pad, wide enough to land on from a bad angle
/** Lava is everything below this, inside the footprint. */
const LAVA_Y = 4;
/**
 * The pit. It fills the wing wall to wall, and stops only on the x axis — that strip of solid floor
 * along the inner edge is what the start pad stands on, and what keeps the kill test quiet while you
 * are standing on it. (The first version stopped short on z as well, back when the pad sat on that
 * edge; the pad has since moved, so the pit now reaches the near wall as it should.)
 */
const LAVA: { x: [number, number]; z: [number, number] } = { x: [LEFT_WING.x0 + 4, -140], z: [LEFT_WING.z0 + 4, LEFT_WING.z1 - 4] };

interface Pad3 {
  p: [number, number, number];
}
interface Plat {
  /** centre x, top-surface y, centre z */
  p: [number, number, number];
  /** width, depth */
  s: [number, number];
}

/**
 * On solid ground on the pit's inner edge — the side facing the middle of the T — so the pad is
 * square in front of you as you turn left out of the doorway, and the tower goes away from you
 * rather than across you.
 *
 * There is no wall between the wing and the rest of the crossbar (the stem's side walls only span
 * the stem's own z range), so this stands on open floor. The pit stops at x = -140, which is what
 * keeps the kill test from firing while you are standing here.
 */
const START: Pad3 = { p: [-118, 6, 150] };

/**
 * The tower. Rather than list eighteen platforms by hand, they are generated as a spiral: it climbs
 * evenly, it turns constantly so the run never settles into a rhythm you stop reading, and the
 * numbers stay honest because the chord is computed rather than eyeballed.
 *
 * RISE is 12 because that is what the jump affords. Rising 12 of a 17-unit apex leaves 0.545s above
 * the target — 79 units of travel at a sprint — so a 68-unit chord lands with margin. At +14 the
 * budget collapses to 61 and the tower becomes a coin flip; see the table in the commit that added
 * this. The spiral's radius then follows from the chord: 2R sin(dTheta/2) = 68.
 *
 * theta0 is 0 so the climb begins on the pit's inner edge, nearest the start pad and the middle of
 * the T, and spirals away from you.
 */
const TOWER = { cx: -230, cz: 150, r: 72, count: 18, rise: 12, y0: 12, theta0: 0, dTheta: 0.984 };

const spiralAt = (i: number): [number, number, number] => [
  TOWER.cx + TOWER.r * Math.cos(TOWER.theta0 + i * TOWER.dTheta),
  TOWER.y0 + i * TOWER.rise,
  TOWER.cz + TOWER.r * Math.sin(TOWER.theta0 + i * TOWER.dTheta),
];

/** The summit: a wide pad in the middle of the spiral, one more jump up from the last step. */
const FINISH: Pad3 = { p: [TOWER.cx, TOWER.y0 + TOWER.count * TOWER.rise, TOWER.cz] };

/**
 * Hand-placed, and the line deliberately turns: a straight run of even gaps is a rhythm you stop
 * reading after the third one. Gaps grow 55 -> 78 as it climbs, so the run gets harder without ever
 * asking for a jump that has not already been made once.
 */
const PLATFORMS: Plat[] = Array.from({ length: TOWER.count }, (_, i) => ({
  p: spiralAt(i),
  // they shrink as you climb: the first few are a landing you cannot miss, the last are a target
  s: [Math.round(30 - (i / TOWER.count) * 10), Math.round(30 - (i / TOWER.count) * 10)] as [number, number],
}));

const NEON = "#ff8a3d";
const PLAT_TOP = "#2a2438";

/** One platform: a static box whose TOP surface sits at p[1]. */
const Platform = ({ p, s }: Plat) => {
  const T = 3;
  const [ref] = useBox<Mesh>(() => ({
    type: "Static",
    position: [p[0], p[1] - T / 2, p[2]],
    args: [s[0], T, s[1]],
    material: GROUND_MAT, // same reason as the room's floor: no rebound under the ground probe
  }));
  return (
    <group>
      <mesh ref={ref}>
        <boxGeometry args={[s[0], T, s[1]]} />
        <meshStandardMaterial color={PLAT_TOP} roughness={0.7} />
      </mesh>
      {/* lit edge, so a platform reads as a target against the lava glow from a long way off */}
      <mesh position={[p[0], p[1] + 0.12, p[2]]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[s[0] - 1.5, s[1] - 1.5]} />
        <meshStandardMaterial color={NEON} emissive={NEON} emissiveIntensity={0.9} toneMapped={false} />
      </mesh>
    </group>
  );
};

const Pad = ({ p, color }: { p: [number, number, number]; color: string }) => {
  const T = 3;
  const [ref] = useBox<Mesh>(() => ({
    type: "Static",
    position: [p[0], p[1] - T / 2, p[2]],
    args: [PAD, T, PAD],
    material: GROUND_MAT,
  }));
  return (
    <group>
      <mesh ref={ref}>
        <boxGeometry args={[PAD, T, PAD]} />
        <meshStandardMaterial color="#1c1730" roughness={0.6} />
      </mesh>
      <mesh position={[p[0], p[1] + 0.12, p[2]]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[PAD - 3, PAD - 3]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={1.5} toneMapped={false} />
      </mesh>
      {/* a corner post at each corner, so a pad is visible over the lip of the platform before it */}
      {[-1, 1].map((sx) =>
        [-1, 1].map((sz) => (
          <mesh key={`${sx}${sz}`} position={[p[0] + (sx * PAD) / 2, p[1] + 5, p[2] + (sz * PAD) / 2]}>
            <boxGeometry args={[1, 10, 1]} />
            <meshStandardMaterial color={color} emissive={color} emissiveIntensity={2} toneMapped={false} />
          </mesh>
        )),
      )}
    </group>
  );
};

const inPad = (x: number, z: number, p: [number, number, number], half: number) =>
  Math.abs(x - p[0]) <= half && Math.abs(z - p[2]) <= half;

const ParkourCourse = () => {
  const armed = useRef(false); // true once you have left the start pad, so the finish cannot fire instantly

  useEffect(
    () =>
      registerInteractable({
        id: "parkour-start",
        position: new Vector3(START.p[0], 0, START.p[2]),
        radius: 22,
        anyAngle: true, // you are standing on it; which way you face is meaningless
        anchor: () => new Vector3(START.p[0], START.p[1] + 12, START.p[2]),
        label: () => (getRun().state === "running" ? null : "start the lava run"),
        short: () => "start",
        onUse: () => {
          armed.current = false;
          startRun("parkour");
          playSfx("quest");
        },
      }),
    [],
  );

  useFrame(() => {
    if (getRun().state !== "running") return;
    const feet = playerPos.y - PLAYER_R;

    if (!armed.current && !inPad(playerPos.x, playerPos.z, START.p, PAD / 2 + 4)) armed.current = true;

    const overCourse = playerPos.x > LAVA.x[0] && playerPos.x < LAVA.x[1] && playerPos.z > LAVA.z[0] && playerPos.z < LAVA.z[1];
    if (overCourse && feet < LAVA_Y) {
      failRun();
      playSfx("trapdoor"); // there is no failure sound; the trapdoor drop is the closest thing
      // Straight back to the pad. Otherwise a wipeout drops you on the floor at the bottom of the
      // pit and the punishment for missing a jump is a long walk out of the lava.
      requestRespawn(START.p[0], START.p[1] + PLAYER_R + 2, START.p[2]);
      return;
    }

    if (armed.current && inPad(playerPos.x, playerPos.z, FINISH.p, PAD / 2) && feet < FINISH.p[1] + 4) {
      finishRun(getArcadeMine().parkour);
      playSfx("cheer");
    }
  });

  // leaving the room mid-run should not leave a clock running behind you
  useEffect(() => resetRun, []);

  const cx = (LAVA.x[0] + LAVA.x[1]) / 2;
  const cz = (LAVA.z[0] + LAVA.z[1]) / 2;

  return (
    <group>
      {/* the lava: emissive, and no collider — the room's own floor already stops you */}
      <mesh position={[cx, LAVA_Y - 2, cz]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[LAVA.x[1] - LAVA.x[0], LAVA.z[1] - LAVA.z[0]]} />
        <meshStandardMaterial color="#ff3c14" emissive="#ff5a1e" emissiveIntensity={1.4} toneMapped={false} roughness={0.4} />
      </mesh>
      {/* glow off the pit, so the platforms sit in light rather than silhouette */}
      <pointLight position={[-230, 30, 190]} intensity={380} distance={230} decay={1} color="#ff6a2a" />
      <pointLight position={[-250, 30, 80]} intensity={380} distance={230} decay={1} color="#ff6a2a" />

      <Pad p={START.p} color="#48f0ff" />
      <Pad p={FINISH.p} color="#7cff6a" />
      {PLATFORMS.map((p, i) => (
        <Platform key={i} {...p} />
      ))}
    </group>
  );
};

export default ParkourCourse;
