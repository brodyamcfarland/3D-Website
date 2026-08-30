import { playSfx } from "../lib/sfx";
import { bump } from "../lib/stats";
import { useBox } from "@react-three/cannon";
import { Gltf, useTexture } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { Group, Mesh, MeshStandardMaterial, Shape, SRGBColorSpace, Vector3 } from "three";
import { cursor, desk, DESK_TRAVEL, VDESK } from "../lib/desk";
import { player } from "../lib/player";
import { registerInteractable } from "../lib/interact";
import { completeQuest } from "../lib/quests";
import { HALF } from "../lib/bedroom";

/**
 * Standing desk against the far wall (-z), on the right-hand side, clear of the window.
 * Left monitor is portrait, right monitor is an ultrawide; they touch and share one mount.
 * A switch on the front edge (press E nearby) raises / lowers the top by DESK_TRAVEL.
 * All dimensions are in room units (eye height ≈ 29 ≈ 1.6 m, so 1 unit ≈ 5.5 cm).
 */
export const DESK_W = 78;
const DESK_D = 28;
/** top height when fully raised (standing); lowered = DESK_H - DESK_TRAVEL */
export const DESK_H = 21;
const TOP_T = 1.2;
export const DESK_X = 60;
export const DESK_Z = -HALF + DESK_D / 2 + 2;
/** world position of the laptop spot on the right end of the desk (at standing height) */
export const LAPTOP_SPOT: [number, number, number] = [DESK_X + 29, DESK_H, DESK_Z + 2];
/** world position of the phone stand on the left end of the desk (at standing height) */
const PHONE_LOCAL_X = -33;
/** phone size + resting lean, shared with Phone.tsx (defined here so Phone can import from Desk without a cycle) */
export const PHONE_SCALE = 2.4;
export const STAND_TILT = 0.2; // radians; the magnet pad and the resting phone share this lean
const PK = PHONE_SCALE / 14; // phone model is 22 x 46 x 3 at PK = 1
const PHONE_W = 22 * PK;
/** how far the phone's base floats above the desk top on the stand's arm — the pad, the arm
 *  length and the resting phone all follow this, so the stand stays one piece when it changes */
const PHONE_LIFT = 3.2;
export const PHONE_SPOT: [number, number, number] = [DESK_X + PHONE_LOCAL_X, DESK_H + PHONE_LIFT, DESK_Z + 4 + 0.2];
// centre of the phone's back face while it rests on the stand (stand-local: phone body sits PHONE_LIFT up, leaning back)
const MAG_Y = PHONE_LIFT + 19 * PK * Math.cos(STAND_TILT) - 1.5 * PK * Math.sin(STAND_TILT);
const MAG_Z = 0.2 - 19 * PK * Math.sin(STAND_TILT) - 1.5 * PK * Math.cos(STAND_TILT);

const MON_Y = 14; // centre height of both screens above the desk top
const BEZEL = 0.6;
const DEPTH = 1;
const VERT: [number, number] = [15, 26]; // w, h (portrait)
const WIDE: [number, number] = [40, 16]; // w, h (ultrawide 21:9)
const VERT_X = -WIDE[0] / 2 - VERT[0] / 2 + 4; // shift the pair a little left of the desk centre
const WIDE_X = VERT_X + VERT[0] / 2 + WIDE[0] / 2;
const MON_Z = -DESK_D / 2 + 5;
const SWITCH_X = 0; // centred on the front edge
const MOUSE_LOCAL: [number, number, number] = [7, 0.24, 5]; // rest position on the mousepad (desk-top space)
/** world position of the mouse at standing height (desk mode prompt anchor) */
export const DESK_MOUSE: [number, number, number] = [DESK_X + MOUSE_LOCAL[0], DESK_H + 1, DESK_Z + MOUSE_LOCAL[2]];
const CURSOR_SPEED = 0.045; // virtual-desktop units per mouse pixel
const PAD_RANGE: [number, number] = [7, 3.5]; // half-size of the rectangle the mouse model slides in (well inside the 44 x 18 pad)
const USE_DIST = 34;

const dark = "#1b1b1f";
const frame = "#3a3a3f";
const mount = "#2a2a2e";

const mouseWorld = new Vector3();
const toMouse = new Vector3();
const viewDir = new Vector3();

