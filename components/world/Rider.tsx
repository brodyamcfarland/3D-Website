import { Html } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef, useState } from "react";
import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Euler,
  Group,
  IcosahedronGeometry,
  LatheGeometry,
  MathUtils,
  Mesh,
  Object3D,
  Points,
  Quaternion,
  ShaderMaterial,
  Vector2,
  Vector3,
} from "three";
import { MeshSurfaceSampler } from "three/examples/jsm/math/MeshSurfaceSampler.js";
import { areaOf, bake, type Piece } from "../../lib/bake";
import { OUT, ROUND_POINT } from "../../lib/glsl";
import { useQuality } from "../../lib/quality";

/**
 * The rider from Bitboard (Skate/src/skater/model.ts) — blocky head under a knit beanie with the cuff
 * folded up, a boxy oversized hoodie with dropped shoulders, a kangaroo pocket, drawstrings and the
 * hood down, sleeves bunching above tight cuffs, baggy pants with cargo pockets and stacked hems,
 * low-top skate shoes — drawn not as solid model but as astral dust: thousands of points scattered
 * over its surfaces, faintly tinted by the clothes they came from, twinkling.
 *
 * Same proportions and the same rig as Bitboard, in its metres, scaled up to the world. It flies in
 * Bitboard's no-clip pose and, in a park, rides Bitboard's stock board (also made of points).
 * Each rigid part is one Points draw.
 */

/** What the owner tells the rider each frame. */
export interface RiderPose {
  /** flying: the middle of the body. riding: where the wheels touch the ground */
  pos: Vector3;
  /** heading in the world's convention (0 looks down -Z) */
  yaw: number;
  vel: Vector3;
  /** 0..1 */
  boost: number;
  /** radians, positive rolls left (the pilot's bank) */
  roll: number;
  /** seconds since the last punch (large = none) */
  punch: number;
  /** 0 flying, 1 on the board (eased by the rider) */
  skate: number;
  /** the ground's normal under the board */
  normal: Vector3;
  air: boolean;
  /** rolling backwards */
  fakie: boolean;
}
export const makeRiderPose = (): RiderPose => ({
  pos: new Vector3(),
  yaw: 0,
  vel: new Vector3(),
  boost: 0,
  roll: 0,
  punch: 99,
  skate: 0,
  normal: new Vector3(0, 1, 0),
  air: false,
  fakie: false,
});

/** Bitboard metres → world units. */
export const RIDER_SCALE = 2.2;

const COLORS = {
  skin: 0xd9a066,
  hoodie: 0x2b2530,
  hoodieDark: 0x1a1423,
  string: 0xfff1cf,
  pants: 0xb89878,
  pantsDark: 0x946f6a,
  pantsSeam: 0x7d5c52,
  eyes: 0x0f0b14,
  hair: 0x2e1d12,
  shoes: 0xfff1cf,
  shoeBase: 0xf7f4ec,
  sole: 0x5b5663,
};

const THIGH = 0.43;
const SHIN = 0.42;
const HIP_WIDTH = 0.11;
const CHEST_Y = 0.28;
const UPPER_ARM = 0.27;
const FOREARM = 0.35;
const HOODIE_DEPTH = 0.6;
const HEM_DOWN = 0.12;
const HEM_SLANT = { front: 0.45, back: 0.42, flare: 0.03 };
/** Where the middle of the body sits over the soles: the rider turns and leans about here. */
const CENTRE = 0.9;

// ---------- shapes (ported from Bitboard) ----------
const box = (w: number, h: number, d: number, color: number | Color, x = 0, y = 0, z = 0, rz = 0): Piece => {
  const geo = new BoxGeometry(w, h, d);
  if (rz) geo.rotateZ(rz);
  geo.translate(x, y, z);
  return { geo, color };
};

/** Rounded low-poly shell turned from a side profile of [radius, height], squashed front to back;
 *  a flat face points straight forward so pockets and strings sit on it. */
