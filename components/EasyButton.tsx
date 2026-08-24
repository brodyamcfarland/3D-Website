import { Decal } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { CanvasTexture, Group, SRGBColorSpace, Vector2, Vector3 } from "three";
import { loadEasyStats, pressEasy, useEasyStats } from "../lib/easy";
import { playerPos } from "../lib/input";
import { registerInteractable } from "../lib/interact";
import { player } from "../lib/player";
import { playSfx, stopSfx } from "../lib/sfx";
import { NamePlate } from "./avatarPieces";

const centre = new Vector2(0, 0);

/**
 * The "That was easy" button: black plastic base, dark collar and a big red dome that sinks
 * when pressed (E nearby), playing the clip at public/sfx/easy.mp3 — swap that file for any clip you like.
 * Sits on the dresser next to the TV; `position` is parent-local, `world` is for the prompt.
 */
interface Props {
  /** parent-local position of the button's base */
  position: [number, number, number];
  /** world x/y/z of the button's base, for the use prompt */
  world: [number, number, number];
}

const BASE_R = 2.5;
const BASE_H = 0.8;
const COLLAR_R = 2.15;
const COLLAR_H = 0.55;
const DOME_R = 2.0; // rim radius of the red cap
const SPHERE_R = 3.1; // the cap is cut from a sphere this big (flatter than a hemisphere, like the real thing)
const CAP_THETA = Math.asin(DOME_R / SPHERE_R);
const CAP_H = SPHERE_R * (1 - Math.cos(CAP_THETA));
const PRESS = 0.5; // how far the dome sinks
const USE_DIST = 26;

/** white "easy" lettering, projected onto the dome as a decal */
const useLabelTexture = () =>
  useMemo(() => {
    if (typeof document === "undefined") return null;
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    ctx.clearRect(0, 0, 256, 256);
    ctx.fillStyle = "#ffffff";
    ctx.font = "700 92px Arial, Helvetica, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("easy", 128, 134);
    const t = new CanvasTexture(c);
    t.colorSpace = SRGBColorSpace;
    return t;
  }, []);

const EasyButton = ({ position, world }: Props) => {
  const dome = useRef<Group>(null);
  const root = useRef<Group>(null);
  const plate = useRef<Group>(null);
  const pressedAt = useRef(-1);
  const label = useLabelTexture();
  const stats = useEasyStats();
  const get3 = useThree((s) => s.get);
  const [wx, wy, wz] = world;
  useEffect(() => {
    void loadEasyStats();
  }, []);

  useEffect(
    () =>
      registerInteractable({
        id: "easy-button",
        position: new Vector3(wx, 0, wz),
        radius: USE_DIST,
        anchor: () => new Vector3(wx, wy + 4.5, wz),
        label: () => (player.deskMode || player.action ? null : "press the easy button"),
        onUse: () => {
          pressedAt.current = performance.now();
          playSfx("click"); // plastic clack
          stopSfx("easy"); // mashing it restarts the clip, like the real one
          playSfx("easy");
          pressEasy(); // count it (batched to the server)
        },
      }),
    [wx, wy, wz],
  );

  useFrame(() => {
    // stats plate: only when close AND the crosshair is on the button
    if (plate.current && root.current) {
      let show = false;
      if (Math.hypot(playerPos.x - wx, playerPos.z - wz) < 30) {
        const { raycaster, camera } = get3();
        raycaster.setFromCamera(centre, camera);
        show = raycaster.intersectObject(root.current, true).length > 0;
      }
      plate.current.visible = show;
    }
    if (!dome.current) return;
    let depth = 0;
    if (pressedAt.current >= 0) {
      const t = performance.now() - pressedAt.current;
      // quick push down, a short hold, then a springy release
      if (t < 70) depth = t / 70;
      else if (t < 190) depth = 1;
      else if (t < 360) depth = 1 - (t - 190) / 170;
      else pressedAt.current = -1;
    }
    dome.current.position.y = BASE_H + COLLAR_H - 0.1 - depth * PRESS;
  });

  return (
    <group ref={root} position={position}>
      {/* press stats, floating above — visible only up close while looking at the button */}
      <group ref={plate} position={[0, 7, 0]} visible={false}>
        <NamePlate text={`${stats.count.toLocaleString()} presses`} sub={`by ${stats.people.toLocaleString()} ${stats.people === 1 ? "person" : "people"}`} width={7} />
      </group>
      {/* black plastic base with a soft top edge */}
      <mesh position={[0, BASE_H / 2, 0]} castShadow>
        <cylinderGeometry args={[BASE_R, BASE_R + 0.15, BASE_H, 40]} />
        <meshStandardMaterial color="#111114" roughness={0.45} />
      </mesh>
      <mesh position={[0, BASE_H, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[COLLAR_R + 0.05, BASE_R, 40]} />
        <meshStandardMaterial color="#1a1a1e" roughness={0.4} />
      </mesh>
      {/* dark collar the dome sinks into */}
      <mesh position={[0, BASE_H + COLLAR_H / 2, 0]}>
        <cylinderGeometry args={[COLLAR_R, COLLAR_R, COLLAR_H, 40, 1, true]} />
        <meshStandardMaterial color="#0a0a0c" roughness={0.6} />
      </mesh>
      {/* red dome: a spherical cap plus its short vertical skirt so the rim never shows a gap */}
      <group ref={dome} position={[0, BASE_H + COLLAR_H - 0.1, 0]}>
        <mesh position={[0, -PRESS - 0.05, 0]}>
          <cylinderGeometry args={[DOME_R, DOME_R, PRESS + 0.1, 40, 1, true]} />
          <meshStandardMaterial color="#b3131a" roughness={0.35} />
        </mesh>
        <mesh position={[0, CAP_H - SPHERE_R, 0]} castShadow>
          <sphereGeometry args={[SPHERE_R, 48, 20, 0, Math.PI * 2, 0, CAP_THETA]} />
          <meshStandardMaterial color="#d81b22" roughness={0.3} />
          {label && (
            <Decal position={[0, SPHERE_R, 0]} rotation={[-Math.PI / 2, 0, 0]} scale={[2.6, 2.6, 1.5]}>
              <meshStandardMaterial map={label} transparent roughness={0.35} polygonOffset polygonOffsetFactor={-4} />
            </Decal>
          )}
        </mesh>
      </group>
    </group>
  );
};

export default EasyButton;
