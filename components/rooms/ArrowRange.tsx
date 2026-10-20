import { useBox } from "@react-three/cannon";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { Group, Mesh, Vector3 } from "three";
import { input } from "../../lib/input";
import { registerInteractable } from "../../lib/interact";
import { player } from "../../lib/player";
import { getArcadeMine } from "../../lib/arcadeScore";
import { addPoints, finishRun, getRun, resetRun, roundLeft, startRun } from "../../lib/arcadeRun";
import { playSfx } from "../../lib/sfx";
import { drawOnTop } from "../../lib/overlay";
import { GRAVITY } from "../Player";
import { GROUND_MAT } from "../../lib/collision";
import { HUB_X1, RIGHT_X1 } from "../../lib/arcade";

/**
 * The bow range: sixty seconds, and the target is a can. Beer and spicy water stand on the pegs down
 * the lane, each for ten seconds before it moves somewhere else, and you score by knocking them off.
 *
 * Cans rather than the archery discs this started as, because a disc gives you nothing back. A can
 * leaves the peg, tumbles and falls, so the lane tells you what you hit without a number having to.
 *
 * ARROWS ARE NOT PHYSICS BODIES, and that is the important decision here. cannon-es has no
 * continuous collision detection — I checked — so at a 60 Hz step an arrow doing 520 units/s moves
 * nearly 9 units between frames and passes straight through a can, every time. Instead each arrow is
 * a position and a velocity integrated in JS, and the hit test is the segment it swept this frame
 * against the cans. A sweep cannot miss, and it costs a handful of arithmetic rather than a body, a
 * contact pass and a mesh per shot. The knocked cans fly the same way, for the same reason: they are
 * scenery in flight, and scenery does not need to be simulated.
 *
 * The bow is drawn in front of the camera rather than parented to the player's hand rig. The rig
 * lives in Player, which is in the shared chunk; reaching into it from here would drag the arcade's
 * UI into the bedroom's bundle for the sake of a mesh you see from one end.
 */

const LANE_Z = 150;
const LINE_X = HUB_X1 + 60; // where you stand to shoot

/**
 * The pegs. Posts with a flat top, spread down and across the lane; `y` is the top, where a can
 * stands. Further out is worth more, because further out needs a lofted arrow rather than a flat
 * one — the multiplier is the whole reason to shoot at the back of the lane instead of the front.
 */
const PEGS = [
  { x: LINE_X + 110, y: 34, z: LANE_Z - 60, mult: 1 },
  { x: LINE_X + 130, y: 46, z: LANE_Z, mult: 1 },
  { x: LINE_X + 110, y: 30, z: LANE_Z + 60, mult: 1 },
  { x: LINE_X + 180, y: 68, z: LANE_Z - 30, mult: 1 },
  { x: LINE_X + 230, y: 54, z: LANE_Z - 70, mult: 2 },
  { x: LINE_X + 250, y: 38, z: LANE_Z + 5, mult: 2 },
  { x: LINE_X + 230, y: 62, z: LANE_Z + 70, mult: 2 },
  { x: LINE_X + 300, y: 82, z: LANE_Z + 40, mult: 2 },
  { x: RIGHT_X1 - 100, y: 44, z: LANE_Z - 50, mult: 3 },
  { x: RIGHT_X1 - 80, y: 70, z: LANE_Z + 10, mult: 3 },
  { x: RIGHT_X1 - 100, y: 52, z: LANE_Z + 65, mult: 3 },
  { x: RIGHT_X1 - 45, y: 60, z: LANE_Z - 20, mult: 3 },
];

/** The firing line furniture. The shelf is the boundary you shoot over: waist high, so it reads as
 *  a range rather than an open floor, and solid so you cannot wander down the lane and pick the cans
 *  off by hand. The console sits behind it with the two buttons. */
const SHELF_X = LINE_X + 16;
const SHELF_H = 17; // waist on a 29-unit eye height
const SHELF_D = 150;
const STAND_X = LINE_X - 6;
/** On TOP of the plinth, which stands 18 high — the buttons are seated into that face, not floating
 *  above it, and they face up because that is where you are looking when you walk up to a console. */