const ARROW = new Shape();
ARROW.moveTo(0, 0);
ARROW.lineTo(0, -1.6);
ARROW.lineTo(0.42, -1.25);
ARROW.lineTo(0.75, -1.9);
ARROW.lineTo(1.0, -1.78);
ARROW.lineTo(0.66, -1.12);
ARROW.lineTo(1.2, -1.12);
ARROW.closePath();

const Metal = ({ color = mount }: { color?: string }) => <meshStandardMaterial color={color} metalness={0.7} roughness={0.35} />;

const Monitor = ({ x, size, screen }: { x: number; size: [number, number]; screen: string }) => {
  const [w, h] = size;
  const tex = useTexture(screen, (t) => {
    t.colorSpace = SRGBColorSpace;
  });
  return (
    <group position={[x, MON_Y, MON_Z]}>
      <mesh>
        <boxGeometry args={[w, h, DEPTH]} />
        <meshStandardMaterial color={dark} roughness={0.5} metalness={0.2} />
      </mesh>
      <mesh position={[0, 0, DEPTH / 2 + 0.05]}>
        <planeGeometry args={[w - BEZEL * 2, h - BEZEL * 2]} />
        <meshStandardMaterial map={tex} emissive="#ffffff" emissiveMap={tex} emissiveIntensity={0.85} roughness={0.3} />
      </mesh>
    </group>
  );
};

const Mount = () => {
  const poleX = (VERT_X + WIDE_X) / 2;
  return (
    <group position={[poleX, 0, MON_Z - 2]}>
      <mesh position={[0, 0.8, 0]}>
        <boxGeometry args={[8, 1.6, 6]} />
        <Metal />
      </mesh>
      <mesh position={[0, 10, 0]}>
        <cylinderGeometry args={[0.9, 0.9, 20, 12]} />
        <Metal />
      </mesh>
      <mesh position={[0, MON_Y, 1]}>
        <boxGeometry args={[VERT[0] + WIDE[0] - 6, 2, 1.4]} />
        <Metal />
      </mesh>
    </group>
  );
};

// ---------- gaming PC on a wheeled rack, left of the desk ----------
const PC: [number, number, number] = [7, 14, 16]; // w, h, d
const RACK_H = 2.2;
const RAIL_H = PC[1] + 1.5; // the cage reaches the top of the tower; a shelf sits on it
const WHEEL_R = 0.9;
const PC_X = DESK_X - DESK_W / 2 - PC[0] / 2 - 3;
const PC_Z = DESK_Z + 1;
const FAN_COLORS = ["#ffc83d", "#ffc83d", "#ffc83d"]; // all yellow

