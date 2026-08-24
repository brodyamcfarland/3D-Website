import { useCompoundBody } from "@react-three/cannon";
import { Gltf } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { Group, Vector3 } from "three";
import { desk, DESK_TRAVEL } from "../lib/desk";
import { registerInteractable } from "../lib/interact";
import { player } from "../lib/player";
import { PHONE_SPOT } from "./Desk";

interface Props {
  /** world position of the phone's base on the stand */
  position?: [number, number, number];
  /** model scale; collision shape scales with it (14 = the original floor-sized phone) */
  scale?: number;
}

export const PHONE_SCALE = 3;
export const STAND_TILT = 0.2; // radians; the stand's back plate and the resting phone share this lean

/**
 * The iPhone. Rests in its stand on the desk (riding the lift), can be picked up (E), thrown (hold click),
 * and picked up again wherever it lands. While held, E opens Contact (email).
 */
const Phone = ({ position = PHONE_SPOT, scale = PHONE_SCALE }: Props) => {
  const [x, y, z] = position;
  const k = scale / 14;
  const [ref, api] = useCompoundBody<Group>(() => ({
    mass: 2,
    position: [x - 2 * k, y, z],
    rotation: [-STAND_TILT, 0, 0],
    linearDamping: 0.05,
    angularDamping: 0.6,
    shapes: [{ type: "Box", args: [22 * k, 46 * k, 3 * k], position: [2 * k, 19 * k, 0] }],
  }));
  const body = useRef<Group>(null);
  const wasLoose = useRef(true); // true so the first frame switches the resting phone to mass 0
  const pos = useRef(new Vector3(x, y, z));
  useEffect(() => api.position.subscribe((p) => pos.current.set(p[0], p[1], p[2])), [api]);

  useEffect(() => {
    player.phoneState = "stand";
    player.throwPhone = (start, vel) => {
      player.phoneState = "loose";
      api.mass.set(2); // dynamic only while airborne/loose
      api.wakeUp();
      api.position.set(...start);
      api.velocity.set(...vel);
      api.angularVelocity.set(4, 2, 0);
    };
    return () => {
      player.throwPhone = null;
    };
  }, [api]);

  useEffect(
    () =>
      registerInteractable({
        id: "phone-stand",
        position: new Vector3(x, 0, z),
        radius: 28,
        anchor: () => new Vector3(x, y + 44 * k - DESK_TRAVEL * (1 - desk.lift) + 2, z),
        label: () => (player.held === "phone" && !player.action ? "put the phone back on the stand" : null),
        onUse: () => {
          player.held = null;
          player.phoneState = "stand";
        },
      }),
    [x, y, z, k],
  );

  useEffect(
    () =>
      registerInteractable({
        id: "phone",
        position: pos.current,
        radius: 30,
        anchor: () => pos.current.clone().add(new Vector3(0, 44 * k + 2, 0)),
        label: () => (player.held || player.action || player.phoneState === "held" ? null : "pick up the phone"),
        onUse: () => {
          player.held = "phone";
          player.phoneState = "held";
        },
      }),
    [k],
  );

  useFrame(() => {
    const state = player.phoneState;
    if (state === "held" && player.held !== "phone") player.phoneState = "loose"; // dropped by something else
    // static (mass 0) except while loose — a dynamic body pinned per-frame jitters against gravity
    const loose = state === "loose";
    if (loose !== wasLoose.current) {
      wasLoose.current = loose;
      api.mass.set(loose ? 2 : 0);
    }
    if (state === "stand") {
      // pinned to the stand, riding the standing-desk lift
      const dy = -DESK_TRAVEL * (1 - desk.lift);
      api.wakeUp();
      api.position.set(x - 2 * k, y + dy, z); // model is offset +2k in x; centre it on the stand
      api.rotation.set(-STAND_TILT, 0, 0);
      api.velocity.set(0, 0, 0);
      api.angularVelocity.set(0, 0, 0);
    } else if (state === "held") {
      // parked out of the way while the view-model phone is shown in the hand
      api.position.set(0, -50, 0);
      api.velocity.set(0, 0, 0);
    }
    if (body.current) body.current.visible = state !== "held";
    // fell out of the room → back on the stand
    const p = pos.current;
    if (state === "loose" && (p.y < -40 || Math.abs(p.x) > 200 || Math.abs(p.z) > 200)) player.phoneState = "stand";
  });

  return (
    <group ref={ref} name="phone">
      <group ref={body}>
        <Gltf src="/models/phone.gltf" scale={scale} />
      </group>
    </group>
  );
};

export default Phone;