const BTN_GO: [number, number, number] = [STAND_X, 18, LANE_Z - 13];
const BTN_STOP: [number, number, number] = [STAND_X, 18, LANE_Z + 13];

// Arrow speeds. Well above the basketball's 85/265, because a bow is not a lob: at 900 the drop over
// the length of the lane is about a dozen units, so a full draw is very nearly point-and-hit and the
// back pegs stop being a guess. A tap still arcs enough to be worth charging out of.
const DRAW_MIN = 420; // a tap
const DRAW_MAX = 900; // a full draw — nearly flat, and the only thing that reaches the back of the lane
const ARROW_LIFE = 4;
const MAX_ARROWS = 10;

/**
 * The bow, and why its numbers are here rather than inline in the JSX: the string is drawn from them
 * every frame, so the mesh and the string have to agree about where the limb tips are.
 *
 * A torus is built in the XY plane, sweeping counter-clockwise from +x. Two rotations put it where a
 * bow lives: -ARC/2 about z points the bulge along +x, then +90 degrees about y swings that bulge to
 * -z, which is forward. That leaves the limbs vertical and the belly of the bow facing the target,
 * with the tips (and so the string) on the archer's side — which is the way round a bow actually is.
 * Rotations compose right-to-left in three's default XYZ euler order, so [0, PI/2, -ARC/2] applies
 * the z spin first. This is what "sideways" was: with no y rotation the bow was a hoop facing the
 * target, like a steering wheel.
 */
const BOW_R = 5;
const BOW_ARC = Math.PI * 1.2;
/** Where a limb tip ends up after those two rotations: x is 0, and these are y and z. */
const TIP_Y = BOW_R * Math.sin(BOW_ARC / 2);
const TIP_Z = -BOW_R * Math.cos(BOW_ARC / 2);
/** How far back the string (and the arrow on it) comes at a full draw. */
const PULL = 5;

// ---------- the cans ----------
const CAN_R = 4.2;
const CAN_H = 11;
/** Generous next to the geometry: the cans are 400 units away at the back of the lane, and a hit box
 *  the exact size of the tin would make the far pegs a lottery rather than a shot. */
const CAN_HIT = 6.4;
/** How many stand at once. Enough that there is always something to shoot without the lane reading
 *  as a shelf of tins. */
const CAN_SLOTS = 5;
/** A can holds its peg for ten seconds, then moves to another one. */
const CAN_MS = 10_000;
/** How long a knocked can tumbles before its slot stands a fresh one up somewhere else. */
const FLY_MS = 900;
/** Spicy water is the slimmer tin, so it is worth more. Both are then multiplied by the peg. */
const CAN_SCORE = { beer: 10, spicy: 15 } as const;

type CanType = keyof typeof CAN_SCORE;

interface Can {
  /** which peg it stands on, or -1 while it is in the air */
  peg: number;
  type: CanType;
  /** ms timestamp of the last state change: when it was stood up, or when it was hit */
  at: number;
  state: "off" | "up" | "flying";
  p: Vector3;
  v: Vector3;
  /** spin about y while tumbling */
  spin: number;
  ry: number;
}

interface Arrow {
  p: Vector3;
  v: Vector3;
  t: number;
  dead: boolean;
}

const tmpSeg = new Vector3();
const tmpToC = new Vector3();

/**
 * Arrows in flight, and the cans. Module state rather than refs, which is both the house pattern
 * here (lib/input.ts, playerPos) and the only honest one: these are mutated every frame by an
 * integrator, and React's immutability lint is right that a ref is not the place for that. There is
 * one range in the building, and it resets both lists when a round starts.
 */
const arrows: Arrow[] = [];
const cans: Can[] = Array.from({ length: CAN_SLOTS }, () => ({
  peg: -1,
  type: "beer" as CanType,
  at: 0,
  state: "off" as const,
  p: new Vector3(),
  v: new Vector3(),
  spin: 0,
  ry: 0,
}));