const lathe = (profile: [number, number][], depth: number, color: number, sides = 8, y = 0): Piece => {
  const geo = new LatheGeometry(
    profile.map(([r, h]) => new Vector2(r, h)),
    sides,
    Math.PI / sides,
  )
    .scale(1, 1, depth)
    .toNonIndexed();
  geo.translate(0, y, 0);
  geo.computeVertexNormals();
  return { geo, color };
};

/** Square-section segment hanging down from its top, wider at the bottom for baggy pants. */
const segmentGeo = (length: number, top: number, bottom: number) =>
  new CylinderGeometry(top / Math.SQRT2, bottom / Math.SQRT2, length, 4).rotateY(Math.PI / 4).translate(0, -length / 2, 0);

/** Tilts the bottom edge of a hanging segment: up at the front onto the laces, down and out at the back over the heel. */
const slantHem = (g: BufferGeometry, length: number) => {
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i);
    if (p.getY(i) > -length + 1e-4) continue;
    p.setY(i, p.getY(i) + z * (z > 0 ? HEM_SLANT.front : HEM_SLANT.back));
    if (z < 0) p.setZ(i, z - HEM_SLANT.flare);
  }
  p.needsUpdate = true;
  return g;
};

const frontOf = (r: number) => r * Math.cos(Math.PI / 8) * HOODIE_DEPTH;

const torsoPieces = (): Piece[] => [
  // belly, ballooning over the ribbed band, and the body up to the ribs
  lathe(
    [
      [0.244, -0.03],
      [0.284, 0.1],
    ],
    HOODIE_DEPTH,
    COLORS.hoodie,
  ),
  lathe(
    [
      [0.284, 0.1],
      [0.28, 0.2],
      [0.274, CHEST_Y],
    ],
    HOODIE_DEPTH,
    COLORS.hoodie,
  ),
  // deep ribbed hem band over the waist of the pants and the tops of the legs
  lathe(
    [
      [0.238, -0.17],
      [0.244, -0.025],
    ],
    HOODIE_DEPTH,
    COLORS.hoodieDark,
  ),
  lathe(
    [
      [0.2, -0.13],
      [0.2, 0],
    ],
    HOODIE_DEPTH,
    COLORS.pants,
  ),
  // kangaroo pocket
  box(0.2, 0.14, 0.02, COLORS.hoodieDark, 0, 0.14, frontOf(0.283) + 0.008),
  box(0.21, 0.02, 0.022, COLORS.hoodie, 0, 0.215, frontOf(0.279) + 0.012),
];

const chestPieces = (): Piece[] => {
  const hood = new IcosahedronGeometry(0.14, 1).scale(1.5, 0.62, 1.05).translate(0, 0.6 - CHEST_Y, -0.16);
  return [
    lathe(
      [
        [0.266, -0.07],
        [0.274, 0],
        [0.268, 0.32 - CHEST_Y],
        [0.26, 0.44 - CHEST_Y],
        [0.254, 0.5 - CHEST_Y],
        [0.228, 0.56 - CHEST_Y],
        [0.18, 0.6 - CHEST_Y],
        [0.115, 0.622 - CHEST_Y],
        [0.001, 0.632 - CHEST_Y],
      ],
      HOODIE_DEPTH,
      COLORS.hoodie,
    ),
    // drawstrings, one a touch longer
    box(0.022, 0.15, 0.022, COLORS.string, -0.045, 0.525 - CHEST_Y - 0.075, frontOf(0.25) + 0.012),
    box(0.022, 0.12, 0.022, COLORS.string, 0.045, 0.525 - CHEST_Y - 0.06, frontOf(0.25) + 0.012),
    // hood down, bunched behind the neck
    { geo: hood, color: COLORS.hoodie },
  ];
};

