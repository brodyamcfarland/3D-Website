import { useBox } from "@react-three/cannon";
import { useFrame } from "@react-three/fiber";
import { Suspense, useEffect, useRef, useState } from "react";
import { Group, Vector3 } from "three";
import { registerInteractable } from "../lib/interact";
import { completeQuest } from "../lib/quests";
import { ROOM, WALL_H } from "./Room";
import SkillsBalls from "./SkillsBalls";

/**
 * Ceiling fan with a pull chain. Pull it (E) to switch the fan off — which also drops a
 * trapdoor in the ceiling and dumps the skills balls into the room. Pull again to switch the
 * fan back on, close the trapdoor and clean the balls up.
 */
const TRAP: [number, number] = [30, 30]; // trapdoor size
const TRAP_POS: [number, number] = [0, -38]; // x, z — between the fan and the far wall
const USE_RADIUS = 34;

/** Solid ceiling in four slabs around the trapdoor opening, so the ball cannot fly out but the fan balls can drop in. */
const CeilingSlab = ({ x, z, w, d }: { x: number; z: number; w: number; d: number }) => {
  useBox(() => ({ type: "Static", position: [x, WALL_H + 1, z], args: [w, 2, d] }));
  return null;
};
const CeilingColliders = () => {
  const [tx, tz] = TRAP_POS;
  const [tw, td] = TRAP;
  const half = ROOM / 2;
  return (
    <>
      <CeilingSlab x={(-half + (tx - tw / 2)) / 2} z={0} w={tx - tw / 2 + half} d={ROOM} />
      <CeilingSlab x={(half + (tx + tw / 2)) / 2} z={0} w={half - (tx + tw / 2)} d={ROOM} />
      <CeilingSlab x={tx} z={(-half + (tz - td / 2)) / 2} w={tw} d={tz - td / 2 + half} />
      <CeilingSlab x={tx} z={(half + (tz + td / 2)) / 2} w={tw} d={half - (tz + td / 2)} />
    </>
  );
};

const Fan = () => {
  const blades = useRef<Group>(null);
  const trap = useRef<Group>(null);
  const speed = useRef(3);
  const [on, setOn] = useState(true);
  const [balls, setBalls] = useState(false);

  useEffect(
    () =>
      registerInteractable({
        id: "fan",
        position: new Vector3(0, 0, 0),
        radius: USE_RADIUS,
        promptHeight: WALL_H - 27,
        label: () => (on ? "pull the chain: turn off the fan" : "pull the chain: turn the fan on & clean up"),
        onUse: () => {
          if (on) {
            setOn(false);
            setBalls(true);
            completeQuest("fan");
          } else {
            setOn(true);
            setBalls(false);
          }
        },
      }),
    [on],
  );

  useFrame((_, dt) => {
    speed.current += ((on ? 3 : 0) - speed.current) * Math.min(1, dt * 0.8);
    if (blades.current) blades.current.rotation.y += dt * speed.current;
    if (trap.current) {
      const target = balls ? Math.PI / 2 - 0.15 : 0;
      trap.current.rotation.x += (target - trap.current.rotation.x) * Math.min(1, dt * 4);
    }
  });

  return (
    <group>
      <CeilingColliders />
      {/* fan body */}
      <group position={[0, WALL_H, 0]}>
        <mesh position={[0, -4, 0]}>
          <cylinderGeometry args={[1.2, 1.2, 8, 12]} />
          <meshStandardMaterial color="#5a4634" roughness={0.5} metalness={0.3} />
        </mesh>
        <mesh position={[0, -9, 0]}>
          <cylinderGeometry args={[5, 5.5, 3, 24]} />
          <meshStandardMaterial color="#4a3729" roughness={0.5} metalness={0.3} />
        </mesh>
        <group ref={blades} position={[0, -9.5, 0]}>
          {Array.from({ length: 4 }, (_, i) => (
            <mesh key={i} rotation={[0, (i * Math.PI) / 2, 0]} position={[Math.cos((i * Math.PI) / 2) * 14, 0, -Math.sin((i * Math.PI) / 2) * 14]}>
              <boxGeometry args={[22, 0.6, 6]} />
              <meshStandardMaterial color="#7a5a3c" roughness={0.6} />
            </mesh>
          ))}
        </group>
        {/* pull chain with a wooden fob */}
        <mesh position={[4, -17, 0]}>
          <cylinderGeometry args={[0.12, 0.12, 13, 6]} />
          <meshStandardMaterial color="#d9d9d9" metalness={0.8} roughness={0.3} />
        </mesh>
        <mesh position={[4, -24, 0]}>
          <cylinderGeometry args={[0.6, 0.8, 2.2, 10]} />
          <meshStandardMaterial color="#7a5a3c" roughness={0.6} />
        </mesh>
      </group>

      {/* trapdoor: a ceiling panel hinged on its far edge that swings down */}
      <group position={[TRAP_POS[0], WALL_H - 0.2, TRAP_POS[1]]}>
        {/* dark cavity above the opening */}
        <mesh position={[0, 3, 0]}>
          <boxGeometry args={[TRAP[0], 6, TRAP[1]]} />
          <meshStandardMaterial color="#141210" roughness={1} />
        </mesh>
        {/* frame */}
        <mesh position={[0, 0.05, 0]}>
          <boxGeometry args={[TRAP[0] + 2, 0.5, TRAP[1] + 2]} />
          <meshStandardMaterial color="#ffffff" roughness={0.7} />
        </mesh>
        <group ref={trap} position={[0, -0.2, -TRAP[1] / 2]}>
          <mesh position={[0, 0, TRAP[1] / 2]}>
            <boxGeometry args={[TRAP[0] - 0.5, 0.6, TRAP[1] - 0.5]} />
            <meshStandardMaterial color="#f7f7f5" roughness={0.8} />
          </mesh>
        </group>
      </group>

      {/* own Suspense so texture loading never unmounts the rest of the scene */}
      {balls && (
        <Suspense fallback={null}>
          <SkillsBalls origin={[TRAP_POS[0], WALL_H + 4, TRAP_POS[1]]} />
        </Suspense>
      )}
    </group>
  );
};

export default Fan;
