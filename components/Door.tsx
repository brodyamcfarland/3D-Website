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
import { DOOR_W, DOOR_X, HALF } from "../lib/bedroom";

const rayCentre = new Vector2(0, 0);

interface Props {
  name: string;
}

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
 * The bedroom's entry door in the right-hand corner of the near wall: white slab with four square
 * raised panels in a 2×2 grid and a silver lever handle. The front (-z) faces into the room.
 * `name` selects the navigation target when the ball hits it.
 */
const Door = ({ name }: Props) => {
  const [ref] = useCompoundBody<Group>(() => ({
    type: "Static", // fixed in its frame; the ball just bounces off
    position: [DOOR_X, 0, HALF - 1.5],
    rotation: [0, -Math.PI, 0],
    shapes: [{ type: "Box", args: [W, H, T], position: [0, H / 2 + 0.5, 0] }],
  }));
  const handle = useRef<Group>(null);
  const looking = useRef(false);
  const router = useRouter();
  const get = useThree((s) => s.get);
  useFrame(() => {
    // You open a door by its handle, so the prompt wants the crosshair on the handle rather than
    // anywhere on the slab — otherwise "press E" hangs over a blank stretch of door and reads as
    // the whole wall being interactive.
    if (!handle.current) return;
    if (Math.hypot(playerPos.x - DOOR_X, playerPos.z - HALF) > 30) {
      looking.current = false; // too far for the prompt — skip the raycast entirely
      return;
    }
    const { raycaster, camera } = get();
    raycaster.setFromCamera(rayCentre, camera);
    looking.current = raycaster.intersectObject(handle.current, true).length > 0;
  });
  useEffect(
    () =>
      registerInteractable({
        id: "portfolio-door",
        position: new Vector3(DOOR_X, 0, HALF),
        radius: 16, // right up against the door
        anchor: () => new Vector3(DOOR_X, H + 5, HALF - 4),
        label: () => (player.action || getViewing() || !looking.current ? null : "go back to the 2-D website"),
        short: () => "leave",
        onUse: () => go(router, PORTFOLIO_URL),
      }),
    [router],
  );
  const pw = W / 2 - 4;
  const ph = H / 2 - 5;
  return (
    <>
      {/* jamb + head casing (static, in world space) */}
      <group position={[DOOR_X, 0, HALF - 1.2]}>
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
            <mesh position={[2.4, 0, -1.9]}>
              <boxGeometry args={[5.6, 0.8, 0.8]} />
              <meshStandardMaterial color="#c8c9cc" metalness={0.9} roughness={0.25} />
            </mesh>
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
