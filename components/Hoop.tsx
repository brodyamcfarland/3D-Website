import { useBox, useSphere } from "@react-three/cannon";
import { useEffect } from "react";
import { Vector3 } from "three";
import { setQuestAnchor } from "../lib/compass";
import { registerRim } from "../lib/hoops";
import { HALF } from "../lib/bedroom";

/**
 * Mini basketball hoop on the near wall (+z), between the mini fridge and the side table.
 * The rim is approximated for physics by a ring of small static spheres so the ball can swish or rattle out.
 */
export const RIM_R = 5; // rim radius (ball radius is 3.5)
const HOOP_X = -36; // near wall, shifted well left of the fridge
export const RIM_Y = 40;
export const RIM_CENTER: [number, number, number] = [HOOP_X, RIM_Y, HALF - 1.5 - RIM_R - 1.5];
const BOARD: [number, number, number] = [18, 11, 0.8];
const BOARD_Y = 46;
const RIM_SEGMENTS = 12;

// the rim is static and not an interactable, so hand the compass its position directly
setQuestAnchor("hoop", new Vector3(...RIM_CENTER));

const RimCollider = ({ i }: { i: number }) => {
  const a = (i / RIM_SEGMENTS) * Math.PI * 2;
  useSphere(() => ({
    type: "Static",
    args: [0.55],
    position: [RIM_CENTER[0] + Math.cos(a) * RIM_R, RIM_Y, RIM_CENTER[2] + Math.sin(a) * RIM_R],
  }));
  return null;
};

const Hoop = () => {
  useBox(() => ({ type: "Static", position: [HOOP_X, BOARD_Y, HALF - 1.5], args: BOARD }));
  // the ball is scored by Player, which asks lib/hoops rather than importing a room's geometry
  useEffect(() => registerRim({ x: RIM_CENTER[0], y: RIM_Y, z: RIM_CENTER[2], r: RIM_R }), []);
  return (
    <group>
      {/* backboard with a target square */}
      <mesh position={[HOOP_X, BOARD_Y, HALF - 1.5]}>
        <boxGeometry args={BOARD} />
        <meshPhysicalMaterial color="#e8f1f8" transparent opacity={0.75} roughness={0.1} />
      </mesh>
      <mesh position={[HOOP_X, BOARD_Y - 1, HALF - 1.95]}>
        <planeGeometry args={[8, 6]} />
        <meshStandardMaterial color="#e0452f" side={1} transparent opacity={0.9} />
      </mesh>
      <mesh position={[HOOP_X, BOARD_Y - 1, HALF - 1.96]}>
        <planeGeometry args={[6.6, 4.6]} />
        <meshStandardMaterial color="#e8f1f8" side={1} transparent opacity={0.75} />
      </mesh>
      {/* bracket + rim */}
      <mesh position={[HOOP_X, RIM_Y, HALF - 1.5 - 1.2]}>
        <boxGeometry args={[3, 1.4, 2.4]} />
        <meshStandardMaterial color="#e0452f" metalness={0.5} roughness={0.4} />
      </mesh>
      <mesh position={RIM_CENTER} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[RIM_R, 0.45, 10, 36]} />
        <meshStandardMaterial color="#e0452f" metalness={0.6} roughness={0.35} />
      </mesh>
      {/* net: a tapered translucent cone */}
      <mesh position={[RIM_CENTER[0], RIM_Y - 3.2, RIM_CENTER[2]]}>
        <cylinderGeometry args={[RIM_R - 0.2, RIM_R * 0.55, 6.4, 16, 1, true]} />
        <meshStandardMaterial color="#ffffff" transparent opacity={0.35} side={2} roughness={1} wireframe />
      </mesh>
      {Array.from({ length: RIM_SEGMENTS }, (_, i) => (
        <RimCollider key={i} i={i} />
      ))}
    </group>
  );
};

export default Hoop;
