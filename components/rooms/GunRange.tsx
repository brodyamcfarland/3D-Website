import { useBox } from "@react-three/cannon";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { DoubleSide, Group, PointLight, Vector3 } from "three";
import { input } from "../../lib/input";
import { registerInteractable } from "../../lib/interact";
import { player } from "../../lib/player";
import { getArcadeMine } from "../../lib/arcadeScore";
import { addPoints, finishRun, getRun, resetRun, roundLeft, startRun } from "../../lib/arcadeRun";
import { playSfx } from "../../lib/sfx";
import { drawOnTop } from "../../lib/overlay";
import { GRAVITY } from "../Player";
import { GROUND_MAT } from "../../lib/collision";
import { ARM_Z0, STEM_H, STEM_X0, STEM_X1, STEM_Z0 } from "../../lib/arcade";

/**
 * The gun range: three booths across the mouth of the stem, and sixty seconds to put up a score.
 *
 * HITSCAN, not a projectile, which is the decision the whole file hangs off. The bow next door
 * integrates its arrows in JS and sweeps them against the cans, because an arrow has a flight time
 * you are meant to lead — that IS the bow. A pistol at forty metres does not: the round arrives
 * before you have finished pressing the trigger, and simulating a 1200 u/s projectile would only buy
 * a frame of travel you cannot perceive and a tunnelling bug you can. So a shot is a ray from the
 * camera, tested against every standing target, nearest wins.
 *
 * THREE KINDS OF TARGET, and they are three different questions:
 *   paper  — a silhouette on a stand. Big, forgiving, and worth double through the middle. It folds
 *            back on its pivot when hit and pops up again, which is what a real turning target does.
 *   plate  — hanging steel. Small, so it is the accuracy test, and it SHATTERS: the disc goes and a
 *            handful of fragments tumble off it under gravity.
 *   mover  — a plate on a traverse rail, sweeping across its lane. The only one that asks you to
 *            lead a target, and priced accordingly.
 *
 * Everything downrange is scenery in flight: fragments are positions and velocities integrated here,
 * not physics bodies. Same reasoning as the bow range's cans — a body, a contact pass and a mesh per
 * fragment is an enormous amount of engine for something that is on screen for nine hundred
 * milliseconds and cannot be interacted with.
 *
 * RECOIL is the difficulty knob rather than a spread cone, deliberately. Invisible spread reads as
 * the game cheating; a muzzle that climbs is on screen, learnable, and the reason to pace your shots
 * instead of holding the trigger down. It is applied through input.pitchDelta, which is the same
 * channel the mouse writes to, so it composes with aiming for free.
 */

// ---------- the hall ----------
/** Three booths across the stem. The dividers split it into thirds; these are the thirds' centres. */
const LANE_X = [-126, 0, 126];
const DIVIDER_X = [-63, 63];
/** The firing line. One continuous counter across the whole hall, not one per booth: the booths are
 *  where you stand, but the counter is what stops anyone strolling downrange and kicking a plate
 *  over by hand, and a gap between two of them is a way through. */
const COUNTER_Z = -28;
/**
 * Chest high, and that number is load-bearing rather than decorative. A jump clears 17 units, so the
 * bow range's 17-unit shelf is a bench you can hop when you feel like it; here that would put you
 * level with the far plates, which are priced for being 400 units away. 22 cannot be jumped from the
 * floor, and the eye still sits 7 above it, so nothing about the lane is hidden.
 */
const COUNTER_H = 22;
const COUNTER_T = 6;
/** How far back into the room the booth dividers reach, leaving a walkway behind them. */
const BOOTH_BACK = 16;
const DIVIDER_H = 44;

/**
 * The range desk, just inside the door, with the two buttons on it.
 *
 * ON the desk, not on its front panel: the box is 46 x 18 x 14 centred at y=9, so its top face is
 * y=18 and its top spans z=19..33. The buttons sit at y=18 and DESK_Z + 3, which is on that top
 * face and toward the near edge, where a hand would land. They used to be at y=20 and DESK_Z + 7.5
 * — a couple of units above the desk and half a unit past its front face, i.e. floating in the air
 * in front of the furniture. Matches the bow range's console.
 */
export const DESK_Z = 26;
const BTN_GO: [number, number, number] = [-13, 18, DESK_Z + 3];
const BTN_STOP: [number, number, number] = [13, 18, DESK_Z + 3];

// ---------- the gun ----------
/** Minimum time between shots. A pistol, not a machine gun — and slow enough that the recoil below
 *  is something you ride rather than something that happens to you. */
const FIRE_MS = 170;
/** How far the muzzle climbs per shot, in radians. Written to input.pitchDelta, the same channel the
 *  mouse uses, so pulling back down against it is just aiming. */
const RECOIL_PITCH = 0.019;
const RECOIL_YAW = 0.005;
/** Backstop for the wall test below: nothing in the hall is anywhere near this far. */
const MAX_RANGE = 2000;