const GamingPc = () => {
  const fans = useRef<Group>(null);
  useFrame((state) => {
    // slow colour cycle on the LCD fan rings
    if (!fans.current) return;
    const t = state.clock.elapsedTime;
    fans.current.children.forEach((ring, i) => {
      const m = (ring as Mesh).material as MeshStandardMaterial;
      m.emissiveIntensity = 1.6 + Math.sin(t * 2 + i) * 0.5;
    });
  });
  const [w, h, d] = PC;
  const baseY = WHEEL_R * 2 + RACK_H;
  useBox(() => ({
    type: "Static",
    position: [PC_X, baseY + (RAIL_H + 0.8) / 2, PC_Z],
    args: [w + 3, RAIL_H + 0.8, d + 3],
  }));
  return (
    <group position={[PC_X, 0, PC_Z]}>
      {/* rack: flat platform on four casters */}
      <mesh position={[0, WHEEL_R * 2 + RACK_H / 2, 0]}>
        <boxGeometry args={[w + 3, RACK_H, d + 3]} />
        <meshStandardMaterial color="#1a1a1d" metalness={0.5} roughness={0.4} />
      </mesh>
      {[-1, 1].map((sx) =>
        [-1, 1].map((sz) => (
          <mesh key={`${sx}${sz}`} position={[sx * (w / 2 + 0.6), WHEEL_R, sz * (d / 2 + 0.6)]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[WHEEL_R, WHEEL_R, 0.8, 16]} />
            <meshStandardMaterial color="#2b2b2e" roughness={0.6} />
          </mesh>
        )),
      )}
      {/* rack rail: four corner posts and a low perimeter bar hugging the tower */}
      {[-1, 1].map((sx) =>
        [-1, 1].map((sz) => (
          <mesh key={`post${sx}${sz}`} position={[sx * (w / 2 + 1.1), baseY + RAIL_H / 2, sz * (d / 2 + 1.1)]}>
            <boxGeometry args={[0.8, RAIL_H, 0.8]} />
            <meshStandardMaterial color="#1a1a1d" metalness={0.5} roughness={0.4} />
          </mesh>
        )),
      )}
      {[-1, 1].map((s) => (
        <mesh key={`rz${s}`} position={[0, baseY + RAIL_H - 0.3, s * (d / 2 + 1.1)]}>
          <boxGeometry args={[w + 3, 0.6, 0.6]} />
          <meshStandardMaterial color="#1a1a1d" metalness={0.5} roughness={0.4} />
        </mesh>
      ))}
      {[-1, 1].map((s) => (
        <mesh key={`rx${s}`} position={[s * (w / 2 + 1.1), baseY + RAIL_H - 0.3, 0]}>
          <boxGeometry args={[0.6, 0.6, d + 3]} />
          <meshStandardMaterial color="#1a1a1d" metalness={0.5} roughness={0.4} />
        </mesh>
      ))}
      {/* shelf on top of the cage */}
      <mesh position={[0, baseY + RAIL_H + 0.4, 0]}>
        <boxGeometry args={[w + 3, 0.8, d + 3]} />
        <meshStandardMaterial color="#1a1a1d" metalness={0.5} roughness={0.4} />
      </mesh>
      {/* tower */}
      <mesh position={[0, baseY + h / 2, 0]} castShadow>
        <boxGeometry args={[w, h, d]} />
        <meshStandardMaterial color="#0e0e10" metalness={0.5} roughness={0.35} />
      </mesh>
      {/* tempered-glass side panel facing the room-centre (-x side is the desk; glass on +x... desk is to the right, so glass faces -x toward the window) */}
      <mesh position={[-w / 2 - 0.05, baseY + h / 2, 0]} rotation={[0, -Math.PI / 2, 0]}>
        <planeGeometry args={[d - 2, h - 2]} />
        <meshPhysicalMaterial color="#1a1f2b" transparent opacity={0.55} roughness={0.1} metalness={0.2} />
      </mesh>
      {/* front mesh panel (+z, toward the room) with three LCD fan rings */}
      <mesh position={[0, baseY + h / 2, d / 2 + 0.05]}>
        <planeGeometry args={[w - 1.2, h - 1.2]} />
        <meshStandardMaterial color="#141417" roughness={0.9} />
      </mesh>
      <group ref={fans} position={[0, baseY + h / 2, d / 2 + 0.3]}>
        {[1, 0, -1].map((k, i) => (
          <mesh key={i} position={[0, k * (h / 3), 0]}>
            <torusGeometry args={[1.5, 0.28, 10, 32]} />
            <meshStandardMaterial color="#111" emissive={FAN_COLORS[i]} emissiveIntensity={1.6} />
          </mesh>
        ))}
      </group>
      {/* fan hubs (LCD screens) */}
      {[1, 0, -1].map((k, i) => (
        <mesh key={i} position={[0, baseY + h / 2 + k * (h / 3), d / 2 + 0.2]}>
          <circleGeometry args={[0.95, 24]} />
          <meshStandardMaterial color="#05070c" emissive="#ffd98a" emissiveIntensity={0.6} />
        </mesh>
      ))}
      <pointLight position={[0, baseY + h / 2, d / 2 + 6]} intensity={4} color="#ffc83d" decay={2} distance={30} />
    </group>
  );
};

/** Arrow cursor drawn on whichever screen the virtual-desktop position falls on. */
const ScreenCursor = () => {
  const ref = useRef<Group>(null);
  useFrame(() => {
    if (!ref.current) return;
    const { leftW, leftH, rightW, rightH } = VDESK;
    const onRight = cursor.x > leftW;
    let x: number, y: number;
    if (onRight) {
      x = WIDE_X - rightW / 2 + (cursor.x - leftW);
      const top = (leftH - rightH) / 2;
      y = MON_Y + rightH / 2 - (cursor.y - top);
    } else {
      x = VERT_X - leftW / 2 + cursor.x;
      y = MON_Y + leftH / 2 - cursor.y;
    }
    ref.current.position.set(x, y, MON_Z + DEPTH / 2 + 0.12);
    ref.current.visible = true; // always on screen; it only moves while the mouse is grabbed
  });
  return (
    <group ref={ref}>
      <mesh>
        <shapeGeometry args={[ARROW]} />
        <meshBasicMaterial color="#ffffff" />
      </mesh>
      <mesh position={[0, 0, -0.02]} scale={1.25}>
        <shapeGeometry args={[ARROW]} />
        <meshBasicMaterial color="#111111" />
      </mesh>
    </group>
  );
};