const headPieces = (beanie: Color): Piece[] => {
  const dark = beanie.clone().multiplyScalar(0.78);
  return [
    box(0.13, 0.09, 0.12, COLORS.skin, 0, 0.045, 0),
    box(0.2, 0.22, 0.2, COLORS.skin, 0, 0.2, 0),
    box(0.028, 0.036, 0.01, COLORS.eyes, -0.045, 0.183, 0.102),
    box(0.028, 0.036, 0.01, COLORS.eyes, 0.045, 0.183, 0.102),
    // hair out from under the beanie
    box(0.02, 0.044, 0.13, COLORS.hair, -0.106, 0.177, -0.03),
    box(0.02, 0.044, 0.13, COLORS.hair, 0.106, 0.177, -0.03),
    box(0.2, 0.054, 0.02, COLORS.hair, 0, 0.172, -0.106),
    // knit beanie, pulled down to just above the eyes, cuff folded up with a little label
    box(0.232, 0.065, 0.232, dark, 0, 0.2325, 0),
    box(0.05, 0.03, 0.006, COLORS.eyes, 0.05, 0.235, 0.118),
    box(0.222, 0.08, 0.222, beanie, 0, 0.305, 0),
    box(0.18, 0.04, 0.18, beanie, 0, 0.365, 0),
  ];
};

const sleevePieces = (): Piece[] => [
  lathe(
    [
      [0.108, -0.31],
      [0.112, -0.26],
      [0.115, -0.12],
      [0.118, 0.0],
      [0.09, 0.06],
      [0.001, 0.08],
    ],
    1,
    COLORS.hoodie,
    7,
  ),
];

const forearmPieces = (): Piece[] => [
  // the extra length bunching up in folds above a tight cuff
  lathe(
    [
      [0.075, -0.25],
      [0.1, -0.22],
      [0.093, -0.19],
      [0.107, -0.15],
      [0.098, -0.11],
      [0.106, -0.03],
      [0.09, 0.03],
      [0.001, 0.06],
    ],
    1,
    COLORS.hoodie,
    7,
  ),
  { geo: new CylinderGeometry(0.07, 0.066, 0.06, 7).translate(0, -0.28, 0), color: COLORS.hoodieDark },
  box(0.09, 0.1, 0.09, COLORS.skin, 0, -FOREARM, 0),
];

const thighPieces = (outer: 1 | -1): Piece[] => {
  const half = (y: number) => MathUtils.lerp(0.08, 0.1075, -y / THIGH) + 0.004;
  return [
    { geo: segmentGeo(THIGH, 0.16, 0.215), color: COLORS.pants },
    // slanted front pocket, back pocket, cargo pocket and its flap on the outside
    box(0.085, 0.1, 0.012, COLORS.pantsDark, 0.01, -0.13, half(-0.08), 0.35 * outer),
    box(0.09, 0.1, 0.012, COLORS.pantsDark, 0, -0.14, -half(-0.09)),
    box(0.012, 0.13, 0.11, COLORS.pantsDark, outer * half(-0.28), -0.33, 0.005),
    box(0.016, 0.035, 0.12, COLORS.pantsSeam, outer * (half(-0.24) + 0.002), -0.255, 0.005),
  ];
};

const shinPieces = (): Piece[] => [
  { geo: slantHem(segmentGeo(SHIN - HEM_DOWN, 0.215, 0.228), SHIN - HEM_DOWN), color: COLORS.pants },
  // the stacked hem, a shade darker, hanging a little back over the heel
  { geo: slantHem(segmentGeo(0.1, 0.244, 0.236), 0.1).translate(0, -SHIN + HEM_DOWN + 0.1, -0.02), color: COLORS.pantsDark },
];

/** A two-tone low-top: thin sole, cream upper, white base panel and a fat tongue. Toes along +Z, origin at the sole. */
const shoePieces = (): Piece[] => [
  box(0.105, 0.028, 0.29, COLORS.sole, 0, 0.014, 0.035),
  box(0.1, 0.05, 0.27, COLORS.shoeBase, 0, 0.053, 0.03),
  box(0.096, 0.045, 0.12, COLORS.shoes, 0, 0.098, -0.04),
  box(0.07, 0.03, 0.1, COLORS.shoeBase, 0, 0.09, 0.08),
  box(0.06, 0.05, 0.03, COLORS.shoes, 0, 0.12, 0.02),
];