/** Stand this can on a peg no other can is using. Random, so the lane never settles into an order
 *  you can learn and pre-aim. */
const standCan = (c: Can, now: number) => {
  const free: number[] = [];
  // its own peg is excluded too — a can whose ten seconds are up has to actually go somewhere
  for (let i = 0; i < PEGS.length; i++) if (i !== c.peg && !cans.some((o) => o !== c && o.peg === i)) free.push(i);
  const peg = free[Math.floor(Math.random() * free.length)];
  c.peg = peg;
  c.type = Math.random() < 0.5 ? "beer" : "spicy";
  c.at = now;
  c.state = "up";
  c.ry = Math.random() * Math.PI * 2;
  c.spin = 0;
  c.v.set(0, 0, 0);
  c.p.set(PEGS[peg].x, PEGS[peg].y + CAN_H / 2, PEGS[peg].z);
};

/** Clear the lane — between rounds there is nothing to shoot at. */
const clearCans = () => {
  for (const c of cans) {
    c.state = "off";
    c.peg = -1;
  }
};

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

/** One tin, in both liveries. Both are mounted and the frame loop shows whichever this slot is
 *  currently holding — a fixed pool, so a can changing brand never costs a React render. */
const CanMeshes = () => (
  <>
    {/* beer: squat and gold, with a white band round the middle */}
    <group>
      <mesh>
        <cylinderGeometry args={[CAN_R, CAN_R, CAN_H, 12]} />
        <meshStandardMaterial color="#c9962b" metalness={0.55} roughness={0.35} emissive="#8a5c10" emissiveIntensity={0.35} />
      </mesh>
      <mesh position={[0, -0.6, 0]}>
        <cylinderGeometry args={[CAN_R + 0.12, CAN_R + 0.12, 3, 12]} />
        <meshStandardMaterial color="#f4efe2" roughness={0.5} emissive="#f4efe2" emissiveIntensity={0.25} />
      </mesh>
      <mesh position={[0, CAN_H / 2 + 0.2, 0]}>
        <cylinderGeometry args={[CAN_R * 0.86, CAN_R * 0.86, 0.6, 12]} />
        <meshStandardMaterial color="#b9bec7" metalness={0.8} roughness={0.3} />
      </mesh>
    </group>
    {/* spicy water: slimmer, taller, and loud about it */}
    <group>
      <mesh>
        <cylinderGeometry args={[CAN_R * 0.82, CAN_R * 0.82, CAN_H * 1.12, 12]} />
        <meshStandardMaterial color="#ff4fd8" metalness={0.4} roughness={0.4} emissive="#ff4fd8" emissiveIntensity={0.45} />
      </mesh>
      <mesh position={[0, 1.4, 0]}>
        <cylinderGeometry args={[CAN_R * 0.86, CAN_R * 0.86, 2.6, 12]} />
        <meshStandardMaterial color="#48f0ff" roughness={0.4} emissive="#48f0ff" emissiveIntensity={0.7} toneMapped={false} />
      </mesh>
      <mesh position={[0, (CAN_H * 1.12) / 2 + 0.2, 0]}>
        <cylinderGeometry args={[CAN_R * 0.7, CAN_R * 0.7, 0.6, 12]} />
        <meshStandardMaterial color="#b9bec7" metalness={0.8} roughness={0.3} />
      </mesh>
    </group>
  </>
);

