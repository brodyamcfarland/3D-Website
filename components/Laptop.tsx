import { useCompoundBody } from "@react-three/cannon";
import { RoundedBox, useTexture } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { Group, SRGBColorSpace, Vector3 } from "three";
import { desk, DESK_TRAVEL } from "../lib/desk";
import { registerInteractable } from "../lib/interact";
import { getViewing, player, setViewing } from "../lib/player";

interface Props {
  name: string;
  /** world position of the laptop's base (bottom of the keyboard deck) */
  position?: [number, number, number];
  /** overall size multiplier (1 = a 20 x 13 unit laptop) */
  scale?: number;
  /** rides up and down with the standing desk */
  onDesk?: boolean;
  /** yaw in radians; positive turns the screen toward -x */
  rotationY?: number;
}

// geometry in units at scale 1 (laptop-local: +z is the front, where the user sits)
const W = 20; // width
const D = 13; // depth of the base
const BASE_T = 0.9;
const LID_T = 0.5;
const LID_H = 13; // lid height (along its tilted face)
const LID_TILT = 0.28; // lean back from vertical, radians
const HINGE_Z = -D / 2 + 0.3;
const BEZEL = 0.6;

const body = "#3a3a3f";
const bodyDark = "#2b2b30";

// lid centre (laptop-local, unscaled): hinge at the back edge, lid rising and leaning back
const lidUp = new Vector3(0, Math.cos(LID_TILT), -Math.sin(LID_TILT)); // along the lid face
const lidNormal = new Vector3(0, Math.sin(LID_TILT), Math.cos(LID_TILT)); // out of the screen
const hinge = new Vector3(0, BASE_T, HINGE_Z);
const lidCentre = hinge.clone().add(lidUp.clone().multiplyScalar(LID_H / 2));
const screenCentre = lidCentre.clone().add(lidNormal.clone().multiplyScalar(LID_T / 2 + 0.01));

/**
 * A simple built laptop: base with keyboard and trackpad, lid hinged at the back leaning LID_TILT,
 * screen inset on the lid's face. Use it (E) to glide the camera in and open the projects panel.
 */