const TRACERS = 6;
const TRACER_MS = 70;
const SPARKS = 6;
const SPARK_MS = 150;
const FRAGS = 21;
const FRAG_MS = 900;

// ---------- the targets ----------
type Kind = "paper" | "plate" | "mover";

/** Face sizes. The paper silhouette is deliberately the biggest thing downrange and the plates the
 *  smallest — that spread is the difficulty curve, and the scores below pay for it. */
const PAPER_W = 26;
const PAPER_H = 38;
const PLATE_R = 10;
const MOVER_R = 11;

/** Hit radii, a shade generous next to the geometry: the far targets are 400 units out, where the
 *  plate is a few pixels across, and a hitbox the exact size of the steel makes the back of the hall
 *  a lottery rather than a shot. */
const HIT_R: Record<Kind, number> = { paper: 15, plate: 12, mover: 13 };
/** Through the middle of a silhouette. Worth the same again — the reason to aim at a target you have
 *  already proved you can hit. */
const CENTRE_R = 5.5;

const SCORE: Record<Kind, number> = { paper: 10, plate: 18, mover: 26 };
/** How long a downed target stays down. The plates take longest because they are worth most; this is
 *  the real cap on a round's score, not the fire rate. */
const DOWN_MS: Record<Kind, number> = { paper: 1100, plate: 1900, mover: 2400 };

interface Plan {
  kind: Kind;
  /** offset from the lane's centre line */
  dx: number;
  /** centre height of the face */
  y: number;
  z: number;
  /** distance band: the far end of the hall pays triple */
  mult: number;
  /** movers only: half the traverse, and its peak speed in units/s */
  span?: number;
  speed?: number;
}

/**
 * One lane's furniture, repeated in all three booths. Laid out in three bands so that each booth has
 * something easy to warm up on, something at the back worth going for, and a mover in between; the
 * bands are what the multiplier is attached to, so "shoot the far ones" is always the right greed.
 */
const PLAN: Plan[] = [
  { kind: "paper", dx: -36, y: 30, z: -110, mult: 1 },
  { kind: "plate", dx: 34, y: 40, z: -142, mult: 1 },
  { kind: "plate", dx: -30, y: 52, z: -212, mult: 2 },
  { kind: "mover", dx: 0, y: 34, z: -268, mult: 2, span: 46, speed: 34 },
  { kind: "paper", dx: 28, y: 30, z: -336, mult: 3 },
  { kind: "plate", dx: -26, y: 46, z: -378, mult: 3 },
  { kind: "mover", dx: 0, y: 42, z: -428, mult: 3, span: 50, speed: 52 },
];

interface Station extends Plan {
  kind: Kind;
  /** resting x in world space (a mover swings about this) */
  x: number;
  /** where the group is pinned: the pivot at the foot of a silhouette, the centre of a plate */
  pinY: number;
  /** movers: angular rate and a per-lane phase, so the three lanes never sweep in step */
  w: number;
  phase: number;
}

const STATIONS: Station[] = LANE_X.flatMap((lx, lane) =>
  PLAN.map((p) => ({
    ...p,
    x: lx + p.dx,
    pinY: p.kind === "paper" ? p.y - PAPER_H / 2 : p.y,
    // peak linear speed / half-traverse gives the angular rate a sine sweep needs to hit it
    w: p.span && p.speed ? p.speed / p.span : 0,
    phase: lane * 2.1,
  })),
);

interface Target {
  state: "off" | "up" | "down";
  /** ms of the last state change */
  at: number;
  /** eased 0..1: 1 is standing, 0 is folded flat or blown away. One number drives both animations. */
  a: number;
  /** current x — only movers change */
  x: number;
}

interface Tracer {
  from: Vector3;
  to: Vector3;
  at: number;
}
interface Spark {
  p: Vector3;
  /** world radius: an impact flash is scaled by its distance so range does not shrink it away */
  r: number;
  at: number;
}
interface Frag {
  p: Vector3;
  v: Vector3;
  spin: Vector3;
  rot: Vector3;
  at: number;
  live: boolean;
}

/**
 * Live state, at module scope rather than in refs. Same call as the bow range next door: these are
 * mutated by an integrator sixty times a second, which is exactly what a ref is not for, and there
 * is only ever one range in the building. Everything is reset when a round starts.
 */
const targets: Target[] = STATIONS.map((s) => ({ state: "off", at: 0, a: 0, x: s.x }));
const tracers: Tracer[] = Array.from({ length: TRACERS }, () => ({ from: new Vector3(), to: new Vector3(), at: -1e9 }));
const sparks: Spark[] = Array.from({ length: SPARKS }, () => ({ p: new Vector3(), r: 1, at: -1e9 }));
const frags: Frag[] = Array.from({ length: FRAGS }, () => ({
  p: new Vector3(),
  v: new Vector3(),
  spin: new Vector3(),
  rot: new Vector3(),
  at: 0,
  live: false,
}));

let nextTracer = 0;
let nextSpark = 0;
let nextFrag = 0;
let lastShot = 0;