const Desk = () => {
  // moving colliders: the top and both screens ride with the lift
  const [, topApi] = useBox(() => ({
    type: "Static",
    position: [DESK_X, DESK_H - TOP_T / 2, DESK_Z],
    args: [DESK_W, TOP_T, DESK_D],
  }));
  const [, vertApi] = useBox(() => ({
    type: "Static",
    position: [DESK_X + VERT_X, DESK_H + MON_Y, DESK_Z + MON_Z],
    args: [VERT[0], VERT[1], DEPTH],
  }));
  const [, wideApi] = useBox(() => ({
    type: "Static",
    position: [DESK_X + WIDE_X, DESK_H + MON_Y, DESK_Z + MON_Z],
    args: [WIDE[0], WIDE[1], DEPTH],
  }));

  const top = useRef<Group>(null);
  const led = useRef<Mesh>(null);
  const mouse = useRef<Group>(null);
  const shell = useRef<Mesh>(null);
  const get = useThree((s) => s.get);

  useEffect(
    () =>
      registerInteractable({
        id: "desk-mouse",
        hidden: true, // a little easter egg: no prompt, just walk up and press E
        position: new Vector3(DESK_MOUSE[0], 0, DESK_MOUSE[2]),
        radius: 18,
        anchor: () => new Vector3(DESK_MOUSE[0], DESK_MOUSE[1] + 3 - DESK_TRAVEL * (1 - desk.lift), DESK_MOUSE[2]),
        label: () => (player.deskMode || player.held || player.action ? null : "use the mouse"),
        onUse: () => {
          player.deskMode = true;
          cursor.active = true;
        },
      }),
    [],
  );
  const switchPos = new Vector3(DESK_X + SWITCH_X, 0, DESK_Z + DESK_D / 2);

  useEffect(
    () =>
      registerInteractable({
        id: "desk-switch",
        position: switchPos,
        radius: USE_DIST,
        anchor: () => new Vector3(switchPos.x, DESK_H - DESK_TRAVEL * (1 - desk.lift) + 1.2, switchPos.z + 1.5),
        label: () => (desk.raised ? "lower the desk" : "raise the desk"),
        onUse: () => {
          desk.raised = !desk.raised;
          playSfx("desk"); // lift motor
          if (desk.raised) {
            bump("deskLifts");
            completeQuest("desk");
          }
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  useFrame((_, dt) => {
    // cursor: integrate mouse deltas across the virtual desktop and clamp to the screens
    if (cursor.active) {
      const { leftW, leftH, rightW, rightH } = VDESK;
      cursor.x = Math.max(0, Math.min(leftW + rightW - 1.2, cursor.x + cursor.dx * CURSOR_SPEED));
      cursor.y += cursor.dy * CURSOR_SPEED;
      if (cursor.x > leftW) {
        const top = (leftH - rightH) / 2;
        cursor.y = Math.max(top, Math.min(top + rightH - 1.9, cursor.y));
      } else cursor.y = Math.max(0, Math.min(leftH - 1.9, cursor.y));
    }
    cursor.dx = 0;
    cursor.dy = 0;
    if (mouse.current && !player.deskMode) {
      const { camera, raycaster } = get();
      raycaster.setFromCamera({ x: 0, y: 0 } as never, camera);
      const hit = raycaster.intersectObject(mouse.current, true)[0];
      // close and facing it (within ~25°), or the crosshair is right on it
      mouse.current.getWorldPosition(mouseWorld);
      toMouse.copy(mouseWorld).sub(camera.position);
      const dist = toMouse.length();
      camera.getWorldDirection(viewDir);
      const facing = toMouse.normalize().dot(viewDir) > 0.9;
      cursor.hover = ((!!hit && hit.distance < 30) || (dist < 28 && facing)) && !player.held && !player.action;
    } else cursor.hover = false;
    if (shell.current) {
      const m = shell.current.material as MeshStandardMaterial;
      const glow = cursor.hover || player.deskMode ? 0.55 : 0;
      m.emissiveIntensity += (glow - m.emissiveIntensity) * Math.min(1, dt * 12);
    }
    if (mouse.current) {
      // the physical mouse slides inside a rectangle on the pad, in proportion to the cursor
      const fx = cursor.x / (VDESK.leftW + VDESK.rightW) - 0.5;
      const fy = cursor.y / VDESK.leftH - 0.5;
      mouse.current.position.set(MOUSE_LOCAL[0] + fx * PAD_RANGE[0] * 2, MOUSE_LOCAL[1], MOUSE_LOCAL[2] + fy * PAD_RANGE[1] * 2);
    }
    // ease the lift toward its target
    const target = desk.raised ? 1 : 0;
    desk.lift += (target - desk.lift) * Math.min(1, dt * 3);
    if (Math.abs(target - desk.lift) < 0.002) desk.lift = target;

    const y = DESK_H - DESK_TRAVEL * (1 - desk.lift);
    if (top.current) top.current.position.y = y - DESK_H;
    topApi.position.set(DESK_X, y - TOP_T / 2, DESK_Z);
    vertApi.position.set(DESK_X + VERT_X, y + MON_Y, DESK_Z + MON_Z);
    wideApi.position.set(DESK_X + WIDE_X, y + MON_Y, DESK_Z + MON_Z);

    if (led.current) {
      const m = led.current.material as MeshStandardMaterial;
      m.emissive.set(desk.raised ? "#22c55e" : "#f59e0b");
    }
  });

  return (
    <>
      <GamingPc />
      <group position={[DESK_X, 0, DESK_Z]}>
        {/* fixed lower legs (feet + lower column) */}
        {[-DESK_W / 2 + 6, DESK_W / 2 - 6].map((lx, i) => (
          <group key={i} position={[lx, 0, 0]}>
            <mesh position={[0, 0.6, 0]}>
              <boxGeometry args={[3, 1.2, DESK_D - 4]} />
              <Metal color={frame} />
            </mesh>
            <mesh position={[0, 5.5, 0]}>
              <boxGeometry args={[3, 9, 4.6]} />
              <Metal color={frame} />
            </mesh>
          </group>
        ))}

        {/* everything that rides on the lift, positioned relative to the standing height */}
        <group ref={top}>
          {/* upper legs telescoping inside the lower columns */}
          {[-DESK_W / 2 + 6, DESK_W / 2 - 6].map((lx, i) => (
            <mesh key={i} position={[lx, DESK_H - 7, 0]}>
              <boxGeometry args={[2.4, 14, 4]} />
              <Metal color={frame} />
            </mesh>
          ))}
          <mesh position={[0, DESK_H - 4, -DESK_D / 2 + 4]}>
            <boxGeometry args={[DESK_W - 14, 1.6, 1.6]} />
            <Metal color={frame} />
          </mesh>
          {/* top */}
          <mesh position={[0, DESK_H - TOP_T / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[DESK_W, TOP_T, DESK_D]} />
            <meshStandardMaterial color="#2c2c30" roughness={0.6} />
          </mesh>

          <group position={[0, DESK_H, 0]}>
            <Mount />
            <Monitor x={VERT_X} size={VERT} screen="/textures/room/monitor_vert.jpg" />
            <Monitor x={WIDE_X} size={WIDE} screen="/textures/room/monitor_wide.jpg" />
            <ScreenCursor />

            {/* large black mousepad */}
            <mesh position={[-5, 0.12, 4]}>
              <boxGeometry args={[44, 0.24, 18]} />
              <meshStandardMaterial color="#101012" roughness={0.95} />
            </mesh>
            {/* keyboard model: ~4 x 2.8 units raw, base 0.16 above its origin; scaled to ~22 wide and sat on the mousepad */}
            <Gltf src="/models/keyboard.gltf" position={[-11 + 0.55, 0.24 - 0.16 * 5.5, 5 - 2]} scale={5.5} />
            {/* magnet phone stand: rubber suction cup stuck to the desk, short arm, round magnet pad the phone snaps onto */}
            <group position={[PHONE_LOCAL_X, 0, 4]}>
              {/* suction cup base (wider lip at the desk) + release tab */}
              <mesh position={[0, 0.25, MAG_Z - 0.4]}>
                <cylinderGeometry args={[PHONE_W * 0.5, PHONE_W * 0.6, 0.5, 24]} />
                <meshStandardMaterial color="#212126" roughness={0.75} />
              </mesh>
              <mesh position={[0, 0.28, MAG_Z - 0.4 - PHONE_W * 0.6]} rotation={[0.4, 0, 0]}>
                <boxGeometry args={[0.9, 0.16, 0.9]} />
                <meshStandardMaterial color="#212126" roughness={0.75} />
              </mesh>
              {/* arm up to the pad */}
              <mesh position={[0, MAG_Y / 2 + 0.35, MAG_Z - 0.35]} rotation={[-0.08, 0, 0]}>
                <boxGeometry args={[0.9, MAG_Y - 0.6, 0.7]} />
                <Metal />
              </mesh>
              {/* magnet pad, leaning back at the phone's resting tilt, with a silver magnet ring */}
              <group
                position={[0, MAG_Y - 0.2 * Math.sin(STAND_TILT), MAG_Z - 0.2 * Math.cos(STAND_TILT)]}
                rotation={[Math.PI / 2 - STAND_TILT, 0, 0]}
              >
                <mesh>
                  <cylinderGeometry args={[PHONE_W * 0.42, PHONE_W * 0.42, 0.4, 24]} />
                  <Metal />
                </mesh>
                <mesh position={[0, 0.21, 0]} rotation={[Math.PI / 2, 0, 0]}>
                  <torusGeometry args={[PHONE_W * 0.28, 0.08, 8, 28]} />
                  <meshStandardMaterial color="#c9ccd4" metalness={0.9} roughness={0.25} />
                </mesh>
              </group>
            </group>
            {/* white gaming mouse: ellipsoid shell, scroll wheel, glowing logo */}
            <group ref={mouse} position={MOUSE_LOCAL}>
              {/* shell: a flattened ellipsoid, lower at the front */}
              <mesh ref={shell} position={[0, 1.05, 0.2]} scale={[1.7, 1.05, 3.1]} rotation={[-0.08, 0, 0]}>
                <sphereGeometry args={[1, 24, 18]} />
                <meshStandardMaterial color="#f4f4f2" roughness={0.35} emissive="#4ec2e2" emissiveIntensity={0} />
              </mesh>
              {/* scroll wheel */}
              <mesh position={[0, 1.82, -1.05]} rotation={[0.2, 0, Math.PI / 2]}>
                <cylinderGeometry args={[0.36, 0.36, 0.3, 18]} />
                <meshStandardMaterial color="#2a2a2e" roughness={0.8} />
              </mesh>
              {/* glowing logo on the palm rest */}
              <mesh position={[0, 2.08, 1.2]} rotation={[-Math.PI / 2 + 0.15, 0, 0]}>
                <circleGeometry args={[0.38, 20]} />
                <meshStandardMaterial color="#4ec2e2" emissive="#4ec2e2" emissiveIntensity={1.5} />
              </mesh>
            </group>
            {/* height switch on the front edge: panel, up/down buttons and a status LED */}
            <group position={[SWITCH_X, -1.6, DESK_D / 2 + 0.2]}>
              <mesh>
                <boxGeometry args={[6, 2, 0.6]} />
                <meshStandardMaterial color="#0f0f11" roughness={0.5} />
              </mesh>
              {[-1.6, 0].map((bx, i) => (
                <mesh key={i} position={[bx, 0, 0.4]}>
                  <boxGeometry args={[1.2, 1.2, 0.3]} />
                  <meshStandardMaterial color="#3a3a40" roughness={0.4} />
                </mesh>
              ))}
              <mesh ref={led} position={[1.9, 0, 0.4]}>
                <boxGeometry args={[0.8, 0.8, 0.3]} />
                <meshStandardMaterial color="#111" emissive="#22c55e" emissiveIntensity={2} />
              </mesh>
            </group>
          </group>
        </group>
      </group>
    </>
  );
};

export default Desk;