const Laptop = ({ name, position = [0, 0, 0], scale = 1, onDesk = false, rotationY = 0 }: Props) => {
  const [x, y, z] = position;
  const s = scale;

  const [ref, api] = useCompoundBody<Group>(() => ({
    type: onDesk ? "Static" : "Dynamic",
    mass: 1,
    position: [x, y, z],
    rotation: [0, rotationY, 0],
    shapes: [
      { type: "Box", args: [W * s, BASE_T * s, D * s], position: [0, (BASE_T / 2) * s, 0] },
      {
        type: "Box",
        args: [W * s, LID_H * s, LID_T * s],
        position: [lidCentre.x * s, lidCentre.y * s, lidCentre.z * s],
        rotation: [-LID_TILT, 0, 0],
      },
    ],
  }));
  const screen = useTexture("/textures/room/laptop_screen.jpg", (t) => {
    t.colorSpace = SRGBColorSpace;
  });

  // world-space screen centre / facing direction (follows the desk lift and yaw)
  const screenWorld = () => {
    const dy = onDesk ? -DESK_TRAVEL * (1 - desk.lift) : 0;
    const rot = (v: Vector3) => new Vector3(v.x * Math.cos(rotationY) + v.z * Math.sin(rotationY), v.y, -v.x * Math.sin(rotationY) + v.z * Math.cos(rotationY));
    const centre = new Vector3(x, y + dy, z).add(rot(screenCentre.clone().multiplyScalar(s)));
    return { centre, normal: rot(lidNormal) };
  };

  useEffect(() => {
    if (name !== "laptop") return;
    return registerInteractable({
      id: "laptop",
      position: new Vector3(x, 0, z),
      radius: 30,
      anchor: () =>
        screenWorld()
          .centre.clone()
          .add(new Vector3(0, (LID_H / 2 + 3) * s, 0)),
      label: () => (player.held || player.action || getViewing() ? null : "view projects"),
      onUse: () => {
        const { centre, normal } = screenWorld();
        setViewing("laptop", { pos: centre.clone().add(normal.multiplyScalar(16 * s)), look: centre });
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, x, y, z, s, rotationY]);

  // ride the standing desk — but only message the physics worker while the desk is actually moving
  const sentLift = useRef(NaN);
  useFrame(() => {
    if (!onDesk || desk.lift === sentLift.current) return;
    sentLift.current = desk.lift;
    const dy = -DESK_TRAVEL * (1 - desk.lift);
    api.position.set(x, y + dy, z);
    api.rotation.set(0, rotationY, 0);
  });

  return (
    <group ref={ref} name={name}>
      <group scale={s}>
        {/* base */}
        <RoundedBox args={[W, BASE_T, D]} radius={0.25} smoothness={3} position={[0, BASE_T / 2, 0]}>
          <meshStandardMaterial color={body} metalness={0.6} roughness={0.4} />
        </RoundedBox>
        {/* keyboard well + keys */}
        <mesh position={[0, BASE_T + 0.02, -D / 2 + 4.4]}>
          <boxGeometry args={[W - 3, 0.08, 6]} />
          <meshStandardMaterial color={bodyDark} roughness={0.8} />
        </mesh>
        {Array.from({ length: 5 }, (_, r) =>
          Array.from({ length: 14 }, (_, c) => (
            <mesh key={`${r}-${c}`} position={[-W / 2 + 2.1 + c * ((W - 3.6) / 13), BASE_T + 0.12, -D / 2 + 2 + r * 1.2]}>
              <boxGeometry args={[0.95, 0.14, 0.95]} />
              <meshStandardMaterial color="#1c1c20" roughness={0.7} />
            </mesh>
          )),
        )}
        {/* trackpad */}
        <mesh position={[0, BASE_T + 0.03, D / 2 - 2.6]}>
          <boxGeometry args={[7, 0.06, 4]} />
          <meshStandardMaterial color="#45454b" metalness={0.5} roughness={0.35} />
        </mesh>
        {/* lid: hinged at the back, leaning back */}
        <group position={lidCentre.toArray()} rotation={[-LID_TILT, 0, 0]}>
          <RoundedBox args={[W, LID_H, LID_T]} radius={0.2} smoothness={3}>
            <meshStandardMaterial color={body} metalness={0.6} roughness={0.4} />
          </RoundedBox>
          {/* black bezel then the lit screen, both on the front face */}
          <mesh position={[0, 0, LID_T / 2 + 0.01]}>
            <planeGeometry args={[W - 0.6, LID_H - 0.6]} />
            <meshStandardMaterial color="#0a0a0c" roughness={0.5} />
          </mesh>
          <mesh position={[0, -0.1, LID_T / 2 + 0.03]}>
            <planeGeometry args={[W - BEZEL * 2, LID_H - BEZEL * 2 - 0.4]} />
            <meshStandardMaterial map={screen} emissive="#ffffff" emissiveMap={screen} emissiveIntensity={0.9} roughness={0.3} />
          </mesh>
          {/* glowing logo on the back of the lid */}
          <mesh position={[0, 0.5, -LID_T / 2 - 0.01]} rotation={[0, Math.PI, 0]}>
            <circleGeometry args={[1.1, 24]} />
            <meshStandardMaterial color="#dfe6ee" emissive="#dfe6ee" emissiveIntensity={0.8} />
          </mesh>
        </group>
        {/* hinge barrel */}
        <mesh position={[0, BASE_T, HINGE_Z]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.35, 0.35, W - 4, 12]} />
          <meshStandardMaterial color={bodyDark} metalness={0.7} roughness={0.35} />
        </mesh>
      </group>
    </group>
  );
};

export default Laptop;
