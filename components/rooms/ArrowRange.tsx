import { useBox } from "@react-three/cannon";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef, useState } from "react";
import { Group, Vector3 } from "three";
import { input } from "../../lib/input";
import { registerInteractable } from "../../lib/interact";
import { player } from "../../lib/player";
import { getArcadeMine } from "../../lib/arcadeScore";
import { addPoints, finishRun, getRun, resetRun, roundLeft, startRun } from "../../lib/arcadeRun";
import { playSfx } from "../../lib/sfx";
import { GRAVITY } from "../Player";
import { GROUND_MAT } from "../../lib/collision";
import { HUB_X1, RIGHT_X1 } from "../../lib/arcade";

/**
 * The bow range: sixty seconds, as many points as you can put into the targets down the lane.
 *
 * ARROWS ARE NOT PHYSICS BODIES, and that is the important decision here. cannon-es has no
 * continuous collision detection — I checked — so at a 60 Hz step an arrow doing 520 units/s moves
 * nearly 9 units between frames and passes straight through a target two units thick, every time.
 * Instead each arrow is a position and a velocity integrated in JS, and the hit test is the segment
 * it swept this frame against the target discs. A sweep cannot miss, it gives the exact hit point
 * for free (so the scoring rings fall out of the local coordinates), and it costs a handful of
 * arithmetic rather than a body, a contact pass and a mesh per shot.
 *
 * The bow is drawn in front of the camera rather than parented to the player's hand rig. The rig
 * lives in Player, which is in the shared chunk; reaching into it from here would drag the arcade's
 * UI into the bedroom's bundle for the sake of a mesh you see from one end.
 */

const LANE_Z = 150;
const LINE_X = HUB_X1 + 60; // where you stand to shoot

/** Targets down the lane. Further is worth more, because further is harder. */
const TARGETS = [
  { x: LINE_X + 150, y: 42, z: LANE_Z - 55, r: 22, mult: 1 },
  { x: LINE_X + 190, y: 60, z: LANE_Z + 50, r: 20, mult: 1 },
  { x: LINE_X + 290, y: 52, z: LANE_Z - 20, r: 18, mult: 2 },
  { x: LINE_X + 350, y: 74, z: LANE_Z + 40, r: 16, mult: 2 },
  { x: RIGHT_X1 - 70, y: 60, z: LANE_Z - 45, r: 14, mult: 3 },
  { x: RIGHT_X1 - 50, y: 88, z: LANE_Z + 30, r: 12, mult: 3 },
];

/** The firing line furniture. The shelf is the boundary you shoot over: waist high, so it reads as
 *  a range rather than an open floor, and solid so you cannot wander down the lane into your own
 *  targets. The console sits behind it with the two buttons. */
const SHELF_X = LINE_X + 16;
const SHELF_H = 17; // waist on a 29-unit eye height
const SHELF_D = 150;
const STAND_X = LINE_X - 6;
const BTN_GO: [number, number, number] = [STAND_X, 20, LANE_Z - 13];
const BTN_STOP: [number, number, number] = [STAND_X, 20, LANE_Z + 13];

const DRAW_MIN = 240; // a tap
const DRAW_MAX = 560; // a full draw — flatter, and the only way to reach the back of the lane
const ARROW_LIFE = 4;
const MAX_ARROWS = 10;

interface Arrow {
  p: Vector3;
  v: Vector3;
  t: number;
  dead: boolean;
}

/** Score for a hit: the closer to the middle, the more it is worth. */
const ringScore = (dist: number, r: number, mult: number) => {
  const f = dist / r;
  const base = f < 0.25 ? 50 : f < 0.5 ? 25 : f < 0.75 ? 10 : 5;
  return base * mult;
};

const tmpSeg = new Vector3();
const tmpToC = new Vector3();

/**
 * Arrows in flight. Module state rather than a ref, which is both the house pattern here
 * (lib/input.ts, playerPos) and the only honest one: these are mutated every frame by an integrator,
 * and React's immutability lint is right that a ref is not the place for that. There is one range in
 * the building, and it clears the list when a round starts.
 */
const arrows: Arrow[] = [];

/** The shelf's collider. One box: you shoot over it, you do not walk through it. */
const ShelfBody = () => {
  useBox(() => ({
    type: "Static",
    position: [SHELF_X, SHELF_H / 2, LANE_Z],
    args: [5, SHELF_H, SHELF_D],
    material: GROUND_MAT,
  }));
  return null;
};