const ArrowRange = () => {
  const meshes = useRef<Group>(null);
  const canPool = useRef<Group>(null);
  const bow = useRef<Group>(null);
  // drawn over the world, so the held bow never cuts into the counter you shoot from
  useEffect(() => (bow.current ? drawOnTop(bow.current) : undefined), []);
  const nock = useRef<Group>(null);
  const stringTop = useRef<Mesh>(null);
  const stringBot = useRef<Mesh>(null);
  const get = useThree((s) => s.get);

  // Two buttons on a console, and they do the two things a range needs: start you off with the bow
  // in hand, and take it back. Without the red one you take the bow and there is no way to put it
  // down.
  const endRound = () => {
    player.chargeable = null;
    clearCans();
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
        label: () => (getRun().state === "running" ? null : "take the bow and start"),
        short: () => "start",
        onUse: () => {
          arrows.length = 0;
          clearCans(); // the frame loop stands a fresh set up the moment the round is live
          player.chargeable = "draw"; // the bow comes with the round, already nocked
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
      player.chargeable = null;
      clearCans();
    },
    [],
  );

  useEffect(() => resetRun, []);

  useFrame((state, dt) => {
    const run = getRun();
    const live = run.state === "running" && run.game === "range";
    const { camera } = get();
    const now = performance.now();

    // the bow rides just below the eyeline, arrow on the string, both drawn back as you charge
    if (bow.current) {
      bow.current.visible = live;
      if (live) {
        const draw = input.charging ? Math.min(1, (now - input.chargeStart) / 1000 / 1.1) : 0;
        bow.current.position.copy(camera.position);
        bow.current.quaternion.copy(camera.quaternion);
        bow.current.translateX(7);
        bow.current.translateY(-6);
        bow.current.translateZ(-14 + draw * 3);
        // The arrow slides back along the string, and the string follows it into a V. Each half is a
        // unit cylinder (built along y) leaned over to point at the nock and stretched to reach it,
        // which is cheaper per frame than rebuilding a line geometry and reads the same.
        const nz = TIP_Z + draw * PULL;
        if (nock.current) nock.current.position.z = draw * PULL;
        const len = Math.hypot(TIP_Y, nz - TIP_Z);
        if (stringTop.current) {
          stringTop.current.position.set(0, TIP_Y / 2, (TIP_Z + nz) / 2);
          stringTop.current.rotation.x = Math.atan2(nz - TIP_Z, -TIP_Y);
          stringTop.current.scale.y = len;
        }
        if (stringBot.current) {
          stringBot.current.position.set(0, -TIP_Y / 2, (TIP_Z + nz) / 2);
          stringBot.current.rotation.x = Math.atan2(nz - TIP_Z, TIP_Y);
          stringBot.current.scale.y = len;
        }
      }
    }

    // ---------- the cans ----------
    if (live) {
      for (const c of cans) {
        if (c.state === "off") {
          standCan(c, now);
        } else if (c.state === "up") {
          // ten seconds on a peg, then it moves — standing still is not the game
          if (now - c.at > CAN_MS) standCan(c, now);
        } else {
          // knocked off: tumble away from the shot until the slot stands a new one up
          c.v.y -= GRAVITY * dt;
          c.p.addScaledVector(c.v, dt);
          c.ry += c.spin * dt;
          if (now - c.at > FLY_MS) standCan(c, now);
        }
      }
    } else if (cans.some((c) => c.state !== "off")) {
      clearCans();
    }

    if (live) {
      // the round is on a clock of its own; when it runs out the score is the score
      if (roundLeft() <= 0) endRound();
      // Loose on release, exactly the way the basketball leaves your hand: consume throwQueued and
      // ask nothing else of it. releaseThrow has already banked the draw in throwPower, so the flag
      // on its own is the whole story.
      //
      // This used to ALSO require the frame loop to have caught input.charging true on an earlier
      // frame, which could never happen: Player's ball loop runs at priority -1, i.e. before every
      // room, and cleared input.charging on any frame you were holding neither ball nor phone. So it
      // was zero here every time this ran, wasCharging never latched, and the bow simply never fired.
      // Player now exempts player.chargeable from that clear — see Player.tsx — and this reads the
      // one flag that survives it.
      if (input.throwQueued) {
        input.throwQueued = false;
        const power = DRAW_MIN + (DRAW_MAX - DRAW_MIN) * input.throwPower;
        const dir = new Vector3();
        camera.getWorldDirection(dir);
        const p = new Vector3().copy(camera.position).addScaledVector(dir, 6);
        if (arrows.length >= MAX_ARROWS) arrows.shift();
        arrows.push({ p, v: dir.clone().multiplyScalar(power), t: 0, dead: false });
        playSfx("throw");
      }
    }

    // integrate the arrows, and sweep each step against the cans that are standing
    let changed = false;
    for (const a of arrows) {
      if (a.dead) continue;
      a.t += dt;
      a.v.y -= GRAVITY * dt;
      tmpSeg.copy(a.v).multiplyScalar(dt);
      const stepLen = tmpSeg.length();

      for (const c of cans) {
        if (c.state !== "up") continue;
        // closest approach of this frame's segment to the can
        tmpToC.set(c.p.x - a.p.x, c.p.y - a.p.y, c.p.z - a.p.z);
        const along = stepLen > 0 ? tmpToC.dot(tmpSeg) / (stepLen * stepLen) : 0;
        if (along < 0 || along > 1) continue;
        const cx = a.p.x + tmpSeg.x * along;
        const cy = a.p.y + tmpSeg.y * along;
        const cz = a.p.z + tmpSeg.z * along;
        if (Math.hypot(cx - c.p.x, cy - c.p.y, cz - c.p.z) > CAN_HIT) continue;
        a.dead = true;
        changed = true;
        addPoints(CAN_SCORE[c.type] * PEGS[c.peg].mult);
        playSfx("click");
        // off the peg, carrying a little of the arrow with it
        c.state = "flying";
        c.at = now;
        c.peg = -1;
        c.v.copy(a.v).multiplyScalar(0.1);
        c.v.y += 34;
        c.spin = (Math.random() * 2 - 1) * 9;
        break;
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

    // and the cans
    const cg = canPool.current;
    if (cg) {
      cg.children.forEach((child, i) => {
        const c = cans[i];
        child.visible = c.state !== "off";
        if (c.state === "off") return;
        child.position.copy(c.p);
        // upright on the peg; end over end once it has been hit
        child.rotation.set(c.state === "flying" ? c.ry * 0.7 : 0, c.ry, c.state === "flying" ? c.ry * 0.5 : 0);
        child.children[0].visible = c.type === "beer";
        child.children[1].visible = c.type === "spicy";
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
      {(
        [
          { at: BTN_GO, c: "#2fe36a" },
          { at: BTN_STOP, c: "#ff3b30" },
        ] as const
      ).map((b, i) => (
        // No rotation on either: a cylinder is built along y, so left alone it is a disc facing UP,
        // which is what a button on the top of a console does. The x rotation these used to carry
        // laid them on their sides, pointing the faces down the length of the plinth at each other.
        <group key={i} position={b.at}>
          {/* bezel, sunk into the top face */}
          <mesh position={[0, 0.2, 0]}>
            <cylinderGeometry args={[5.2, 5.2, 2.2, 20]} />
            <meshStandardMaterial color="#141018" roughness={0.7} />
          </mesh>
          {/* the cap, standing proud of it */}
          <mesh position={[0, 1.5, 0]}>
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

      {/* the pegs: a post with a lit collar under the lip, so an empty one still reads from the line */}
      {PEGS.map((p, i) => (
        <group key={i} position={[p.x, 0, p.z]}>
          <mesh position={[0, p.y / 2, 0]}>
            <cylinderGeometry args={[1.7, 2.2, p.y, 10]} />
            <meshStandardMaterial color="#2b2450" roughness={0.7} />
          </mesh>
          <mesh position={[0, p.y - 1.4, 0]}>
            <cylinderGeometry args={[5.2, 5.2, 1, 14]} />
            <meshStandardMaterial color="#7cff6a" emissive="#7cff6a" emissiveIntensity={1.1} toneMapped={false} />
          </mesh>
          <mesh position={[0, p.y - 0.4, 0]}>
            <cylinderGeometry args={[6, 6, 1.2, 14]} />
            <meshStandardMaterial color="#3a2f5c" roughness={0.6} />
          </mesh>
        </group>
      ))}

      {/* the cans — a fixed pool, shown and hidden rather than mounted and unmounted */}
      <group ref={canPool}>
        {cans.map((_, i) => (
          <group key={i} visible={false}>
            <CanMeshes />
          </group>
        ))}
      </group>

      {/* The arrows in flight — same fixed pool.

          Each is a GROUP with the shaft laid along z inside it, because the frame loop aims these
          with lookAt. A bare cylinder is built along y, so it came out square across the flight path
          — an arrow flying sideways, which on a lofted shot reads as a vertical stick.

          The head goes on +z, NOT -z: Object3D.lookAt points local +Z at the target for anything
          that is not a camera or a light (three.js Object3D.lookAt swaps eye and target for those
          two, and only those two). The -z convention is the camera one, which is why the bow — which
          copies the camera's quaternion rather than using lookAt — points the other way. */}
      <group ref={meshes}>
        {Array.from({ length: MAX_ARROWS }, (_, i) => (
          <group key={i} visible={false}>
            <mesh rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.35, 0.35, 12, 6]} />
              <meshStandardMaterial color="#e6ebf2" emissive="#e6ebf2" emissiveIntensity={0.5} toneMapped={false} />
            </mesh>
            <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, 6.6]}>
              <coneGeometry args={[0.85, 2.2, 6]} />
              <meshStandardMaterial color="#7cff6a" emissive="#7cff6a" emissiveIntensity={0.8} toneMapped={false} />
            </mesh>
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -5.6]}>
              <cylinderGeometry args={[0.9, 0.3, 1.8, 6]} />
              <meshStandardMaterial color="#ff4fd8" emissive="#ff4fd8" emissiveIntensity={0.6} toneMapped={false} />
            </mesh>
          </group>
        ))}
      </group>

      {/* the bow, in front of the camera while a round is live, with an arrow always on the string */}
      <group ref={bow} visible={false}>
        {/* limbs: see BOW_R — the y rotation is what stands the bow up instead of laying it flat */}
        <mesh rotation={[0, Math.PI / 2, -BOW_ARC / 2]}>
          <torusGeometry args={[BOW_R, 0.5, 6, 24, BOW_ARC]} />
          <meshStandardMaterial color="#8a5a2b" roughness={0.6} />
        </mesh>
        {/* grip, at the belly of the bow where the hand would be */}
        <mesh position={[0, 0, -BOW_R]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.85, 0.85, 3.6, 8]} />
          <meshStandardMaterial color="#3a2416" roughness={0.85} />
        </mesh>
        {/* the string: two halves that meet at the nock, so a draw pulls it into a V */}
        <mesh ref={stringTop}>
          <cylinderGeometry args={[0.09, 0.09, 1, 5]} />
          <meshStandardMaterial color="#d7dbe2" emissive="#d7dbe2" emissiveIntensity={0.3} toneMapped={false} />
        </mesh>
        <mesh ref={stringBot}>
          <cylinderGeometry args={[0.09, 0.09, 1, 5]} />
          <meshStandardMaterial color="#d7dbe2" emissive="#d7dbe2" emissiveIntensity={0.3} toneMapped={false} />
        </mesh>
        <group ref={nock}>
          <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, TIP_Z - 6]}>
            <cylinderGeometry args={[0.3, 0.3, 14, 6]} />
            <meshStandardMaterial color="#e6ebf2" emissive="#e6ebf2" emissiveIntensity={0.4} toneMapped={false} />
          </mesh>
          {/* head at the front (the bow sits at -z from the camera, so forward is -z) */}
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, TIP_Z - 13.6]}>
            <coneGeometry args={[0.9, 2.2, 6]} />
            <meshStandardMaterial color="#7cff6a" emissive="#7cff6a" emissiveIntensity={0.8} toneMapped={false} />
          </mesh>
          {/* fletching at the back */}
          <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, TIP_Z]}>
            <cylinderGeometry args={[0.9, 0.3, 1.8, 6]} />
            <meshStandardMaterial color="#ff4fd8" emissive="#ff4fd8" emissiveIntensity={0.6} toneMapped={false} />
          </mesh>
        </group>
      </group>
    </group>
  );
};

export default ArrowRange;