const tmpOrigin = new Vector3();
const tmpDir = new Vector3();
const tmpTo = new Vector3();
const tmpHit = new Vector3();
const tmpMuzzle = new Vector3();

const clearTargets = () => {
  for (let i = 0; i < targets.length; i++) {
    targets[i].state = "off";
    targets[i].a = 0;
    targets[i].x = STATIONS[i].x;
  }
  for (const f of frags) f.live = false;
  for (const t of tracers) t.at = -1e9;
  for (const s of sparks) s.at = -1e9;
};

/** Throw a handful of steel off a plate that has just been hit. */
const shatter = (at: Vector3, dir: Vector3, now: number) => {
  for (let i = 0; i < 6; i++) {
    const f = frags[nextFrag];
    nextFrag = (nextFrag + 1) % FRAGS;
    f.p.copy(at);
    // mostly carried on by the shot, with enough scatter and lift that it reads as a burst
    f.v.copy(dir).multiplyScalar(26 + Math.random() * 26);
    f.v.x += (Math.random() * 2 - 1) * 40;
    f.v.y += 30 + Math.random() * 46;
    f.v.z += (Math.random() * 2 - 1) * 24;
    f.spin.set((Math.random() * 2 - 1) * 14, (Math.random() * 2 - 1) * 14, (Math.random() * 2 - 1) * 14);
    f.rot.set(0, 0, 0);
    f.at = now;
    f.live = true;
  }
};

// ---------- colliders ----------
/** The firing line, and the only thing between you and the lane. One box across the whole hall. */
const CounterBody = () => {
  useBox(() => ({
    type: "Static",
    position: [(STEM_X0 + STEM_X1) / 2, COUNTER_H / 2, COUNTER_Z],
    args: [STEM_X1 - STEM_X0, COUNTER_H, COUNTER_T],
    material: GROUND_MAT,
  }));
  return null;
};

/** A booth divider. Solid, so a booth is somewhere you stand rather than a stripe on the floor. */
const DividerBody = ({ x }: { x: number }) => {
  useBox(() => ({
    type: "Static",
    position: [x, DIVIDER_H / 2, (COUNTER_Z + BOOTH_BACK) / 2],
    args: [3, DIVIDER_H, BOOTH_BACK - COUNTER_Z],
    material: GROUND_MAT,
  }));
  return null;
};

// ---------- target faces ----------
/** A turning silhouette: buff card, scoring rings printed on it, pinned at the foot so it folds. */
const CARD = "#ddd2ae";
const INK = "#221c28";

/** Torso, shoulders and head, all as thin BOXES rather than planes. A plane is one-sided, so the
 *  moment a hit folds the target away from you it turns edge-on and vanishes into nothing; a card
 *  with a millimetre of thickness reads from every angle for the same handful of triangles. */
/** Material props for print laid on a surface: pulled toward the camera in depth, not in space. */
const DECAL = { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 } as const;

const Card = ({ w, h, y = 0 }: { w: number; h: number; y?: number }) => (
  <mesh position={[0, y, 0]}>
    <boxGeometry args={[w, h, 0.9]} />
    <meshStandardMaterial color={CARD} roughness={0.85} emissive={CARD} emissiveIntensity={0.2} />
  </mesh>
);

const PaperFace = () => (
  <group position={[0, PAPER_H / 2, 0]}>
    <Card w={PAPER_W} h={PAPER_H} />
    {/* shoulders and head — what turns a rectangle into something worth shooting at */}
    <Card w={PAPER_W * 0.58} h={4} y={PAPER_H / 2 + 1.6} />
    <Card w={11} h={11} y={PAPER_H / 2 + 9} />
    {/* The scoring rings, printed dead on the face's own centre, because that point is also where
        the hit test measures CENTRE_R from — a target printed somewhere other than where it scores
        is the kind of bug nobody reports, they just believe they missed. */}
    {/* The print sits 0.05 off the card, which is nothing at 300+ units down the lane (the rings
        flickered, worst while a target folded), so the decals also win the depth tie outright. */}
    {[11.5, 8].map((r) => (
      <mesh key={r} position={[0, 0, 0.5]}>
        <ringGeometry args={[r - 1, r, 30]} />
        <meshStandardMaterial color={INK} roughness={0.9} side={DoubleSide} {...DECAL} />
      </mesh>
    ))}
    <mesh position={[0, 0, 0.52]}>
      <circleGeometry args={[CENTRE_R, 22]} />
      <meshStandardMaterial color="#d1495b" emissive="#d1495b" emissiveIntensity={0.9} toneMapped={false} side={DoubleSide} {...DECAL} />
    </mesh>
    {/* a head ring too, so the head is not just decoration you never aim at */}
    <mesh position={[0, PAPER_H / 2 + 9, 0.5]}>
      <ringGeometry args={[2.6, 3.4, 20]} />
      <meshStandardMaterial color={INK} roughness={0.9} side={DoubleSide} {...DECAL} />
    </mesh>
  </group>
);