// Bitboard's stock board (model.ts: 0.95 x 0.31 popsicle, kicks rising at both ends), in body space:
// along X, the deck's top at the body's origin, the wheels on the ground 0.12 below.
const BOARD = { length: 0.95, width: 0.31, deck: 0xd6a970, grip: 0x101012, truck: 0xb8aeb4, wheel: 0xfff1cf };
const boardPieces = (): Piece[] => {
  const mid = 0.62;
  const kick = (BOARD.length - mid) / 2;
  const out: Piece[] = [box(mid, 0.016, BOARD.width, BOARD.grip, 0, -0.008, 0), box(mid, 0.012, BOARD.width, BOARD.deck, 0, -0.022, 0)];
  for (const side of [1, -1]) {
    // the kicks, tipped up
    for (const [color, y] of [
      [BOARD.grip, -0.008],
      [BOARD.deck, -0.022],
    ] as const) {
      const g = new BoxGeometry(kick, y === -0.008 ? 0.016 : 0.012, BOARD.width * 0.92)
        .translate((side * kick) / 2, y, 0)
        .rotateZ(side * 0.5)
        .translate((side * mid) / 2, 0, 0);
      out.push({ geo: g, color });
    }
    // truck, then two wheels
    out.push(box(0.05, 0.05, 0.2, BOARD.truck, side * 0.27, -0.055, 0));
    for (const z of [0.12, -0.12])
      out.push({ geo: new CylinderGeometry(0.032, 0.032, 0.04, 10).rotateX(Math.PI / 2).translate(side * 0.27, -0.088, z), color: BOARD.wheel });
  }
  return out;
};

/** Faint blue-white, so the whole figure reads as one astral shape; the clothes only tint it. */
const ASTRAL = new Color("#d4e2ff").convertLinearToSRGB(); // as display values, like the clothes below
const astralMaterial = () =>
  new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    vertexColors: true,
    uniforms: { uTime: { value: 0 }, uPx: { value: 1 }, uAlpha: { value: 1 } },
    vertexShader: /* glsl */ `
      uniform float uTime, uPx;
      attribute float aSeed;
      varying vec3 vCol;
      varying float vA;
      void main() {
        // each mote shivers a hair about its spot on the body
        vec3 p = position + vec3(sin(uTime * 1.3 + aSeed * 40.0), sin(uTime * 1.1 + aSeed * 23.0), sin(uTime * 0.9 + aSeed * 31.0)) * 0.007;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float size = (0.7 + aSeed * 1.3) * 16.0 / max(-mv.z, 0.5);
        gl_PointSize = max(clamp(size, 1.0, 5.0) * uPx, 1.0);
        float tw = 0.6 + 0.4 * sin(uTime * (1.4 + aSeed * 3.0) + aSeed * 60.0);
        vCol = color;
        vA = tw * min(size, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uAlpha;
      varying vec3 vCol;
      varying float vA;
      void main() {
        ${ROUND_POINT}
        gl_FragColor = vec4(vCol * 1.35, vA * soft * uAlpha);
        ${OUT}
      }
    `,
  });

/** Scatter `n` points over a baked part's surfaces, coloured by what they landed on. */
const sampleInto = (geo: BufferGeometry, n: number) => {
  const sampler = new MeshSurfaceSampler(new Mesh(geo)).build();
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  const seed = new Float32Array(n);
  const p = new Vector3();
  const nrm = new Vector3();
  const c = new Color();
  for (let i = 0; i < n; i++) {
    sampler.sample(p, nrm, c);
    pos.set([p.x, p.y, p.z], i * 3);
    // display values (the shaders end with OUT), mostly astral white with the clothes showing through
    c.convertLinearToSRGB().lerp(ASTRAL, 0.45);
    col.set([c.r, c.g, c.b], i * 3);
    seed[i] = Math.random();
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(pos, 3));
  g.setAttribute("color", new BufferAttribute(col, 3));
  g.setAttribute("aSeed", new BufferAttribute(seed, 1));
  g.computeBoundingSphere();
  return g;
};

