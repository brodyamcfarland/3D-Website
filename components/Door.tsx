import { useCompoundBody } from "@react-three/cannon";
import { useFrame, useThree } from "@react-three/fiber";
import { useRouter } from "next/router";
import { useEffect, useRef } from "react";
import { Group, Vector2, Vector3 } from "three";
import { playerPos } from "../lib/input";
import { registerInteractable } from "../lib/interact";
import { go } from "../lib/navigate";
import { getViewing, player } from "../lib/player";
import { PORTFOLIO_URL } from "../lib/portfolio";
import { DOOR_W } from "../lib/bedroom";
import { enterRoom, prefetchRoom, type RoomId } from "../lib/rooms";

const rayCentre = new Vector2(0, 0);

/** Where a door goes: another room in the building, or off the site entirely. */
export type DoorTarget = { kind: "room"; room: RoomId } | { kind: "url"; href: string };

interface Props {
  /** cannon body name — lib/portfolio.ts's `targets` keys off it if the ball should trigger it */
  name: string;
  /** slab centre at floor level */
  position: [number, number, number];
  /** slab yaw. The default faces the front of the door along -z, into a room from its +z wall. */
  rotationY?: number;
  target?: DoorTarget;
  /** full prompt sentence, and its button-sized form for the mobile context button */
  label?: string;
  short?: string;
  /** unique interactable id — lib/interact.ts is one flat map and there are several doors now */
  id?: string;
}

/** Past this, skip the raycast entirely. */
const PROMPT_RANGE = 30;
/** Walk this close to a door into another room and its chunk starts downloading, so the swap has
 *  nothing to wait for. Same idea as Fan.tsx only preloading its music once the quest is reachable. */
const PREFETCH_RANGE = 55;
/** How far above the handle the prompt floats — clear of the lever without drifting off it. */
const PROMPT_LIFT = 6;
/** One press: the lever swings down and springs back over this long. */
const PRESS_MS = 420;
/** How far it swings, radians. A real lever travels about 30 degrees before the latch gives. */
const PRESS_TURN = 0.55;

const W = DOOR_W;
const H = 47;
const T = 2;
const white = "#f7f5f0";
const trim = "#ffffff";

const Panel = ({ x, y, w, h }: { x: number; y: number; w: number; h: number }) => (
  <group position={[x, y, 0]}>
    {/* recessed field */}
    <mesh position={[0, 0, -T / 2 - 0.05]}>
      <boxGeometry args={[w, h, 0.3]} />
      <meshStandardMaterial color="#ebe8e1" roughness={0.8} />
    </mesh>
    {/* raised centre square */}
    <mesh position={[0, 0, -T / 2 - 0.45]}>
      <boxGeometry args={[w - 2.4, h - 2.4, 0.6]} />
      <meshStandardMaterial color={white} roughness={0.7} />
    </mesh>
  </group>
);

/**
 * A panelled door: white slab with four square raised panels in a 2x2 grid and a silver lever
 * handle. The front faces along the slab's local -z, so the default rotation puts it facing into a
 * room from that room's +z wall.
 *
 * Used for every door in the building — the bedroom's, which now opens onto the arcade, and the
 * arcade's, which comes back. `target` decides which: a room swaps the subtree under the shared
 * Canvas (see lib/rooms.ts), a url leaves the site.
 */