/**
 * Hanging steel, face-on to the firing line. Cyan rim on the static plates, magenta on the movers,
 * so the lane teaches its own colours: if it is pink, it is going somewhere.
 *
 * THE ROTATION IS THE WHOLE THING. three builds a cylinder along Y, so an unrotated one is a pancake
 * lying flat — from the firing line you saw it edge-on as a 1.6-unit sliver, while the torus rim,
 * which three builds in the XY plane and therefore already faces front, showed up perfectly. Hence
 * "the targets are hollow circles": the rim was the only part of the plate pointed at the player.
 */
const PlateFace = ({ r, rim }: { r: number; rim: string }) => (
  <group>
    <mesh rotation={[Math.PI / 2, 0, 0]}>
      <cylinderGeometry args={[r, r, 1.8, 24]} />
      <meshStandardMaterial color="#c8ccd4" metalness={0.85} roughness={0.28} />
    </mesh>
    {/* painted rim, proud of the face so it catches the lane lights */}
    <mesh position={[0, 0, 1.05]}>
      <torusGeometry args={[r - 1.5, 0.85, 8, 26]} />
      <meshStandardMaterial color={rim} emissive={rim} emissiveIntensity={1.6} toneMapped={false} />
    </mesh>
    {/* an aiming pip. At four hundred units the plate is a few pixels wide and the rim alone reads
        as an empty ring, so the middle gets something bright to put the crosshair on. */}
    <mesh position={[0, 0, 1.1]}>
      <circleGeometry args={[r * 0.3, 16]} />
      <meshStandardMaterial color={rim} emissive={rim} emissiveIntensity={2.4} toneMapped={false} side={DoubleSide} />
    </mesh>
  </group>
);