interface Leg {
  thigh: Object3D;
  knee: Object3D;
  shin: Object3D;
  shoe: Object3D;
}
interface Arm {
  pivot: Group;
  elbow: Group;
}

/**
 * Build the rig. Parts are laid out first as empty holders, then every part's surface area is
 * measured and the point budget shared out by area, so the figure is evenly dense head to toe.
 */
const buildRider = (beanieHex: string, budget: number) => {
  const beanie = new Color(beanieHex);
  const material = astralMaterial();
  const boardMaterial = astralMaterial();
  const parts: { holder: Object3D; geo: BufferGeometry; mat: ShaderMaterial }[] = [];
  const part = (pieces: Piece[], mat = material) => {
    const holder = new Object3D();
    parts.push({ holder, geo: bake(pieces), mat });
    return holder;
  };

  const root = new Group(); // at the pilot, turned to the heading, scaled to the world
  const body = new Group(); // Bitboard's body space: soles at 0, up +Y, facing +Z
  root.add(body);
  root.scale.setScalar(RIDER_SCALE);

  const hips = new Group();
  body.add(hips);
  const torso = new Group();
  torso.position.y = 0.04;
  hips.add(torso);
  torso.add(part(torsoPieces()));
  const chest = new Group();
  chest.position.y = CHEST_Y;
  torso.add(chest);
  chest.add(part(chestPieces()));
  const head = new Group();
  head.position.y = 0.57 - CHEST_Y;
  head.add(part(headPieces(beanie)));
  chest.add(head);

  const arm = (side: 1 | -1): Arm => {
    const pivot = new Group();
    // dropped shoulders: the sleeves start low and wide, out at the edge of the boxy body
    pivot.position.set(0.25 * side, 0.5 - CHEST_Y, 0);
    pivot.add(part(sleevePieces()));
    const elbow = new Group();
    elbow.position.y = -UPPER_ARM;
    elbow.add(part(forearmPieces()));
    pivot.add(elbow);
    chest.add(pivot);
    return { pivot, elbow };
  };
  const leg = (outer: 1 | -1): Leg => {
    const l = { thigh: part(thighPieces(outer)), knee: part([box(0.2, 0.13, 0.208, COLORS.pants)]), shin: part(shinPieces()), shoe: part(shoePieces()) };
    body.add(l.thigh, l.knee, l.shin, l.shoe);
    return l;
  };
  const leftArm = arm(1);
  const rightArm = arm(-1);
  const leftLeg = leg(1);
  const rightLeg = leg(-1);
  const board = part(boardPieces(), boardMaterial);
  body.add(board);

  // share the points out by surface area (the board gets a bigger share: it's small but it matters)
  const areas = parts.map((p) => areaOf(p.geo) * (p.mat === boardMaterial ? 2.5 : 1));
  const total = areas.reduce((a, b) => a + b, 0);
  parts.forEach((p, i) => {
    const n = Math.max(24, Math.round((budget * areas[i]) / total));
    const pts = new Points(sampleInto(p.geo, n), p.mat);
    pts.frustumCulled = false;
    pts.renderOrder = 9;
    pts.raycast = () => {};
    p.holder.add(pts);
    p.geo.dispose();
  });

  return {
    root,
    body,
    hips,
    torso,
    head,
    board,
    material,
    boardMaterial,
    // +x is the rider's left (they face +Z)
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    // smoothed pose
    s: { lArmX: 0.1, lArmZ: 1.25, rArmX: 0.1, rArmZ: -1.25, lean: 0, climb: 0, sup: 0, elbow: 0.25, roll: 0, skate: 0, crouch: 0, look: 1 },
    left: new Vector3(HIP_WIDTH + 0.02, 0.06, 0.04),
    right: new Vector3(-HIP_WIDTH - 0.02, 0.14, -0.1),
    up: new Vector3(0, 1, 0),
  };
};
type Rig = ReturnType<typeof buildRider>;

