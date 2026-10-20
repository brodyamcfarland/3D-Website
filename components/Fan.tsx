import { useBox } from "@react-three/cannon";
import { useTexture } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { Suspense, useEffect, useRef, useState } from "react";
import { BackSide, Group, PointLight, SRGBColorSpace, Vector3 } from "three";
import { registerInteractable } from "../lib/interact";
import { setDiscoOn } from "../lib/disco";
import { preloadFanMusic, startFanMusic, stopFanMusic } from "../lib/fanMusic";
import { playSfx } from "../lib/sfx";
import { bump } from "../lib/stats";
import { useQuality } from "../lib/quality";
import { availableIn, completeQuest, questAvailable, useQuests } from "../lib/quests";
import { ROOM, TRAP, TRAP_POS, WALL_H } from "../lib/bedroom";
import SkillsBalls from "./SkillsBalls";

/**
 * Ceiling fan with a pull chain. Pull it (E) to switch the fan off — which also drops a
 * trapdoor in the ceiling and dumps the skills balls into the room. Pull again to switch the
 * fan back on, close the trapdoor and clean the balls up.
 */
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

// ---------- disco mode: a spinning mirror ball with light shafts replaces the fan while it's off ----------
const DISCO_COLORS = ["#ff4d6d", "#4ec2e2", "#ffd166", "#7c3aed", "#2bd47d", "#ff8a3d"];

/**
 * The disco's hue-cycling wash. Always mounted and faded by intensity rather than mounted with the
 * disco ball: adding or removing a light changes the light count every lit material is compiled
 * for, so mounting these with the ball recompiled the whole room the moment the chain was pulled.
 */
const DiscoLights = ({ on }: { on: boolean }) => {
  const low = useQuality().tier === "low"; // phones get one wash light
  const l1 = useRef<PointLight>(null);
  const l2 = useRef<PointLight>(null);
  useFrame((state, dt) => {
    const t = state.clock.elapsedTime;
    const f = Math.min(1, dt * 3);
    for (const [l, max, phase] of [
      [l1.current, 70, 0],
      [l2.current, 45, 0.5],
    ] as const) {
      if (!l) continue;
      l.intensity += ((on ? max : 0) - l.intensity) * f;
      if (on) l.color.setHSL((t * 0.12 + phase) % 1, 0.9, 0.6);
    }
  });
  return (
    <group position={[0, WALL_H - 14, 0]}>
      <pointLight ref={l1} position={[0, 0, 0]} intensity={0} decay={1} color="#ff4d6d" />
      {!low && <pointLight ref={l2} position={[0, -6, 0]} intensity={0} decay={1} color="#4ec2e2" />}
    </group>
  );
};

const DiscoBall = () => {
  const low = useQuality().tier === "low"; // phones get half the shafts
  const ball = useRef<Group>(null);
  useFrame((_, dt) => {
    if (ball.current) ball.current.rotation.y += dt * 1.1;
  });
  return (
    <group position={[0, WALL_H - 4, 0]}>
      {/* hanger rod + the same pull chain, so you can switch back */}
      <mesh position={[0, -2, 0]}>
        <cylinderGeometry args={[0.3, 0.3, 4, 8]} />
        <meshStandardMaterial color="#2c2c30" metalness={0.8} roughness={0.3} />
      </mesh>
      <mesh position={[4, -13, 0]}>
        <cylinderGeometry args={[0.12, 0.12, 13, 6]} />
        <meshStandardMaterial color="#d9d9d9" metalness={0.8} roughness={0.3} />
      </mesh>
      <mesh position={[4, -20, 0]}>
        <cylinderGeometry args={[0.6, 0.8, 2.2, 10]} />
        <meshStandardMaterial color="#7a5a3c" roughness={0.6} />
      </mesh>
      {/* faceted mirror ball with spinning coloured shafts */}
      <group ref={ball} position={[0, -10, 0]}>
        <mesh>
          <sphereGeometry args={[6, 20, 14]} />
          <meshStandardMaterial color="#dfe4ea" metalness={1} roughness={0.12} flatShading />
        </mesh>
        {/* eighteen room-length shafts: downward ring, staggered horizontal ring, and an upward ring across the ceiling */}
        {[
          ...Array.from({ length: 6 }, (_, i) => ({ yaw: (i / 6) * Math.PI * 2, tilt: 1.0, len: 135, c: DISCO_COLORS[i] })),
          ...Array.from({ length: 6 }, (_, i) => ({ yaw: ((i + 0.25) / 6) * Math.PI * 2, tilt: 1.55, len: 140, c: DISCO_COLORS[(i + 2) % 6] })),
          ...Array.from({ length: 6 }, (_, i) => ({ yaw: ((i + 0.5) / 6) * Math.PI * 2, tilt: 2.25, len: 115, c: DISCO_COLORS[(i + 3) % 6] })),
        ]
          .filter((_, i) => !low || i % 2 === 0)
          .map((s, i) => (
            <group key={i} rotation={[0, s.yaw, 0]}>
              <group rotation={[s.tilt, 0, 0]}>
                <mesh position={[0, -s.len / 2, 0]}>
                  <coneGeometry args={[5, s.len, 8, 1, true]} />
                  {/* front faces only: halves the transparent overdraw of eighteen room-length beams */}
                  <meshBasicMaterial color={s.c} transparent opacity={0.07} depthWrite={false} />
                </mesh>
              </group>
            </group>
          ))}
      </group>
    </group>
  );
};