const GunRange = () => {
  const faces = useRef<Group>(null);
  const tracerPool = useRef<Group>(null);
  const sparkPool = useRef<Group>(null);
  const fragPool = useRef<Group>(null);
  const gun = useRef<Group>(null);
  const flash = useRef<Group>(null);
  const flashLight = useRef<PointLight>(null);
  const get = useThree((s) => s.get);
  // held under the eyeline, the barrel reaches ~20 units out: drawn over the world so it never sinks into the counter
  useEffect(() => (gun.current ? drawOnTop(gun.current) : undefined), []);
  /** the gun's own recoil, decayed per frame — the visible kick, separate from the camera's */
  const kick = useRef(0);

  const endRound = () => {
    player.chargeable = null;
    clearTargets();
    if (getRun().state === "running") {
      finishRun(getArcadeMine().guns);
      playSfx("cheer");
    }
  };

  useEffect(
    () =>
      registerInteractable({
        id: "guns-go",
        position: new Vector3(BTN_GO[0], 0, BTN_GO[2]),
        radius: 15,
        anchor: () => new Vector3(BTN_GO[0], BTN_GO[1] + 7, BTN_GO[2]),
        label: () => (getRun().state === "running" ? null : "take the pistol and start"),
        short: () => "start",
        onUse: () => {
          clearTargets(); // the frame loop stands a fresh set up the moment the round is live
          lastShot = 0;
          player.chargeable = "instant"; // the pistol comes with the round, and it is a click
          startRun("guns");
          playSfx("quest");
        },
      }),
    [],
  );

  useEffect(
    () =>
      registerInteractable({
        id: "guns-stop",
        position: new Vector3(BTN_STOP[0], 0, BTN_STOP[2]),
        radius: 15,
        anchor: () => new Vector3(BTN_STOP[0], BTN_STOP[1] + 7, BTN_STOP[2]),
        label: () => (getRun().state === "running" ? "end the round" : null),
        short: () => "stop",
        onUse: endRound,
      }),
    [],
  );

  // the pistol must never follow you out of the arcade
  useEffect(
    () => () => {
      player.chargeable = null;
      clearTargets();
    },
    [],
  );

  useEffect(() => resetRun, []);

  /**
   * One shot: a ray from the eye, nearest standing target wins.
   *
   * The tracer is drawn from the MUZZLE and the hit is tested from the CAMERA, which is the standard
   * first-person cheat and the right one — a ray from the barrel of a gun held down and to the right
   * does not go where the crosshair is pointing, and players are aiming with the crosshair.
   */
  const fire = (camera: { position: Vector3; getWorldDirection: (v: Vector3) => Vector3 }, now: number) => {
    lastShot = now;
    tmpOrigin.copy(camera.position);
    camera.getWorldDirection(tmpDir);

    // Where the shot stops if it hits nothing: the first wall, floor or roof it reaches. A ray that
    // just runs to MAX_RANGE puts its impact flash inside the concrete, where you cannot see it —
    // and a miss you cannot see is indistinguishable from a gun that is not firing, which is exactly
    // how this read before. The mouth end is left open, so a shot back at the hub simply carries on.
    let bestT = MAX_RANGE;
    const face = (num: number, den: number) => {
      if (Math.abs(den) < 1e-6) return;
      const k = num / den;
      if (k > 0 && k < bestT) bestT = k;
    };
    face(STEM_X0 - tmpOrigin.x, tmpDir.x);
    face(STEM_X1 - tmpOrigin.x, tmpDir.x);
    face(-tmpOrigin.y, tmpDir.y);
    face(STEM_H - tmpOrigin.y, tmpDir.y);
    face(STEM_Z0 - tmpOrigin.z, tmpDir.z);
    // pulled back off the surface so the flash sits in front of the wall rather than inside it
    bestT = Math.max(1, bestT - 2);
    let bestI = -1;
    let bestPerp = 0;
    for (let i = 0; i < targets.length; i++) {
      if (targets[i].state !== "up") continue;
      const s = STATIONS[i];
      const cx = targets[i].x - tmpOrigin.x;
      const cy = s.y - tmpOrigin.y;
      const cz = s.z - tmpOrigin.z;
      const along = cx * tmpDir.x + cy * tmpDir.y + cz * tmpDir.z;
      if (along <= 0 || along >= bestT) continue;
      const perp = Math.hypot(cx - tmpDir.x * along, cy - tmpDir.y * along, cz - tmpDir.z * along);
      if (perp > HIT_R[s.kind]) continue;
      bestT = along;
      bestI = i;
      bestPerp = perp;
    }

    // bestT is now the distance to whatever was actually hit: a target if one was closer than the
    // wall, the wall otherwise. The loop above only ever shrinks it, which is what makes that true.
    tmpHit.copy(tmpOrigin).addScaledVector(tmpDir, bestT);

    if (bestI >= 0) {
      const s = STATIONS[bestI];
      // paper pays double through the middle: the one target you can hit twice as well as hit
      const centre = s.kind === "paper" && bestPerp < CENTRE_R;
      addPoints(SCORE[s.kind] * s.mult * (centre ? 2 : 1));
      targets[bestI].state = "down";
      targets[bestI].at = now;
      if (s.kind === "paper") {
        playSfx("click", { rate: 1.5, volume: 0.3 });
      } else {
        playSfx("plink", { rate: 0.92 + Math.random() * 0.18 });
        shatter(tmpHit, tmpDir, now);
      }
    }

    // muzzle flash and tracer come off the gun, wherever the ray was actually cast from
    if (gun.current) gun.current.getWorldPosition(tmpMuzzle).addScaledVector(tmpDir, 9);
    else tmpMuzzle.copy(tmpOrigin);
    const tr = tracers[nextTracer];
    nextTracer = (nextTracer + 1) % TRACERS;
    tr.from.copy(tmpMuzzle);
    tr.to.copy(tmpHit);
    tr.at = now;

    // Sized by how far out it went off. A fixed 2-unit flash is fine at the counter and invisible at
    // the backstop 450 units away, which is the half of the lane you most need to see your misses in.
    const sp = sparks[nextSpark];
    nextSpark = (nextSpark + 1) % SPARKS;
    sp.p.copy(tmpHit);
    sp.r = 1 + bestT / 130;
    sp.at = now;

    kick.current = 1;
    input.pitchDelta += RECOIL_PITCH;
    input.yawDelta += (Math.random() * 2 - 1) * RECOIL_YAW;
    playSfx("shot", { rate: 0.96 + Math.random() * 0.09 });
  };

  useFrame((_state, dt) => {
    const run = getRun();
    const live = run.state === "running" && run.game === "guns";
    const { camera } = get();
    const now = performance.now();

    // ---------- the pistol, held just under the eyeline ----------
    kick.current = Math.max(0, kick.current - dt * 7);
    if (gun.current) {
      gun.current.visible = live;
      if (live) {
        gun.current.position.copy(camera.position);
        gun.current.quaternion.copy(camera.quaternion);
        gun.current.translateX(5.2);
        gun.current.translateY(-5.4);
        gun.current.translateZ(-12 + kick.current * 2.6);
        gun.current.rotateX(kick.current * 0.34);
      }
    }
    const flashing = live && now - lastShot < 45;
    if (flash.current) flash.current.visible = flashing;
    // The flash's light never leaves the scene: hiding a light changes how many the renderer counts,
    // and that recompiles every lit material in the arcade — a visible hitch on the first shot and
    // every time the gun is picked up or put down. Off is intensity 0; on, it follows the muzzle.
    const fl = flashLight.current;
    if (fl) {
      fl.intensity = flashing ? 900 : 0;
      if (flashing && flash.current && fl.parent) fl.parent.worldToLocal(flash.current.getWorldPosition(fl.position));
    }

    // The round is on a clock of its own; when it runs out the score is the score. Ending it here
    // rather than returning matters — everything below still has to run on this frame, or the lane
    // freezes exactly as it was and a hall of targets stays standing over the end-of-round card.
    if (live && roundLeft() <= 0) endRound();
    const on = live && getRun().state === "running";

    if (on) {
      // ---------- the trigger ----------
      // Click to shoot. One flag, read exactly the way the basketball and the bow read it: the
      // pointer went down and came back up, releaseThrow() queued it, we consume it and fire.
      //
      // Nothing here touches input.charging, and that is deliberate — clearing it to keep the HUD
      // power meter off a weapon with no draw is what broke this gun twice. releaseThrow() opens
      // with `if (!input.charging) return`, so wiping the flag threw the press away before it could
      // ever become a shot. A power bar that flickers on a held click is not worth a gun that does
      // not fire.
      if (input.throwQueued) {
        input.throwQueued = false;
        if (now - lastShot > FIRE_MS) fire(camera, now);
      }

      // ---------- the targets ----------
      for (let i = 0; i < targets.length; i++) {
        const t = targets[i];
        const s = STATIONS[i];
        if (t.state === "off" || (t.state === "down" && now - t.at > DOWN_MS[s.kind])) {
          t.state = "up";
          t.at = now;
        }
        // one eased number drives the fold of a silhouette and the pop of a plate alike
        const want = t.state === "up" ? 1 : 0;
        t.a += (want - t.a) * Math.min(1, dt * (want ? 9 : 16));
        if (s.kind === "mover") t.x = s.x + (s.span ?? 0) * Math.sin((now / 1000) * s.w + s.phase);
      }
    } else if (targets.some((t) => t.state !== "off")) {
      clearTargets();
    }

    // ---------- fragments ----------
    // Outside the round too: clearTargets kills them, and this is what carries that to the meshes.
    for (const f of frags) {
      if (!f.live) continue;
      f.v.y -= GRAVITY * dt;
      f.p.addScaledVector(f.v, dt);
      f.rot.addScaledVector(f.spin, dt);
      if (now - f.at > FRAG_MS) f.live = false;
    }

    // ---------- push it all at the meshes ----------
    const fg = faces.current;
    if (fg) {
      fg.children.forEach((child, i) => {
        const t = targets[i];
        const s = STATIONS[i];
        if (s.kind === "paper") {
          child.visible = t.state !== "off";
          child.position.set(t.x, s.pinY, s.z);
          // folds away from the firing line, so a downed target lies face-up down the lane
          child.rotation.x = -1.45 * (1 - t.a);
        } else {
          child.visible = t.state !== "off" && t.a > 0.06;
          child.position.set(t.x, s.pinY, s.z);
          child.scale.setScalar(t.a);
        }
      });
    }

    const tg = tracerPool.current;
    if (tg) {
      tg.children.forEach((child, i) => {
        const tr = tracers[i];
        const age = now - tr.at;
        child.visible = age < TRACER_MS;
        if (!child.visible) return;
        tmpTo.copy(tr.to).sub(tr.from);
        const len = tmpTo.length() || 1;
        child.position.copy(tr.from).addScaledVector(tmpTo, 0.5);
        child.lookAt(tr.to);
        child.scale.set(1, 1, len);
      });
    }

    const sg = sparkPool.current;
    if (sg) {
      sg.children.forEach((child, i) => {
        const sp = sparks[i];
        const age = now - sp.at;
        child.visible = age < SPARK_MS;
        if (!child.visible) return;
        child.position.copy(sp.p);
        child.scale.setScalar(sp.r * (1 - age / SPARK_MS));
      });
    }

    const gg = fragPool.current;
    if (gg) {
      gg.children.forEach((child, i) => {
        const f = frags[i];
        child.visible = f.live;
        if (!f.live) return;
        child.position.copy(f.p);
        child.rotation.set(f.rot.x, f.rot.y, f.rot.z);
      });
    }
  });

  return (
    <group>
      {/* ---------- the booths ---------- */}
      <CounterBody />
      {DIVIDER_X.map((x) => (
        <DividerBody key={x} x={x} />
      ))}

      {/* the counter: a solid front with a lit lip, so the firing line reads from the door */}
      <mesh position={[0, COUNTER_H / 2 - 1.2, COUNTER_Z]}>
        <boxGeometry args={[STEM_X1 - STEM_X0, COUNTER_H - 2.4, COUNTER_T]} />
        <meshStandardMaterial color="#2b2450" roughness={0.7} />
      </mesh>
      <mesh position={[0, COUNTER_H, COUNTER_Z]}>
        <boxGeometry args={[STEM_X1 - STEM_X0, 1.6, COUNTER_T + 3]} />
        <meshStandardMaterial color="#3a2f5c" roughness={0.5} metalness={0.3} />
      </mesh>
      <mesh position={[0, COUNTER_H + 1.1, COUNTER_Z + (COUNTER_T + 3) / 2]}>
        <boxGeometry args={[STEM_X1 - STEM_X0, 0.5, 0.6]} />
        <meshStandardMaterial color="#48f0ff" emissive="#48f0ff" emissiveIntensity={1.4} toneMapped={false} />
      </mesh>

      {/* the dividers, and a lit cap along the top of each */}
      {DIVIDER_X.map((x) => (
        <group key={x}>
          <mesh position={[x, DIVIDER_H / 2, (COUNTER_Z + BOOTH_BACK) / 2]}>
            <boxGeometry args={[3, DIVIDER_H, BOOTH_BACK - COUNTER_Z]} />
            <meshStandardMaterial color="#241d38" roughness={0.75} />
          </mesh>
          <mesh position={[x, DIVIDER_H - 0.6, (COUNTER_Z + BOOTH_BACK) / 2]}>
            <boxGeometry args={[3.6, 1.2, BOOTH_BACK - COUNTER_Z]} />
            <meshStandardMaterial color="#ff4fd8" emissive="#ff4fd8" emissiveIntensity={1.1} toneMapped={false} />
          </mesh>
        </group>
      ))}

      {/* A lit bar over each booth. There were tally marks hung under these too — one bar, two bars,
          three — which was meant to number the lanes and just read as roman numerals nobody asked
          for. The bar alone is enough to say "this is a booth". */}
      {LANE_X.map((lx) => (
        <mesh key={lx} position={[lx, STEM_H - 8, COUNTER_Z + 6]}>
          <boxGeometry args={[70, 2.4, 5]} />
          <meshStandardMaterial color="#48f0ff" emissive="#48f0ff" emissiveIntensity={1.7} toneMapped={false} />
        </mesh>
      ))}

      {/* ---------- the range desk, just inside the door ---------- */}
      <mesh position={[0, 9, DESK_Z]}>
        <boxGeometry args={[46, 18, 14]} />
        <meshStandardMaterial color="#241d38" roughness={0.6} metalness={0.2} />
      </mesh>
      {(
        [
          { at: BTN_GO, c: "#2fe36a" },
          { at: BTN_STOP, c: "#ff3b30" },
        ] as const
      ).map((b, i) => (
        // No rotation on either: a cylinder is built along y, so left alone it is a disc facing UP,
        // which is what a button on the top of a desk does. The x rotation these used to carry stood
        // them on edge, facing down the lane.
        <group key={i} position={b.at}>
          {/* bezel, sunk into the desk top */}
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

      {/* ---------- downrange furniture: stands, posts and rails, none of it animated ---------- */}
      {STATIONS.map((s, i) => (
        <group key={i}>
          {s.kind === "paper" && (
            <>
              {[-1, 1].map((sx) => (
                <mesh key={sx} position={[s.x + sx * (PAPER_W / 2 - 2), s.pinY / 2, s.z - 1]}>
                  <boxGeometry args={[1.4, s.pinY, 1.4]} />
                  <meshStandardMaterial color="#2b2450" roughness={0.8} />
                </mesh>
              ))}
              <mesh position={[s.x, 0.6, s.z - 1]}>
                <boxGeometry args={[PAPER_W, 1.2, 8]} />
                <meshStandardMaterial color="#1a1428" roughness={0.8} />
              </mesh>
            </>
          )}
          {s.kind === "plate" && (
            <>
              <mesh position={[s.x, (s.y + PLATE_R + 6) / 2, s.z - 2]}>
                <boxGeometry args={[1.6, s.y + PLATE_R + 6, 1.6]} />
                <meshStandardMaterial color="#2b2450" roughness={0.8} />
              </mesh>
              {/* the hanger the plate swings off, and the two links it swings on */}
              <mesh position={[s.x, s.y + PLATE_R + 3, s.z - 1]}>
                <boxGeometry args={[8, 1.2, 1.2]} />
                <meshStandardMaterial color="#3a2f5c" roughness={0.6} metalness={0.4} />
              </mesh>
              {[-1, 1].map((sx) => (
                <mesh key={sx} position={[s.x + sx * 2.6, s.y + PLATE_R + 1.4, s.z - 0.6]}>
                  <boxGeometry args={[0.6, 3.4, 0.6]} />
                  <meshStandardMaterial color="#8a8f99" metalness={0.8} roughness={0.4} />
                </mesh>
              ))}
            </>
          )}
          {s.kind === "mover" && (
            <>
              {/* the traverse rail, and a post at each end of it */}
              <mesh position={[s.x, s.y + MOVER_R + 4, s.z - 2]}>
                <boxGeometry args={[(s.span ?? 0) * 2 + 14, 1.6, 1.6]} />
                <meshStandardMaterial color="#3a2f5c" roughness={0.5} metalness={0.5} />
              </mesh>
              {[-1, 1].map((sx) => (
                <mesh key={sx} position={[s.x + sx * ((s.span ?? 0) + 7), (s.y + MOVER_R + 4) / 2, s.z - 2]}>
                  <boxGeometry args={[1.6, s.y + MOVER_R + 4, 1.6]} />
                  <meshStandardMaterial color="#2b2450" roughness={0.8} />
                </mesh>
              ))}
            </>
          )}
        </group>
      ))}

      {/* ---------- the faces: one child per station, moved and folded by the frame loop ---------- */}
      <group ref={faces}>
        {STATIONS.map((s, i) => (
          <group key={i} visible={false}>
            {s.kind === "paper" ? <PaperFace /> : <PlateFace r={s.kind === "mover" ? MOVER_R : PLATE_R} rim={s.kind === "mover" ? "#ff4fd8" : "#48f0ff"} />}
          </group>
        ))}
      </group>

      {/* ---------- shot effects, all fixed pools ---------- */}
      <group ref={tracerPool}>
        {tracers.map((_, i) => (
          <mesh key={i} visible={false}>
            {/* unit length along z; the frame loop scales it to reach the impact */}
            <boxGeometry args={[0.35, 0.35, 1]} />
            <meshStandardMaterial color="#ffe9a8" emissive="#ffe9a8" emissiveIntensity={2.4} toneMapped={false} transparent opacity={0.75} />
          </mesh>
        ))}
      </group>
      <group ref={sparkPool}>
        {sparks.map((_, i) => (
          <mesh key={i} visible={false}>
            <sphereGeometry args={[2.2, 6, 6]} />
            <meshStandardMaterial color="#ffd166" emissive="#ffd166" emissiveIntensity={3} toneMapped={false} />
          </mesh>
        ))}
      </group>
      <group ref={fragPool}>
        {frags.map((_, i) => (
          <mesh key={i} visible={false}>
            <boxGeometry args={[3.4, 3.4, 1]} />
            <meshStandardMaterial color="#c8ccd4" metalness={0.8} roughness={0.35} />
          </mesh>
        ))}
      </group>

      {/* ---------- the pistol, in front of the camera while a round is live ---------- */}
      <group ref={gun} visible={false}>
        {/* slide and barrel, pointing down -z the way the camera looks */}
        <mesh position={[0, 0, -2.6]}>
          <boxGeometry args={[2.2, 2.6, 11]} />
          <meshStandardMaterial color="#2b2f38" metalness={0.75} roughness={0.35} />
        </mesh>
        <mesh position={[0, 1.5, -2.6]}>
          <boxGeometry args={[2.4, 1, 10]} />
          <meshStandardMaterial color="#3a4049" metalness={0.8} roughness={0.3} />
        </mesh>
        {/* grip, raked back under the frame */}
        <mesh position={[0, -3.4, 2.2]} rotation={[0.34, 0, 0]}>
          <boxGeometry args={[2, 7.4, 2.8]} />
          <meshStandardMaterial color="#1d2027" roughness={0.75} />
        </mesh>
        <mesh position={[0, -1.2, 0.8]}>
          <boxGeometry args={[1.6, 2.4, 1.2]} />
          <meshStandardMaterial color="#141018" roughness={0.8} />
        </mesh>
        {/* front sight, which is the only part of it you actually use */}
        <mesh position={[0, 2.4, -7.6]}>
          <boxGeometry args={[0.7, 1.4, 0.7]} />
          <meshStandardMaterial color="#48f0ff" emissive="#48f0ff" emissiveIntensity={1.4} toneMapped={false} />
        </mesh>
        <group ref={flash} visible={false} position={[0, 0.4, -8.6]}>
          <mesh>
            <sphereGeometry args={[2.1, 8, 8]} />
            <meshStandardMaterial color="#ffe9a8" emissive="#ffe9a8" emissiveIntensity={4} toneMapped={false} transparent opacity={0.85} />
          </mesh>
        </group>
      </group>

      {/* ---------- the backstop, and the light ---------- */}
      {/* An angled steel face in front of the back wall. Nothing lands on it — it is there so the end
          of the lane reads as a backstop rather than as the room simply stopping. */}
      <mesh position={[0, 34, STEM_Z0 + 16]} rotation={[-0.5, 0, 0]}>
        <boxGeometry args={[STEM_X1 - STEM_X0, 3, 74]} />
        <meshStandardMaterial color="#20242c" metalness={0.6} roughness={0.5} />
      </mesh>
      <mesh position={[0, 3, STEM_Z0 + 42]}>
        <boxGeometry args={[STEM_X1 - STEM_X0, 6, 26]} />
        <meshStandardMaterial color="#1a1428" roughness={0.9} />
      </mesh>

      {/* Strip lights down the middle of the roof. Four, not one per lane per band: the hall is low
          and hard-surfaced, so a few carry it, and every extra light here is paid for on a phone. */}
      {[-20, -140, -270, -400].map((z) => (
        <group key={z}>
          <mesh position={[0, STEM_H - 3, z]}>
            <boxGeometry args={[STEM_X1 - STEM_X0 - 60, 1.6, 8]} />
            <meshStandardMaterial color="#dbe6ff" emissive="#dbe6ff" emissiveIntensity={1.6} toneMapped={false} />
          </mesh>
          <pointLight position={[0, STEM_H - 12, z]} intensity={1500} distance={360} decay={1} color="#cfd8ff" />
        </group>
      ))}
      {/* the muzzle flash's light, outside the gun so hiding the gun never removes it (see useFrame) */}
      <pointLight ref={flashLight} intensity={0} distance={140} decay={1} color="#ffd166" />
      {/* one warm fill on the firing line, so the booths are not the darkest part of a shooting range */}
      <pointLight position={[0, 60, ARM_Z0 - 30]} intensity={900} distance={300} decay={1} color="#ffd9b0" />
    </group>
  );
};

export default GunRange;