const DOWN = new Vector3(0, -1, 0);
const KNEE_HINT = new Vector3(0, 0, 1);
const ta = new Vector3();
const tb = new Vector3();
const tc = new Vector3();
const td = new Vector3();
const hip = new Vector3();
const want = new Vector3();
const euler = new Euler();

/** Two-bone leg: thigh from the hip, shin to the foot, the knee bending toward the hint (Bitboard's solveLeg). */
const solveLeg = (l: Leg, hipAt: Vector3, foot: Vector3) => {
  const toFoot = ta.subVectors(foot, hipAt);
  const reach = Math.min(Math.max(toFoot.length(), 0.08), (THIGH + SHIN) * 0.999);
  const down = toFoot.normalize();
  const bend = tb.copy(KNEE_HINT).addScaledVector(down, -KNEE_HINT.dot(down));
  if (bend.lengthSq() < 1e-6) bend.set(0, 0, 1);
  bend.normalize();
  const cosHip = MathUtils.clamp((THIGH * THIGH + reach * reach - SHIN * SHIN) / (2 * THIGH * reach), -1, 1);
  const a = Math.acos(cosHip);
  const thighDir = tc.copy(down).multiplyScalar(Math.cos(a)).addScaledVector(bend, Math.sin(a));
  l.thigh.position.copy(hipAt);
  l.thigh.quaternion.setFromUnitVectors(DOWN, thighDir);
  const knee = l.shin.position.copy(hipAt).addScaledVector(thighDir, THIGH);
  l.knee.position.copy(knee);
  const footPoint = td.copy(hipAt).addScaledVector(down, reach);
  l.shin.quaternion.setFromUnitVectors(DOWN, ta.copy(footPoint).sub(knee).normalize());
  l.knee.quaternion.copy(l.thigh.quaternion).slerp(l.shin.quaternion, 0.5);
  l.shoe.position.copy(footPoint);
};

const qFly = new Quaternion();
const qSkate = new Quaternion();
const qTilt = new Quaternion();
const Y = new Vector3(0, 1, 0);
const lerp = MathUtils.lerp;

/**
 * Bitboard's updateFloating, extended for flight: arms out and legs hanging loose when you drift,
 * the whole body tipping into the way you go the faster you fly, and at full boost the classic
 * one-fist-forward superhero line. A punch throws the right fist straight out.
 *
 * On the board it blends to a riding stance: sideways on the deck, feet over the bolts, knees soft,
 * arms loose, looking the way you're rolling, and tucked up in the air.
 */