const Door = ({
  name,
  position,
  rotationY = -Math.PI,
  target = { kind: "url", href: PORTFOLIO_URL },
  label = "go back to the 2-D website",
  short = "leave",
  id = "door",
}: Props) => {
  const [ref] = useCompoundBody<Group>(() => ({
    type: "Static", // fixed in its frame; the ball just bounces off
    position,
    rotation: [0, rotationY, 0],
    shapes: [{ type: "Box", args: [W, H, T], position: [0, H / 2 + 0.5, 0] }],
  }));
  const handle = useRef<Group>(null);
  const lever = useRef<Group>(null);
  const looking = useRef(false);
  const warmed = useRef(false);
  /** performance.now() of the last press; 0 = never. Drives the lever dipping and springing back. */
  const pressedAt = useRef(0);
  // Reused: anchor() is called every frame while you stand near the door, and interact.ts clones
  // whatever it is handed, so returning one scratch vector allocates nothing.
  const anchorAt = useRef(new Vector3(position[0], H / 2, position[2]));
  const router = useRouter();
  const get = useThree((s) => s.get);
  useFrame(() => {
    // You open a door by its handle, so the prompt wants the crosshair on the handle rather than
    // anywhere on the slab — otherwise "press E" hangs over a blank stretch of door and reads as
    // the whole wall being interactive.
    if (!handle.current) return;
    const d = Math.hypot(playerPos.x - position[0], playerPos.z - position[2]);
    // Spend the arcade's bytes on someone who is plausibly walking through, and spend them before
    // they arrive rather than at the press — so the fade has nothing to wait for.
    if (d < PREFETCH_RANGE && target.kind === "room" && !warmed.current) {
      warmed.current = true;
      prefetchRoom(target.room);
    }
    if (d > PROMPT_RANGE) {
      looking.current = false; // too far for the prompt — skip the raycast entirely
      return;
    }
    const { raycaster, camera } = get();
    raycaster.setFromCamera(rayCentre, camera);
    looking.current = raycaster.intersectObject(handle.current, true).length > 0;

    // The prompt hangs off the handle itself rather than a computed point above the door, so it
    // stays put whichever wall a door is on and points at the thing you actually press. Read from
    // the live transform for the same reason — no trigonometry to get out of step with the model.
    handle.current.getWorldPosition(anchorAt.current);
    anchorAt.current.y += PROMPT_LIFT;
  });

  // The lever dips and springs back on a press. sin() over the window gives the whole down-and-up
  // in one expression, and it runs to completion on its own — the room swap fades over the top of
  // it, so you see the handle go down as the screen goes dark rather than teleporting mid-turn.
  useFrame(() => {
    if (!lever.current) return;
    const t = (performance.now() - pressedAt.current) / PRESS_MS;
    lever.current.rotation.z = pressedAt.current && t >= 0 && t <= 1 ? -Math.sin(t * Math.PI) * PRESS_TURN : 0;
  });
  useEffect(
    () =>
      registerInteractable({
        id,
        position: new Vector3(position[0], 0, position[2]),
        radius: 16, // right up against the door
        anchor: () => anchorAt.current,
        label: () => (player.action || getViewing() || !looking.current ? null : label),
        short: () => short,
        onUse: () => {
          pressedAt.current = performance.now();
          if (target.kind === "url") go(router, target.href);
          else enterRoom(target.room);
        },
      }),
    [router, id, label, short, target, position],
  );
  const pw = W / 2 - 4;
  const ph = H / 2 - 5;
  return (
    <>
      {/* jamb + head casing. Rotated with the slab and offset along the door's OWN axis, not world z,
          so a door on any wall keeps its casing on the right side of itself. */}
      <group position={position} rotation={[0, rotationY, 0]}>
        <group position={[0, 0, -0.3]}>
        {[-1, 1].map((s) => (
          <mesh key={s} position={[s * (W / 2 + 1.2), (H + 0.6) / 2, 0]}>
            <boxGeometry args={[2.4, H + 0.6, 3]} />
            <meshStandardMaterial color={trim} roughness={0.6} />
          </mesh>
        ))}
        <mesh position={[0, H + 0.6 + 1.2, 0]}>
            <boxGeometry args={[W + 4.8, 2.4, 3]} />
            <meshStandardMaterial color={trim} roughness={0.6} />
          </mesh>
        </group>
      </group>
      {/* the slab rides on the physics body; body rotation is -π so local +z faces into the room → build on -z */}
      <group ref={ref} name={name}>
        <group position={[0, H / 2 + 0.5, 0]} rotation={[0, Math.PI, 0]}>
          <mesh>
            <boxGeometry args={[W, H, T]} />
            <meshStandardMaterial color={white} roughness={0.7} />
          </mesh>
          {/* 2 × 2 square panels, centred on the slab */}
          {[-1, 1].map((sx) => [-1, 1].map((sy) => <Panel key={`${sx}${sy}`} x={sx * (W / 4)} y={sy * (H / 4 - 1) + 2} w={pw} h={ph} />))}
          {/* silver lever handle on the left edge (hinge is on the right), plus a rose plate */}
          <group ref={handle} position={[-W / 2 + 3, 1, -T / 2 - 0.4]}>
            {/* What the crosshair actually has to hit. The lever itself is only ~0.8 thick, which is a
                cruel target at a distance and worse on a phone, where you aim by dragging the whole
                view — so the hit volume is a padded box around the rose and the lever. three's
                raycaster tests layers, not visibility, so an invisible mesh is still hit while
                drawing nothing. */}
            <mesh visible={false} position={[2, 0, -1.2]}>
              <boxGeometry args={[10, 5.5, 4.5]} />
            </mesh>
            <mesh>
              <cylinderGeometry args={[1.1, 1.1, 0.6, 20]} />
              <meshStandardMaterial color="#c8c9cc" metalness={0.9} roughness={0.25} />
            </mesh>
            <mesh position={[0, 0, -1]}>
              <cylinderGeometry args={[0.45, 0.45, 2, 12]} />
              <meshStandardMaterial color="#c8c9cc" metalness={0.9} roughness={0.25} />
            </mesh>
            {/* The lever, in its own group so the rotation pivots at the spindle rather than about
                the bar's own middle — otherwise pressing it see-saws instead of swinging down. */}
            <group ref={lever} position={[0, 0, -1.9]}>
              <mesh position={[2.4, 0, 0]}>
                <boxGeometry args={[5.6, 0.8, 0.8]} />
                <meshStandardMaterial color="#c8c9cc" metalness={0.9} roughness={0.25} />
              </mesh>
            </group>
          </group>
          {/* hinges on the right edge */}
          {[-18, 0, 18].map((y) => (
            <mesh key={y} position={[W / 2 + 0.6, y, 0]}>
              <boxGeometry args={[1.8, 4, 0.9]} />
              <meshStandardMaterial color="#b5b7ba" metalness={0.8} roughness={0.35} />
            </mesh>
          ))}
        </group>
      </group>
    </>
  );
};

export default Door;
