import { useCompoundBody } from "@react-three/cannon";
import { useFrame } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { Group, Vector3 } from "three";
import { desk, DESK_TRAVEL } from "../lib/desk";
import { registerInteractable } from "../lib/interact";
import { player } from "../lib/player";
import { PHONE_SCALE, PHONE_SPOT, STAND_TILT } from "../lib/desk";
import PhoneModel from "./PhoneModel";

interface Props {
  /** world position of the phone's base on the stand */
  position?: [number, number, number];
  /** model scale; collision shape scales with it (14 = the original floor-sized phone) */
  scale?: number;
}

/**
 * The phone. Snaps onto the magnet stand on the desk (riding the lift), can be picked up (E), thrown (hold click),
 * and picked up again wherever it lands. While held, E unlocks the phone UI (Mail / Lights / Weeny Jump).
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
  const thrownAt = useRef(-Infinity);
  const sentPin = useRef<string | null>(null); // what the body was last pinned to (see useFrame)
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
      // `pos` only catches up when the physics worker reports back (a frame or two later),
      // and while held it reads the parked spot far under the room — which the lost-phone
      // check below would treat as "fell out" and snap the throw straight back to the stand.
      pos.current.set(...start);
      thrownAt.current = performance.now();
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
        label: () => (player.held === "phone" && !player.action ? "snap the phone onto the magnet stand" : null),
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
    // A pinned phone is static, so it only needs placing when it is first pinned or the desk under it
    // moves — not every frame (six worker messages a frame, and a wakeUp that kept the world awake).
    const pinned = state === "stand" ? `stand:${desk.lift}` : state === "held" ? "held" : null;
    if (pinned !== sentPin.current) {
      sentPin.current = pinned;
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
    }
    if (body.current) body.current.visible = state !== "held";
    // fell out of the room → back on the stand (ignored briefly after a throw, so a late
    // physics update carrying the old parked position can't cancel the throw)
    const p = pos.current;
    const settling = performance.now() - thrownAt.current < 500;
    if (state === "loose" && !settling && (p.y < -40 || Math.abs(p.x) > 200 || Math.abs(p.z) > 200)) player.phoneState = "stand";
  });

  return (
    <group ref={ref} name="phone">
      <group ref={body}>
        <PhoneModel scale={scale} />
      </group>
    </group>
  );
};

export default Phone;