const poseRider = (r: Rig, p: RiderPose, dt: number, t: number) => {
  const s = r.s;
  const k = (rate: number) => 1 - Math.exp(-rate * dt);
  const speed = p.vel.length();
  s.lean += (Math.min(1, speed / 45) * (1 - p.skate) - s.lean) * k(5);
  s.climb += (MathUtils.clamp(p.vel.y / 40, -0.6, 0.6) - s.climb) * k(5);
  s.sup += (p.boost * (1 - p.skate) - s.sup) * k(4);
  s.roll += (p.roll - s.roll) * k(6);
  s.skate += (p.skate - s.skate) * k(6);
  s.crouch += ((p.air ? 1 : 0) - s.crouch) * k(10);
  s.look += ((p.fakie ? -1 : 1) - s.look) * k(5);
  r.up.lerp(p.normal, k(12)).normalize();
  const lean = s.lean;
  const sup = s.sup;
  const sk = s.skate;
  const sway = Math.sin(t * 1.7);
  const bob = Math.sin(t * 2.2) * 0.07 * (1 - lean * 0.6);

  // flying: turn and tip about the middle of the body. riding: stand on the ground, sideways to
  // the way the board points, tilted onto the slope
  r.root.position.copy(p.pos);
  const pitch = lean * 0.85 + sup * 0.5 - s.climb * 0.6 * (1 - sup);
  qFly.setFromEuler(euler.set(pitch, p.yaw + Math.PI, -s.roll * 0.8, "YXZ"));
  qSkate.setFromEuler(euler.set(0, p.yaw + Math.PI / 2, 0, "YXZ"));
  qTilt.setFromUnitVectors(Y, r.up);
  qSkate.premultiply(qTilt);
  r.root.quaternion.copy(qFly).slerp(qSkate, sk);
  r.body.position.set(0, lerp(-CENTRE + bob, 0.12, sk), 0);
  r.boardMaterial.uniforms.uAlpha.value = sk;
  r.board.visible = sk > 0.02;

  const hipY = lerp(0.82, lerp(0.74, 0.6, s.crouch), sk);
  r.hips.position.set(0, hipY, 0);
  r.hips.rotation.set(0, lerp(sway * 0.06, 0.25 * s.look, sk), 0);
  r.torso.rotation.set(lerp(0.05, 0.12 + s.crouch * 0.2, sk), lerp(-sway * 0.05, 0.2 * s.look, sk), 0, "YXZ");
  // riding, the head turns to look down the board (+X), or back over the shoulder rolling fakie
  r.head.rotation.set(lerp(-lean * 0.7 - sup * 0.35, 0.15, sk), lerp(0, 0.95 * s.look, sk), 0, "YXZ");

  // arms: out to the sides drifting, swept back with speed, the right fist leading at full boost
  const punch = p.punch < 0.45 ? (p.punch < 0.07 ? p.punch / 0.07 : Math.max(0, 1 - (p.punch - 0.18) / 0.27)) : 0;
  let lx = lerp(lerp(0.1, -0.6, lean), 0.35, sup) + sway * 0.12;
  let lz = lerp(lerp(1.25, 0.7, lean), 0.3, sup);
  let rx = lerp(lerp(0.1, -0.6, lean), -2.95, sup) - sway * 0.12 * (1 - sup);
  let rz = lerp(lerp(-1.25, -0.7, lean), -0.12, sup);
  // riding: loose at the sides, out a little for balance, more in the air
  lx = lerp(lx, 0.15 + sway * 0.05, sk);
  lz = lerp(lz, 0.45 + s.crouch * 0.5, sk);
  rx = lerp(rx, -0.1 - sway * 0.05, sk);
  rz = lerp(rz, -0.45 - s.crouch * 0.5, sk);
  rx = lerp(rx, -1.5, punch);
  rz = lerp(rz, -0.08, punch);
  s.lArmX += (lx - s.lArmX) * k(7);
  s.lArmZ += (lz - s.lArmZ) * k(7);
  s.rArmX += (rx - s.rArmX) * k(punch > 0 ? 30 : 7);
  s.rArmZ += (rz - s.rArmZ) * k(punch > 0 ? 30 : 7);
  r.leftArm.pivot.rotation.set(s.lArmX, 0, s.lArmZ);
  r.rightArm.pivot.rotation.set(s.rArmX, 0, s.rArmZ);
  s.elbow += (lerp(lerp(0.25, 0.04, Math.max(sup, punch)), 0.45, sk * (1 - punch)) - s.elbow) * k(8);
  r.leftArm.elbow.rotation.set(-lerp(0.25, 0.45, sk), 0, 0);
  r.rightArm.elbow.rotation.set(-s.elbow, 0, 0);

  // legs: hanging loose and trailing back when flying; feet over the bolts when riding
  want.set(HIP_WIDTH + 0.02, 0.06 + sway * 0.03 + sup * 0.06, 0.04 - lean * 0.25 - sup * 0.12);
  want.lerp(ta.set(0.21, s.crouch * 0.08, 0.02), sk);
  r.left.lerp(want, k(sk > 0.5 ? 20 : 8));
  want.set(-HIP_WIDTH - 0.02, 0.14 - sway * 0.03 + sup * 0.1, -0.1 - lean * 0.3 - sup * 0.08);
  want.lerp(ta.set(-0.2, s.crouch * 0.08, 0.02), sk);
  r.right.lerp(want, k(sk > 0.5 ? 20 : 8));
  const cos = Math.cos(r.hips.rotation.y);
  const sin = Math.sin(r.hips.rotation.y);
  solveLeg(r.leftLeg, hip.set(HIP_WIDTH * cos, hipY - 0.02, -HIP_WIDTH * sin), r.left);
  solveLeg(r.rightLeg, hip.set(-HIP_WIDTH * cos, hipY - 0.02, HIP_WIDTH * sin), r.right);
  // toes pointing down when hanging, flat across the deck when riding
  r.leftLeg.shoe.quaternion.setFromEuler(euler.set(lerp(0.5 + lean * 0.4, 0, sk), lerp(0.1, 0.25, sk), 0, "YXZ"));
  r.rightLeg.shoe.quaternion.setFromEuler(euler.set(lerp(0.6 + lean * 0.4, 0, sk), lerp(-0.1, -0.2, sk), 0, "YXZ"));
};