const Fan = () => {
  const blades = useRef<Group>(null);
  const legend = useTexture("/textures/room/skills_legend.png", (t) => {
    t.colorSpace = SRGBColorSpace;
  });
  const trap = useRef<Group>(null);
  const speed = useRef(3);
  const [on, setOn] = useState(true);
  const [balls, setBalls] = useState(false);
  // The track is 1.5 MB and the chain is the very last quest, so it is fetched only once this
  // visitor can actually pull it — everyone else never spends the bytes. Howler queues a play
  // issued mid-download anyway, so the worst case is a party that starts a beat late.
  const quests = useQuests();
  const chainReady = availableIn(quests, "fan");
  useEffect(() => {
    if (chainReady) preloadFanMusic();
  }, [chainReady]);
  // leaving the room (page change) ends the party
  useEffect(
    () => () => {
      stopFanMusic();
      setDiscoOn(false);
    },
    [],
  );

  useEffect(
    () =>
      registerInteractable({
        id: "fan",
        position: new Vector3(0, 0, 0),
        radius: USE_RADIUS,
        promptHeight: WALL_H - 27,
        label: () => (!questAvailable("fan") ? null : on ? "pull the chain: disco time" : "pull the chain: back to normal"),
        onUse: () => {
          playSfx("chain");
          bump("fanPulls");
          setTimeout(() => playSfx("trapdoor"), 300); // the hatch follows the pull
          if (on) {
            setOn(false);
            setBalls(true);
            setDiscoOn(true); // lets other systems (closet mirrors) cheapen themselves during the party
            completeQuest("fan");
            startFanMusic(); // the party track loops until the fan comes back on
          } else {
            setOn(true);
            setBalls(false);
            setDiscoOn(false);
            stopFanMusic();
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
      {!on && <DiscoBall />}
      {/* hue-cycling wash so the whole room parties */}
      <DiscoLights on={!on} />
      {/* fan body (hidden while the disco ball has its spot) */}
      <group position={[0, WALL_H, 0]} visible={on}>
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
        {/* hollow black shaft: interior faces only, open at the bottom */}
        <mesh position={[0, 4, 0]}>
          <boxGeometry args={[TRAP[0], 8, TRAP[1]]} />
          <meshStandardMaterial color="#0a0908" roughness={1} side={BackSide} />
        </mesh>
        {/* frame: four trim strips around the opening (not a solid slab) */}
        {[
          [0, -TRAP[1] / 2 - 0.5, TRAP[0] + 2, 1],
          [0, TRAP[1] / 2 + 0.5, TRAP[0] + 2, 1],
          [-TRAP[0] / 2 - 0.5, 0, 1, TRAP[1]],
          [TRAP[0] / 2 + 0.5, 0, 1, TRAP[1]],
        ].map(([x, z, w, d], i) => (
          <mesh key={i} position={[x, 0.05, z]}>
            <boxGeometry args={[w, 0.5, d]} />
            <meshStandardMaterial color="#ffffff" roughness={0.7} />
          </mesh>
        ))}
        <group ref={trap} position={[0, -0.2, -TRAP[1] / 2]}>
          <mesh position={[0, 0, TRAP[1] / 2]}>
            <boxGeometry args={[TRAP[0] - 0.5, 0.6, TRAP[1] - 0.5]} />
            <meshStandardMaterial color="#f7f7f5" roughness={0.8} />
          </mesh>
          {/* skills legend on the inner face: hidden while closed, reads like a poster when the door hangs open */}
          <mesh position={[0, 0.31, TRAP[1] / 2]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[TRAP[0] - 2, TRAP[1] - 2]} />
            <meshStandardMaterial map={legend} emissive="#ffffff" emissiveMap={legend} emissiveIntensity={0.35} roughness={0.8} />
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