const ArrowRange = () => {
  const meshes = useRef<Group>(null);
  const bow = useRef<Group>(null);
  const [, force] = useState(0);
  const get = useThree((s) => s.get);
  const wasCharging = useRef(false);

  // Two buttons on a console, and they do the two things a range needs: hand you the bow and take it
  // back. Without the red one you pick the bow up and there is no way to put it down.
  const endRound = () => {
    player.chargeable = false;
    if (getRun().state === "running") {
      finishRun(getArcadeMine().range);
      playSfx("cheer");
    }
  };

  useEffect(
    () =>
      registerInteractable({
        id: "range-go",
        position: new Vector3(BTN_GO[0], 0, BTN_GO[2]),
        radius: 15,
        anchor: () => new Vector3(BTN_GO[0], BTN_GO[1] + 7, BTN_GO[2]),
        label: () => (getRun().state === "running" ? null : "start the round"),
        short: () => "start",
        onUse: () => {
          arrows.length = 0;
          player.chargeable = true;
          startRun("range");
          playSfx("quest");
        },
      }),
    [],
  );

  useEffect(
    () =>
      registerInteractable({
        id: "range-stop",
        position: new Vector3(BTN_STOP[0], 0, BTN_STOP[2]),
        radius: 15,
        anchor: () => new Vector3(BTN_STOP[0], BTN_STOP[1] + 7, BTN_STOP[2]),
        label: () => (getRun().state === "running" ? "end the round" : null),
        short: () => "stop",
        onUse: endRound,
      }),
    [],
  );

  // the bow must never follow you out of the arcade
  useEffect(
    () => () => {
      player.chargeable = false;
    },
    [],
  );

  useEffect(() => resetRun, []);

  useFrame((state, dt) => {
    const run = getRun();
    const live = run.state === "running" && run.game === "range";
    const { camera } = get();

    // the bow rides just below the eyeline, drawn back as you charge
    if (bow.current) {
      bow.current.visible = live;
      if (live) {
        const draw = input.charging ? Math.min(1, (performance.now() - input.chargeStart) / 1000 / 1.1) : 0;
        bow.current.position.copy(camera.position);
        bow.current.quaternion.copy(camera.quaternion);
        bow.current.translateX(7);
        bow.current.translateY(-6);
        bow.current.translateZ(-14 + draw * 3);
      }
    }

    if (live) {
      // the round is on a clock of its own; when it runs out the score is the score
      if (roundLeft() <= 0) endRound();
      // loose on release
      if (wasCharging.current && !input.charging && input.throwQueued) {
        input.throwQueued = false;
        const power = DRAW_MIN + (DRAW_MAX - DRAW_MIN) * input.throwPower;
        const dir = new Vector3();
        camera.getWorldDirection(dir);
        const p = new Vector3().copy(camera.position).addScaledVector(dir, 6);
        if (arrows.length >= MAX_ARROWS) arrows.shift();
        arrows.push({ p, v: dir.clone().multiplyScalar(power), t: 0, dead: false });
        playSfx("throw");
        force((n) => n + 1);
      }
      wasCharging.current = input.charging;
    }

    // integrate the arrows, and sweep each step against the targets
    let changed = false;
    for (const a of arrows) {
      if (a.dead) continue;
      a.t += dt;
      a.v.y -= GRAVITY * dt;
      tmpSeg.copy(a.v).multiplyScalar(dt);
      const stepLen = tmpSeg.length();

      for (const t of TARGETS) {
        // closest approach of this frame's segment to the target centre
        tmpToC.set(t.x - a.p.x, t.y - a.p.y, t.z - a.p.z);
        const along = stepLen > 0 ? tmpToC.dot(tmpSeg) / (stepLen * stepLen) : 0;
        if (along < 0 || along > 1) continue;
        const cx = a.p.x + tmpSeg.x * along;
        const cy = a.p.y + tmpSeg.y * along;
        const cz = a.p.z + tmpSeg.z * along;
        const d = Math.hypot(cx - t.x, cy - t.y, cz - t.z);
        if (d <= t.r) {
          a.dead = true;
          changed = true;
          if (live) {
            addPoints(ringScore(d, t.r, t.mult));
            playSfx("click");
          }
          break;
        }
      }
      if (a.dead) continue;
      a.p.add(tmpSeg);
      if (a.t > ARROW_LIFE || a.p.y < 0) {
        a.dead = true;
        changed = true;
      }
    }
    if (changed) for (let i = arrows.length - 1; i >= 0; i--) if (arrows[i].dead) arrows.splice(i, 1);

    // move the arrow meshes to match
    const g = meshes.current;
    if (g) {
      g.children.forEach((child, i) => {
        const a = arrows[i];
        child.visible = !!a;
        if (!a) return;
        child.position.copy(a.p);
        child.lookAt(a.p.x + a.v.x, a.p.y + a.v.y, a.p.z + a.v.z);
      });
    }
  });

  return (
    <group>
      {/* the shelf you shoot over — solid, so the lane stays on the far side of it */}
      <ShelfBody />
      <mesh position={[SHELF_X, SHELF_H - 1.5, LANE_Z]}>
        <boxGeometry args={[5, 3, SHELF_D]} />
        <meshStandardMaterial color="#3a2f5c" roughness={0.6} />
      </mesh>
      <mesh position={[SHELF_X, SHELF_H + 0.4, LANE_Z]}>
        <boxGeometry args={[5.6, 0.5, SHELF_D]} />
        <meshStandardMaterial color="#7cff6a" emissive="#7cff6a" emissiveIntensity={1.2} toneMapped={false} />
      </mesh>
      {[-1, 1].map((sz) => (
        <mesh key={sz} position={[SHELF_X, SHELF_H / 2, LANE_Z + (sz * SHELF_D) / 2]}>
          <boxGeometry args={[4, SHELF_H, 4]} />
          <meshStandardMaterial color="#241d38" roughness={0.7} />
        </mesh>
      ))}

      {/* the console: a plinth with a green button and a red one */}
      <mesh position={[STAND_X, 9, LANE_Z]}>
        <boxGeometry args={[14, 18, 40]} />
        <meshStandardMaterial color="#241d38" roughness={0.6} metalness={0.2} />
      </mesh>
      {([
        { at: BTN_GO, c: "#2fe36a", live: true },
        { at: BTN_STOP, c: "#ff3b30", live: false },
      ] as const).map((b, i) => (
        <group key={i} position={b.at}>
          <mesh rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[5.2, 5.2, 2.2, 20]} />
            <meshStandardMaterial color="#141018" roughness={0.7} />
          </mesh>
          <mesh position={[0, 0, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[4.2, 4.2, 3, 20]} />
            <meshStandardMaterial color={b.c} emissive={b.c} emissiveIntensity={1.5} toneMapped={false} />
          </mesh>
        </group>
      ))}

      {/* the shooting line */}
      <mesh position={[LINE_X, 0.4, LANE_Z]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[26, 90]} />
        <meshStandardMaterial color="#7cff6a" emissive="#7cff6a" emissiveIntensity={1.3} toneMapped={false} />
      </mesh>

      {/* targets: a ringed disc on a post */}
      {TARGETS.map((t, i) => (
        <group key={i} position={[t.x, 0, t.z]}>
          <mesh position={[0, t.y / 2, 0]}>
            <cylinderGeometry args={[1.6, 1.6, t.y, 10]} />
            <meshStandardMaterial color="#2b2450" roughness={0.7} />
          </mesh>
          {[
            { rr: t.r, c: "#ffffff" },
            { rr: t.r * 0.75, c: "#48f0ff" },
            { rr: t.r * 0.5, c: "#ff4fd8" },
            { rr: t.r * 0.25, c: "#ffd166" },
          ].map((ring, k) => (
            <mesh key={k} position={[0, t.y, 0.1 + k * 0.05]} rotation={[0, Math.PI / 2, 0]}>
              <circleGeometry args={[ring.rr, 32]} />
              <meshStandardMaterial color={ring.c} emissive={ring.c} emissiveIntensity={0.85} toneMapped={false} />
            </mesh>
          ))}
        </group>
      ))}

      {/* the arrows in flight — a fixed pool, shown and hidden rather than mounted and unmounted */}
      <group ref={meshes}>
        {Array.from({ length: MAX_ARROWS }, (_, i) => (
          <mesh key={i} visible={false}>
            <cylinderGeometry args={[0.35, 0.35, 9, 6]} />
            <meshStandardMaterial color="#e6ebf2" emissive="#e6ebf2" emissiveIntensity={0.5} toneMapped={false} />
          </mesh>
        ))}
      </group>

      {/* the bow, in front of the camera while a round is live */}
      <group ref={bow} visible={false}>
        <mesh rotation={[0, 0, Math.PI / 2]}>
          <torusGeometry args={[5, 0.5, 6, 20, Math.PI * 1.2]} />
          <meshStandardMaterial color="#8a5a2b" roughness={0.6} />
        </mesh>
      </group>
    </group>
  );
};

export default ArrowRange;