/** A line of chat that floats over a rider and removes itself when it expires. Keyed by `until`. */
const Bubble = ({ text, until }: { text: string; until: number }) => {
  const [gone, setGone] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setGone(true), Math.max(0, until - performance.now()));
    return () => clearTimeout(id);
  }, [until]);
  if (gone) return null;
  return (
    <div className="anim-rise max-w-[220px] rounded-2xl border border-white/10 bg-panel/90 px-3 py-1.5 text-center text-[13px] leading-snug whitespace-normal text-gray-100 shadow-[0_20px_50px_-20px_rgba(0,0,0,0.9)]">
      {text}
    </div>
  );
};

interface Props {
  /** beanie colour */
  color: string;
  /** fill in this frame's pose; return false to hide the rider */
  pose: (out: RiderPose, dt: number) => boolean;
  name?: string;
  chat?: { text: string; until: number } | null;
}

const Rider = ({ color, pose, name, chat }: Props) => {
  const { tier } = useQuality();
  const gl = useThree((st) => st.gl);
  const holder = useRef<Group>(null);
  const tag = useRef<Group>(null);
  const rig = useRef<Rig | null>(null);
  const state = useRef<RiderPose>(makeRiderPose());

  useEffect(() => {
    const h = holder.current;
    if (!h) return;
    const r = buildRider(color, tier === "high" ? 3200 : 1700);
    r.root.visible = false;
    h.add(r.root);
    rig.current = r;
    return () => {
      h.remove(r.root);
      r.root.traverse((o: Object3D) => {
        if (o instanceof Points) o.geometry.dispose();
      });
      r.material.dispose();
      r.boardMaterial.dispose();
      rig.current = null;
    };
  }, [color, tier]);

  useFrame(({ clock }, dt) => {
    const r = rig.current;
    if (!r) return;
    const p = state.current;
    const visible = pose(p, dt);
    r.root.visible = visible;
    if (tag.current) {
      tag.current.visible = visible;
      tag.current.position.copy(p.pos);
      tag.current.position.y += r.s.skate * 2.2;
    }
    if (!visible) return;
    const time = clock.elapsedTime;
    for (const m of [r.material, r.boardMaterial]) {
      m.uniforms.uTime.value = time;
      m.uniforms.uPx.value = gl.getPixelRatio();
    }
    poseRider(r, p, Math.min(dt, 0.05), time);
  });

  return (
    <>
      <group ref={holder} />
      {(name || chat) && (
        <group ref={tag}>
          <Html position={[0, 2.6, 0]} center distanceFactor={14} zIndexRange={[10, 0]} style={{ pointerEvents: "none" }}>
            <div className="flex flex-col items-center gap-1.5 whitespace-nowrap">
              {chat && <Bubble key={chat.until} text={chat.text} until={chat.until} />}
              {name && (
                <div className="rounded-full border border-white/10 bg-ink/70 px-2.5 py-0.5 font-display text-[11px] font-bold tracking-[0.18em] text-gray-200 uppercase">
                  {name}
                </div>
              )}
            </div>
          </Html>
        </group>
      )}
    </>
  );
};

export default Rider;
