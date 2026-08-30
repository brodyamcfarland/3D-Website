import { useBox, useSphere } from "@react-three/cannon";
import { useEffect } from "react";
import { registerRim } from "../../lib/hoops";
import { ARCADE_DOOR_X, ARM_Z1 } from "../../lib/arcade";

/**
 * A second hoop, bolted to the arcade's near wall above the door home.
 *
 * Same rim, same ball, same points: a basket here goes to the hoops leaderboard exactly as one in
 * the bedroom does (Player asks lib/hoops which rim the ball fell through, and neither knows nor
 * cares which room it is standing in). There is no ball waiting in the arcade — press R and it
 * flies to you from wherever it was left, which is the whole reason recall exists.
 *
 * Over the DOOR because that is the one wall you are always facing when you arrive, and because the
 * shot has to clear the door frame: the hub is 190 units tall and the opening is 50. The rim sits at
 * 76, well clear of both — nearly twice the bedroom's 40, because this is a hall rather than a
 * bedroom and a hoop hung at bedroom height over a doorway reads as a coat hook. A throw leaves the
 * eye at 29 and THROW_MAX carries far higher than this, so the height costs reach, not possibility.
 *
 * The rim is a ring of small static spheres, like the bedroom's, so the ball can swish or rattle out
 * rather than passing through a torus that has no collider.
 */

export const RIM_R = 5; // the ball is 3.5 — this cannot change without changing the ball
const RIM_Y = 76;
const HOOP_Z = ARM_Z1 - 3; // face of the near wall, just inside it
/** Out from the wall far enough that the net hangs clear of the door frame below it. */
const RIM_Z = HOOP_Z - RIM_R - 3;
const BOARD_Y = RIM_Y + 7; // the rim hangs off the bottom edge of the board
const BOARD: [number, number, number] = [26, 15, 1];
const RIM_SEGMENTS = 12;
const NEON = "#ff4fd8";

const RimCollider = ({ i }: { i: number }) => {
  const a = (i / RIM_SEGMENTS) * Math.PI * 2;
  useSphere(() => ({
    type: "Static",
    args: [0.55],
    position: [ARCADE_DOOR_X + Math.cos(a) * RIM_R, RIM_Y, RIM_Z + Math.sin(a) * RIM_R],
  }));
  return null;
};

const ArcadeHoop = () => {
  useBox(() => ({ type: "Static", position: [ARCADE_DOOR_X, BOARD_Y, HOOP_Z], args: BOARD }));
  useEffect(() => registerRim({ x: ARCADE_DOOR_X, y: RIM_Y, z: RIM_Z, r: RIM_R }), []);

  return (
    <group>
      {/* backboard: smoked glass with a neon target square, so it reads against a dark wall */}
      <mesh position={[ARCADE_DOOR_X, BOARD_Y, HOOP_Z]}>
        <boxGeometry args={BOARD} />
        <meshPhysicalMaterial color="#2a2140" transparent opacity={0.8} roughness={0.15} />
      </mesh>
      <mesh position={[ARCADE_DOOR_X, BOARD_Y, HOOP_Z - 0.7]}>
        <planeGeometry args={[26, 15]} />
        <meshStandardMaterial color={NEON} emissive={NEON} emissiveIntensity={0.35} transparent opacity={0.25} side={2} />
      </mesh>
      <mesh position={[ARCADE_DOOR_X, BOARD_Y - 1.5, HOOP_Z - 0.75]}>
        <planeGeometry args={[11, 8]} />
        <meshStandardMaterial color={NEON} emissive={NEON} emissiveIntensity={1.6} side={2} toneMapped={false} />
      </mesh>
      <mesh position={[ARCADE_DOOR_X, BOARD_Y - 1.5, HOOP_Z - 0.8]}>
        <planeGeometry args={[9.4, 6.4]} />
        <meshStandardMaterial color="#120d1c" side={2} />
      </mesh>

      {/* bracket + rim */}
      <mesh position={[ARCADE_DOOR_X, RIM_Y, HOOP_Z - 1.6]}>
        <boxGeometry args={[3.4, 1.6, 3.2]} />
        <meshStandardMaterial color="#e0452f" metalness={0.5} roughness={0.4} />
      </mesh>
      <mesh position={[ARCADE_DOOR_X, RIM_Y, RIM_Z]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[RIM_R, 0.45, 10, 36]} />
        <meshStandardMaterial color="#e0452f" emissive="#e0452f" emissiveIntensity={0.5} metalness={0.6} roughness={0.35} />
      </mesh>
      {/* net: a tapered translucent cone, same as the bedroom's */}
      <mesh position={[ARCADE_DOOR_X, RIM_Y - 3.2, RIM_Z]}>
        <cylinderGeometry args={[RIM_R - 0.2, RIM_R * 0.55, 6.4, 16, 1, true]} />
        <meshStandardMaterial color="#ffffff" transparent opacity={0.35} side={2} roughness={1} wireframe />
      </mesh>
      {Array.from({ length: RIM_SEGMENTS }, (_, i) => (
        <RimCollider key={i} i={i} />
      ))}
    </group>
  );
};

export default ArcadeHoop;
