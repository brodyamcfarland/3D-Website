import * as THREE from 'three';
import type { GearItem, GearSlot } from '../gear';
import { toonColor } from '../render/materials';
import type { ScoreMessage } from '../score';
import { BLUNTS, DOUBLE_GRAB_FRONT, GRABS, SLIDES, type GrabName, type GrindName } from '../tricks';
import { BOARD, bluntSeat, pitched } from './blunt';
import { graphicTexture, type GraphicId } from './boardGraphic';
import { gripTexture, type GripId } from './gripTape';
import { Billow, Swing, type SwingSpec } from './cloth';
import { Drape, type DrapeSpec } from './drape';
import { GhostDrape } from './ghostDrape';
import { buildShoe } from './shoe';
import { screamSweater } from './screamSweater';
import type { ReplayChannel } from '../replay';
import { heldObjects, mergeRig } from './mergeRig';
import { RADIUS, type Skater } from './skater';
import { WALK_SPEED, type Walker } from './walker';
import type { NoClip } from './noclip';
import { JOINT, JOINTS, Ragdoll, type RagdollWorld } from './ragdoll';

/**
 * How the rider goes down in a bail (see startBail, and BailFx for the locker's BAIL animations):
 * limp (a ragdoll), rigid (frozen stiff, the same), stood where they are (beamed away), or the
 * old tumble (hidden under PIXELATE's cubes).
 */
export type BailKind = 'limp' | 'rigid' | 'stand' | 'tumble';
/** How long getting up from a ragdoll into the riding pose takes (s). */
const GET_UP = 0.4;
/** Where the stiff torso's joints sit in the hips' space, straightened (see jointsNow): the hip joints', and the head's middle over the neck. */
const HIP_JOINT_Y = -0.02;
const HEAD_MIDDLE = 0.2;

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
  beanie: 0xf2c94c,
  beanieDark: 0xc9a13a,
  paper: 0xfff8ec,
  ember: 0xff8e6e,
  emberHot: 0xffd27a,
  smoke: 0x8a8290,
  /** The joint's smoke (SMOKE: VENICE SPECIAL), a touch green, and its paper. */
  jointSmoke: 0xa3b59a,
  jointPaper: 0xe8dfc4,
  /** The puffer's quilting seams (STORMRIDER), its own stock colour so they're found to take the trim. */
  pufferSeam: 0xf2d025,
  shoes: 0xfff1cf,
  sole: 0x5b5663,
  deck: 0xd6a970,
  snowBase: 0x16161a,
  snowTop: 0x2f6fc2,
  snowStripe: 0xf2c94c,
  binding: 0x4a4f5c,
  strap: 0x3a3a44,
  goggleStrap: 0xd9534f,
  goggleFrame: 0x14141a,
  goggleLens: 0xff9f43,
  mitten: 0xd9534f,
  boot: 0x3b3f4c,
  bootCuff: 0x2a2d36,
  graphic: 0xb07c46,
  /** Griptape: near black, with a sandpaper grain (see gripMaterial). */
  grip: 0x101012,
  bushing: 0x2d1e3e,
  truck: 0xb8aeb4,
  wheel: 0xfff1cf,
  /** The locker's extras (scarf, chains, headphones) are built in these and recoloured (see setGear). */
  extra: 0x7a1fd0,
  extraDark: 0x5a10a0,
  /** Headphone pads and sunglasses frames. */
  frame: 0x14141a,
  /** Keys on the carabiner: brass and steel, a blue rubber cap, a black car fob. */
  brass: 0xd8b24a,
  steel: 0xc9ccd6,
  keyCap: 0x3a86ff,
  fob: 0x1d1d22,
};

/** The parts of the rider the locker recolours (see SkaterModel.setGear). */
/**
 * Light-up wheels: how bright they glow (on their colour), standing still and at full; the light
 * by each wheel (one each, a small pool apiece, not one big one under the board), how far it
 * reaches and fades, how high off the ground and how far out past the wheel it sits; the speed
 * (m/s) they're full on at.
 */
const WHEEL_LIGHT = { glow: 0.4, idle: 0.2, light: 0.05, distance: 0.7, decay: 2, height: 0.03, out: 0.05, fullAt: 6 };

type GearPart = 'hoodie' | 'hoodieDark' | 'pants' | 'pantsDark' | 'pantsSeam' | 'beanie' | 'beanieDark' | 'hair' | 'wheel' | 'wheelPrint' | 'truck' | 'bushing' | 'bolt' | 'graphic' | 'snowTop' | 'binding' | 'mitten' | 'shoes' | 'shoeBase' | 'shoeSole' | 'boot' | 'extra' | 'extraDark' | 'pumpkin' | 'pumpkinRib' | 'skull' | 'skullShade' | 'wizard' | 'wizardDark';

const BOARD_LENGTH = 0.95;
const BOARD_WIDTH = 0.31;
/** Where the nose and tail start to kick up, from the centre. */
const KICK_START = 0.33;
const KICK_SLOPE = 0.55;
/** The bend into a kick is eased over this far (m) either side of where it starts, on to the same line after. */
const KICK_EASE = 0.03;
/** How much a deck's rails rise above its middle (m): the concave. */
const CONCAVE = 0.01;
/** Columns across a deck's faces, so the concave has somewhere to curve. */
const DECK_COLUMNS = 4;

/** How far a kick has risen (m), `over` past where it starts along the board. */
function kickRise(over: number): number {
  if (over <= -KICK_EASE) return 0;
  if (over >= KICK_EASE) return over * KICK_SLOPE;
  return (KICK_SLOPE * (over + KICK_EASE) ** 2) / (4 * KICK_EASE);
}

const THIGH = 0.43;
/** The four corners of a square tube, round its middle. */
const TUBE_CORNERS: readonly (readonly [number, number])[] = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const SHIN = 0.42;
/** Height of the deck top in body space, and of the ground beside the board. */
const GROUND = -0.12;
/** Height of the body's origin (the deck top) above the board's. */
const BODY_Y = 0.12;
/** On a wall, the share of the board's tip off upright the body leans back out of: a wallride, a wallie. */
const WALLRIDE_UPRIGHT = 0.5;
const WALLIE_UPRIGHT = 0.65;
/**
 * Where the feet stand: front over the front bolts, back on the tail side of the back bolts.
 * A touch toward the heel side, since the shoe reaches further toward the toes than the heel,
 * so the shoes (and the rider) sit centred across the board.
 */
const FRONT_FOOT = new THREE.Vector3(0.24, 0, -0.045);
const BACK_FOOT = new THREE.Vector3(-0.29, 0, -0.045);
/** Ollie setup, from the centre: popping foot on the tail, other foot just behind its bolts, sliding up in the air. */
const OLLIE_POP_FOOT = 0.4;
const OLLIE_OTHER_FOOT = 0.13;
const OLLIE_SLIDE_FOOT = 0.25;
const HIP_WIDTH = 0.11;
/**
 * The pop: how long the tail (or nose) stays struck against the ground, how far the board
 * tips to get it there (the kick needs about 40° before the tail reaches the ground ahead of
 * the wheels), and where the tip of the kick is from the board's centre.
 */
const POP_STRIKE = 0.05;
const POP_STRIKE_ANGLE = 0.72;
const KICK_TIP = { x: BOARD_LENGTH / 2, y: 0.06 };
/** Furthest the head turns from facing the chest, to look down the line. */
const HEAD_TURN = 1.4;

/** A spring for part of the pose: how quick it is (Hz), and how much it damps (1 settles without overshoot, lower gives past the mark). */
interface SpringSpec {
  hz: number;
  damping: number;
}
/**
 * The body's springs, riding (see SkaterModel.spring). Each part is a little slower and looser
 * than the one it hangs off, so a move runs up the body: the hips lead, the chest follows, the
 * head after it, and the arms trail last and swing the most. That lag and the little give past
 * each mark is what makes it flow rather than look puppeted.
 */
const POSE_SPRING = {
  hips: { hz: 3.4, damping: 0.6 },
  torso: { hz: 2.7, damping: 0.55 },
  head: { hz: 2.2, damping: 0.7 },
  arms: { hz: 1.8, damping: 0.45 },
} satisfies Record<string, SpringSpec>;
/** Bailing, the body goes where the fall throws it: quick, no bounce. */
const BAIL_SPRING: SpringSpec = { hz: 5, damping: 1 };
/** Springs step at least this finely, so a slow frame can't make them blow up. */
const SPRING_STEP = 1 / 240;

/**
 * How each loose piece of clothing swings (see cloth.ts). Drawstrings hang and sway, settling
 * quickly rather than flailing (the push stride bobs the chest every step); the bunched hood
 * is loose and heavy, bouncing on every push, pop and landing and taking a moment to settle;
 * the hems hold their shape and just flap a little.
 */
const CLOTH: Record<'string' | 'sweatString' | 'hood' | 'hem' | 'pantHem', SwingSpec> = {
  string: { lever: new THREE.Vector3(0, -0.13, 0), stiffness: 6, damping: 0.5, weight: 1, give: 0.55, drag: 0.04, flutter: 0.25, limit: 0.8 },
  // The sweatpants' drawstrings: longer, and looser at the waist, so they swing wider.
  sweatString: { lever: new THREE.Vector3(0, -0.18, 0), stiffness: 5, damping: 0.45, weight: 1, give: 0.6, drag: 0.05, flutter: 0.3, limit: 0.9 },
  hood: { lever: new THREE.Vector3(0, 0, -0.18), stiffness: 10, damping: 0.3, weight: 0.4, give: 0.7, drag: 0.04, flutter: 0.2, limit: 0.5 },
  hem: { lever: new THREE.Vector3(0, -0.075, 0), stiffness: 12, damping: 0.45, weight: 0.3, give: 0.3, drag: 0.04, flutter: 0.3, limit: 0.15 },
  pantHem: { lever: new THREE.Vector3(0, -0.07, 0), stiffness: 11, damping: 0.45, weight: 0.5, give: 0.45, drag: 0.05, flutter: 0.4, limit: 0.25 },
};

const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
const X_AXIS = new THREE.Vector3(1, 0, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);
/** Scratch for SkaterModel's per-frame posing, so it makes no garbage (each used and done with in one statement). */
const turnQ = new THREE.Quaternion();
/** Scratch for an impossible's wrap round the foot (see SkaterModel.update). */
const wrapQ = new THREE.Quaternion();
const wrapLine = new THREE.Vector3();
const wrapPivot = new THREE.Vector3();
const wrapMoved = new THREE.Vector3();
const wrapOff = new THREE.Vector3();
/** Scratch for the soles on a grabbed board. */
const grabSole = new THREE.Quaternion();
const turnV = new THREE.Vector3();
const turnW = new THREE.Vector3();
/** Where the body's middle sits over the board, for turning it about there (see update). */
const BODY_MIDDLE = new THREE.Vector3(0, 0.8, 0);
const truckTurn = new THREE.Quaternion();

function shadowed<T extends THREE.Object3D>(o: T): T {
  o.traverse((c) => {
    c.castShadow = true;
    c.receiveShadow = true;
  });
  return o;
}

function box(w: number, h: number, d: number, color: number, x = 0, y = 0, z = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), toonColor(color));
  mesh.position.set(x, y, z);
  return mesh;
}

/**
 * Woodland camo for the CAMO pants, as pixel art: blobs of olive, brown and tan over each other
 * with dark streaks, built once and shared. Tiles, and repeats a few times round and down a leg.
 */
let camo: THREE.DataTexture | null = null;
function camoTexture(): THREE.DataTexture {
  if (camo) return camo;
  const SIZE = 16;
  const colours = [0x5c6b34, 0x6e5434, 0xa89a6a, 0x262a1c];
  const data = new Uint8Array(SIZE * SIZE * 4);
  // Wrapping blobs: sums of sines that tile across the edges, one field per colour laid over the last.
  const field = (x: number, y: number, k: number) => {
    const a = (2 * Math.PI) / SIZE;
    return Math.sin(x * a * (1 + (k % 2)) + k * 1.7) + Math.sin(y * a * (2 - (k % 2)) + k * 2.3) + 0.6 * Math.sin((x + y) * a * 2 + k);
  };
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      let hex = colours[0];
      if (field(x, y, 1) > 0.5) hex = colours[1];
      if (field(x, y, 2) > 0.9) hex = colours[2];
      if (field(x, y, 3) > 1.3) hex = colours[3];
      const i = (y * SIZE + x) * 4;
      data[i] = (hex >> 16) & 255;
      data[i + 1] = (hex >> 8) & 255;
      data[i + 2] = hex & 255;
      data[i + 3] = 255;
    }
  }
  camo = new THREE.DataTexture(data, SIZE, SIZE);
  camo.magFilter = camo.minFilter = THREE.NearestFilter;
  camo.wrapS = camo.wrapT = THREE.RepeatWrapping;
  camo.repeat.set(2, 2);
  camo.colorSpace = THREE.SRGBColorSpace;
  camo.needsUpdate = true;
  return camo;
}

/** Square-section segment hanging down from its top, wider at the bottom for baggy pants. */
function segment(length: number, top: number, bottom: number, color: number): THREE.Mesh {
  const g = new THREE.CylinderGeometry(top / Math.SQRT2, bottom / Math.SQRT2, length, 4).rotateY(Math.PI / 4);
  g.translate(0, -length / 2, 0);
  return new THREE.Mesh(g, toonColor(color));
}

/**
 * Rounded low-poly shell turned from a side profile of [radius, height] points
 * (bottom to top) and squashed front to back. Flat faces keep the pixel-art facets;
 * a flat face points straight forward so pockets and strings sit on it.
 */
function lathe(profile: [number, number][], depth: number, color: number, sides = 8): THREE.Mesh {
  const points = profile.map(([r, y]) => new THREE.Vector2(r, y));
  const g = new THREE.LatheGeometry(points, sides, Math.PI / sides).scale(1, 1, depth).toNonIndexed();
  g.computeVertexNormals();
  const material = toonColor(color);
  material.side = THREE.DoubleSide;
  return new THREE.Mesh(g, material);
}

/**
 * An oversized hoodie sleeve that pivots at the dropped shoulder: roomy all the way down,
 * with the extra length bunching up in folds above a tight cuff.
 */
interface Arm {
  /** The shoulder, turned by the pose. */
  pivot: THREE.Group;
  /** Springy sway at the shoulder and at the elbow, on top of the pose (see ARM_SWAY). */
  sway: THREE.Group;
  forearmSway: THREE.Group;
  /** The elbow, bent by the pose. */
  elbow: THREE.Group;
  /** Upper and lower sleeve, which billow with the clothes. */
  sleeve: THREE.Mesh;
  lower: THREE.Mesh;
  /** Where the hand grips (carrying the board). */
  hand: THREE.Object3D;
}

/** Shoulder to elbow, and elbow to the middle of the hand. */
const UPPER_ARM = 0.27;
const FOREARM = 0.35;

function arm(): Arm {
  const pivot = new THREE.Group();
  const sway = new THREE.Group();
  pivot.add(sway);
  // Upper sleeve: roomy, from the dropped shoulder down past the elbow (so a bent elbow never shows a gap).
  const sleeve = lathe(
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
  );
  sway.add(sleeve);
  const elbow = new THREE.Group();
  elbow.position.y = -UPPER_ARM;
  sway.add(elbow);
  const forearmSway = new THREE.Group();
  elbow.add(forearmSway);
  // Forearm: the extra length bunching up in folds above a tight cuff, capped round at the elbow.
  const lower = lathe(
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
  );
  forearmSway.add(lower);
  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.066, 0.06, 7), toonColor(COLORS.hoodieDark));
  cuff.position.y = -0.28;
  forearmSway.add(cuff);
  forearmSway.add(box(0.09, 0.1, 0.09, COLORS.skin, 0, -FOREARM, 0));
  const hand = new THREE.Object3D();
  hand.position.y = -FOREARM + 0.02;
  forearmSway.add(hand);
  return { pivot, sway, forearmSway, elbow, sleeve, lower, hand };
}

interface Leg {
  thigh: THREE.Mesh;
  shin: THREE.Mesh;
  /** The darker stacked hem at the bottom of the shin, hanging from its top so it can swing. */
  stack: THREE.Mesh;
  /** Rounded knee that fills the gap where thigh and shin meet at an angle. */
  knee: THREE.Mesh;
  shoe: THREE.Group;
}

/**
 * The shoes as built, before the locker's colourway paints them (see setGear): the base panels,
 * laces and tongue (the SHOES item's trim), and the midsole (its dark); its colour paints the
 * overlays and the outsole. Each a colour of its own, so the locker finds each part by it.
 */
const SHOE_BASE = 0xf7f4ec;
const SHOE_MID = 0xf3efe5;
/** How big the skate shoes are drawn, against the sizes they're modelled at. */
const SHOE_SCALE = 0.96;

/**
 * A two-tone low-top skate shoe pointing across the board (+Z), shaped like a shoe (see shoe.ts):
 * the classic panelled low-top, a thin flat sole, overlays in the shoe's colour (mudguard,
 * eyestay, heel, collar) over a white base, wide laces and a fat padded tongue. No logo.
 */
function shoe(): THREE.Group {
  const g = buildShoe(COLORS.shoes, SHOE_BASE, SHOE_MID);
  // Drawn a touch smaller than modelled, about the sole's heel so it stays flat on the board.
  // The snow boots go on the outer group, full size.
  g.scale.setScalar(SHOE_SCALE);
  const outer = new THREE.Group();
  outer.add(g);
  return outer;
}

/**
 * How the pant hem hangs: how steeply it slants (metres per metre from the middle of the leg), up
 * at the front just enough to lie along the laces and down at the back steeply; and how far its
 * back flares out behind (m). The legs lean forward over the feet, so the shoe's heel sticks out
 * behind them: the back of the hem hangs out and down over it, to the sole.
 */
const HEM_SLANT = { front: 0.45, back: 0.42, flare: 0.03 };
/** How far over the sole the pant leg's middle comes down to (m): over the shoe's collar, round the ankle. */
const HEM_DOWN = 0.12;

/** Tilts the bottom edge of a hanging segment: the front (+z) rises, the back drops (each at its own slant) and flares out behind. */
function slantHem(g: THREE.BufferGeometry, length: number, slant: { front: number; back: number; flare?: number }): void {
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i);
    if (p.getY(i) > -length + 1e-4) continue;
    p.setY(i, p.getY(i) + z * (z > 0 ? slant.front : slant.back));
    if (z < 0) p.setZ(i, z - (slant.flare ?? 0));
  }
  p.needsUpdate = true;
  g.computeVertexNormals();
}

/**
 * A baggy pant leg. `outer` is which way along the board is the outside of this leg (+1 the
 * front leg, toward the nose; -1 the back leg), for the cargo pocket.
 */
function leg(outer: 1 | -1): Leg {
  // Loose legs, always draped round the ankle: the hem comes down over the shoe's collar, cut on
  // a slight slant so it lies on the laces at the front (toward the toes, +z) and hangs down
  // over the heel at the back, the stack at the bottom drawn in a little round the shoe.
  const shin = segment(SHIN - HEM_DOWN, 0.215, 0.228, COLORS.pants);
  slantHem(shin.geometry, SHIN - HEM_DOWN, HEM_SLANT);
  // The stack hangs a little back over the heel (the leg leans forward over the foot, so the
  // heel's behind it) and comes up past the shoe's collar.
  const stack = segment(0.1, 0.244, 0.236, COLORS.pantsDark);
  slantHem(stack.geometry, 0.1, HEM_SLANT);
  stack.position.set(0, -SHIN + HEM_DOWN + 0.1, -0.02);
  shin.add(stack);
  // Thighs slimmer at the top so they tuck inside the hoodie; the looseness is from the knee down.
  const thigh = segment(THIGH, 0.16, 0.215, COLORS.pants);
  // Pockets: a slanted front pocket and a back pocket up by the hip, and a cargo pocket with its
  // flap on the outside of the thigh. The thigh is a square tube: half as wide as its "radius".
  const half = (y: number) => THREE.MathUtils.lerp(0.08, 0.1075, -y / THIGH) + 0.004;
  const front = box(0.085, 0.1, 0.012, COLORS.pantsDark, 0.01, -0.13, half(-0.08));
  front.rotation.z = 0.35 * outer;
  thigh.add(front);
  thigh.add(box(0.09, 0.1, 0.012, COLORS.pantsDark, 0, -0.14, -half(-0.09)));
  thigh.add(box(0.012, 0.13, 0.11, COLORS.pantsDark, outer * half(-0.28), -0.33, 0.005));
  thigh.add(box(0.016, 0.035, 0.12, COLORS.pantsSeam, outer * (half(-0.24) + 0.002), -0.255, 0.005));
  // The knee: a block turned halfway between thigh and shin (see solveLeg), filling the fold so
  // a bent knee reads as creased fabric, not two tubes and a ball.
  const knee = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.13, 0.208), toonColor(COLORS.pants));
  return { thigh, shin, stack, knee, shoe: shoe() };
}

/**
 * The pants' FITs (see GEAR.fit): how much wider than the stock baggy pair each piece is drawn
 * (thigh, knee, shin, the waist under the hem), how long the stack over the shoe hangs (0: none),
 * and whether a ribbed cuff closes it at the ankle.
 */
interface Fit {
  thigh: number;
  knee: number;
  shin: number;
  waist: number;
  stack: number;
  cuff: boolean;
}
const FITS: Record<string, Fit> = {
  stock: { thigh: 1, knee: 1, shin: 1, waist: 1, stack: 1, cuff: false },
  sweats: { thigh: 0.94, knee: 0.9, shin: 0.86, waist: 1, stack: 0, cuff: true },
  // BIG BOYS: twice as wide below the knee, hanging right down round the shoe.
  bigboys: { thigh: 1.32, knee: 1.45, shin: 1.4, waist: 1.22, stack: 1.2, cuff: false },
};

/** The TOPs (see GEAR.top): which of the hoodie's own parts each keeps (its own are in SkaterModel.topParts). */
interface Top {
  hood: boolean;
  strings: boolean;
  pocket: boolean;
}
const TOPS: Record<string, Top> = {
  stock: { hood: true, strings: true, pocket: true },
  crewneck: { hood: false, strings: false, pocket: false },
  zipup: { hood: true, strings: true, pocket: false },
  halfzip: { hood: false, strings: false, pocket: true },
  track: { hood: false, strings: false, pocket: false },
};
/** The sweatpants' drawstrings (a shade off the hoodie's, so the locker's paint never takes them for its). */
const SWEAT_STRING = 0xf2eee4;
/** The zips' teeth and pull. */
const ZIP = 0xb8bcc4;

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpC = new THREE.Vector3();
/** Scratch for posing from the ragdoll (see SkaterModel.poseRagdoll). */
const ragMatrix = new THREE.Matrix4();
const ragTurn = new THREE.Quaternion();
const ragUnturn = new THREE.Quaternion();
const [ragA, ragB, ragC, ragD, ragE, ragF, ragG] = Array.from({ length: 7 }, () => new THREE.Vector3());

/**
 * Two-bone leg: puts the foot on the target and bends the knee toward the hint,
 * so crouching bends the knees instead of sinking the feet.
 */
function solveLeg(l: Leg, hip: THREE.Vector3, foot: THREE.Vector3, kneeHint: THREE.Vector3): void {
  const toFoot = tmpA.subVectors(foot, hip);
  const reach = Math.min(Math.max(toFoot.length(), 0.08), (THIGH + SHIN) * 0.999);
  const down = toFoot.normalize();
  const bend = tmpB.copy(kneeHint).addScaledVector(down, -kneeHint.dot(down));
  if (bend.lengthSq() < 1e-6) bend.set(0, 0, 1);
  bend.normalize();
  const cosHip = THREE.MathUtils.clamp((THIGH * THIGH + reach * reach - SHIN * SHIN) / (2 * THIGH * reach), -1, 1);
  const hipAngle = Math.acos(cosHip);
  const thighDir = tmpC.copy(down).multiplyScalar(Math.cos(hipAngle)).addScaledVector(bend, Math.sin(hipAngle));
  l.thigh.position.copy(hip);
  l.thigh.quaternion.setFromUnitVectors(DOWN, thighDir);
  const knee = l.shin.position.copy(hip).addScaledVector(thighDir, THIGH);
  l.knee.position.copy(knee);
  const footPoint = tmpB.copy(hip).addScaledVector(down, reach);
  l.shin.quaternion.setFromUnitVectors(DOWN, footPoint.clone().sub(knee).normalize());
  // The knee block sits halfway round the bend, like the corner of a mitred joint.
  l.knee.quaternion.copy(l.thigh.quaternion).slerp(l.shin.quaternion, 0.5);
  l.shoe.position.copy(footPoint);
}

/** Half the width of a popsicle outline at x along it: straight sides, fully rounded nose and tail. */
function popsicleHalfWidth(x: number, length: number, width: number): number {
  const r = width / 2;
  const over = Math.abs(x) - (length / 2 - r);
  return over <= 0 ? r : Math.sqrt(Math.max(0, r * r - over * over));
}

/**
 * A flat popsicle-shaped slab built as strips along its length, so every face has vertices
 * all the way along it: bending the ends up for the kicks then bends only the ends, and the
 * middle stays flat. (An extruded outline has no vertices across its middle, so its faces
 * tilt up with the kicks and bulge through the layer above.) UVs are x and z in metres.
 */
function popsicleSlab(length: number, width: number, thickness: number, y: number): THREE.BufferGeometry {
  return deckSlab(length, (x) => popsicleHalfWidth(x, length, width), thickness, y);
}

/**
 * A flat deck slab of any outline (`halfWidth` at x along it), as popsicleSlab: strips along its
 * length. Ends that are cut square (some width at the very end, as a cruiser's tail) are closed.
 */
function deckSlab(length: number, halfWidth: (x: number) => number, thickness: number, y: number, slices = 48): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const top = y + thickness;
  const put = (x: number, py: number, z: number) => {
    positions.push(x, py, z);
    uvs.push(x, z);
  };
  const tri = (a: number[], b: number[], c: number[]) => {
    put(a[0], a[1], a[2]);
    put(b[0], b[1], b[2]);
    put(c[0], c[1], c[2]);
  };
  for (let i = 0; i < slices; i++) {
    const xa = -length / 2 + (length * i) / slices;
    const xb = -length / 2 + (length * (i + 1)) / slices;
    const wa = halfWidth(xa);
    const wb = halfWidth(xb);
    // Top (facing up) and bottom (facing down), in columns across it so the concave can curve them.
    for (let j = 0; j < DECK_COLUMNS; j++) {
      const za0 = wa * (j / (DECK_COLUMNS / 2) - 1);
      const za1 = wa * ((j + 1) / (DECK_COLUMNS / 2) - 1);
      const zb0 = wb * (j / (DECK_COLUMNS / 2) - 1);
      const zb1 = wb * ((j + 1) / (DECK_COLUMNS / 2) - 1);
      tri([xa, top, za0], [xa, top, za1], [xb, top, zb1]);
      tri([xa, top, za0], [xb, top, zb1], [xb, top, zb0]);
      tri([xa, y, za0], [xb, y, zb1], [xa, y, za1]);
      tri([xa, y, za0], [xb, y, zb0], [xb, y, zb1]);
    }
    // The two edges.
    tri([xa, y, wa], [xb, y, wb], [xb, top, wb]);
    tri([xa, y, wa], [xb, top, wb], [xa, top, wa]);
    tri([xa, y, -wa], [xb, top, -wb], [xb, y, -wb]);
    tri([xa, y, -wa], [xa, top, -wa], [xb, top, -wb]);
  }
  // Square-cut ends, closed.
  for (const [x, out] of [[-length / 2, -1], [length / 2, 1]] as const) {
    const w = halfWidth(x);
    if (w < 0.002) continue;
    const a = [x, y, -w * out];
    const b = [x, y, w * out];
    tri(a, [x, top, w * out], b);
    tri(a, [x, top, -w * out], [x, top, w * out]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return g;
}

/**
 * Bends the ends of a flat deck up into a nose and tail kick, from `start` out from the middle
 * (a longer deck's kicks start further out); `tailOnly`, just the tail (-x: a cruiser's). And
 * dishes it across its width, the rails up either side of the feet: the concave.
 */
function kick(geometry: THREE.BufferGeometry, start = KICK_START, tailOnly = false): THREE.BufferGeometry {
  const p = geometry.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const across = Math.min(Math.abs(p.getZ(i)), BOARD_WIDTH / 2) / (BOARD_WIDTH / 2);
    p.setY(i, p.getY(i) + CONCAVE * across * across);
    if (tailOnly && p.getX(i) > 0) continue;
    p.setY(i, p.getY(i) + kickRise(Math.abs(p.getX(i)) - start));
  }
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * The kingpin, from where it comes out of the baseplate (m toward the board's middle from over the
 * axle, m up) down and in, its nut facing the middle of the board, leaning this far (rad, 40°) off
 * upright. The hanger's ring sits this far along it (m), between the bushings, and turns about it.
 */
const KINGPIN_IN = 0.012;
const KINGPIN_Y = 0.074;
const KINGPIN_LEAN = (40 * Math.PI) / 180;
const HANGER_RING = 0.0255;
const hangerIn = KINGPIN_IN + HANGER_RING * Math.sin(KINGPIN_LEAN);
const hangerY = KINGPIN_Y - HANGER_RING * Math.cos(KINGPIN_LEAN);
/** Where the axle runs (m up), through both wheels' middles. */
const AXLE_Y = 0.032;
/** How far the hangers turn on their kingpins at full lean (rad), and how far the deck leans over. */
const TRUCK_STEER = 0.32;
const DECK_LEAN = 0.14;
/** How high the board floats up under the tucked feet while it flips (m); quick up off the flick, quicker down on the catch. */
const FLIP_LIFT = 0.22;
/** A tre's scoop kicks the tail down this far (rad, about 14°). */
const FLIP_SCOOP_TILT = 0.25;
const FLIP_LIFT_UP = 26;
const FLIP_LIFT_DOWN = 34;
/** A flipping board is never quite on its axis: how far it nods (pitch) and swims (yaw) as it turns (rad). */
const FLIP_WOBBLE_PITCH = 0.09;
const FLIP_WOBBLE_YAW = 0.05;
/** How high the board's spin centre sits in the board (m): the middle it flips and shoves about. */
const BOARD_SPIN_Y = 0.1;
/**
 * An impossible wraps round the foot about the middle of the shoe's lace panel (m over the deck), its
 * line across the board along the shoe; and the grip stands this much further out from that line
 * than it is with the sole flat on it, so it clears the upper round the laces, toe box and heel
 * (the shoe's about 0.15 m long across the board's length and 0.11 m high there: see shoe.ts).
 */
const WRAP_FOOT_Y = 0.055;
/** A flip's wobble by how it was flicked: this much of normal snapped clean, this much at its laziest, which also lifts this much less. */
const FLIP_CLEAN = 0.7;
const FLIP_STEEZ_LOOSE = 1.4;
const FLIP_STEEZ_LOW = 0.2;
const WRAP_CLEAR = 0.03;
/**
 * Upside down the deck's slid this far (m) out toward the toes, so it goes over the front of the shoe
 * with its heel-side edge past the shin, and the toes dig into the deck this much (rad).
 */
const WRAP_TOE_SLIDE = 0.3;
const WRAP_TOE_DIG = 0.45;
/** Mid-impossible the free foot's off the board, out over the toe side (its heel past the deck's edge) and up out of its way (m). */
const WRAP_FOOT_OUT = 0.3;
/**
 * An impossible doesn't wrap square across the board: its line's turned this far (rad, about 15°)
 * away from the board's middle, the toes of the foot it wraps round turned along it, so it goes round
 * the laces along the shoe at that angle.
 */
const WRAP_TILT = (-15 * Math.PI) / 180;
/**
 * And tipped this far off level (rad, about 47°): halfway between a backflip round the foot and a
 * flat 360 shove-it, so it goes round the foot on a slant, still wrapped round the laces.
 */
const WRAP_LEAN = (-47 * Math.PI) / 180;
const WRAP_FOOT_UP = 0.12;
/**
 * A foot plant (no comply, boneless, fastplant): how far out from the board's middle the planted
 * foot comes down (m, past the deck's edge with the shoe's length to spare), how far through the
 * step it's out to there before it starts down (and on the way back, back up before it comes in),
 * and how high it lifts over the edge on the way.
 */
const PLANT_SIDE = 0.36;
const PLANT_OUT_FIRST = 0.55;
const PLANT_STEP_UP = 0.06;
/** How far round (of the one turn) the free foot takes to come off, and to go back on at the end. */
const WRAP_FOOT_EASE = 0.18;

/** How far into an impossible's wrap it is, 0 flat at either end to 1 most of the way round (see WRAP_FOOT_EASE). */
function wrapEnvelope(wrap: number): number {
  const round = (Math.abs(wrap) / (Math.PI * 2)) % 1;
  return Math.max(0, Math.min(1, round / WRAP_FOOT_EASE, (1 - round) / WRAP_FOOT_EASE));
}
/**
 * An impossible's scoop: the foot sweeps the tail round the way a tre's does as it stands the board
 * up, this far (rad, about 15°) at its most, early on, unwinding to square by the catch; the shoe
 * goes with it this much. It goes the way the wrap spins (backside off the back foot), so it adds to
 * the spin early on rather than fighting it.
 */
const WRAP_SCOOP = (15 * Math.PI) / 180;
const WRAP_SCOOP_FOOT = 0.5;

/** How far round the scoop has swung the board at this point of the wrap (rad, signed). */
function wrapScoop(wrap: number): number {
  const round = (Math.abs(wrap) / (Math.PI * 2)) % 1;
  return -Math.sign(wrap) * WRAP_SCOOP * Math.sin(Math.PI * Math.pow(round, 0.7));
}

/**
 * The most a dipped grind rolls the deck (rad, about 13°), and how far of that the truck on the edge
 * can stay flat under it (rad, about 9°): by then the deck's down on the wheel, so the truck tips
 * with it the rest of the way, the wheel never through it. And how fast it follows (1/s).
 */
const GRIND_HINGE_MAX = 0.22;
const GRIND_WHEEL_ROOM = 0.16;
const GRIND_HINGE_RATE = 14;
/**
 * Hinged like that, the edge is pinched between the deck and the low side's back wheel: the board
 * sits this far (m) over from the truck's middle, the wheel's inside face against the edge, the
 * hanger (this far under the spin's middle, m) still on it. A rail's 0.04 round, so its middle stops
 * shorter of the wheel than a ledge's lip. It holds as long as the grind, however the deck's rolled.
 */
const GRIND_PINCH_Z = 0.074;
const GRIND_PINCH_LIP = 0.105;
const GRIND_PINCH_Y = -0.08;
/** Straight grinds a ledge or coping locks in too: the board in over the top, the outside wheel against its face. */
const LOCKED_IN: ReadonlySet<string> = new Set(['50-50', '5-0', 'Nosegrind']);
/** On a rail it's the one-truck grinds that pinch (see grindPinch), a 50-50 sitting square on it. */
const RAIL_PINCHED: ReadonlySet<string> = new Set(['5-0', 'Nosegrind']);
/**
 * A cross lock 50-50 on a rail turns the board this far across it (rad, about 15°): enough over the
 * wheelbase that the rail runs from against one wheel of the front truck to the other side's of the
 * back one. The nose goes toward the far side, the tail back toward where you came in.
 */
const CROSS_LOCK_YAW = 0.27;
/** A rail's grind line runs down its middle: on one, a truck sits up this much (m), its hanger on the rail's top, not in it. */
const GRIND_RAIL_SEAT = 0.038;
/** On a ledge it's up this much, the wheels on its top at the lip, not sunk through it (with a little more for a hinged deck's low wheel). */
const GRIND_LEDGE_SEAT = 0.027;
/** How far a leg's let reach in a grind (m): short of straight (0.85), a little in hand as the hips catch up. */
const GRIND_LEG_REACH = 0.8;

/**
 * Dipped on the back truck, turned off the edge, tipping the nose down alone would sink the deck's
 * corners through the rail or ledge. So it's rolled as well, this far (rad): the deck hinges along
 * the edge, with nothing of it dropping below the truck on the feature's side. Other grinds: 0.
 */
const HINGED: ReadonlySet<string> = new Set(['Smith Grind', 'Feeble Grind', 'Suski', 'Salad', 'Crooked Grind', 'Overcrook']);

function grindHinge(name: string, pitch: number, boardAngle: number): number {
  // (A friend's rider sends no board angle.)
  if (!HINGED.has(name) || !Number.isFinite(boardAngle)) return 0;
  const hinge = Math.atan2(Math.sin(pitch) * Math.cos(boardAngle), Math.abs(Math.sin(boardAngle)) + 1e-3) * Math.sign(Math.sin(boardAngle) || 1);
  return Math.max(-GRIND_HINGE_MAX, Math.min(GRIND_HINGE_MAX, hinge));
}

/** How far the deck sinks onto its bushings on the deepest landing (m). */
const LAND_SQUASH = 0.025;
/** Carving at speed the rider banks into the turn: the extra chest lean at full lean (rad), reached by BANK_SPEED (m/s), and the hips shifted over the inside edge (m). */
const BANK = 0.22;
const BANK_SPEED = 8;
const BANK_HIPS = 0.05;

/**
 * The deck, and the trucks: a baseplate bolted to the deck with a bushing and a kingpin
 * leaning in toward the middle, and a hanger with the wheels that turns on it. Returns the
 * hangers (back, front) so they can steer.
 */
/**
 * Griptape: near-black with a pixel sandpaper grain (a scatter of lighter grit and the odd
 * bright fleck) that repeats across the deck.
 */
function gripMaterial(): THREE.MeshToonMaterial {
  const size = 16;
  const data = new Uint8Array(size * size * 4);
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < size * size; i++) {
    const r = rand();
    const v = r > 0.95 ? 64 : r > 0.62 ? 30 : 16;
    data.set([v, v, v + 5, 255], i * 4);
  }
  const grain = new THREE.DataTexture(data, size, size);
  grain.magFilter = grain.minFilter = THREE.NearestFilter;
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
  // The deck's texture coordinates are in metres: about a grain every 1.5cm.
  grain.repeat.set(4, 4);
  grain.colorSpace = THREE.SRGBColorSpace;
  grain.needsUpdate = true;
  const material = toonColor(0xffffff);
  material.map = grain;
  return material;
}

/** The griptape, one material for every deck (the one ridden, dropped and on show): see setGear. */
const GRIP = gripMaterial();
/** A snowboard's stomp pad, just in front of the back binding: the griptape's design and colour on a snowboard. */
const STOMP = gripMaterial();
const STOMP_SIZE = { length: 0.15, width: 0.13 };

/** Snowboard: longer and wider than a deck, tip and tail both turned up, flat on the snow. */
const SNOWBOARD = { length: 1.5, width: 0.28, tipStart: 0.56, tipSlope: 0.55 };
/** How far the snowboard sits below where a skateboard's deck would be: it's on the snow, not on trucks. */
export const SNOWBOARD_DROP = 0.09;
/**
 * Grinding, the base sits on top of the rail or box instead (rails are drawn 7cm thick round the
 * grind line, and a skateboard's trucks ride lower than a snowboard's flat base would).
 */
const SNOWBOARD_GRIND_DROP = 0.055;

/** Turns up the tip and tail of a flat snowboard slab. */
function turnUp(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const p = geometry.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const over = Math.abs(p.getX(i)) - SNOWBOARD.tipStart;
    if (over > 0) p.setY(i, p.getY(i) + over * SNOWBOARD.tipSlope);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * A snowboard with its bindings, in the same frame as the skateboard deck (its top where the
 * deck's grip is, so the feet stand on it the same way): a black base, a coloured topsheet with
 * a stripe, and a binding under each foot, baseplate, highback on the heel side, and two straps.
 */
function buildSnowboard(): THREE.Group {
  const board = new THREE.Group();
  const { length, width } = SNOWBOARD;
  board.add(new THREE.Mesh(turnUp(popsicleSlab(length, width, 0.006, 0.09)), toonColor(COLORS.snowBase)));
  board.add(new THREE.Mesh(turnUp(popsicleSlab(length - 0.01, width - 0.008, 0.016, 0.096)), toonColor(COLORS.snowTop)));
  board.add(new THREE.Mesh(turnUp(popsicleSlab(length * 0.55, 0.05, 0.004, 0.112)), toonColor(COLORS.snowStripe)));
  // The stomp pad, for the free foot on the lift: the locker's griptape (see setGear).
  const stomp = popsicleSlab(STOMP_SIZE.length, STOMP_SIZE.width, 0.004, 0.115);
  stomp.translate(BACK_FOOT.x + Math.sign(-BACK_FOOT.x) * 0.2, 0, 0.01);
  board.add(new THREE.Mesh(stomp, STOMP));
  // The bindings are cut into slices along the board, so they bend with it point for point (a
  // plain box, its corners only at its ends, would cut through the deck where it bends between them).
  const part = (w: number, h: number, d: number, color: number, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d, 8, 1, 1), toonColor(color));
    mesh.position.set(x, y, z);
    return mesh;
  };
  for (const x of [FRONT_FOOT.x, BACK_FOOT.x]) {
    board.add(part(0.2, 0.02, 0.24, COLORS.binding, x, 0.122, 0.02));
    // Highback up the back of the boot (the heel side, -Z).
    const high = part(0.17, 0.2, 0.025, COLORS.binding, x, 0.22, -0.09);
    high.rotation.x = -0.25;
    board.add(high);
    // Ankle and toe straps over the boot.
    board.add(part(0.2, 0.035, 0.05, COLORS.strap, x, 0.2, 0.02));
    board.add(part(0.19, 0.03, 0.05, COLORS.strap, x, 0.16, 0.14));
  }
  return board;
}

/**
 * How far a buttered snowboard is lifted at `x` along it: the pressed end, from under the
 * pressing foot out to its tip, stays flat on the snow; the rest curves up away from it, the
 * board flexing, most at the far tip. `butter` is -1 (tail pressed) .. 1 (nose pressed).
 */
export function butterLift(x: number, butter: number): number {
  if (butter === 0) return 0;
  const pressedFoot = butter > 0 ? FRONT_FOOT.x : BACK_FOOT.x;
  const toward = butter > 0 ? pressedFoot - x : x - pressedFoot;
  if (toward <= 0) return 0;
  const span = SNOWBOARD.length / 2 + Math.abs(pressedFoot);
  return Math.abs(butter) * BUTTER_LIFT * (toward / span) ** 2;
}
/**
 * The arms' own sway, on top of the pose: they lag and swing a little with the rider's moves
 * and hang a touch with gravity, flowing rather than flapping, and never more than `limit`.
 */
const ARM_SWAY: Record<'shoulder' | 'elbow', SwingSpec> = {
  shoulder: { lever: new THREE.Vector3(0, -0.3, 0), stiffness: 6.5, damping: 0.38, weight: 0.25, give: 0.3, drag: 0.012, flutter: 0, limit: 0.22 },
  elbow: { lever: new THREE.Vector3(0, -0.3, 0), stiffness: 7, damping: 0.42, weight: 0.3, give: 0.35, drag: 0.012, flutter: 0, limit: 0.3 },
};
/**
 * Ropes of cloth (the long scarf's ends, the cape's columns): each segment swings off the one
 * above, like the drawstrings, so the whole length dangles, trails behind at speed and flaps.
 * Each only swings away from the body (side): the scarf off the chest, the cape off the back.
 */
const ROPE: SwingSpec = { lever: new THREE.Vector3(0, -0.07, 0), stiffness: 4, damping: 0.35, weight: 1, give: 0.75, drag: 0.05, flutter: 0.35, limit: 0.7, side: -1 };
/**
 * The cape's skeleton: how many segments, how long each (m), and its width down its length:
 * gathered narrow at the neck, out over the shoulders by the first joint, flaring toward the hem.
 */
const CAPE_SEGMENTS = 7;
const CAPE_SEGMENT = 0.12;
const capeWidth = (i: number) => (i === 0 ? 0.15 : 0.5 + (i - 1) * 0.035);
/**
 * How far its edges wrap forward round the body at each joint (m, +z on the bones, toward the
 * back): well round the shoulders at the top, opening out to hang nearly flat at the hem.
 */
const capeWrap = (i: number) => (i === 0 ? 0.05 : Math.max(0.025, 0.11 - (i - 1) * 0.016));
/** How deep its folds run down the length (m): none at the neck, deepest at the hem. */
const capeFold = (i: number) => (i / CAPE_SEGMENTS) * 0.022;
/** How far the first segment, from the neck back over the shoulders to the shoulder blades, leans back (rad). */
const CAPE_SHOULDER_LEAN = 0.95;
/** Rows of the cape's sheet between one joint of its skeleton and the next, and points across it, so it curves smoothly both ways. */
const CAPE_ROWS = 4;
const CAPE_COLUMNS = 9;
/** A cape's panels: light and wide, so the wind catches them and they stream out behind at speed. */
const CAPE: SwingSpec = { lever: new THREE.Vector3(0, -0.12, 0), stiffness: 2.5, damping: 0.3, weight: 1, give: 0.9, drag: 0.6, flutter: 0.45, limit: 0.45, side: 1 };
/** The part over the shoulders: lying on them, it only lifts a little at speed. */
const CAPE_SHOULDERS: SwingSpec = { ...CAPE, stiffness: 9, give: 0.3, flutter: 0.15, limit: 0.12 };
/** Scratch for drapeCape, so laying the cape each frame makes no garbage: its joints column by column, its frame, its ends. */
const capeJoints = Array.from({ length: (CAPE_SEGMENTS + 1) * CAPE_COLUMNS }, () => new THREE.Vector3());
const capeToLocal = new THREE.Matrix4();
const capeEnd = new THREE.Vector3();
const capeEnd2 = new THREE.Vector3();
const CAPE_AXES = ['x', 'y', 'z'] as const;
/** A rope off the back (RONIN's tails): free to stream out behind and flap, never in toward the head. */
const ROPE_BACK: SwingSpec = { ...ROPE, limit: 1.1, flutter: 0.5, side: 1 };
/** The lift ticket on its wire: swinging off the leg (behind it, +z on its mount), never into it. */
const TICKET: SwingSpec = { ...ROPE, lever: new THREE.Vector3(0, -0.1, 0), side: 1 };
/**
 * NOODLE's long drawstrings: the segments down the hoodie's front lie on it, stiff and barely
 * swinging; the ones hanging below its hem swing free (ROPE).
 */
const NOODLE_ON: SwingSpec = { ...ROPE, stiffness: 16, damping: 0.6, limit: 0.15 };
const NOODLE_ON_SEGMENTS = 9;
/** The far ends of NOODLE's last segment (its aglet's bottom) and of the lift ticket (its card's), on their pivots. */
const NOODLE_TIP = new THREE.Vector3(0, -0.1, 0);
const TICKET_TIP = new THREE.Vector3(0, -0.12, 0);
/** Scratch for keepOffBody and bodySolids. */
const bodyA = new THREE.Vector3();
const bodyB = new THREE.Vector3();
const bodyC = new THREE.Vector3();
const bodyD = new THREE.Vector3();
const bodyE = new THREE.Vector3();
const bodyF = new THREE.Vector3();
const bodyL = new THREE.Vector3();
const bodyQ = new THREE.Quaternion();
const bodyP = new THREE.Quaternion();

/**
 * A hanging chain of `count` segments, `length` each, from `at`: each segment a box (`width` by
 * `depth`, coloured by `color(i)`) on its own pivot at the bottom of the one above. Returns the
 * top pivot (to add where it hangs from) and every pivot, for their swings.
 */
function rope(at: THREE.Vector3, count: number, length: number, width: number | ((i: number) => number), depth: number, color: (i: number) => number, boxes = true): { top: THREE.Group; pivots: THREE.Group[] } {
  const pivots: THREE.Group[] = [];
  let parent: THREE.Group | null = null;
  for (let i = 0; i < count; i++) {
    const pivot = new THREE.Group();
    if (parent) pivot.position.set(0, -length, 0);
    else pivot.position.copy(at);
    // A touch longer than the gap, so a bend doesn't open a crack between segments.
    if (boxes) pivot.add(box(typeof width === 'number' ? width : width(i), length + 0.01, depth, color(i), 0, -length / 2, 0));
    parent?.add(pivot);
    pivots.push(pivot);
    parent = pivot;
  }
  return { top: pivots[0], pivots };
}

/**
 * The Cool S (the one everyone drew in school: three lines over three lines, joined by the two
 * diagonals, a point top and bottom), as pixels: the S chain's pendant.
 */
const COOL_S = [
  '....#....',
  '...#.#...',
  '..#...#..',
  '.#..#..#.',
  '.#..#..#.',
  '.#..#..#.',
  '.#..#..#.',
  '..#..#...',
  '...#..#..',
  '.#..#..#.',
  '.#..#..#.',
  '.#..#..#.',
  '.#..#..#.',
  '..#...#..',
  '...#.#...',
  '....#....',
];

/**
 * The S chain: the loop of the chain swings off the front of the collar, bouncing off the
 * chest on every push and landing (never into it), and the pendant swings off the loop.
 */
const NECKLACE: Record<'chain' | 'pendant', SwingSpec> = {
  chain: { lever: new THREE.Vector3(0, -0.1, 0), stiffness: 5, damping: 0.25, weight: 1, give: 0.8, drag: 0.03, flutter: 0.15, limit: 0.6, side: -1 },
  pendant: { lever: new THREE.Vector3(0, -0.06, 0), stiffness: 2, damping: 0.18, weight: 1, give: 1, drag: 0.03, flutter: 0.2, limit: 0.9, side: -1 },
};

/**
 * The keys on their carabiner (EXTRA, KEYS): the clip swings off the belt loop, each key off the
 * ring, all hanging freely and barely damped, so every push and landing sets them jingling.
 */
const KEY_SWING: Record<'clip' | 'key', SwingSpec> = {
  clip: { lever: new THREE.Vector3(0, -0.09, 0), stiffness: 3, damping: 0.2, weight: 1, give: 0.9, drag: 0.02, flutter: 0.1, limit: 0.9 },
  key: { lever: new THREE.Vector3(0, -0.05, 0), stiffness: 1.5, damping: 0.12, weight: 1, give: 1, drag: 0.02, flutter: 0.15, limit: 1.2 },
};
/** How hard the keys have to knock about (summed change in their swing, rad/s²) for a full jingle. */
const JINGLE_FULL = 3000;
const NO_TURN = new THREE.Quaternion();

/** Most the hips and chest twist back toward the line in a powerslide (radians). */
const SLIDE_TWIST = 1.2;
/** How far a full pre-lean tips the rider and board (radians). */
const PRE_LEAN = 0.3;
/** How far a full shifty turns the snowboard under the rider (the physics turns it; see Skater). */
const SHIFTY = Math.PI / 2;
/** Shoulder to the middle of the mitten. */
const GRAB_ARM = 0.62;

/**
 * How each grab is held, in body space (+X toward the nose, +Z toward the toes and chest):
 * - board: how far it's hauled up to the hand and toward the toes (+) or behind (-), turned about
 *   its length (+ the heel edge up) and pitched (+ the nose up). The feet go with it, unless kicked off.
 * - hip, hipX: how high the hips sit (knees tucked low, legs out straight high) and how far out toward
 *   the nose; fold, twist: the chest folded over to the board and turned (+ toward the nose).
 * - kick: a foot off the board and where it goes (body space, the leg out straight); knee: where that knee points.
 */
/**
 * How the rider carries each grind, for steeze: the hips out over the truck that's on the edge
 * (toward the nose +), sunk lower (m), the chest folded and turned toward that end, and the arms
 * (front, back) out from the sides. Not listed: square over the middle, arms out for balance.
 */
const GRIND_STYLE: Partial<Record<GrindName, { hipX: number; sink: number; fold: number; twist: number; arms: [number, number] }>> = {
  '5-0': { hipX: -0.07, sink: 0.04, fold: 0.1, twist: -0.15, arms: [1.35, -0.9] },
  Nosegrind: { hipX: 0.08, sink: 0.04, fold: 0.18, twist: 0.2, arms: [0.9, -1.4] },
  // Weight stacked on the front truck, the shoulders turned down the line.
  'Crooked Grind': { hipX: 0.1, sink: 0.06, fold: 0.25, twist: 0.35, arms: [0.8, -1.5] },
  Overcrook: { hipX: 0.1, sink: 0.07, fold: 0.28, twist: 0.45, arms: [0.75, -1.55] },
  // Sat back over the tail truck, the nose dipped away: low and locked.
  'Smith Grind': { hipX: -0.1, sink: 0.08, fold: 0.15, twist: -0.3, arms: [1.5, -0.8] },
  'Feeble Grind': { hipX: -0.1, sink: 0.07, fold: 0.15, twist: -0.25, arms: [1.45, -0.85] },
  // The same with the nose held up: taller, more poised.
  Suski: { hipX: -0.1, sink: 0.06, fold: 0.25, twist: -0.35, arms: [1.5, -0.8] },
  Salad: { hipX: -0.1, sink: 0.07, fold: 0.28, twist: -0.45, arms: [1.55, -0.75] },
  // On the nose truck with the tail pushed down behind: leaning back off it.
  Willy: { hipX: 0.04, sink: 0.05, fold: 0.05, twist: 0.25, arms: [1.1, -1.5] },
};

/** How far a no comply's board swings up nose first along the back leg (rad). */
const NO_COMPLY_PITCH = 1.2;

/** Grab knees: driving up toward the toes rather than splaying out along the board. */
const KNEES_UP: { front: [number, number, number]; back: [number, number, number] } = { front: [0.25, 0.2, 0.9], back: [-0.2, 0.2, 0.9] };

export interface GrabPose {
  /** yaw: the board turned under you (+ the nose toward the toes), poked out for style. */
  board: { y: number; z: number; roll: number; pitch: number; yaw?: number };
  /** The free arm (the one not grabbing): its swing (X, + forward) and how far out from the side (Z). */
  arm?: { x: number; z: number };
  hip: number;
  hipX: number;
  fold: number;
  twist: number;
  kick?: { front?: [number, number, number]; back?: [number, number, number] };
  knee?: { front?: [number, number, number]; back?: [number, number, number] };
}
export const GRAB_POSE: Record<GrabName, GrabPose> = {
  // Steeze over a ball: the hips stay up and the board stays down by the feet, so the knees drive up
  // and the chest leans down to it; the board's poked or boned out, the free arm thrown wide.
  // Boned: the front leg pushed long, the nose down, the board turned out a touch to the toes.
  Indy: { board: { y: 0.16, z: 0.04, roll: -0.2, pitch: -0.22, yaw: 0.15 }, hip: 0.6, hipX: 0.04, fold: 0.72, twist: 0.2, arm: { x: -0.7, z: 1.6 }, knee: KNEES_UP },
  // Front hand round the front leg to the heel edge, the board drawn behind, nose up.
  Melon: { board: { y: 0.18, z: -0.08, roll: 0.35, pitch: 0.15, yaw: -0.2 }, hip: 0.6, hipX: 0, fold: 0.6, twist: 0.35, arm: { x: -0.8, z: 1.4 }, knee: KNEES_UP },
  Mute: { board: { y: 0.18, z: 0.06, roll: -0.3, pitch: -0.1, yaw: 0.2 }, hip: 0.58, hipX: 0.03, fold: 0.75, twist: 0.15, arm: { x: -0.6, z: 1.6 }, knee: KNEES_UP },
  // Back hand round behind the back leg: the board drawn back, tail low, the front leg long.
  Stalefish: { board: { y: 0.16, z: -0.1, roll: 0.4, pitch: -0.2, yaw: -0.15 }, hip: 0.6, hipX: -0.04, fold: 0.55, twist: -0.4, arm: { x: 0.6, z: 1.5 }, knee: KNEES_UP },
  // Hauled right up behind your back, near vertical, the base out and the nose up; the knees bent
  // down and back, the chest up, the free arm high.
  Method: {
    board: { y: 0.46, z: -0.38, roll: 1.3, pitch: 0.3, yaw: -0.15 },
    hip: 0.66,
    hipX: 0.02,
    fold: 0.05,
    twist: 0.5,
    arm: { x: 0.5, z: 1.9 },
    knee: { front: [0.2, -0.6, 0.7], back: [-0.2, -0.6, 0.7] },
  },
  'Nose Grab': { board: { y: 0.2, z: 0.03, roll: 0, pitch: 0.4, yaw: 0.1 }, hip: 0.6, hipX: 0.14, fold: 0.85, twist: 0.2, arm: { x: -0.9, z: 1.3 }, knee: KNEES_UP },
  'Tail Grab': { board: { y: 0.2, z: 0.03, roll: 0, pitch: -0.4, yaw: -0.1 }, hip: 0.6, hipX: -0.14, fold: 0.8, twist: -0.2, arm: { x: 0.7, z: 1.6 }, knee: KNEES_UP },
  // The back hand right up the board to the nose, pulled up, the shoulders turned round to it.
  Crail: { board: { y: 0.22, z: 0.04, roll: -0.15, pitch: 0.55, yaw: 0.2 }, hip: 0.58, hipX: 0.1, fold: 0.95, twist: 0.6, arm: { x: 0.4, z: 1.2 }, knee: KNEES_UP },
  // Down between the knees to the heel edge.
  'Roast Beef': { board: { y: 0.18, z: -0.03, roll: 0.3, pitch: 0, yaw: 0 }, hip: 0.56, hipX: 0, fold: 0.85, twist: -0.1, arm: { x: -0.6, z: 1.6 }, knee: KNEES_UP },
  // The front hand across the body to the tail, the tail pulled up, twisted round to it.
  Seatbelt: { board: { y: 0.22, z: 0.04, roll: -0.15, pitch: -0.55, yaw: -0.2 }, hip: 0.58, hipX: -0.1, fold: 0.95, twist: -0.6, arm: { x: -0.4, z: 1.2 }, knee: KNEES_UP },
  // A mute hauled up behind, nose down, the knees bent down and back.
  Japan: {
    board: { y: 0.36, z: -0.2, roll: -0.5, pitch: -0.6, yaw: 0.25 },
    hip: 0.62,
    hipX: 0.05,
    fold: 0.5,
    twist: 0.35,
    arm: { x: -0.8, z: 1.8 },
    knee: { front: [0.25, -0.4, 0.8], back: [-0.25, -0.4, 0.8] },
  },
  // Front foot kicked off forward past the nose, leaning back from it, the board held out by its nose.
  Judo: {
    board: { y: 0.16, z: -0.06, roll: 0.15, pitch: 0.3 },
    hip: 0.62,
    hipX: -0.04,
    fold: 0.35,
    twist: 0.2,
    kick: { front: [0.66, 0.3, 0.22] },
    knee: { front: [0.6, 0.6, 0.3] },
  },
  // Front foot kicked off down past the tail, the board stood up nose first in the front hand.
  Madonna: {
    board: { y: 0.24, z: 0.06, roll: -0.2, pitch: 0.75 },
    hip: 0.64,
    hipX: 0.08,
    fold: 0.4,
    twist: 0.3,
    kick: { front: [-0.3, -0.18, 0.02] },
    knee: { front: [0.2, 0, 0.9] },
  },
  // Scissored: the front foot out ahead, the back one behind, the board held up by its nose.
  Airwalk: {
    board: { y: 0.3, z: 0.1, roll: 0.1, pitch: 0.45 },
    hip: 0.66,
    hipX: 0,
    fold: 0.3,
    twist: 0.2,
    kick: { front: [0.55, 0.05, 0.3], back: [-0.55, 0.0, -0.22] },
    knee: { front: [0.5, 0, 0.8], back: [-0.5, 0, -0.5] },
  },
  // Back foot kicked off down behind, the board held under the front foot by its tail.
  Benihana: {
    board: { y: 0.16, z: 0.04, roll: 0, pitch: -0.3 },
    hip: 0.64,
    hipX: 0.1,
    fold: 0.5,
    twist: -0.2,
    kick: { back: [-0.38, -0.18, -0.06] },
    knee: { back: [-0.1, 0, 0.9] },
  },
  // Nose and tail grabs with the legs pushed out long, boning the board round.
  Nosebone: { board: { y: 0.1, z: 0.03, roll: 0, pitch: 0.6, yaw: 0.15 }, hip: 0.68, hipX: 0.1, fold: 0.55, twist: 0.2, arm: { x: -0.9, z: 1.5 } },
  Tailbone: { board: { y: 0.1, z: 0.03, roll: 0, pitch: -0.6, yaw: -0.15 }, hip: 0.68, hipX: -0.1, fold: 0.55, twist: -0.2, arm: { x: 0.8, z: 1.6 } },
  // Both hands, nose and tail: down over the board, knees up.
  'Double Grab': { board: { y: 0.2, z: 0.02, roll: 0, pitch: 0, yaw: 0 }, hip: 0.56, hipX: 0, fold: 0.95, twist: 0, knee: KNEES_UP },
};
/** How high the far tip of a full butter comes off the snow. */
const BUTTER_LIFT = 0.44;
/**
 * The snowboard's flex beyond butters: loading a pop bends it onto the tail (or the nose, a
 * nollie) this much of a full butter, and it springs back on a spring this quick (Hz) and this
 * damped, so letting go of the pop whips it through and wobbles it flat. Coming down, it bows
 * (both tips up) by this much (m at the tips) for a full landing.
 */
const LOAD_FLEX = 0.25;
const FLEX_HZ = 3.2;
const FLEX_DAMP = 0.28;
const LAND_BOW = 0.12;
/** The bend (a butter's units) the snowboard's redrawn for, and the most a bend can move any part of it (m). */
const BEND_STEP = 0.01;
const BEND_REACH = 0.6;
/** How a snowboard bends in each grind: onto the pressed end (a butter's units: + onto the nose). */
const SNOW_GRIND_FLEX: Partial<Record<string, number>> = { Nosegrind: 0.7, '5-0': -0.7, Noseslide: 0.55, Tailslide: -0.55, Nosebluntslide: 0.4, Bluntslide: -0.4 };
/** And how much its tips sag over the rail (bow, negative), riding across it on its middle. */
const SNOW_GRIND_BOW: Partial<Record<string, number>> = { Boardslide: -1, '50-50': -0.5, Noseslide: -0.3, Tailslide: -0.3 };

/** How far a snowboard bowed by `bow` (0..1) lifts at `x` along it: both tips up, the middle down on the snow. */
export function bowLift(x: number, bow: number): number {
  return bow === 0 ? 0 : bow * LAND_BOW * (x / (SNOWBOARD.length / 2)) ** 2;
}

/** Snowboard goggles over the eyes: a strap round the head, a frame and a mirrored lens. */
function goggles(): THREE.Group {
  const g = new THREE.Group();
  g.add(box(0.208, 0.045, 0.208, COLORS.goggleStrap, 0, 0.185, 0));
  g.add(box(0.17, 0.075, 0.018, COLORS.goggleFrame, 0, 0.185, 0.106));
  const lens = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.058, 0.006), new THREE.MeshBasicMaterial({ color: COLORS.goggleLens }));
  lens.position.set(0, 0.185, 0.116);
  g.add(lens);
  return g;
}

/**
 * The deck's SHAPEs (the locker's SHAPE: ranked TRICK BATTLE's): each its length, its outline's
 * half width at x along it, and whether only the tail kicks. Only how the board looks: every
 * one rides the same, the trucks where they always are.
 */
const SHAPES: Record<string, { length: number; width: number; outline: (x: number, length: number, width: number) => number; tailOnly?: boolean }> = {
  stock: { length: BOARD_LENGTH, width: BOARD_WIDTH, outline: popsicleHalfWidth },
  // CRUISER: a fat, rounded nose (+x), a pinched waist flaring out to a square-cut tail, a kicktail only.
  cruiser: { length: 0.9, width: 0.33, tailOnly: true, outline: cruiserHalfWidth },
  // LONG BOY: twice as long.
  longboy: { length: BOARD_LENGTH * 2, width: BOARD_WIDTH, outline: popsicleHalfWidth },
  // WIDE BOY: three quarters wider again.
  wideboy: { length: BOARD_LENGTH, width: BOARD_WIDTH * 1.75, outline: popsicleHalfWidth },
};

/** A cruiser's outline: full and round at the nose, in a touch at the waist, out again to a square tail. */
function cruiserHalfWidth(x: number, length: number, width: number): number {
  const t = (2 * x) / length;
  const r = width / 2;
  if (t > 0.5) return r * Math.sqrt(Math.max(0, 1 - ((t - 0.5) / 0.5) ** 2));
  if (t < -0.7) return r * (0.84 + 0.12 * ((-t - 0.7) / 0.3));
  return r * (0.84 + 0.16 * ((t + 0.7) / 1.2));
}

/** The griptape on each shape, one material each (its design stretched to that deck: see setGear), and its size. */
const SHAPE_GRIPS = new Map(
  Object.entries(SHAPES).map(([id, s]) => [id, { material: id === 'stock' ? GRIP : gripMaterial(), length: s.length - 0.04, width: s.width - 0.035 }]),
);


function buildBoard(): { deck: THREE.Group; hangers: THREE.Group[]; wheels: THREE.Mesh[] } {
  const board = new THREE.Group();
  // Each shape's deck, only the one worn showing (see setGear: 'shape <id>').
  for (const [id, s] of Object.entries(SHAPES)) {
    const shape = new THREE.Group();
    shape.name = `shape ${id}`;
    shape.visible = id === 'stock';
    const kickStart = s.length / 2 - (BOARD_LENGTH / 2 - KICK_START);
    // A layer of it, in from the edge by these (m): its own outline, smaller.
    const layer = (inLength: number, inWidth: number, thickness: number, y: number, color: number) => {
      const length = s.length - inLength;
      const width = s.width - inWidth;
      const slices = id === 'longboy' ? 96 : 48;
      return new THREE.Mesh(kick(deckSlab(length, (x) => s.outline(x, length, width), thickness, y, slices), kickStart, s.tailOnly), toonColor(color));
    };
    // A darker wood stain underneath, natural maple ply, black grip on top.
    shape.add(layer(0.02, 0.02, 0.006, 0.08, COLORS.graphic));
    shape.add(layer(0, 0, 0.022, 0.086, COLORS.deck));
    // Griptape, inset so a thin line of the maple ply shows round the edge.
    const grip = layer(0.04, 0.035, 0.006, 0.108, COLORS.grip);
    grip.material = SHAPE_GRIPS.get(id)!.material;
    shape.add(grip);
    board.add(shape);
  }
  // The trucks (none under the HOVERBOARD, just the deck: see setGear).
  const trucks = new THREE.Group();
  trucks.name = 'trucks';
  board.add(trucks);
  const hangers: THREE.Group[] = [];
  const wheels: THREE.Mesh[] = [];
  for (const x of [-0.27, 0.27]) {
    const inward = -Math.sign(x);
    // A round part on the kingpin's line, `along` it from the baseplate: `top` its radius at the deck's end, `bottom` at the nut's.
    const onPin = (top: number, bottom: number, height: number, color: number, along: number, sides = 10) => {
      const part = new THREE.Mesh(new THREE.CylinderGeometry(top, bottom, height, sides), toonColor(color));
      part.position.set(x + inward * (KINGPIN_IN + along * Math.sin(KINGPIN_LEAN)), KINGPIN_Y - along * Math.cos(KINGPIN_LEAN), 0);
      part.rotation.z = inward * KINGPIN_LEAN;
      return part;
    };
    // The baseplate under the deck: a plate, the boss the kingpin screws into, and the cup the pivot sits in.
    trucks.add(box(0.104, 0.006, 0.086, COLORS.truck, x, 0.077, 0));
    trucks.add(onPin(0.018, 0.015, 0.012, COLORS.truck, 0.002));
    trucks.add(box(0.026, 0.012, 0.03, COLORS.truck, x - inward * 0.036, 0.069, 0));
    // The four mounting bolts: their heads through the griptape over it, their nuts under the plate.
    for (const dx of [-0.04, 0.04]) for (const dz of [-0.03, 0.03]) {
      const head = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.0085, 0.003, 6), toonColor(BOLT));
      head.position.set(x + dx, 0.1148, dz);
      trucks.add(head);
      const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.0075, 0.0075, 0.004, 6), toonColor(BOLT));
      nut.position.set(x + dx, 0.0725, dz);
      trucks.add(nut);
    }
    // The kingpin, its bushings either side of the hanger's ring, and its washer and nut facing the middle of the board.
    trucks.add(onPin(0.0045, 0.0045, 0.056, BEARING_RACE, 0.028, 6));
    trucks.add(onPin(0.0155, 0.0165, 0.014, COLORS.bushing, 0.0135));
    trucks.add(onPin(0.0145, 0.012, 0.012, COLORS.bushing, 0.037));
    trucks.add(onPin(0.0135, 0.0135, 0.002, BEARING_RACE, 0.044));
    trucks.add(onPin(0.009, 0.009, 0.007, BOLT, 0.0485, 6));
    // The hanger and wheels turn together about the kingpin, at its ring.
    const hanger = new THREE.Group();
    hanger.position.set(x + inward * hangerIn, hangerY, 0);
    const axleX = -inward * hangerIn;
    const axleY = AXLE_Y - hangerY;
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.0175, 0.0175, 0.011, 10), toonColor(COLORS.truck));
    ring.rotation.z = inward * KINGPIN_LEAN;
    hanger.add(ring);
    // From the ring back to the axle, and the pivot on up into the baseplate's cup.
    hanger.add(box(0.026, 0.018, 0.026, COLORS.truck, axleX / 2, axleY / 2 + 0.002, 0));
    const pivot = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.009, 0.036, 6), toonColor(COLORS.truck));
    pivot.position.set(axleX - inward * 0.017, axleY + 0.015, 0);
    pivot.rotation.z = inward * 1.05;
    hanger.add(pivot);
    // Thick at the middle, tapering out each side to the axle, stopping short of the wheels.
    for (const side of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.0155, 0.104, 8).rotateX((side * Math.PI) / 2), toonColor(COLORS.truck));
      arm.position.set(axleX, axleY + 0.003, side * 0.052);
      hanger.add(arm);
    }
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.0048, 0.0048, 0.32, 6).rotateX(Math.PI / 2), toonColor(BEARING_RACE));
    axle.position.set(axleX, axleY, 0);
    hanger.add(axle);
    // Trucks as wide as the deck, the wheels tucked just inside its edges.
    for (const z of [-(BOARD_WIDTH / 2 - 0.02), BOARD_WIDTH / 2 - 0.02]) {
      const wheel = new THREE.Mesh(wheelGeometry(), toonColor(COLORS.wheel));
      wheel.name = 'wheel';
      wheel.position.set(axleX, axleY, z);
      // Marks on its outer face, so you can see it roll.
      for (const r of [-0.0225, 0.0225]) wheel.add(box(0.01, 0.009, 0.002, WHEEL_PRINT, r, 0, Math.sign(z) * 0.0212));
      hanger.add(wheel);
      wheels.push(wheel);
      hanger.add(...wheelHardware(axleX, axleY, z, Math.sign(z)));
    }
    trucks.add(hanger);
    hangers.push(hanger);
  }
  return { deck: board, hangers, wheels };
}

/** The trucks' hardware: bolt heads and axle nuts (steel), and the bearings' shields and inner races. */
const BOLT = 0xc4c6cc;
const BEARING_SHIELD = 0x2e2d35;
const BEARING_RACE = 0xa9acb5;
/** The print on a wheel's face (a shade of the wheel's colour: see setGear). */
const WHEEL_PRINT = 0xc9bc9e;
/** How fast a wheel left spinning off the ground slows (1/s). */
const WHEEL_COAST = 0.6;

/** A wheel, its axle along z: the riding surface across the middle, its edges rounded off (the lips), the faces dished in a little round the core. */
function wheelGeometry(): THREE.BufferGeometry {
  const profile = [
    [0.016, -0.021],
    [0.025, -0.021],
    [0.0295, -0.0185],
    [0.032, -0.013],
    [0.032, 0.013],
    [0.0295, 0.0185],
    [0.025, 0.021],
    [0.016, 0.021],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const g = new THREE.LatheGeometry(profile, 10).rotateX(Math.PI / 2);
  g.computeVertexNormals();
  return g;
}

/**
 * What shows on a wheel centred at (x, y, z) on its hanger, `out` the way its outer face looks:
 * the bearing in each face (a dark shield round a steel inner race), and on the outside the axle
 * nut with the end of the axle through it.
 */
function wheelHardware(x: number, y: number, z: number, out: number): THREE.Mesh[] {
  const across = (r: number, depth: number, color: number, at: number, sides: number) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, depth, sides).rotateX(Math.PI / 2), toonColor(color));
    m.position.set(x, y, z + at);
    return m;
  };
  const parts: THREE.Mesh[] = [];
  for (const face of [out, -out]) {
    parts.push(across(0.0165, 0.003, BEARING_SHIELD, face * 0.0205, 10));
    parts.push(across(0.0085, 0.004, BEARING_RACE, face * 0.021, 10));
  }
  parts.push(across(0.0085, 0.008, BOLT, out * 0.0255, 6));
  parts.push(across(0.0035, 0.006, BOLT, out * 0.031, 6));
  return parts;
}

/** The loose bits of the hoodie that swing on their own (see cloth.ts), each on its pivot. */
interface HoodieCloth {
  strings: THREE.Group[];
  hood: THREE.Group;
  hem: THREE.Group;
  /** The band round the bottom of the hem, and the bottom of the belly, which drape over the legs. */
  band: Drape;
  belly: Drape;
  /** What the hem hangs from: the waist, half turned with the body above it (see hangWaist). */
  waist: THREE.Group;
}

/**
 * Height of the chest hinge up the torso: below it the belly and pocket, above it the chest,
 * which bends forward on its own (curling in to load a pop, tucking in the air, giving on a
 * landing) and carries the head, arms, hood and drawstrings with it.
 */
const CHEST_Y = 0.28;

/** How far a puffer's quilted bands bulge out between their seams (m). */
const PUFF = 0.03;
/**
 * How far out from the stock drawstrings NOODLE's long ones hang from (m): in a little, so they
 * start on the fabric at the collar, where the chest curves back in (its front 0.135 out there,
 * the stock pair's 0.151). Below, keepOffBody lays them down the hoodie's front.
 */
const NOODLE_OUT = -0.007;
/** How far out from the hoodie's surface a NOODLE string's middle lies (m): its back (0.011 behind) just on the fabric. */
const NOODLE_ON_FABRIC = 0.009;
/** How far forward the drawstrings come on a puffer: lying on its quilted front, the bulges just taking them (m). */
const PUFF_STRINGS = 0.033;

/** The hoodie's depth front to back, as a share of its width. */
const HOODIE_DEPTH = 0.6;
/**
 * Where the kangaroo pocket stands, in the body below the ribs (see buildTorso): its sides
 * (with a string's width either side), its bottom and top, and its face (m).
 */
const POCKET = { halfWidth: 0.111, bottom: 0.07, top: 0.21, front: 0.283 * Math.cos(Math.PI / 8) * HOODIE_DEPTH + 0.018 };
/**
 * The hem band (see Drape), hanging from the waist down over the tops of the legs, its top
 * tucked up under the belly. A thigh coming forward under it can ride it all the way up.
 */
const HEM: DrapeSpec = { bottom: -0.17, top: -0.025, rest: { bottom: 0.238, top: 0.244 }, drape: 0.3, liftMost: 0.145, depth: HOODIE_DEPTH };
/**
 * The bottom of the belly, over the top of the hem band: it rides up on top of a thigh pulled
 * up under it (a deep crouch, a tuck), as far as just under the top of the band.
 */
const BELLY: DrapeSpec = { bottom: -0.03, top: 0.1, rest: { bottom: 0.244, top: 0.284 }, drape: 0.31, liftMost: 0.125, depth: HOODIE_DEPTH };
/** How much of the body's bend, twist and lean above it the waist (and the hem off it) takes. */
const WAIST_FOLLOWS = { fold: 0.35, twist: 0.5, lean: 0.4 };
const waistTurn = new THREE.Euler();
const tmpQ = new THREE.Quaternion();

/** A toon material drawn from both sides, for a band of cloth with no ends. */
function clothColor(color: number): THREE.MeshToonMaterial {
  const material = toonColor(color);
  material.side = THREE.DoubleSide;
  return material;
}

function buildTorso(): { torso: THREE.Group; chest: THREE.Group; head: THREE.Group; ember: THREE.Mesh; cloth: HoodieCloth; pocket: THREE.Mesh[] } {
  const torso = new THREE.Group();
  // Oversized hoodie: boxy and wide, with dropped shoulders that slope gently from the collar
  // out past the body, getting baggier toward the waist, where the extra length balloons out
  // over the ribbed band at the hips. It's in two pieces hinged at the ribs. The bottom of the
  // belly is a band of its own that rides up over a thigh pulled up under it (see Drape).
  const belly = new Drape(BELLY, clothColor(COLORS.hoodie));
  belly.mesh.name = 'belly';
  torso.add(
    belly.mesh,
    lathe(
      [
        [BELLY.rest.top, BELLY.top],
        [0.28, 0.2],
        [0.274, CHEST_Y],
      ],
      HOODIE_DEPTH,
      COLORS.hoodie,
    ),
  );
  const chest = new THREE.Group();
  chest.position.y = CHEST_Y;
  torso.add(chest);
  // The chest's bottom tucks down inside the belly, so bending forward never opens a gap.
  chest.add(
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
  );
  // Ribbed hem band: a deep one, as wide as the bottom of the body, that hangs down over the
  // waist of the pants and the tops of the legs. It hangs from the waist, which only half
  // follows the body bending and twisting above it (see hangWaist), so it stays down round the
  // hips rather than swinging back into the legs; it swings from there, and drapes over the
  // tops of the legs (see Drape). Round the sides and back a collar runs up from it inside the
  // belly, narrowing, so the body bending forward never lifts the belly off it.
  const waist = new THREE.Group();
  waist.position.y = -0.025;
  torso.add(waist);
  const hem = new THREE.Group();
  const band = new Drape(HEM, clothColor(COLORS.hoodieDark));
  band.mesh.name = 'hem';
  band.mesh.position.y = 0.025;
  const collarShape = [new THREE.Vector2(HEM.rest.top, HEM.top), new THREE.Vector2(0.236, 0), new THREE.Vector2(0.2, 0.06)];
  // From the front corner on one side round the back to the other: the front's left open for
  // the thighs to come up through.
  const collarGeometry = new THREE.LatheGeometry(collarShape, 5, (3 * Math.PI) / 8, (5 * Math.PI) / 4).scale(1, 1, HOODIE_DEPTH).toNonIndexed();
  collarGeometry.computeVertexNormals();
  const collar = new THREE.Mesh(collarGeometry, clothColor(COLORS.hoodieDark));
  collar.position.y = 0.025;
  hem.add(band.mesh, collar);
  // The waist of the pants, under the band (so it goes wherever the band goes, and never
  // pokes out of it): it fills the hips between the tops of the legs.
  const pantsWaist = lathe(
    [
      [0.2, -0.13],
      [0.2, 0],
    ],
    HOODIE_DEPTH,
    COLORS.pants,
  );
  pantsWaist.position.y = 0.025;
  pantsWaist.name = 'pants waist';
  hem.add(pantsWaist);
  waist.add(hem);
  // Kangaroo pocket and drawstrings on the flat front face. The strings hang from the collar.
  const front = (r: number) => r * Math.cos(Math.PI / 8) * HOODIE_DEPTH;
  const pocket = [box(0.2, 0.14, 0.02, COLORS.hoodieDark, 0, 0.14, front(0.283) + 0.008), box(0.21, 0.02, 0.022, COLORS.hoodie, 0, 0.215, front(0.279) + 0.012)];
  torso.add(...pocket);
  const strings = [
    { x: -0.045, length: 0.15 },
    { x: 0.045, length: 0.12 },
  ].map(({ x, length }) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.525 - CHEST_Y, front(0.25) + 0.012);
    pivot.add(box(0.022, length, 0.022, COLORS.string, 0, -length / 2, 0));
    chest.add(pivot);
    return pivot;
  });
  // Hood down: the spare fabric bunched up behind the neck, hinged at the collar.
  const hood = new THREE.Group();
  hood.position.set(0, 0.6 - CHEST_Y, -0.06);
  // A big, slouchy hood: wide across the shoulders and hanging well out behind.
  const hoodDown = new THREE.Mesh(new THREE.IcosahedronGeometry(0.14, 1).scale(1.5, 0.62, 1.05), toonColor(COLORS.hoodie));
  hoodDown.position.set(0, 0, -0.1);
  hood.add(hoodDown);
  chest.add(hood);
  // Blocky head in a beanie. It turns on its own to look where the rider is going.
  const head = new THREE.Group();
  head.name = 'head';
  head.position.y = 0.57 - CHEST_Y;
  head.add(box(0.13, 0.09, 0.12, COLORS.skin, 0, 0.045, 0));
  head.add(box(0.2, 0.22, 0.2, COLORS.skin, 0, 0.2, 0));
  // The eyes and the hair, named 'face ...' so a DICE HEAD can hide them (see setGear), and so never merged away.
  for (const x of [-0.045, 0.045]) head.add(Object.assign(box(0.028, 0.036, 0.01, COLORS.eyes, x, 0.183, 0.102), { name: 'face eye' }));
  head.add(...hair().map((h) => Object.assign(h, { name: 'face hair' })));
  // A lit cigarette hanging from the corner of the mouth, drooping a little.
  const cig = new THREE.Group();
  // Falls off whole when the rider shatters in a bail (see Shatter).
  cig.userData.dropsWhole = true;
  cig.position.set(0.035, 0.135, 0.1);
  cig.rotation.set(0.3, 0.35, 0);
  cig.add(box(0.014, 0.014, 0.075, COLORS.paper, 0, 0, 0.0375));
  const ember = new THREE.Mesh(new THREE.BoxGeometry(0.017, 0.017, 0.014), new THREE.MeshBasicMaterial({ color: COLORS.ember }));
  ember.position.z = 0.08;
  cig.add(ember);
  head.add(cig);
  chest.add(head);
  return { torso, chest, head, ember, cloth: { strings, hood, hem, band, belly, waist }, pocket };
}

/**
 * The joint (SMOKE: VENICE SPECIAL), in the corner of the mouth where the cig goes: fatter,
 * coned out toward the lit end, a twist at the mouth end, hanging lower. Its tip glows with the
 * cig's ember (the same material, so it flickers with it).
 */
function joint(ember: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  // Falls off whole in a bail, like the cig (see Shatter).
  g.userData.dropsWhole = true;
  g.position.set(0.035, 0.13, 0.1);
  g.rotation.set(0.45, 0.35, 0);
  g.add(
    box(0.008, 0.008, 0.012, COLORS.jointPaper, 0, 0, -0.004),
    box(0.014, 0.014, 0.03, COLORS.jointPaper, 0, 0, 0.015),
    box(0.018, 0.018, 0.03, COLORS.jointPaper, 0, 0, 0.045),
    box(0.022, 0.022, 0.028, COLORS.jointPaper, 0, 0, 0.074),
  );
  const tip = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.024, 0.014), ember);
  tip.position.z = 0.094;
  g.add(tip);
  return g;
}

/** A single cube of cigarette smoke drifting in the world. */
interface Puff {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  age: number;
  life: number;
  size: number;
}

/** How long a shove-it scoop takes. */
const SCOOP_TIME = 0.26;

/** Board pitch (radians) a manual tipped to the middle of its balance shows; the scrape is half again. */
const MANUAL_TIP = 0.2;
/**
 * Where the trucks sit along the deck (m from its middle), and how far the wheel centres sit
 * under the middle the board pitches about: for keeping a manual's wheels on the ground.
 */
const TRUCK_X = 0.27;
const WHEEL_CENTRE = 0.068;
/** The wheels as built (see the trucks above): radius, centres out from the middle across the deck, and half their width. */
const WHEEL_R = 0.032;
const WHEEL_Z = BOARD_WIDTH / 2 - 0.02;
const WHEEL_HALF = 0.021;

/** How far a foot stick pushed all the way moves its foot on the board in the air (m). */
const FOOT_REACH = 0.09;

/** Quick kick out and a slower return: 0 → 1 over `rise` seconds, back to 0 over `fall`. */
function footworkEnvelope(t: number, rise: number, fall: number): number {
  if (t < 0 || t > rise + fall) return 0;
  if (t < rise) return Math.sin((t / rise) * (Math.PI / 2));
  const u = (t - rise) / fall;
  return 1 - u * u * (3 - 2 * u);
}

/**
 * The kickflip's flicking foot, keyframed: [seconds, forward (toward the end it flicks off),
 * up, out to the toe side (negative: out behind the heels), toes pointed down, toes turned
 * out]. From where it's slid up to after the pop (a quarter of a metre up the board) it drags
 * on up the grip, riding the kick, to the nose; then the outside of the shoe flicks off the
 * heel-side corner, out past the end of the board and to the side with the ankle rolled: the
 * heelflip's flare mirrored (that one kicks out in front, over the toes). Then the knee
 * tucks up out of the board's way and the foot comes back over the board to catch it.
 */
const KICKFLIP_FOOT: [number, number, number, number, number, number][] = [
  [0, 0, 0, 0, 0, 0],
  // Dragged up the grip onto the nose.
  [0.06, 0.2, 0.07, -0.03, 0.2, 0.2],
  // Off the heel-side corner of the nose...
  [0.12, 0.4, 0.13, -0.18, 0.55, 0.45],
  // ...flared out past the end and to the side.
  [0.2, 0.42, 0.26, -0.3, 0.4, 0.3],
  [0.32, 0.12, 0.16, -0.08, 0.1, 0.05],
  [0.44, 0, 0, 0, 0, 0],
];

/** Where the kickflip foot is `t` seconds into the flick (null once it's done), eased between keys. */
function kickflipFoot(t: number): { x: number; y: number; z: number; pitch: number; yaw: number } | null {
  const keys = KICKFLIP_FOOT;
  if (t < 0 || t >= keys[keys.length - 1][0]) return null;
  let i = 0;
  while (t > keys[i + 1][0]) i++;
  const a = keys[i];
  const b = keys[i + 1];
  const u = (t - a[0]) / (b[0] - a[0]);
  const e = u * u * (3 - 2 * u);
  const at = (k: number) => a[k] + (b[k] - a[k]) * e;
  return { x: at(1), y: at(2), z: at(3), pitch: at(4), yaw: at(5) };
}

/** Enough smoke cubes for a couple of puffs to overlap. */
const SMOKE_CUBES = 12;
/** Sitting on the title's logo (see updateSitting): how often the rider takes a drag (s), and how high the hips sit over the seat (m). */
const SIT_CYCLE = 7;
/** Leant on a wall (see updateLeaning), and walking about (updateStrolling): seconds between drags. And how far from the wall the rider's back is (m). */
const LEAN_CYCLE = 8;
const STROLL_CYCLE = 11;
export const LEAN_WALL = 0.3;
const SIT_HIP = 0.27;
/** Sat on the board (see sitOnBoard): how high the hips sit over the deck (m), and the way the knees point (up and out in front). */
const BOARD_SIT_HIP = 0.09;
const SIT_KNEE = new THREE.Vector3(0, 0.7, 1).normalize();
// Scratch for sitOnBoard: it runs every frame while sat, and allocates nothing.
const sitFoot = new THREE.Vector3();
const sitFoot2 = new THREE.Vector3();
const sitHip = new THREE.Vector3();
const sitKnee = new THREE.Vector3();
const sitHand = new THREE.Vector3();
const sitNow = new THREE.Vector3();
const sitOut = new THREE.Vector3();
const sitOffset = new THREE.Vector3();
/** How much bigger the smoke is on the title, drawn small, than riding. */
const SIT_SMOKE = 2.5;
/** Knees bend forward. */
const FORWARD = new THREE.Vector3(0, 0, 1);
/** A landed combo worth this much earns a breath of smoke out of the mouth (see smoke). */
const PUFF_POINTS = 50;
/** How long the smoke pours out after the landing (s), and how much bigger it is than what curls off the tip. */
const EXHALE_TIME = 1.2;
/** Seconds after a breath of smoke before a landing can earn another. */
const EXHALE_REST = 20;
const EXHALE_SMOKE = 1.8;

/**
 * Hair sticking out under the hat at the sides and the back. It stops just short of the
 * beanie's cuff: its outsides line up with the cuff's, and where two faces lie on top of each
 * other they flicker as the head turns.
 */
function hair(): THREE.Mesh[] {
  return [
    box(0.02, 0.044, 0.13, COLORS.hair, -0.106, 0.177, -0.03),
    box(0.02, 0.044, 0.13, COLORS.hair, 0.106, 0.177, -0.03),
    box(0.2, 0.054, 0.02, COLORS.hair, 0, 0.172, -0.106),
  ];
}

/** Knit beanie pulled down to just above the eyes, cuff folded up. */
function beanie(): THREE.Group {
  const g = new THREE.Group();
  g.add(
    // Folded cuff, a touch wider than the crown, with a little label on the front.
    box(0.232, 0.065, 0.232, COLORS.beanieDark, 0, 0.2325, 0),
    box(0.05, 0.03, 0.006, COLORS.eyes, 0.05, 0.235, 0.118),
    // Crown, tapering to a flattish top.
    box(0.222, 0.08, 0.222, COLORS.beanie, 0, 0.305, 0),
    box(0.18, 0.04, 0.18, COLORS.beanie, 0, 0.365, 0),
  );
  return g;
}

/**
 * The locker's hats (HAT), by id, all in the hat colour (the beanie's colours, so the locker
 * finds them all): the beanie, the beanie with a chunky pom, a cap on backwards, a bucket hat.
 */
function hats(): Map<string, THREE.Group> {
  const pom = beanie();
  pom.add(box(0.1, 0.07, 0.1, COLORS.beanieDark, 0, 0.415, 0), box(0.07, 0.03, 0.07, COLORS.beanieDark, 0, 0.455, 0));
  const cap = new THREE.Group();
  cap.add(
    // A snug crown over the top of the head, the brim out the back, a button on top.
    box(0.214, 0.075, 0.214, COLORS.beanie, 0, 0.29, 0),
    box(0.17, 0.03, 0.17, COLORS.beanie, 0, 0.34, 0),
    box(0.03, 0.015, 0.03, COLORS.beanieDark, 0, 0.36, 0),
    box(0.17, 0.016, 0.1, COLORS.beanieDark, 0, 0.258, -0.15),
    // The gap at the back of a strap-back, above the brim.
    box(0.06, 0.03, 0.006, COLORS.hair, 0, 0.285, -0.108),
    // The cap sits higher than a beanie's cuff, so hair fills in under it: down the sides past
    // the temples, across the back, and a fringe over the forehead (it's on backwards).
    box(0.02, 0.06, 0.2, COLORS.hair, -0.106, 0.228, 0.005),
    box(0.02, 0.06, 0.2, COLORS.hair, 0.106, 0.228, 0.005),
    box(0.21, 0.065, 0.02, COLORS.hair, 0, 0.225, -0.106),
    box(0.2, 0.03, 0.02, COLORS.hair, 0, 0.238, 0.103),
  );
  const bucket = new THREE.Group();
  bucket.add(
    box(0.226, 0.1, 0.226, COLORS.beanie, 0, 0.3, 0),
    box(0.19, 0.03, 0.19, COLORS.beanie, 0, 0.36, 0),
    // The wide brim all the way round, turned down a touch.
    box(0.33, 0.018, 0.33, COLORS.beanieDark, 0, 0.25, 0),
    box(0.228, 0.022, 0.228, COLORS.beanieDark, 0, 0.27, 0),
    // The brim sits above where the hair under a beanie stops, so hair fills in under it: down
    // the sides, across the back, and a fringe over the forehead.
    box(0.02, 0.05, 0.2, COLORS.hair, -0.106, 0.225, 0.005),
    box(0.02, 0.05, 0.2, COLORS.hair, 0.106, 0.225, 0.005),
    box(0.21, 0.055, 0.02, COLORS.hair, 0, 0.222, -0.106),
    box(0.2, 0.025, 0.02, COLORS.hair, 0, 0.235, 0.103),
  );
  // SUNHAT (a mission's; kept under the id it had as a cap, so saves keep it): a low rounded
  // crown with a ribbon round it, and a big floppy brim whose edge droops all the way round.
  const sunhat = new THREE.Group();
  sunhat.add(
    box(0.22, 0.09, 0.22, COLORS.beanie, 0, 0.3, 0),
    box(0.17, 0.03, 0.17, COLORS.beanie, 0, 0.355, 0),
    // The ribbon, a touch proud of the crown so the two don't fight.
    box(0.228, 0.026, 0.228, COLORS.beanieDark, 0, 0.27, 0),
    // The brim, and its edge drooping down all round.
    box(0.44, 0.014, 0.44, COLORS.beanie, 0, 0.255, 0),
    ...[-1, 1].flatMap((s) => [box(0.48, 0.014, 0.04, COLORS.beanie, 0, 0.243, s * 0.24), box(0.04, 0.014, 0.44, COLORS.beanie, s * 0.24, 0.243, 0)]),
    // Hair fills in under the brim, as under the bucket hat.
    box(0.02, 0.05, 0.2, COLORS.hair, -0.106, 0.225, 0.005),
    box(0.02, 0.05, 0.2, COLORS.hair, 0.106, 0.225, 0.005),
    box(0.21, 0.055, 0.02, COLORS.hair, 0, 0.222, -0.106),
    box(0.2, 0.025, 0.02, COLORS.hair, 0, 0.235, 0.103),
  );
  // The hair that shows under a hat that sits higher than a beanie's cuff: down the sides, across the back, a fringe at the front.
  const hairUnder = () => [
    box(0.02, 0.05, 0.2, COLORS.hair, -0.106, 0.225, 0.005),
    box(0.02, 0.05, 0.2, COLORS.hair, 0.106, 0.225, 0.005),
    box(0.21, 0.055, 0.02, COLORS.hair, 0, 0.222, -0.106),
    box(0.2, 0.025, 0.02, COLORS.hair, 0, 0.235, 0.103),
  ];
  // GRAD CAP (the Schoolyard's): a snug skull cap, the flat square board on top turned a little,
  // a button in the middle and the tassel hanging off one corner.
  const gradcap = new THREE.Group();
  const board = box(0.36, 0.016, 0.36, COLORS.beanie, 0, 0.352, 0);
  board.rotation.y = Math.PI / 12;
  const tassel = box(0.014, 0.1, 0.014, COLORS.beanieDark, 0.16, 0.3, 0.1);
  gradcap.add(
    box(0.222, 0.085, 0.222, COLORS.beanieDark, 0, 0.3, 0),
    board,
    box(0.03, 0.012, 0.03, COLORS.beanieDark, 0, 0.364, 0),
    box(0.16, 0.008, 0.012, COLORS.beanieDark, 0.08, 0.364, 0.05),
    tassel,
    box(0.03, 0.03, 0.03, COLORS.beanieDark, 0.16, 0.245, 0.1),
    ...hairUnder(),
  );
  // LAUREL WREATH (Santorini's): a ring of leaves round the head, tied at the back, the hair on show.
  const laurel = new THREE.Group();
  // The hair over the whole top of the head, a touch wider than the head (flush with it, the head's
  // own faces showed through: bare skin under the wreath), down to meet the hair under it.
  laurel.add(box(0.212, 0.09, 0.212, COLORS.hair, 0, 0.275, 0), box(0.18, 0.03, 0.18, COLORS.hair, 0, 0.334, 0), ...hairUnder());
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + 0.2;
    // (Not across the forehead: the two ends meet just short of it.)
    if (Math.abs(Math.atan2(Math.sin(a), Math.cos(a)) - Math.PI / 2) < 0.25) continue;
    const leaf = box(0.06, 0.022, 0.03, i % 2 ? COLORS.beanie : COLORS.beanieDark, Math.cos(a) * 0.122, 0.275 + (i % 2) * 0.012, Math.sin(a) * 0.122);
    leaf.rotation.y = -a + Math.PI / 2;
    leaf.rotation.z = i % 2 ? 0.35 : -0.35;
    laurel.add(leaf);
  }
  // FLAT CAP (Galway's): a low round crown pulled forward, its peak snapped down at the front.
  const flatcap = new THREE.Group();
  const front = box(0.22, 0.03, 0.1, COLORS.beanie, 0, 0.285, 0.085);
  front.rotation.x = 0.28;
  const peak = box(0.2, 0.014, 0.07, COLORS.beanieDark, 0, 0.255, 0.14);
  peak.rotation.x = 0.18;
  flatcap.add(
    box(0.226, 0.06, 0.226, COLORS.beanie, 0, 0.29, -0.01),
    box(0.2, 0.025, 0.2, COLORS.beanie, 0, 0.325, -0.02),
    front,
    peak,
    box(0.03, 0.012, 0.03, COLORS.beanieDark, 0, 0.34, -0.02),
    ...hairUnder(),
  );
  return new Map([
    ['stock', beanie()],
    ['teamcap', sunhat],
    ['gradcap', gradcap],
    ['laurel', laurel],
    ['flatcap', flatcap],
    ['pumpkin', pumpkinHead()],
    ['skull', skullHead()],
    ['pom', pom],
    ['cap', cap],
    ['bucket', bucket],
    ['wizard', wizardHat()],
    ...Object.entries(DICE_HEADS).map(([id, d]) => [id, diceHead(d.body, d.pip, d.glow)] as [string, THREE.Group]),
  ]);
}

/** The DICE HEADS (ranked DICE's), by id: the die's colour and its pips' (DIAMOND's glow, unlit). Their own colours: the hat colour doesn't take. */
const DICE_HEADS: Record<string, { body: number; pip: number; glow?: boolean }> = {
  dicewhite: { body: 0xf3f0e8, pip: 0x16141a },
  dicebronze: { body: 0xc4824c, pip: 0x3a2010 },
  dicesilver: { body: 0xc6ccd4, pip: 0x23272e },
  dicegold: { body: 0xf5c934, pip: 0x5a3a00 },
  dicediamond: { body: 0xf5c935, pip: 0x8fe3ff, glow: true },
};

/**
 * A DICE HEAD: the head a die, just over the head's own size (so shades sit on it as on a
 * head), pips for a face and no eyes (setGear hides the head's eyes and hair under it). A die's
 * faces add up to 7 across: 3 on the front, 4 behind, 1 on top, 2 and 5 at the sides. The cig
 * still hangs out of the front.
 */
function diceHead(body: number, pip: number, glow = false): THREE.Group {
  const die = new THREE.Group();
  const w = 0.206;
  const h = 0.226;
  const mid = 0.2;
  die.add(box(w, h, w, body, 0, mid, 0));
  const material = glow ? new THREE.MeshBasicMaterial({ color: pip }) : toonColor(pip);
  const size = 0.036;
  const thin = 0.004;
  const step = 0.058;
  const faces: Record<number, [number, number][]> = {
    1: [[0, 0]],
    2: [[-1, 1], [1, -1]],
    3: [[-1, -1], [0, 0], [1, 1]],
    4: [[-1, -1], [-1, 1], [1, -1], [1, 1]],
    5: [[-1, -1], [-1, 1], [0, 0], [1, -1], [1, 1]],
  };
  /** A face's pips: `n` of them, each laid on the face at (u, v) steps, `at` turning that into where on the die. */
  const put = (n: number, geometry: THREE.BoxGeometry, at: (u: number, v: number) => [number, number, number]) => {
    for (const [u, v] of faces[n]) {
      const p = new THREE.Mesh(geometry, material);
      p.position.set(...at(u * step, v * step));
      die.add(p);
    }
  };
  const out = w / 2 + thin / 2;
  put(3, new THREE.BoxGeometry(size, size, thin), (u, v) => [u, mid + v, out]);
  put(4, new THREE.BoxGeometry(size, size, thin), (u, v) => [u, mid + v, -out]);
  put(2, new THREE.BoxGeometry(thin, size, size), (u, v) => [out, mid + v, u]);
  put(5, new THREE.BoxGeometry(thin, size, size), (u, v) => [-out, mid + v, u]);
  put(1, new THREE.BoxGeometry(size, thin, size), (u, v) => [u, mid + h / 2 + thin / 2, v]);
  return die;
}

/** The ghost sheet's cotton. */
const SHEET = 0xf6f4ef;

/**
 * GHOST SHEET (Ghost Hunt's): one big clean white bedsheet over the rider, crown to shoes, laid
 * every frame as one piece of cloth (see GhostDrape), everything under it hidden (see setGear).
 * This is what rides on the head: the two eye holes cut in its front.
 */
function ghostSheet(): THREE.Group {
  const head = new THREE.Group();
  const hole = new THREE.MeshBasicMaterial({ color: COLORS.eyes });
  for (const x of [-0.052, 0.052]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.026, 8, 6).scale(1, 1.45, 0.35), hole);
    eye.position.set(x, 0.22, 0.168);
    head.add(eye);
  }
  return head;
}


/** The pumpkin and the skull's own colours, worn with the stock hat colour; findGear finds them by these. */
const PUMPKIN_ORANGE = 0xff7a1a;
const PUMPKIN_RIB = 0xd35d0f;
const SKULL_BONE = 0xeee6cf;
const SKULL_SHADE = 0xc9bfa5;
/** The wizard hat's own midnight blue and its shade (findGear finds them by these), and its gold stars. */
const WIZARD_BLUE = 0x3b3a9e;
const WIZARD_DARK = 0x272670;
const WIZARD_STAR = 0xffe066;
/** The wizard hat's floppy tip, swinging on the bend (see wizardHat). */
const WIZARD_TIP: SwingSpec = { lever: new THREE.Vector3(0, 0, -0.09), stiffness: 9, damping: 0.35, weight: 0.5, give: 0.6, drag: 0.04, flutter: 0.3, limit: 0.45 };

/**
 * WIZARD HAT (Crystal Orbs'): a tall cone stepping in from a wide brim, a band round its foot,
 * the tip flopped over backward (on a pivot of its own, 'wizard tip', so it swings: see the
 * constructor), gold pixel stars on it (unlit, so they shine at night). Midnight blue in the
 * stock hat colour, any other hat colour it's painted (see setGear); the stars stay gold. The
 * brim's up off the head like the bucket hat's, so hair fills in under it.
 */
function wizardHat(): THREE.Group {
  const blue = WIZARD_BLUE;
  const dark = WIZARD_DARK;
  const gold = new THREE.MeshBasicMaterial({ color: WIZARD_STAR });
  /** A four-point star, its middle at (x, y, z), lying on a face whose outward axis is `face`. */
  const star = (x: number, y: number, z: number, face: 'x' | 'z', size = 0.036) => {
    const g = new THREE.Group();
    const thin = 0.006;
    for (const [w, h] of [[size, size * 0.34], [size * 0.34, size]]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(face === 'z' ? w : thin, h, face === 'z' ? thin : w), gold);
      g.add(m);
    }
    g.position.set(x, y, z);
    return g;
  };
  const hat = new THREE.Group();
  hat.add(
    // The brim, wide and thin, its edge turned down a touch, and the band round the cone's foot.
    box(0.4, 0.016, 0.4, blue, 0, 0.255, 0),
    ...[-1, 1].flatMap((s) => [box(0.42, 0.014, 0.03, dark, 0, 0.245, s * 0.2), box(0.03, 0.014, 0.42, dark, s * 0.2, 0.245, 0)]),
    box(0.232, 0.03, 0.232, dark, 0, 0.278, 0),
    // The cone, stepping in as it goes up, leaning back a little.
    box(0.222, 0.07, 0.222, blue, 0, 0.3, 0),
    box(0.18, 0.07, 0.18, blue, 0, 0.37, -0.005),
    box(0.14, 0.07, 0.14, blue, 0, 0.44, -0.012),
    box(0.1, 0.06, 0.1, blue, 0, 0.5, -0.022),
    // Hair fills in under the brim, as under the bucket hat.
    box(0.02, 0.05, 0.2, COLORS.hair, -0.106, 0.225, 0.005),
    box(0.02, 0.05, 0.2, COLORS.hair, 0.106, 0.225, 0.005),
    box(0.21, 0.055, 0.02, COLORS.hair, 0, 0.222, -0.106),
    box(0.2, 0.025, 0.02, COLORS.hair, 0, 0.235, 0.103),
  );
  // Stars, each a hair proud of its face so they don't fight.
  hat.add(
    star(-0.05, 0.313, 0.114, 'z'),
    star(0.045, 0.375, 0.088, 'z', 0.03),
    star(-0.02, 0.44, 0.061, 'z', 0.026),
    star(0.114, 0.313, 0.03, 'x'),
    star(-0.094, 0.38, -0.04, 'x', 0.03),
    star(0.074, 0.45, -0.03, 'x', 0.024),
  );
  // The tip: from the bend, over backward and drooping, on its own pivot so it flops about.
  const tip = new THREE.Group();
  tip.name = 'wizard tip';
  tip.position.set(0, 0.53, -0.025);
  tip.add(
    box(0.072, 0.05, 0.08, blue, 0, 0.02, -0.01),
    box(0.056, 0.044, 0.07, blue, 0, 0.035, -0.06),
    box(0.042, 0.04, 0.06, dark, 0, 0.02, -0.11),
    box(0.03, 0.036, 0.036, dark, 0, -0.008, -0.145),
  );
  hat.add(tip);
  return hat;
}

/**
 * SKULL HEAD (Bone Yard's): a bone-white skull over the whole head, big dark sockets, a nose
 * hole, and a jaw full of teeth. Bone in the stock hat colour, any other hat colour it's painted
 * (see setGear). The cig still hangs out of the grin.
 */
function skullHead(): THREE.Group {
  const bone = SKULL_BONE;
  const shade = SKULL_SHADE;
  const hole = new THREE.MeshBasicMaterial({ color: 0x1d1418 });
  const dark = (w: number, h: number, x: number, y: number, z = 0.131) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.008), hole);
    m.position.set(x, y, z);
    return m;
  };
  const skull = new THREE.Group();
  skull.add(
    // The cranium, rounded off on top, and the cheekbones under it.
    box(0.25, 0.2, 0.25, bone, 0, 0.27, 0),
    box(0.21, 0.04, 0.21, bone, 0, 0.385, 0),
    box(0.234, 0.08, 0.24, bone, 0, 0.14, 0.004),
    // The jaw, narrower, a touch darker.
    box(0.17, 0.05, 0.19, shade, 0, 0.078, 0.02),
    // Sockets, the nose, and the line of the teeth with the gaps between them.
    dark(0.064, 0.058, -0.052, 0.225),
    dark(0.064, 0.058, 0.052, 0.225),
    dark(0.022, 0.03, 0, 0.165, 0.127),
    dark(0.15, 0.008, 0, 0.1, 0.116),
    ...[-0.045, -0.015, 0.015, 0.045].map((x) => dark(0.006, 0.04, x, 0.1, 0.117)),
  );
  return skull;
}

/**
 * PUMPKIN HEAD (Pumpkin Patch's, the HALLOWEEN theme): a jack-o'-lantern over the whole head,
 * hair, eyes and all. Ribbed, a green stem on top, its carved face lit from inside (unlit
 * yellow, so it glows at night). Pumpkin orange in the stock hat colour, any other hat colour
 * it's painted (see setGear); the stem and the glow stay. The cig still pokes out of the carved mouth.
 */
function pumpkinHead(): THREE.Group {
  const orange = PUMPKIN_ORANGE;
  const rib = PUMPKIN_RIB;
  const pumpkin = new THREE.Group();
  pumpkin.add(
    // The body: a tall middle and wider, lower lobes either side, round the head (0.09 to 0.31).
    box(0.2, 0.27, 0.3, orange, 0, 0.215, 0),
    box(0.3, 0.23, 0.27, orange, 0, 0.21, 0),
    box(0.26, 0.25, 0.29, rib, 0, 0.212, 0),
    // The ribs down the front and back.
    ...[-1, 1].flatMap((s) => [box(0.014, 0.22, 0.006, rib, s * 0.055, 0.215, 0.151), box(0.014, 0.22, 0.006, rib, s * 0.055, 0.215, -0.151)]),
    // The stem, and a curl of vine off it.
    box(0.036, 0.06, 0.036, 0x3d6b2a, 0, 0.375, 0),
    box(0.05, 0.014, 0.018, 0x5c8a34, 0.03, 0.4, 0.01),
  );
  const glow = new THREE.MeshBasicMaterial({ color: 0xffc23a });
  const lit = (w: number, h: number, x: number, y: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.006), glow);
    m.position.set(x, y, 0.155);
    return m;
  };
  pumpkin.add(
    // Triangle eyes, a step at a time, and a little nose.
    ...[-1, 1].flatMap((s) => [lit(0.05, 0.018, s * 0.055, 0.225), lit(0.032, 0.016, s * 0.055, 0.242), lit(0.014, 0.014, s * 0.055, 0.256)]),
    lit(0.022, 0.016, 0, 0.196),
    // The grin, with a tooth up and a tooth down.
    lit(0.15, 0.024, 0, 0.14),
    lit(0.12, 0.014, 0, 0.158),
    ...[-0.045, 0.045].map((x) => lit(0.018, 0.012, x, 0.124)),
  );
  return pumpkin;
}

/**
 * Sunglasses (SHADES, riding): arms back to the ears, and each pair's own lenses and frame
 * front (by id), the lenses tinted in the shades' colour. Every lens face sits at z 0.112 and
 * every frame front 3 mm in front of it, clear of the eyes behind (0.107) too: faces lying on
 * top of each other flicker.
 */
function sunglasses(): { glasses: THREE.Group; lenses: THREE.MeshBasicMaterial; styles: Map<string, THREE.Group> } {
  const glasses = new THREE.Group();
  const lenses = new THREE.MeshBasicMaterial({ color: 0x1b1b22 });
  for (const s of [-1, 1]) glasses.add(box(0.008, 0.012, 0.12, COLORS.frame, s * 0.104, 0.2, 0.05));
  /** A piece of lens w by h, centred at (x, y) on the face. */
  const lens = (w: number, h: number, x: number, y: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.006), lenses);
    m.position.set(x, y, 0.109);
    return m;
  };
  /** A piece of frame front w by h, centred at (x, y), standing in front of the lenses. */
  const frame = (w: number, h: number, x: number, y: number) => box(w, h, 0.01, COLORS.frame, x, y, 0.11);
  /** The same lens pieces over each eye, mirrored: [w, h, out from the eye's middle, y]. */
  const pair = (pieces: [number, number, number, number][]) => [-1, 1].flatMap((s) => pieces.map(([w, h, dx, y]) => lens(w, h, s * (0.046 + dx), y)));
  const style = (...parts: THREE.Object3D[]) => {
    const g = new THREE.Group();
    g.add(...parts);
    glasses.add(g);
    return g;
  };
  const styles = new Map<string, THREE.Group>([
    // BLACK: chunky wayfarers, wider at the top, under a heavy brow.
    ['black', style(...pair([[0.072, 0.024, 0, 0.195], [0.06, 0.02, -0.004, 0.174]]), frame(0.19, 0.018, 0, 0.21))],
    // GREEN: little round lenses on a thin bridge.
    ['green', style(...pair([[0.034, 0.054, 0, 0.186], [0.054, 0.034, 0, 0.186], [0.046, 0.046, 0, 0.186]]), frame(0.034, 0.008, 0, 0.196))],
    // MIRROR BLUE: aviators, drooping to a teardrop at the outside, a double bridge.
    ['blue', style(...pair([[0.068, 0.03, 0, 0.19], [0.046, 0.02, 0.01, 0.167]]), frame(0.18, 0.008, 0, 0.207), frame(0.03, 0.006, 0, 0.195))],
    // ROSE: hearts.
    ['rose', style(...pair([[0.028, 0.022, -0.016, 0.197], [0.028, 0.022, 0.016, 0.197], [0.064, 0.018, 0, 0.182], [0.044, 0.014, 0, 0.167], [0.02, 0.012, 0, 0.155]]), frame(0.026, 0.008, 0, 0.192))],
    // GOLD: sleek lenses deep enough to cover the eyes, each swept out and up into a wing at the
    // side, under a fine brow bar.
    ['gold', style(...pair([[0.07, 0.042, 0, 0.184], [0.022, 0.024, 0.04, 0.194]]), frame(0.2, 0.008, 0, 0.21))],
    // SMOG CHECK: one shield visor right across both eyes, wrapping back round the sides of the head.
    [
      'smogcheck',
      style(
        lens(0.224, 0.046, 0, 0.188),
        ...[-1, 1].map((s) => {
          const wrap = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.04, 0.05), lenses);
          wrap.position.set(s * 0.112, 0.188, 0.09);
          return wrap;
        }),
        frame(0.23, 0.01, 0, 0.215),
      ),
    ],
    // GLACIER: mountaineers' round lenses in a thick dark frame, leather shields at the sides.
    [
      'glacier',
      style(
        ...pair([[0.05, 0.05, 0, 0.188], [0.06, 0.036, 0, 0.188]]),
        ...[-1, 1].map((s) => box(0.008, 0.048, 0.04, 0x5a3a22, s * 0.108, 0.188, 0.088)),
        frame(0.04, 0.012, 0, 0.2),
        frame(0.21, 0.01, 0, 0.217),
      ),
    ],
  ]);
  return { glasses, lenses, styles };
}

/**
 * The locker's extras (EXTRA), by id, built in the extra colours (see setGear): keys on a
 * climbing carabiner clipped to a belt loop, earmuffs, a striped scarf with a tail that swings,
 * and a gold S chain (a Cool S pendant). Says where each is worn (the front thigh, the head,
 * or else the chest), and returns the pivots that swing: the scarf's tail, the carabiner and its keys.
 */
function extras(): { all: Map<string, THREE.Group>; thigh: Set<string>; backThigh: Set<string>; head: Set<string>; ropes: THREE.Group[]; backRopes: THREE.Group[]; ticket: THREE.Group; capePanels: THREE.Group[]; capeCloth: THREE.Mesh; necklace: THREE.Group; pendant: THREE.Group; clip: THREE.Group; keys: THREE.Group[]; jetFlames: THREE.Group[] } {
  // Keys on a carabiner, clipped to the top of the back pocket of the front leg's pants (just
  // under the hoodie), hanging down the back of the thigh and moving with the leg. The carabiner is in the extra colour (anodized, like
  // a climbing one); a steel split ring through its bottom carries six keys, each on its own
  // pivot. Drawn half as big again as life, so they read at the game's pixel size.
  const keyring = new THREE.Group();
  keyring.scale.setScalar(1.5);
  const clip = new THREE.Group();
  // In the thigh's space (see leg): the pocket's top edge, on the back of the leg, just off it.
  clip.position.set(0, -0.06, -0.068);
  // Turned so its D faces out the back.
  clip.rotation.y = Math.PI / 2;
  keyring.add(clip);
  clip.add(
    // The D: a spine down the back, a top bar, a rounded foot, and the springy gate.
    box(0.012, 0.08, 0.012, COLORS.extra, 0, -0.045, -0.02),
    box(0.012, 0.012, 0.042, COLORS.extra, 0, -0.006, 0),
    box(0.012, 0.014, 0.034, COLORS.extra, 0, -0.086, -0.003),
    box(0.01, 0.062, 0.01, COLORS.extraDark, 0, -0.042, 0.018),
    // The split ring through the foot.
    box(0.006, 0.022, 0.022, COLORS.steel, 0, -0.1, -0.004),
  );
  const keyLooks: { metal: number; cap?: number; length: number }[] = [
    { metal: COLORS.brass, length: 0.05 },
    { metal: COLORS.steel, cap: COLORS.keyCap, length: 0.046 },
    { metal: COLORS.steel, length: 0.056 },
    { metal: COLORS.brass, length: 0.042 },
    { metal: COLORS.steel, cap: COLORS.fob, length: 0.05 },
    { metal: COLORS.brass, length: 0.048 },
  ];
  const keys = keyLooks.map((look, i) => {
    const pivot = new THREE.Group();
    // Bunched round the ring, fanned a little either way.
    pivot.position.set((i % 2 ? 1 : -1) * 0.003, -0.108, -0.014 + i * 0.006);
    pivot.rotation.set((i - 2.5) * 0.12, (i - 2.5) * 0.35, 0);
    // The bow (or a rubber cap, or the car key's fob), the blade, and its teeth.
    pivot.add(box(0.005, 0.022, 0.022, look.cap ?? look.metal, 0, -0.012, 0));
    pivot.add(box(0.004, look.length - 0.02, 0.008, look.metal, 0, -0.022 - (look.length - 0.02) / 2, -0.002));
    pivot.add(box(0.004, (look.length - 0.02) * 0.6, 0.004, look.metal, 0, -0.03 - (look.length - 0.02) * 0.3, 0.004));
    clip.add(pivot);
    return pivot;
  });
  // Earmuffs: fluffy muffs over the ears, the band round the back of the head so they sit
  // with any hat: across the back, then forward along each side into the muff.
  const earmuffs = new THREE.Group();
  for (const x of [-1, 1]) {
    earmuffs.add(box(0.05, 0.085, 0.085, COLORS.extra, x * 0.118, 0.19, -0.005));
    earmuffs.add(box(0.03, 0.065, 0.065, COLORS.extraDark, x * 0.146, 0.19, -0.005));
    earmuffs.add(box(0.014, 0.022, 0.1, COLORS.extraDark, x * 0.122, 0.16, -0.073));
  }
  earmuffs.add(box(0.258, 0.022, 0.022, COLORS.extraDark, 0, 0.16, -0.112));
  const ropes: THREE.Group[] = [];
  /** Ropes hanging off the back of the head (RONIN's tails), so swinging out behind, never into it. */
  const backRopes: THREE.Group[] = [];
  const capePanels: THREE.Group[] = [];
  const stripes = (i: number) => (i % 2 ? COLORS.extraDark : COLORS.extra);
  // A long, chunky knit scarf wound snug round the neck in stripes, knotted at the front, both
  // ends hanging from the knot way down the front past the hips, each dangling on its own.
  const scarf = new THREE.Group();
  for (let i = 0; i < 3; i++) scarf.add(box(0.2 - i * 0.012, 0.036, 0.18 - i * 0.012, stripes(i), 0, 0.31 + i * 0.032, 0.0));
  scarf.add(box(0.085, 0.07, 0.07, COLORS.extra, 0.005, 0.3, 0.12));
  for (const [x, count] of [[-0.02, 9], [0.03, 8]] as const) {
    const end = rope(new THREE.Vector3(x, 0.275, 0.165), count, 0.07, 0.07, 0.03, stripes);
    scarf.add(end.top);
    ropes.push(...end.pivots);
  }
  // A superhero cape from the neck to the backs of the knees: tied round the neck by a cord with
  // a gold clasp at the throat, gathered there, then laid back over the shoulders and hanging
  // down the back as one sheet, wrapping round the shoulders and flaring toward the hem, that
  // bends along its length and flows and flaps. (The hood tucks away under it.)
  const cape = new THREE.Group();
  // The cord, just above the hoodie's collar (the neck's 0.13 wide, 0.12 deep), and the clasp.
  const TIE_Y = 0.352;
  cape.add(
    box(0.158, 0.018, 0.016, COLORS.extraDark, 0, TIE_Y, 0.071),
    box(0.158, 0.018, 0.016, COLORS.extraDark, 0, TIE_Y, -0.071),
    ...[-1, 1].map((s) => box(0.016, 0.018, 0.158, COLORS.extraDark, s * 0.079, TIE_Y, 0)),
    box(0.036, 0.032, 0.012, 0xc9a13a, 0, TIE_Y - 0.004, 0.083),
  );
  // Hung from the back of the cord: the first segment leans back to lie over the shoulders, the
  // rest hang straight down the back from the shoulder blades.
  const sheet = rope(new THREE.Vector3(0, TIE_Y - 0.004, -0.075), CAPE_SEGMENTS, CAPE_SEGMENT, capeWidth, 0.02, () => COLORS.extra, false);
  sheet.pivots[0].rotation.x = CAPE_SHOULDER_LEAN;
  sheet.pivots[1].rotation.x = -CAPE_SHOULDER_LEAN;
  cape.add(sheet.top);
  capePanels.push(...sheet.pivots);
  // The cloth itself: one sheet laid along the swinging skeleton each frame (see drapeCape).
  const capeCloth = new THREE.Mesh(new THREE.BufferGeometry(), toonColor(COLORS.extra));
  capeCloth.material.side = THREE.DoubleSide;
  // Its shape changes every frame, so its bounds go stale: never culled.
  capeCloth.frustumCulled = false;
  cape.add(capeCloth);
  // A hero's cowl over the whole head: pointed ears up top, white eye slits, the jaw left bare.
  // (Wearing it, the hat comes off: see setGear.)
  const cowl = new THREE.Group();
  cowl.add(
    box(0.236, 0.16, 0.236, COLORS.extra, 0, 0.255, 0),
    box(0.2, 0.03, 0.2, COLORS.extra, 0, 0.345, 0),
    // The mask down over the eyes and nose, the eyes cut out in white.
    box(0.2, 0.07, 0.02, COLORS.extra, 0, 0.19, 0.112),
    box(0.04, 0.016, 0.008, COLORS.paper, -0.045, 0.19, 0.124),
    box(0.04, 0.016, 0.008, COLORS.paper, 0.045, 0.19, 0.124),
    // The ears, tapering to points.
    box(0.04, 0.05, 0.03, COLORS.extra, -0.07, 0.38, 0),
    box(0.04, 0.05, 0.03, COLORS.extra, 0.07, 0.38, 0),
    box(0.022, 0.04, 0.02, COLORS.extraDark, -0.074, 0.42, 0),
    box(0.022, 0.04, 0.02, COLORS.extraDark, 0.074, 0.42, 0),
  );
  // The S chain: heavy gold links draped round the neck and down the chest, hung from the
  // front of the collar so the whole loop bounces off the chest, and a Cool S pendant that
  // swings on its own off the bottom of it (see NECKLACE).
  const gold = new THREE.Group();
  const necklace = new THREE.Group();
  necklace.position.set(0, 0.3, 0.135);
  gold.add(necklace);
  for (let i = 0; i <= 12; i++) {
    const a = (i / 12) * Math.PI;
    necklace.add(box(0.024, 0.02, 0.024, i % 2 ? COLORS.extra : COLORS.extraDark, Math.cos(a) * 0.11, -Math.sin(a) * 0.09, -0.03 + Math.sin(a) * 0.04));
  }
  const pendant = new THREE.Group();
  pendant.position.set(0, -0.1, 0.012);
  necklace.add(pendant);
  pendant.add(box(0.012, 0.016, 0.012, COLORS.extraDark, 0, -0.006, 0));
  // The Cool S, a pixel at a time (every '#' a little gold block), hanging from its loop.
  const PIXEL = 0.0062;
  COOL_S.forEach((row, y) =>
    [...row].forEach((c, x) => {
      if (c === '#') pendant.add(box(PIXEL, PIXEL, 0.008, COLORS.extra, (x - 4) * PIXEL, -0.017 - y * PIXEL, 0));
    }),
  );
  // RONIN (a mission's): a tattered headband tied round the forehead, its knot at the back and
  // two long tails off it that stream out behind. Held 3 mm off the hair and the beanie's cuff
  // (both at 0.116 out), so their faces don't fight.
  const headband = new THREE.Group();
  const BAND = 0.125;
  headband.add(
    box(BAND * 2 + 0.012, 0.03, 0.012, COLORS.extra, 0, 0.225, BAND),
    box(BAND * 2 + 0.012, 0.03, 0.012, COLORS.extra, 0, 0.225, -BAND),
    box(0.012, 0.03, BAND * 2, COLORS.extra, -BAND, 0.225, 0),
    box(0.012, 0.03, BAND * 2, COLORS.extra, BAND, 0.225, 0),
    box(0.04, 0.036, 0.024, COLORS.extraDark, 0, 0.225, -BAND - 0.016),
  );
  for (const [x, count] of [[-0.012, 6], [0.014, 5]] as const) {
    const tail = rope(new THREE.Vector3(x, 0.215, -BAND - 0.024), count, 0.055, 0.026, 0.008, (i) => (i === count - 1 ? COLORS.extraDark : COLORS.extra));
    headband.add(tail.top);
    backRopes.push(...tail.pivots);
  }
  // LIFT TICKET (a mission's): a day pass on its wire, hooked through the flap of the cargo
  // pocket on the outside of the back leg and swinging about there, the card in the extra
  // colour with an orange band and a barcode. In the back thigh's space (see leg: the back leg's
  // outside is -x), held clear of the pocket (0.111 out) on a mount turned so the leg is behind
  // the card (+z): it swings off the leg only (see TICKET), and moveCloth keeps it out of it.
  const liftticket = new THREE.Group();
  const mount = new THREE.Group();
  mount.position.set(-0.118, -0.25, 0.005);
  mount.rotation.y = Math.PI / 2;
  const ticket = new THREE.Group();
  mount.add(ticket);
  ticket.add(
    box(0.004, 0.04, 0.004, COLORS.extraDark, 0, -0.02, 0),
    box(0.06, 0.08, 0.006, COLORS.extra, 0, -0.08, 0),
    box(0.06, 0.016, 0.008, 0xff8e3c, 0, -0.052, 0),
    box(0.04, 0.02, 0.008, COLORS.eyes, 0, -0.1, 0),
  );
  liftticket.add(mount);
  // KATANA (a mission's): slung across the back in its sheath, the hilt up over the right
  // shoulder beside the head and the tip down by the left hip. The sheath's in the extra colour,
  // with gold at its mouth and tip; the grip is wrapped black over white diamonds, under a dark
  // guard and a gold pommel. Laid out along +y (tip at -y), then turned onto the back, close
  // against it (the back's 0.144 to 0.15 behind the chest's middle; the fittings' backs just
  // clear it). The hood tucks away under it (see setGear).
  const katana = new THREE.Group();
  const blade = new THREE.Group();
  blade.position.set(0, 0.15, -0.165);
  blade.rotation.z = -Math.atan2(0.4, 0.54);
  const GOLD = 0xc9a13a;
  blade.add(
    box(0.034, 0.62, 0.024, COLORS.extra, 0, 0, 0),
    box(0.038, 0.03, 0.028, GOLD, 0, -0.3, 0),
    box(0.038, 0.02, 0.028, GOLD, 0, 0.3, 0),
    box(0.07, 0.008, 0.05, 0x2a2a30, 0, 0.314, 0),
    box(0.028, 0.16, 0.022, 0x1d1d22, 0, 0.398, 0),
    ...[0.345, 0.382, 0.419, 0.456].map((y) => box(0.03, 0.01, 0.024, 0xf4f1ea, 0, y, 0)),
    box(0.03, 0.016, 0.024, GOLD, 0, 0.486, 0),
  );
  katana.add(blade);
  // BOOKBAG (a mission's): a school backpack on both shoulders, close on the back (its 0.15
  // behind the chest's middle), in the extra colour, a darker front pocket and zip along the
  // top, a cream patch, and the straps over the shoulders and down the chest. The hood tucks
  // away under it, as under the katana (see setGear).
  const backpack = new THREE.Group();
  const PACK_Z = -0.205;
  backpack.add(
    box(0.24, 0.28, 0.1, COLORS.extra, 0, 0.13, PACK_Z),
    box(0.25, 0.03, 0.105, COLORS.extraDark, 0, 0.27, PACK_Z),
    box(0.18, 0.12, 0.03, COLORS.extraDark, 0, 0.06, PACK_Z - 0.062),
    box(0.06, 0.04, 0.008, 0xf4f1ea, 0.04, 0.08, PACK_Z - 0.08),
    ...[-1, 1].flatMap((s) => [
      box(0.035, 0.02, 0.3, COLORS.extraDark, s * 0.08, 0.335, -0.01),
      box(0.035, 0.24, 0.014, COLORS.extraDark, s * 0.08, 0.2, 0.158),
    ]),
  );
  // WIZARD BEARD (a mission's): bushy round the blocky face, sideburns down from the hair, the
  // cheeks and chin covered (the face's front is at 0.1: the beard stands just proud of it, so
  // the cig, which starts at 0.1, pokes out through it), a moustache over the mouth drooping at
  // the ends, clear of the cig and under the eyes (0.165 up). Then out forward off the chin, clear
  // of the chest (its front's 0.16 out, the puffer's 0.19), and the long part hanging down the
  // chest from there to a point, in segments that sway like rope, only ever out off the chest.
  const beard = new THREE.Group();
  beard.add(
    ...[-1, 1].map((s) => box(0.018, 0.1, 0.064, COLORS.extra, s * 0.108, 0.15, 0.072)),
    box(0.22, 0.07, 0.03, COLORS.extra, 0, 0.12, 0.103),
    box(0.16, 0.09, 0.07, COLORS.extra, 0, 0.06, 0.08),
    box(0.15, 0.05, 0.11, COLORS.extra, 0, 0.035, 0.145),
    box(0.13, 0.02, 0.016, COLORS.extraDark, 0, 0.152, 0.126),
    ...[-1, 1].map((s) => box(0.02, 0.04, 0.016, COLORS.extraDark, s * 0.07, 0.135, 0.126)),
  );
  const beardWidth = [0.15, 0.125, 0.095, 0.06];
  const flow = rope(new THREE.Vector3(0, 0.02, 0.2), beardWidth.length, 0.062, (i) => beardWidth[i], 0.045, (i) => (i === beardWidth.length - 1 ? COLORS.extraDark : COLORS.extra));
  beard.add(flow.top);
  ropes.push(...flow.pivots);
  // JETPACK (every mission and every other piece of gear): twin tanks in the extra colour on a dark
  // frame, close on the back (its 0.15 behind the chest's middle, the puffer's a little more), red
  // caps on top, little fins, shoulder straps, and a nozzle under each tank. Under each nozzle a
  // flame, hidden till it fires: a hot core in a wider orange cone, pointing down the back, that
  // flickers and stretches while it burns (see SkaterModel.update; the sparks are JetExhaust's).
  const jetpack = new THREE.Group();
  const JET_Z = -0.225;
  const JET_RED = 0xd8382a;
  jetpack.add(
    box(0.1, 0.28, 0.05, COLORS.extraDark, 0, 0.09, JET_Z + 0.03),
    ...[-1, 1].flatMap((s) => [
      box(0.09, 0.3, 0.09, COLORS.extra, s * 0.068, 0.08, JET_Z),
      box(0.07, 0.04, 0.07, JET_RED, s * 0.068, 0.25, JET_Z),
      box(0.02, 0.1, 0.06, JET_RED, s * 0.125, -0.02, JET_Z),
      box(0.064, 0.05, 0.064, COLORS.extraDark, s * 0.068, -0.095, JET_Z),
      box(0.03, 0.03, 0.2, COLORS.extraDark, s * 0.09, 0.225, JET_Z + 0.1),
    ]),
    box(0.05, 0.03, 0.012, 0xf2c94c, 0, 0.17, JET_Z - 0.048),
  );
  const jetFlames: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const nozzle = new THREE.Group();
    nozzle.position.set(s * 0.068, -0.12, JET_Z);
    const flame = new THREE.Group();
    const cone = (radius: number, length: number, color: number) => {
      const m = new THREE.Mesh(new THREE.ConeGeometry(radius, length, 6), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false }));
      // Base at the nozzle, tip pointing down.
      m.rotation.x = Math.PI;
      m.position.y = -length / 2;
      return m;
    };
    flame.add(cone(0.042, 0.34, 0xff7a1a), cone(0.022, 0.2, 0xfff2a8));
    flame.visible = false;
    nozzle.add(flame);
    jetpack.add(nozzle);
    jetFlames.push(flame);
  }
  return {
    // (Keys and earmuffs keep the ids of the wallet chain and headphones they replaced, so a
    // locker that bought those has these.)
    all: new Map([
      ['chain', keyring],
      ['headphones', earmuffs],
      ['scarf', scarf],
      ['goldchain', gold],
      ['cape', cape],
      ['cowl', cowl],
      ['headband', headband],
      ['liftticket', liftticket],
      ['katana', katana],
      ['backpack', backpack],
      ['ghostsheet', ghostSheet()],
      ['wizardbeard', beard],
      ['jetpack', jetpack],
    ]),
    thigh: new Set(['chain']),
    backThigh: new Set(['liftticket']),
    head: new Set(['headphones', 'cowl', 'headband', 'ghostsheet', 'wizardbeard']),
    ropes,
    backRopes,
    ticket,
    capePanels,
    capeCloth,
    necklace,
    pendant,
    clip,
    keys,
    jetFlames,
  };
}

/**
 * Pushing-foot keyframes through one stroke (t 0..1): position along the line from the
 * planted foot and height off the ground, which way the knee bends, and the shoe's toe-down
 * tilt. The ground beat lines up with when the push actually drives the board.
 */
const PUSH_BEATS: { t: number; x: number; y: number; knee: [number, number, number]; pitch: number }[] = [
  { t: 0, x: -0.05, y: 0.14, knee: [1, 0.6, 0.3], pitch: 0 },
  // Knee up.
  { t: 0.12, x: 0.08, y: 0.45, knee: [1, 1.4, 0.3], pitch: -0.3 },
  // Reach out in front.
  { t: 0.24, x: 0.55, y: 0.14, knee: [1, 0.8, 0.3], pitch: -0.2 },
  // Plant, then drive back along the ground.
  { t: 0.3, x: 0.45, y: 0, knee: [1, 0.2, 0.35], pitch: 0 },
  { t: 0.66, x: -0.95, y: 0, knee: [1, 0, 0.35], pitch: 0.2 },
  // Heel flicks up behind, sole showing.
  { t: 0.8, x: -0.7, y: 0.5, knee: [0.2, -1, 0.3], pitch: 1.35 },
  // Swing back through.
  { t: 1, x: -0.05, y: 0.14, knee: [1, 0.6, 0.3], pitch: 0 },
];
const PLANT = 0.3;
const PUSH_OFF = 0.66;

function pushBeat(t: number): { x: number; y: number; knee: THREE.Vector3; pitch: number; drive: number } {
  let i = 0;
  while (i < PUSH_BEATS.length - 2 && t > PUSH_BEATS[i + 1].t) i++;
  const a = PUSH_BEATS[i];
  const b = PUSH_BEATS[i + 1];
  const raw = THREE.MathUtils.clamp((t - a.t) / (b.t - a.t), 0, 1);
  const u = raw * raw * (3 - 2 * raw);
  const mix = (p: number, q: number) => p + (q - p) * u;
  const drive = t > PLANT && t < PUSH_OFF ? Math.sin(((t - PLANT) / (PUSH_OFF - PLANT)) * Math.PI) : 0;
  return {
    x: mix(a.x, b.x),
    y: mix(a.y, b.y),
    knee: new THREE.Vector3(mix(a.knee[0], b.knee[0]), mix(a.knee[1], b.knee[1]), mix(a.knee[2], b.knee[2])),
    pitch: mix(a.pitch, b.pitch),
    drive,
  };
}

/**
 * Blocky skater on a popsicle board. Board forward is local +X, up is +Y.
 * The rider stands sideways in regular stance: left foot forward,
 * chest and toes facing local +Z (the right of the direction of travel).
 */
/** The parts of the pose that are single numbers, and so can ride a spring. */
type PoseScalar =
  | 'hipHeight' | 'hipX' | 'hipZ' | 'hipYaw' | 'torsoYaw' | 'torsoFold' | 'torsoSide' | 'headYaw' | 'headPitch'
  | 'frontArmX' | 'frontArmZ' | 'backArmX' | 'backArmZ' | 'frontYaw' | 'backYaw' | 'frontPitch' | 'backPitch' | 'carve' | 'footRoll';

export class SkaterModel {
  root = new THREE.Group();
  private board = new THREE.Group();
  /** The two hangers (back, front), turning on their kingpins as the deck leans. */
  private hangers: THREE.Group[] = [];
  private boardSpin = new THREE.Group();
  private body = new THREE.Group();
  /**
   * On a wall, how far the body's leaning back up toward upright against the board: about the
   * board's length (rolled over on its side in a wallride) and across it (nose up in a wallie).
   */
  private wallRoll = 0;
  private wallPitch = 0;
  /** On a wall, how far the rig is drawn in toward the face (m), and which way that is. */
  private wallIn = 0;
  private wallOut = new THREE.Vector3();
  private hips = new THREE.Group();
  private torso: THREE.Group;
  /** The upper torso, hinged at the ribs (see CHEST_Y), and how far it's bent forward and how fast (a spring, so it lags and gives a little). */
  private chest: THREE.Group;
  private chestFold = 0;
  private chestVel = 0;
  private head: THREE.Group;
  private frontLeg = leg(1);
  private backLeg = leg(-1);
  private frontArm = arm();
  private backArm = arm();
  /**
   * The BOXING GLOVES (an EXTRA, see setGear): one on each hand, in the glove's colour. Wearing them,
   * a punch (see punch) throws the front one out at a local, straight-armed, and back.
   */
  private gloves: THREE.Group[] = [];
  private gloveMaterial = toonColor(0xd42a2a);
  /** The punch under way: seconds into it (-1: none), and what it's thrown at (world). */
  private punchT = -1;
  private readonly punchAt = new THREE.Vector3();
  private basis = new THREE.Matrix4();
  private side = new THREE.Vector3();
  /** Eased weights for the push stroke and for being airborne. */
  private pushBlend = 0;
  /** Eases the feet into the ollie/nollie setup, remembering which end for the fade back. */
  private setupBlend = 0;
  private setupFamily: 'ollie' | 'nollie' = 'ollie';
  private airBlend = 0;
  /** Ground height where the last pop left it, and the pop clock last frame (to spot a new pop). */
  private popGround = 0;
  private lastPopTime = Infinity;
  /** How far the board's floated up under the feet for a flip (m), eased rather than stepped. */
  private flipLift = 0;
  /** How far the rider's banked into a carve (0..1 of BANK), eased so it builds through the turn. */
  private bank = 0;
  /** The cigarette's lit tip, and the little pixel smoke puff it lets off after a big landing. */
  private ember!: THREE.Mesh;
  private puffs: Puff[] = [];
  private lastMessage: ScoreMessage | null = null;
  private smokeTime = 0;
  /** What's in the mouth, by SMOKE id ('none' has nothing), and whether it lets off smoke. */
  private smokes = new Map<string, THREE.Object3D>();
  /** Where each smoke sits in the mouth (on the head), to put it back there (see resetSmoke). */
  private smokeHome = new Map<THREE.Object3D, { position: THREE.Vector3; quaternion: THREE.Quaternion }>();
  /** How big the smoke cubes puffed off the cig in the hand are (see smokeInHand): the title's rider, drawn small, puffs bigger. */
  smokeScale = SIT_SMOKE;
  private smokeId = 'stock';
  private puffMaterial: THREE.MeshBasicMaterial | null = null;
  /** The hoodie's drawstrings: the stock short pair, the long pair (NOODLE), and their materials (the trim colour). */
  private shortStrings: THREE.Object3D[] = [];
  /** Where the stock strings hang from, front to back (the puffer brings them out over its quilting). */
  private stringRest: number[] = [];
  private longStrings: THREE.Object3D[] = [];
  /** Each long drawstring's segments, top down, for keeping them out of the body (see keepOffBody). */
  private noodlePivots: THREE.Group[][] = [];
  /** The lift ticket's pivot, swinging on its wire off the back leg. */
  private ticket!: THREE.Group;
  private stringMaterials: THREE.MeshToonMaterial[] = [];
  /** NOODLE's long strings: where they hang from front to back, and their materials (its colour). */
  private longRest: number[] = [];
  private longStringMaterials: THREE.MeshToonMaterial[] = [];
  /** STORMRIDER's puffer: the quilted bands over the body and sleeves and the standing collar (hidden unless worn), and its seams' materials. */
  private pufferParts: THREE.Object3D[] = [];
  private pufferSeams: THREE.MeshToonMaterial[] = [];
  /** SCREAM KING's knitting (hidden unless worn), and the kangaroo pocket it goes without. */
  private sweaterParts: THREE.Object3D[] = [];
  /** Each TOP's own parts (collars, zips, pockets, stripes), by id, hidden unless it's on; the track jacket's stripes' materials, which take the trim. */
  private topParts = new Map<string, THREE.Object3D[]>();
  private stripeMaterials: THREE.MeshToonMaterial[] = [];
  /** The pants' FIT, and the ribbed ankle cuffs the sweatpants close with (hidden otherwise), and their drawstrings. */
  private fit: Fit = FITS.stock;
  private cuffs: THREE.Object3D[] = [];
  private sweatStrings: THREE.Group[] = [];
  private pantsWaist!: THREE.Object3D;
  private pocket: THREE.Object3D[] = [];
  /** Seconds since a big landing started the rider breathing out smoke (Infinity when not). */
  private exhaleTime = Infinity;
  /** Seconds since the flick or scoop in the current trick started (Infinity when none). */
  private flickTimer = Infinity;
  /** +1 if the board faced the rider's way when the flick started, -1 if it was turned round. */
  private flickFacing = 1;
  private scoopTimer = Infinity;
  private lastMotion: { id: object | null; flip: number; flipTarget: number | null; shove: number; shoveTarget: number | null } = {
    id: null, flip: 0, flipTarget: null, shove: 0, shoveTarget: null,
  };
  /** +1 riding nose-first, -1 fakie; the head looks that way. */
  private riding = 1;
  /** The board's pitch and lift in the last grind, easing away after it so leaving one doesn't snap. */
  private grindPitch = 0;
  private grindHinge = 0;
  /** How far a cross lock has the board turned across the rail (rad, signed: see CROSS_LOCK_YAW). */
  private crossYaw = 0;
  /** How far the board's slid over onto the pinch (m, signed: see GRIND_PINCH_Z). */
  private grindPinch = 0;
  /** How far along the board it's slid to keep its contact point on the edge (m). */
  private grindSeatX = 0;
  private wheels: THREE.Mesh[] = [];
  /** How fast the wheels are turning (rad/s, + rolling nose first), and how far round they've got. */
  private wheelRate = 0;
  private wheelAngle = 0;
  private grindLift = 0;
  /**
   * The pose actually shown. Each frame works out a target pose and this eases toward it,
   * so the body flows between stances instead of snapping.
   */
  private pose = {
    hipHeight: 0.8,
    hipX: 0,
    hipZ: 0,
    hipYaw: 0,
    torsoYaw: 0,
    torsoFold: 0,
    torsoSide: 0,
    headYaw: HEAD_TURN,
    headPitch: 0,
    frontArmX: 0,
    frontArmZ: 0.3,
    backArmX: 0,
    backArmZ: -0.3,
    frontYaw: 0,
    backYaw: 0,
    frontPitch: 0,
    backPitch: 0,
    carve: 0,
    footRoll: 0,
    front: new THREE.Vector3().copy(FRONT_FOOT),
    back: new THREE.Vector3().copy(BACK_FOOT),
    frontKnee: new THREE.Vector3(0.35, 0, 0.8),
    backKnee: new THREE.Vector3(-0.35, 0, 0.8),
  };
  /** How fast each sprung part of the pose is moving (see spring). */
  private poseVel = Object.fromEntries(
    Object.entries(this.pose)
      .filter(([, value]) => typeof value === 'number')
      .map(([key]) => [key, 0]),
  ) as Record<PoseScalar, number>;
  /** Goofy riders are the regular rig mirrored: right foot forward, chest the other side. */
  goofy = false;
  /** Snowboarding: the snowboard and gear instead of the skateboard (see setSnowboard). */
  snowboard = false;
  private skateDeck!: THREE.Group;
  private snowDeck!: THREE.Group;
  private snowGear: THREE.Object3D[] = [];
  /**
   * A second board for the locker's showroom, stood up beside the rider to show off its graphic
   * (see showroom in main.ts). Copies of the real boards sharing their materials, so it wears
   * whatever the rider's board wears; the snowboard on the mountains. Hidden until shown.
   */
  readonly displayBoard = new THREE.Group();
  /**
   * Where a FRIEND rides on you (see skater/friends.ts): on top of the front shoulder, just out
   * from the neck, facing the way the board goes (its +Z), so it moves with every lean and spin.
   */
  readonly shoulder = new THREE.Object3D();
  /**
   * The board you dropped getting into no clip mode (see NoClip): a copy of the real one (so it
   * wears your gear), left lying where it fell till you're back on. Added to the scene by main.
   */
  readonly droppedBoard = new THREE.Group();
  private droppedSkate!: THREE.Object3D;
  private droppedSnow!: THREE.Object3D;
  private dropVel = new THREE.Vector3();
  private dropSpin = new THREE.Vector3();
  private dropRest = false;
  private displaySkate!: THREE.Object3D;
  private displaySnow!: THREE.Object3D;
  /** The cape's swinging skeleton, and the sheet drawn along it (see drapeCape). */
  private capeBones: THREE.Group[] = [];
  private capeCloth!: THREE.Mesh;
  /** The hood hanging down the back (tucked away under a cape). */
  private hood!: THREE.Group;
  /** The bottom of the hoodie's belly and its hem band, which drape over the legs, and the waist the hem (and the waist of the pants) hangs from. */
  private belly!: Drape;
  private hem!: Drape;
  private waist!: THREE.Group;
  /** Each extra's materials in its main and dark colours (see findGear). */
  private extraMaterials = new Map<string, { main: THREE.MeshToonMaterial[]; dark: THREE.MeshToonMaterial[] }>();
  /** The locker's hats, extras and sunglasses, shown by setGear; the goggles' lens. */
  private hatShapes = new Map<string, THREE.Group>();
  private extraShapes = new Map<string, THREE.Group>();
  /** The JETPACK's two flames, lit while it fires (see update). */
  private jetFlames: THREE.Group[] = [];
  /** Where its exhaust comes out, for the sparks (see render/jetExhaust.ts): the flames' nozzles, while it's worn. */
  get jetNozzles(): THREE.Object3D[] {
    return this.extraShapes.get('jetpack')?.visible ? this.jetFlames.map((f) => f.parent!) : [];
  }
  private jetTime = 0;
  private glasses!: THREE.Group;
  private glassLenses!: THREE.MeshBasicMaterial;
  /** Each pair of shades' own lenses and frame front, by id (see sunglasses). */
  private shadeStyles = new Map<string, THREE.Group>();
  private goggleLens!: THREE.MeshBasicMaterial;
  private boots: THREE.Object3D[] = [];
  /** The keys' swings (the clip, then each key), and how hard they're jingling (see keysJingle). */
  private keySwings: Swing[] = [];
  private keySpeeds: number[] = [];
  /** How hard the keys on the carabiner are knocking about this frame, 0..1 (0 not worn): for their jingle. */
  keysJingle = 0;
  /** Shades worn (sunglasses riding; on a snowboard the goggles show instead). */
  private shadesOn = false;
  /**
   * GHOST SHEET: the bedsheet down to the shoes (its head piece is with the other extras), and
   * what's been hidden under it (shown again when it comes off).
   */
  private ghostDrape = new GhostDrape(clothColor(SHEET));
  private underSheet: THREE.Object3D[] = [];
  /** The arms the sheet's laid over. */
  private sheetArms = [this.frontArm, this.backArm].map((a) => ({ upper: a.sway, forearm: a.forearmSway, length: FOREARM }));
  /** FLAME AURA on (see flameAura.ts, which draws it). */
  aura = false;
  /** A spell cast (the wizard hat, PVE: see wizard/caster.ts): the front arm thrown out toward castAim (world). */
  private castAim = new THREE.Vector3(1, 0, 0);
  private castTime = Infinity;
  /** The board graphics' textures, swapped when the gear changes. */
  private graphicMaps: THREE.Texture[] = [];
  /** The snowboard's centre stripe, which makes way for a graphic. */
  private snowStripe: THREE.Object3D | null = null;
  /** The snowboard's unbent vertex heights, for bending it in a butter, and the butter drawn last. */
  private snowRest = new Map<THREE.BufferAttribute, Float32Array>();
  /** How far into a grab, and which grab (kept while letting go). */
  private grabBlend = 0;
  /** A darkslide's board flipped onto its grip (radians about its length), eased in as you flick into it. */
  private darkRoll = 0;
  /** How far into a powerslide pose. */
  private slideBlend = 0;
  /** How bent the elbows are (radians), eased. */
  private elbowBend = 0.2;
  private lastGrab: GrabName | null = null;
  private bent = 0;
  private bowed = 0;
  /** The snowboard's sprung flex (a butter's units: + onto the nose) and how fast it's moving. */
  private flex = 0;
  private flexVel = 0;
  /** Loose clothing that swings on its own, and how much the baggy sleeves and legs puff out. */
  private swings: Swing[] = [];
  /** Each swing left still last frame because its gear wasn't worn (see moveCloth). */
  private swingIdle: boolean[] = [];

  /** Whether this part of the rig shows: it and everything it hangs from, up to the rider. */
  private worn(o: THREE.Object3D): boolean {
    for (let p: THREE.Object3D | null = o; p && p !== this.root; p = p.parent) if (!p.visible) return false;
    return true;
  }
  private billow = new Billow();
  private clothTime = 0;

  /** Where breath comes out of the hood, and which way the face points, in the world. */
  breathFrom(pos: THREE.Vector3, dir: THREE.Vector3): void {
    this.head.updateWorldMatrix(true, false);
    pos.set(0, 0.12, 0.14).applyMatrix4(this.head.matrixWorld);
    dir.set(0, 0, 1).transformDirection(this.head.matrixWorld);
  }

  /** Everything the replay records (see Replay): the rig, and the smoke puffs out in the world. */
  get replayParts(): THREE.Object3D[] {
    return [this.root, ...this.puffs.map((p) => p.mesh)];
  }

  /** Recorded with the parts for a replay (see ReplayChannel): how bent the snowboard is, for a butter. */
  get replayChannels(): ReplayChannel[] {
    return [{ read: () => this.bent, write: (v) => this.bendSnowboard(v) }];
  }

  /** The rider without the board: what shatters into cubes on a bail. */
  get rider(): THREE.Object3D {
    return this.body;
  }

  /** The board under the rider (beamed away with them in a TELEPORT bail: see BailFx). */
  get boardGroup(): THREE.Object3D {
    return this.board;
  }

  /** The hips, which carry the torso (and, frozen stiff in a bail, the whole rider: FROZEN's ice rides on them). */
  get pelvis(): THREE.Object3D {
    return this.hips;
  }

  /** The rider gone limp in a bail (RAGDOLL, GHOST) or frozen stiff (FROZEN): see startBail. */
  readonly ragdoll = new Ragdoll();
  /** How the rider's going down in this bail (see startBail). */
  private bailKind: BailKind = 'tumble';
  /** Seconds into getting up from a ragdoll, and the pose it gets up from (each part's place and turn, where the ragdoll left it). */
  private getUp = Infinity;
  private getUpFrom: { part: THREE.Object3D; pos: THREE.Vector3; quat: THREE.Quaternion }[] = [];
  /** The ragdoll's joints in the body's space, each frame (see poseRagdoll). */
  private ragLocal = Array.from({ length: JOINTS }, () => new THREE.Vector3());

  /**
   * A bail starting (see BailFx): LIMP, the rider thrown off the board at `vel` as a ragdoll onto
   * `world`'s ground; RIGID, the same frozen stiff; STAND, stood where they are (to be beamed away);
   * TUMBLE, the old spin. `spin` (rad/s, world): how it's set turning (by default, pitching over
   * the way it's going, and a little at random).
   */
  startBail(kind: BailKind, vel: THREE.Vector3, world: RagdollWorld, spin?: THREE.Vector3): void {
    this.bailKind = kind;
    this.getUp = Infinity;
    if (kind !== 'limp' && kind !== 'rigid') {
      this.ragdoll.stop();
      return;
    }
    if (!spin) {
      const flat = new THREE.Vector3(vel.x, 0, vel.z);
      const speed = flat.length();
      spin = new THREE.Vector3((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 3);
      // About the level line square to the way it's going (up × that way), so the head goes on over the feet.
      if (speed > 0.1) spin.add(flat.divideScalar(speed).cross(DOWN).multiplyScalar(Math.min(5, 1 + speed * 0.5)));
    }
    this.ragdoll.start(this.jointsNow(), vel, spin, world, { rigid: kind === 'rigid', mirrored: this.root.scale.z < 0 });
    // In its pose straight away (the torso straightened), not a frame late.
    this.poseRagdoll();
  }

  /** Back up from the bail: a ragdoll gets up into the riding pose (quickly: see GET_UP); anything else is just back. */
  endBail(): void {
    if (this.ragdoll.active && this.bailKind === 'limp') {
      const parts: THREE.Object3D[] = [this.body, this.hips, this.torso, this.chest, this.head, this.board, this.boardSpin];
      for (const a of [this.frontArm, this.backArm]) parts.push(a.pivot, a.elbow);
      for (const l of [this.frontLeg, this.backLeg]) parts.push(l.thigh, l.knee, l.shin, l.shoe);
      this.getUpFrom = parts.map((part) => ({ part, pos: part.position.clone(), quat: part.quaternion.clone() }));
      this.getUp = 0;
    }
    this.ragdoll.stop();
  }

  /** No bail at all any more (a new map, off the board): no ragdoll, no getting up. */
  clearBail(): void {
    this.ragdoll.stop();
    this.getUp = Infinity;
  }

  /**
   * Where the ragdoll's joints start (world, in JOINT order): the torso straightened into one stiff
   * piece, turned as the chest is now, at the hips; the arms and legs pointing as they are, at
   * their own lengths from it.
   */
  private jointsNow(): THREE.Vector3[] {
    this.root.updateMatrixWorld(true);
    const chest = new THREE.Matrix4().multiplyMatrices(this.hips.matrix, this.torso.matrix).multiply(this.chest.matrix);
    const frame = new THREE.Matrix4().extractRotation(chest).setPosition(this.hips.position);
    const toWorld = new THREE.Matrix4().multiplyMatrices(this.body.matrixWorld, frame);
    const torso = (p: THREE.Vector3) => p.clone().applyMatrix4(toWorld);
    const up = this.torso.position.clone().add(this.chest.position);
    const neck = up.clone().add(this.head.position);
    const at = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());
    const reach = (from: THREE.Vector3, a: THREE.Object3D, b: THREE.Object3D, length: number) => from.clone().add(at(b).sub(at(a)).normalize().multiplyScalar(length));
    const j: THREE.Vector3[] = [];
    j[JOINT.pelvis] = torso(new THREE.Vector3());
    j[JOINT.neck] = torso(neck);
    j[JOINT.head] = torso(neck.clone().setY(neck.y + HEAD_MIDDLE));
    j[JOINT.frontShoulder] = torso(up.clone().add(this.frontArm.pivot.position));
    j[JOINT.backShoulder] = torso(up.clone().add(this.backArm.pivot.position));
    j[JOINT.frontHip] = torso(new THREE.Vector3(HIP_WIDTH, HIP_JOINT_Y, 0));
    j[JOINT.backHip] = torso(new THREE.Vector3(-HIP_WIDTH, HIP_JOINT_Y, 0));
    for (const [a, s, e, h] of [
      [this.frontArm, JOINT.frontShoulder, JOINT.frontElbow, JOINT.frontHand],
      [this.backArm, JOINT.backShoulder, JOINT.backElbow, JOINT.backHand],
    ] as const) {
      j[e] = reach(j[s], a.pivot, a.elbow, UPPER_ARM);
      j[h] = reach(j[e], a.elbow, a.hand, FOREARM - 0.02);
    }
    for (const [l, hip, knee, foot] of [
      [this.frontLeg, JOINT.frontHip, JOINT.frontKnee, JOINT.frontFoot],
      [this.backLeg, JOINT.backHip, JOINT.backKnee, JOINT.backFoot],
    ] as const) {
      j[knee] = reach(j[hip], l.thigh, l.knee, THIGH);
      j[foot] = reach(j[knee], l.knee, l.shoe, SHIN);
    }
    return j;
  }

  /**
   * The rider posed from the ragdoll's joints: the torso one piece along its spine, the head nodding
   * on its neck, each arm turned so its elbow bends toward its hand, each leg laid hip to knee to foot.
   */
  private poseRagdoll(): void {
    const J = JOINT;
    this.body.rotation.set(0, 0, 0);
    this.body.position.set(0, BODY_Y, 0);
    this.body.updateWorldMatrix(true, false);
    const toBody = ragMatrix.copy(this.body.matrixWorld).invert();
    const L = this.ragLocal;
    this.ragdoll.pos.forEach((p, i) => L[i].copy(p).applyMatrix4(toBody));
    // The torso: up the spine, across the shoulders and hips, the chest facing on round from them.
    const up = ragA.subVectors(L[J.neck], L[J.pelvis]).normalize();
    const side = ragB.subVectors(L[J.frontShoulder], L[J.backShoulder]).add(ragC.subVectors(L[J.frontHip], L[J.backHip]));
    side.addScaledVector(up, -side.dot(up)).normalize();
    const ahead = ragC.crossVectors(side, up);
    const turn = ragTurn.setFromRotationMatrix(ragMatrix.makeBasis(side, up, ahead));
    this.hips.position.copy(L[J.pelvis]);
    this.hips.quaternion.copy(turn);
    this.torso.position.set(0, 0.04, 0);
    this.torso.rotation.set(0, 0, 0);
    this.chestFold = 0;
    this.chestVel = 0;
    this.chest.rotation.set(0, 0, 0);
    const unturn = ragUnturn.copy(turn).invert();
    // The head nods on its neck, still looking along the board a little, as it does riding.
    const nod = ragD.subVectors(L[J.head], L[J.neck]).normalize().applyQuaternion(unturn);
    this.head.quaternion.setFromUnitVectors(UP, nod).multiply(turnQ.setFromAxisAngle(UP, HEAD_TURN * 0.5));
    for (const [a, s, e, h] of [
      [this.frontArm, J.frontShoulder, J.frontElbow, J.frontHand],
      [this.backArm, J.backShoulder, J.backElbow, J.backHand],
    ] as const) {
      const upper = ragD.subVectors(L[e], L[s]).normalize().applyQuaternion(unturn);
      const lower = ragE.subVectors(L[h], L[e]).normalize().applyQuaternion(unturn);
      // The elbow bends toward the arm's own +Z: turn the arm so that's toward the hand.
      const bend = ragF.copy(lower).addScaledVector(upper, -lower.dot(upper));
      if (bend.lengthSq() < 1e-4) bend.copy(Z_AXIS).addScaledVector(upper, -upper.z);
      if (bend.lengthSq() < 1e-4) bend.copy(X_AXIS).addScaledVector(upper, -upper.x);
      bend.normalize();
      const hang = upper.negate();
      a.pivot.quaternion.setFromRotationMatrix(ragMatrix.makeBasis(ragG.crossVectors(hang, bend), hang, bend));
      a.elbow.rotation.set(-Math.acos(THREE.MathUtils.clamp(-hang.dot(lower), -1, 1)), 0, 0);
    }
    for (const [l, hip, knee, foot] of [
      [this.frontLeg, J.frontHip, J.frontKnee, J.frontFoot],
      [this.backLeg, J.backHip, J.backKnee, J.backFoot],
    ] as const) {
      l.thigh.position.copy(L[hip]);
      l.thigh.quaternion.setFromUnitVectors(DOWN, ragD.subVectors(L[knee], L[hip]).normalize());
      l.knee.position.copy(L[knee]);
      l.shin.position.copy(L[knee]);
      const shin = ragE.subVectors(L[foot], L[knee]).normalize();
      l.shin.quaternion.setFromUnitVectors(DOWN, shin);
      l.knee.quaternion.copy(l.thigh.quaternion).slerp(l.shin.quaternion, 0.5);
      // The sole square to the shin, the toes the way the chest faces.
      l.shoe.position.copy(L[foot]);
      const sole = shin.negate();
      const toes = ragF.copy(ahead).addScaledVector(sole, -ahead.dot(sole));
      if (toes.lengthSq() < 1e-4) toes.copy(up).addScaledVector(sole, -up.dot(sole));
      toes.normalize();
      l.shoe.quaternion.setFromRotationMatrix(ragMatrix.makeBasis(ragG.crossVectors(sole, toes), sole, toes));
    }
  }

  /** Getting up from a ragdoll: from where it lay into the pose worked out this frame, eased. */
  private gettingUp(dt: number): void {
    this.getUp += dt;
    const e = THREE.MathUtils.smoothstep(Math.min(1, this.getUp / GET_UP), 0, 1);
    for (const g of this.getUpFrom) {
      g.part.position.lerpVectors(g.pos, g.part.position, e);
      ragTurn.copy(g.part.quaternion);
      g.part.quaternion.copy(g.quat).slerp(ragTurn, e);
    }
    if (this.getUp >= GET_UP) this.getUpFrom = [];
  }

  constructor() {
    // Spin the board about its centre so flips rotate in place.
    const { deck, hangers, wheels } = buildBoard();
    this.hangers = hangers;
    this.wheels = wheels;
    deck.position.y = -0.1;
    this.boardSpin.add(deck);
    this.skateDeck = deck;
    this.snowDeck = buildSnowboard();
    this.snowDeck.position.y = -0.1;
    this.snowDeck.visible = false;
    this.boardSpin.add(this.snowDeck);
    this.boardSpin.position.y = BOARD_SPIN_Y;
    this.board.add(this.boardSpin);
    this.root.add(this.board);

    // Body space: y = 0 is the deck top.
    this.body.position.y = BODY_Y;
    this.root.add(this.body);
    this.body.add(this.hips);
    for (const l of [this.frontLeg, this.backLeg]) this.body.add(l.thigh, l.knee, l.shin, l.shoe);
    // (The waist of the pants, joining the legs, hangs inside the hoodie's hem: see buildTorso.)
    const { torso, chest, head, ember, cloth, pocket } = buildTorso();
    this.hood = cloth.hood;
    this.pocket = pocket;
    this.belly = cloth.belly;
    this.hem = cloth.band;
    this.waist = cloth.waist;
    this.ember = ember;
    this.torso = torso;
    this.chest = chest;
    this.head = head;
    this.hips.add(this.torso);
    // Dropped shoulders: the sleeves start low and wide, out at the edge of the boxy body.
    this.frontArm.pivot.position.set(0.25, 0.5 - CHEST_Y, 0);
    this.backArm.pivot.position.set(-0.25, 0.5 - CHEST_Y, 0);
    this.chest.add(this.frontArm.pivot, this.backArm.pivot);
    // The BOXING GLOVES, over each hand (hidden till worn: see setGear): the padded mitt, its
    // thumb along the side, a white cuff round the wrist.
    for (const a of [this.frontArm, this.backArm]) {
      const glove = new THREE.Group();
      glove.name = 'boxing glove';
      glove.position.y = -FOREARM;
      const mitt = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.15, 0.15), this.gloveMaterial);
      mitt.position.y = -0.03;
      const thumb = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.08, 0.06), this.gloveMaterial);
      thumb.position.set(0, -0.02, 0.09);
      const cuff = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, 0.12), toonColor(0xf4f1ea));
      cuff.position.y = 0.07;
      glove.add(mitt, thumb, cuff);
      glove.visible = false;
      a.forearmSway.add(glove);
      this.gloves.push(glove);
    }
    this.shoulder.name = 'friend shoulder';
    this.shoulder.position.set(0.19, 0.58 - CHEST_Y, -0.02);
    this.shoulder.rotation.y = Math.PI / 2;
    this.chest.add(this.shoulder);
    // The locker's hats, sunglasses and extras, each hidden until it's worn (see setGear).
    this.hatShapes = hats();
    for (const h of this.hatShapes.values()) this.head.add(h);
    const { glasses, lenses, styles } = sunglasses();
    this.glasses = glasses;
    this.glassLenses = lenses;
    this.shadeStyles = styles;
    this.head.add(glasses);
    const { all, thigh, backThigh, head: onHead, ropes, backRopes, ticket, capePanels, capeCloth, necklace, pendant, clip, keys, jetFlames } = extras();
    this.jetFlames = jetFlames;
    // The ghost sheet's bedsheet, head to shoes, laid each frame (hidden until worn).
    this.body.add(this.ghostDrape.mesh);
    this.capeBones = capePanels;
    this.capeCloth = capeCloth;
    this.drapeCape();
    this.extraShapes = all;
    this.ticket = ticket;
    for (const [id, g] of all) (thigh.has(id) ? this.frontLeg.thigh : backThigh.has(id) ? this.backLeg.thigh : onHead.has(id) ? this.head : this.chest).add(g);
    const necklaceSwings = [new Swing(necklace, NECKLACE.chain, 0.7), new Swing(pendant, NECKLACE.pendant, 2.1)];
    const ropeSwings = [...necklaceSwings, ...ropes.map((pivot, i) => new Swing(pivot, ROPE, 0.9 + i * 0.7)), ...backRopes.map((pivot, i) => new Swing(pivot, ROPE_BACK, 1.3 + i * 0.8)), new Swing(ticket, TICKET, 2.6), ...capePanels.map((pivot, i) => new Swing(pivot, i === 0 ? CAPE_SHOULDERS : CAPE, 0.3 + i * 1.1))];
    this.keySwings = [new Swing(clip, KEY_SWING.clip, 0.4), ...keys.map((k, i) => new Swing(k, KEY_SWING.key, 1.3 + i * 0.9))];
    this.keySpeeds = this.keySwings.map(() => 0);
    for (const g of [...this.hatShapes.values(), ...this.extraShapes.values(), this.glasses]) g.visible = false;
    this.hatShapes.get('stock')!.visible = true;
    // SMOKE: the cig (what the ember's on) or the joint beside it, one showing at a time.
    const cig = this.ember.parent!;
    const spliff = joint(this.ember.material as THREE.Material);
    spliff.visible = false;
    this.head.add(spliff);
    this.smokes = new Map([
      ['stock', cig],
      ['joint', spliff],
    ]);
    for (const o of this.smokes.values()) this.smokeHome.set(o, { position: o.position.clone(), quaternion: o.quaternion.clone() });
    // NOODLE's drawstrings: hung where the stock pair hang from, but down to the knees, with
    // chunky aglets, swinging like rope (hidden until worn).
    this.shortStrings = cloth.strings;
    this.stringRest = cloth.strings.map((pivot) => pivot.position.z);
    const noodles = cloth.strings.map((pivot) => {
      const count = 12;
      // A touch in from the stock pair's spot: on the fabric at the collar (see NOODLE_OUT).
      const r = rope(pivot.position.clone().add(new THREE.Vector3(0, 0, NOODLE_OUT)), count, 0.07, 0.022, 0.022, () => COLORS.string);
      r.pivots[count - 1].add(box(0.032, 0.04, 0.032, COLORS.string, 0, -0.08, 0));
      r.top.visible = false;
      this.chest.add(r.top);
      return r;
    });
    this.longStrings = noodles.map((r) => r.top);
    this.noodlePivots = noodles.map((r) => r.pivots);
    this.longRest = this.longStrings.map((top) => top.position.z);
    // STORMRIDER: a puffer jacket over the hoodie. Fat quilted bands round the body, each bulging
    // out between seams in the trim colour, more down each sleeve (on the sleeves, so they billow
    // with them); the hood and drawstrings stay, as on the hoodie. The bands are
    // in the hoodie colour, so they take the jacket's. They stop above the belly, whose bottom
    // drapes over the legs (see Drape): nothing's hung off that.
    const quilt = (bands: [number, number, number][], depth: number, sides = 8) => {
      const g = new THREE.Group();
      for (const [r, y0, h] of bands) {
        g.add(lathe([[r, y0], [r + PUFF, y0 + h / 2], [r, y0 + h]], depth, COLORS.hoodie, sides));
        g.add(lathe([[r + 0.004, y0 - 0.004], [r + 0.004, y0 + 0.004]], depth, COLORS.pufferSeam, sides));
      }
      g.visible = false;
      return g;
    };
    const chestQuilt = quilt([[0.284, -0.06, 0.09], [0.284, 0.03, 0.09], [0.278, 0.12, 0.09], [0.266, 0.21, 0.08]], HOODIE_DEPTH);
    this.chest.add(chestQuilt);
    const bodyQuilt = quilt([[0.294, 0.105, 0.09], [0.29, 0.195, 0.08]], HOODIE_DEPTH);
    this.torso.add(bodyQuilt);
    this.pufferParts = [chestQuilt, bodyQuilt];
    for (const a of [this.frontArm, this.backArm]) {
      const upper = quilt([[0.12, -0.3, 0.1], [0.122, -0.2, 0.1], [0.122, -0.1, 0.1]], 1, 7);
      const lower = quilt([[0.104, -0.21, 0.07], [0.106, -0.14, 0.07], [0.106, -0.07, 0.07]], 1, 7);
      a.sleeve.add(upper);
      a.lower.add(lower);
      this.pufferParts.push(upper, lower);
    }
    // The TOPs' own parts, each in a group hidden until it's worn (see TOPS). The chest's front is
    // its lathe's flat face, r cos(π/8) out, squashed by HOODIE_DEPTH; zips stand just proud of it.
    const face = (r: number) => r * Math.cos(Math.PI / 8) * HOODIE_DEPTH + 0.004;
    const part = (into: THREE.Object3D, ...pieces: THREE.Object3D[]) => {
      const g = new THREE.Group();
      g.add(...pieces);
      g.visible = false;
      into.add(g);
      return g;
    };
    // A ribbed collar round the neck (the crewneck's), or a standing one (the half zip's and the jacket's).
    const crewCollar = () => part(this.chest, lathe([[0.125, 0.318], [0.104, 0.352]], HOODIE_DEPTH, COLORS.hoodieDark));
    const standCollar = () => part(this.chest, lathe([[0.13, 0.318], [0.118, 0.39]], 0.8, COLORS.hoodie), lathe([[0.112, 0.384], [0.12, 0.394]], 0.8, COLORS.hoodieDark));
    // A zip down the chest's front from the collar to bottom (chest space), each run on the face it lies on, and its pull.
    const chestZip = (bottom: number) =>
      part(
        this.chest,
        ...([[0.254, 0.22, 0.31], [0.26, 0.16, 0.22], [0.268, 0.04, 0.16], [0.274, -0.07, 0.04]] as const)
          .filter(([, , hi]) => hi > bottom)
          .map(([r, lo, hi]) => box(0.016, hi - Math.max(lo, bottom), 0.01, ZIP, 0, (hi + Math.max(lo, bottom)) / 2, face(r))),
        box(0.024, 0.036, 0.012, ZIP, 0.012, Math.max(bottom, 0.2) + 0.03, face(0.26) + 0.004),
      );
    // And on down the body below the ribs.
    const bodyZip = () => part(this.torso, box(0.016, 0.2, 0.01, ZIP, 0, 0.18, face(0.284)));
    // Hand pockets each side of the zip, their slits slanting in.
    const handPockets = () =>
      part(
        this.torso,
        ...[-1, 1].map((side) => {
          const slit = box(0.08, 0.014, 0.008, COLORS.hoodieDark, side * 0.11, 0.15, face(0.284));
          slit.rotation.z = side * 0.9;
          return slit;
        }),
      );
    // Stripes down each side of both sleeves, in the trim colour.
    const stripes = () =>
      [this.frontArm, this.backArm].flatMap((a) => [
        part(a.sleeve, ...[-1, 1].map((side) => box(0.012, 0.32, 0.03, COLORS.string, side * 0.113, -0.14, 0))),
        part(a.lower, ...[-1, 1].map((side) => box(0.012, 0.26, 0.03, COLORS.string, side * 0.1, -0.12, 0))),
      ]);
    const trackStripes = stripes();
    this.topParts = new Map([
      ['crewneck', [crewCollar()]],
      ['zipup', [chestZip(-0.07), bodyZip(), handPockets()]],
      ['halfzip', [standCollar(), chestZip(0.16)]],
      ['track', [standCollar(), chestZip(-0.07), bodyZip(), handPockets(), ...trackStripes]],
    ]);
    // The sweatpants' ankle cuffs, at the bottom of each shin (in its space, so they narrow with it).
    for (const l of [this.frontLeg, this.backLeg]) {
      // Round the ankle over the shoe's collar, down to the hem (slanted like it, so no leg pokes out under it),
      // hung a little back: the leg leans forward over the foot, so the heel's behind it.
      const cuff = segment(0.13, 0.27, 0.27, COLORS.pantsDark);
      slantHem(cuff.geometry, 0.13, HEM_SLANT);
      cuff.position.set(0, -SHIN + HEM_DOWN + 0.128, -0.03);
      cuff.visible = false;
      l.shin.add(cuff);
      this.cuffs.push(cuff);
    }
    this.pantsWaist = this.root.getObjectByName('pants waist')!;
    // The sweatpants' drawstrings: tied at the front of the waist, under the hoodie's hem, and
    // long enough to dangle out below it, swinging like the hoodie's (off-white, like its strings).
    for (const { x, length } of [
      { x: -0.03, length: 0.2 },
      { x: 0.03, length: 0.17 },
    ]) {
      const pivot = new THREE.Group();
      pivot.position.set(x, -0.03, 0.2 * Math.cos(Math.PI / 8) * HOODIE_DEPTH + 0.012);
      pivot.add(box(0.02, length, 0.02, SWEAT_STRING, 0, -length / 2, 0));
      pivot.add(box(0.03, 0.03, 0.03, SWEAT_STRING, 0, -length, 0));
      pivot.visible = false;
      this.pantsWaist.parent!.add(pivot);
      this.sweatStrings.push(pivot);
    }
    // SCREAM KING: an ugly Halloween sweater's knitting over the hoodie (see screamSweater.ts).
    this.sweaterParts = screamSweater(this.chest, this.torso, [this.frontArm.sleeve, this.backArm.sleeve], HOODIE_DEPTH);
    // Snowboarding gear, hidden until it's needed: goggles, mittens, boots.
    const eyes = goggles();
    this.goggleLens = (eyes.children.find((m) => (m as THREE.Mesh).material instanceof THREE.MeshBasicMaterial) as THREE.Mesh).material as THREE.MeshBasicMaterial;
    this.head.add(eyes);
    this.snowGear.push(eyes);
    for (const a of [this.frontArm, this.backArm]) {
      const mitten = box(0.125, 0.14, 0.12, COLORS.mitten, 0, -FOREARM - 0.01, 0);
      a.forearmSway.add(mitten);
      this.snowGear.push(mitten);
    }
    for (const l of [this.frontLeg, this.backLeg]) {
      const boot = new THREE.Group();
      boot.add(box(0.2, 0.15, 0.36, COLORS.boot, 0, 0.075, 0.04));
      boot.add(box(0.19, 0.1, 0.2, COLORS.bootCuff, 0, 0.19, -0.02));
      l.shoe.add(boot);
      this.snowGear.push(boot);
      this.boots.push(boot);
    }
    for (const g of this.snowGear) g.visible = false;
    shadowed(this.root);
    this.swings = [
      ...ropeSwings,
      ...this.keySwings,
      ...cloth.strings.map((pivot, i) => new Swing(pivot, CLOTH.string, i * 1.7)),
      ...this.sweatStrings.map((pivot, i) => new Swing(pivot, CLOTH.sweatString, 0.9 + i * 2.1)),
      new Swing(cloth.hood, CLOTH.hood, 0.6),
      new Swing(cloth.hem, CLOTH.hem, 2.3),
      new Swing(this.frontLeg.stack, CLOTH.pantHem, 3.1),
      new Swing(this.backLeg.stack, CLOTH.pantHem, 4.4),
      ...[this.frontArm, this.backArm].flatMap((a, i) => [new Swing(a.sway, ARM_SWAY.shoulder, 1.1 + i * 2.9), new Swing(a.forearmSway, ARM_SWAY.elbow, 2.2 + i * 1.3)]),
      ...noodles.flatMap((r, k) => r.pivots.map((pivot, i) => new Swing(pivot, i < NOODLE_ON_SEGMENTS ? NOODLE_ON : ROPE, 0.5 + k * 1.9 + i * 0.6))),
    ];
    // The wizard hat's floppy tip.
    this.swings.push(new Swing(this.hatShapes.get('wizard')!.getObjectByName('wizard tip')!, WIZARD_TIP, 1.7));
    // Fewer draw calls: the boxes that never move against each other merge (see mergeRig).
    // Before findGear, so the locker finds the merged meshes' materials.
    mergeRig(this.root, heldObjects(this));
    this.findGear();
    // The drawstrings' own materials: the stock pair's for the hoodie's trim colour, NOODLE's for its own.
    const materialsOf = (tops: THREE.Object3D[], into: THREE.MeshToonMaterial[]) =>
      tops.forEach((top) => top.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        if (m instanceof THREE.MeshToonMaterial) into.push(m);
      }));
    materialsOf(this.shortStrings, this.stringMaterials);
    materialsOf(this.longStrings, this.longStringMaterials);
    materialsOf(this.topParts.get('track')!.filter((p) => p.parent === this.frontArm.sleeve || p.parent === this.backArm.sleeve || p.parent === this.frontArm.lower || p.parent === this.backArm.lower), this.stripeMaterials);
    for (const part of this.pufferParts) part.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      if (m instanceof THREE.MeshToonMaterial && m.color.getHex() === COLORS.pufferSeam) this.pufferSeams.push(m);
    });
    // The showroom's board: built after the merge, so it shares the final materials.
    this.displaySkate = this.skateDeck.clone();
    this.displaySnow = this.snowDeck.clone();
    for (const b of [this.displaySkate, this.displaySnow]) {
      b.position.set(0, 0, 0);
      this.displayBoard.add(b);
    }
    this.displaySnow.visible = false;
    this.displayBoard.visible = false;
    this.droppedSkate = this.skateDeck.clone();
    this.droppedSnow = this.snowDeck.clone();
    for (const b of [this.droppedSkate, this.droppedSnow]) {
      b.position.set(0, 0, 0);
      this.droppedBoard.add(b);
    }
    this.droppedBoard.visible = false;
  }

  /** The materials the locker recolours (see setGear), by the stock colour they were made with. */
  private gearMaterials = new Map<GearPart, THREE.MeshToonMaterial[]>();

  /**
   * This rider's own griptape (each shape's, and the snowboard's stomp pad), standing in for the
   * shared ones the boards were built with (SHAPE_GRIPS, STOMP): painted with this rider's grip
   * only, so dressing a local (or a friend, or the title's rider) never repaints yours.
   */
  private grips: Map<THREE.Material, THREE.MeshToonMaterial> | null = null;

  /** This rider's copy of a shared griptape material (made, and put on every board of theirs, the first time). */
  private ownGrip(shared: THREE.MeshToonMaterial): THREE.MeshToonMaterial {
    if (!this.grips) {
      const grips = new Map<THREE.Material, THREE.MeshToonMaterial>();
      for (const m of [...[...SHAPE_GRIPS.values()].map((g) => g.material), STOMP]) grips.set(m, m.clone());
      for (const board of [this.skateDeck, this.snowDeck, this.displaySkate, this.displaySnow, this.droppedSkate, this.droppedSnow]) {
        board?.traverse((o) => {
          const mesh = o as THREE.Mesh;
          const own = mesh.isMesh ? grips.get(mesh.material as THREE.Material) : undefined;
          if (own) mesh.material = own;
        });
      }
      this.grips = grips;
    }
    return this.grips.get(shared)!;
  }

  /**
   * Light-up wheels (gear glow 'move': PVE's rune wheels): they glow brighter the faster you roll.
   * Only the rider you play (`lightWheels`) also has a real light by each wheel lighting the
   * ground, made the first time they're worn; on anyone else they just glow.
   */
  lightWheels = false;
  private wheelGlow = false;
  private glowLevel = -1;
  private wheelLights: THREE.PointLight[] = [];

  /**
   * Finds each gear part's materials by its stock colour, looking only where that part is
   * worn: some colours are shared (the beanie's with the snowboard stripe, the wheels' with
   * the shoes and drawstrings). The whole rig is walked, so the chest, sleeves and hood
   * hanging off the chest are found too.
   */
  private findGear(): void {
    const find = (part: GearPart, where: THREE.Object3D | THREE.Object3D[], color: number) => {
      const found: THREE.MeshToonMaterial[] = [];
      for (const w of Array.isArray(where) ? where : [where]) w.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        if (m instanceof THREE.MeshToonMaterial && m.color.getHex() === color) found.push(m);
      });
      this.gearMaterials.set(part, found);
    };
    find('hoodie', this.root, COLORS.hoodie);
    find('hoodieDark', this.root, COLORS.hoodieDark);
    find('pants', this.root, COLORS.pants);
    find('pantsDark', this.root, COLORS.pantsDark);
    find('pantsSeam', this.root, COLORS.pantsSeam);
    find('beanie', this.head, COLORS.beanie);
    find('beanieDark', this.head, COLORS.beanieDark);
    find('hair', this.head, COLORS.hair);
    // The pumpkin and the skull, which take the hat colour too (see setGear).
    find('pumpkin', this.hatShapes.get('pumpkin')!, PUMPKIN_ORANGE);
    find('pumpkinRib', this.hatShapes.get('pumpkin')!, PUMPKIN_RIB);
    find('skull', this.hatShapes.get('skull')!, SKULL_BONE);
    find('skullShade', this.hatShapes.get('skull')!, SKULL_SHADE);
    find('wizard', this.hatShapes.get('wizard')!, WIZARD_BLUE);
    find('wizardDark', this.hatShapes.get('wizard')!, WIZARD_DARK);
    find('wheel', this.skateDeck, COLORS.wheel);
    find('wheelPrint', this.skateDeck, WHEEL_PRINT);
    find('truck', this.skateDeck, COLORS.truck);
    find('bushing', this.skateDeck, COLORS.bushing);
    find('bolt', this.skateDeck, BOLT);
    find('graphic', this.skateDeck, COLORS.graphic);
    find('snowTop', this.snowDeck, COLORS.snowTop);
    // Snow gear that stands in for the skate gear on the mountains: the bindings for the wheels,
    // and the mittens and goggle strap (one red, like a hat-and-mitts set) for the beanie.
    find('binding', this.snowDeck, COLORS.binding);
    find('mitten', this.snowGear, COLORS.mitten);
    find('shoes', [this.frontLeg.shoe, this.backLeg.shoe], COLORS.shoes);
    find('shoeBase', [this.frontLeg.shoe, this.backLeg.shoe], SHOE_BASE);
    find('shoeSole', [this.frontLeg.shoe, this.backLeg.shoe], SHOE_MID);
    find('boot', this.boots, COLORS.boot);
    // Each extra's own materials, so several can be worn at once in their own colours.
    for (const [id, shape] of this.extraShapes) {
      find('extra', shape, COLORS.extra);
      const main = this.gearMaterials.get('extra')!;
      find('extraDark', shape, COLORS.extraDark);
      this.extraMaterials.set(id, { main, dark: this.gearMaterials.get('extraDark')! });
    }
    this.gearMaterials.delete('extra');
    this.gearMaterials.delete('extraDark');
    this.snowStripe = this.snowDeck.children.find((o) => ((o as THREE.Mesh).material as THREE.MeshToonMaterial | undefined)?.color?.getHex() === COLORS.snowStripe) ?? null;
  }

  /** A jab with the front glove at \`at\` (world: a local's middle), unless one's already being thrown. */
  punch(at: THREE.Vector3): void {
    if (this.punchT >= 0) return;
    this.punchT = 0;
    this.punchAt.copy(at);
  }

  /** A punch under way (see punch). */
  get punching(): boolean {
    return this.punchT >= 0;
  }

  /** How long a punch is out before it reaches (s): what's punched goes down then (see main.ts). */
  static readonly PUNCH_HIT = 0.08;

  /**
   * The punch, over whatever pose the frame put the front arm in (call after update): the arm swung
   * round to point at what's punched and straightened, fast out (PUNCH_HIT), held a moment, eased back.
   */
  stepPunch(dt: number): void {
    if (this.punchT < 0) return;
    this.punchT += dt;
    const t = this.punchT;
    const OUT = SkaterModel.PUNCH_HIT;
    const HOLD = 0.18;
    const BACK = 0.34;
    if (t >= BACK) {
      this.punchT = -1;
      return;
    }
    const k = t < OUT ? t / OUT : t < HOLD ? 1 : 1 - (t - HOLD) / (BACK - HOLD);
    const a = this.frontArm;
    this.chest.updateWorldMatrix(true, false);
    const to = this.chest.worldToLocal(punchTo.copy(this.punchAt)).sub(a.pivot.position);
    if (to.lengthSq() < 1e-6) return;
    // The arm hangs down its own -Y: turned so that points at the target.
    punchQ.setFromUnitVectors(DOWN, to.normalize());
    a.pivot.quaternion.slerp(punchQ, k);
    a.elbow.rotation.x *= 1 - k;
    a.elbow.rotation.z *= 1 - k;
  }

  /**
   * Wears the locker's gear (see gear.ts): each colour, with its shading taken from the item
   * or, for a new colour, worked out from it the way the stock ones shade.
   */
  setGear(gear: Record<GearSlot, GearItem>, extras: GearItem[] = gear.accessory.price > 0 ? [gear.accessory] : []): void {
    const paint = (part: GearPart, hex: number) => this.gearMaterials.get(part)?.forEach((m) => m.color.setHex(hex));
    const shade = (hex: number, k: number) => new THREE.Color(hex).multiplyScalar(k).getHex();
    // What the ghost sheet hid comes back out (and goes under it again below, if it's still on).
    for (const o of this.underSheet) o.visible = true;
    this.underSheet = [];
    const ghost = extras.some((e) => e.id === 'ghostsheet');
    this.ghostDrape.mesh.visible = ghost;
    // The BOXING GLOVES on both hands, in their colour.
    const gloves = extras.find((e) => e.id === 'gloves');
    for (const g of this.gloves) g.visible = !!gloves;
    if (gloves) this.gloveMaterial.color.setHex(gloves.color);
    paint('hoodie', gear.hoodie.color);
    paint('hoodieDark', gear.hoodie.dark ?? shade(gear.hoodie.color, 0.62));
    this.aura = extras.some((e) => e.id === 'flameaura');
    // CAMO (kept under the id it had as SPILLWAY, so saves keep it) is printed: the camo drawn
    // over white, so it shows in its own colours.
    const camo = gear.pants.id === 'spillway';
    this.gearMaterials.get('pants')?.forEach((m) => {
      const map = camo ? camoTexture() : null;
      if (m.map === map) return;
      m.map = map;
      m.needsUpdate = true;
    });
    paint('pants', camo ? 0xffffff : gear.pants.color);
    paint('pantsDark', gear.pants.dark ?? shade(gear.pants.color, 0.8));
    paint('pantsSeam', gear.pants.seam ?? shade(gear.pants.color, 0.68));
    paint('beanie', gear.beanie.color);
    paint('beanieDark', gear.beanie.dark ?? shade(gear.beanie.color, 0.82));
    // The pumpkin and the skull keep their own orange and bone in the stock hat colour (mustard
    // would only look like a paler pumpkin); a hat colour bought paints them.
    const stockHat = gear.beanie.price === 0;
    paint('pumpkin', stockHat ? PUMPKIN_ORANGE : gear.beanie.color);
    paint('pumpkinRib', stockHat ? PUMPKIN_RIB : shade(gear.beanie.color, 0.82));
    paint('skull', stockHat ? SKULL_BONE : gear.beanie.color);
    paint('skullShade', stockHat ? SKULL_SHADE : shade(gear.beanie.color, 0.84));
    // The wizard hat too: midnight blue in the stock hat colour.
    paint('wizard', stockHat ? WIZARD_BLUE : gear.beanie.color);
    paint('wizardDark', stockHat ? WIZARD_DARK : shade(gear.beanie.color, 0.7));
    paint('hair', gear.hair.color);
    paint('wheel', gear.wheels.color);
    paint('wheelPrint', shade(gear.wheels.color, 0.72));
    paint('truck', gear.trucks.color);
    paint('bushing', gear.bushings.color);
    paint('bolt', gear.bolts.color);
    // So every piece shows on every map: on a snowboard the wheel colour goes to the bindings
    // and the beanie's to the mittens and goggle strap. Stock keeps the stock snow colours.
    paint('binding', gear.wheels.price === 0 ? COLORS.binding : gear.wheels.color);
    this.wearGlow(gear.wheels);
    paint('mitten', gear.beanie.price === 0 ? COLORS.mitten : gear.beanie.color);
    // Shoes, and on a snowboard the boots.
    // The shoes' colourway: overlays and outsole, the base (white unless it says), the midsole.
    paint('shoes', gear.shoes.color);
    paint('shoeBase', gear.shoes.trim ?? SHOE_BASE);
    paint('shoeSole', gear.shoes.dark ?? SHOE_MID);
    paint('boot', gear.shoes.price === 0 ? COLORS.boot : shade(gear.shoes.color, 0.85));
    // The hat's shape (in the hat colour, above).
    // Under the cowl there's no hat, and under the cape the hood's tucked away.
    const cowl = extras.some((e) => e.id === 'cowl');
    const hatId = this.hatShapes.has(gear.hat.id) ? gear.hat.id : 'stock';
    for (const [id, hat] of this.hatShapes) hat.visible = id === hatId && !cowl && !ghost;
    // A DICE HEAD is the head: none of the head's own eyes or hair showing through it.
    const dice = hatId in DICE_HEADS && !cowl && !ghost;
    for (const o of this.head.children) if (o.name.startsWith('face ')) o.visible = !dice;
    // SCREAM KING's a sweater: no hood, no pocket, no drawstrings.
    const sweater = gear.hoodie.id === 'screamking';
    // The TOP, in the hoodie's colours: a puffer or the sweater goes over a plain hoodie, as ever.
    const topId = sweater || gear.hoodie.id === 'stormrider' ? 'stock' : (gear.top?.id ?? 'stock');
    const top = TOPS[topId] ?? TOPS.stock;
    for (const [id, parts] of this.topParts) for (const p of parts) p.visible = id === topId && !ghost;
    // The pants' FIT.
    this.fit = FITS[gear.fit?.id ?? 'stock'] ?? FITS.stock;
    for (const l of [this.frontLeg, this.backLeg]) {
      l.thigh.scale.set(this.fit.thigh, 1, this.fit.thigh);
      l.knee.scale.set(this.fit.knee, 1, this.fit.knee);
      l.shin.scale.set(this.fit.shin, 1, this.fit.shin);
      l.stack.visible = this.fit.stack > 0;
      l.stack.scale.set(1, Math.max(this.fit.stack, 0.01), 1);
    }
    for (const c of this.cuffs) c.visible = this.fit.cuff;
    for (const st of this.sweatStrings) st.visible = this.fit.cuff;
    this.pantsWaist.scale.set(this.fit.waist, 1, this.fit.waist);
    this.hood.visible = !ghost && !sweater && !extras.some((e) => e.id === 'cape' || e.id === 'katana' || e.id === 'backpack' || e.id === 'jetpack') && top.hood;
    // Shades: sunglasses riding, the goggles' lens tint on a snowboard.
    // (Not inside the pumpkin head, where they'd only poke through its sides.)
    this.shadesOn = gear.shades.price > 0 && !ghost && !((hatId === 'pumpkin' || hatId === 'skull') && !cowl);
    this.glassLenses.color.setHex(gear.shades.color);
    this.goggleLens.color.setHex(gear.shades.color);
    this.glasses.visible = this.shadesOn && !this.snowboard;
    const shadeId = this.shadeStyles.has(gear.shades.id) ? gear.shades.id : 'black';
    for (const [id, style] of this.shadeStyles) style.visible = id === shadeId;
    // The extras on (any number), each in its own colour (the cape in the CAPE COLOR bought for it).
    for (const [id, shape] of this.extraShapes) {
      const item = extras.find((e) => e.id === id);
      shape.visible = !!item;
      if (!item) continue;
      const color = id === 'cape' ? (gear.capeColor?.color ?? item.color) : item.color;
      this.extraMaterials.get(id)?.main.forEach((m) => m.color.setHex(color));
      this.extraMaterials.get(id)?.dark.forEach((m) => m.color.setHex(shade(color, 0.72)));
    }
    // The deck's SHAPE, on the board ridden, the one on show and the one dropped; no trucks under it on the HOVERBOARD (any shape).
    const shapeId = gear.shape && gear.shape.id in SHAPES ? gear.shape.id : 'stock';
    const hover = gear.hover?.id === 'on';
    for (const deck of [this.skateDeck, this.displaySkate, this.droppedSkate]) {
      if (!deck) continue;
      for (const o of deck.children) if (o.name.startsWith('shape ')) o.visible = o.name === `shape ${shapeId}`;
      const trucks = deck.getObjectByName('trucks');
      if (trucks) trucks.visible = !hover;
    }
    // The griptape: its design in its colour, the cutout showing the maple, stretched to the shape worn.
    // (This rider's own copies: see ownGrip.)
    const grip = SHAPE_GRIPS.get(shapeId)!;
    const gripMat = this.ownGrip(grip.material);
    gripMat.map?.dispose();
    gripMat.map = gripTexture(gear.grip.id as GripId, gear.gripColor.color, COLORS.deck, grip.length, grip.width);
    gripMat.needsUpdate = true;
    const stomp = this.ownGrip(STOMP);
    stomp.map?.dispose();
    stomp.map = gripTexture(gear.grip.id as GripId, gear.gripColor.color, COLORS.deck, STOMP_SIZE.length, STOMP_SIZE.width);
    stomp.needsUpdate = true;
    // The graphic over the board colour: under the deck, and on the snowboard's top sheet.
    for (const t of this.graphicMaps) t.dispose();
    this.graphicMaps = [];
    const graphic = gear.graphic.id as GraphicId;
    const dress = (part: GearPart, base: number, length: number, width: number, flip: boolean) => {
      const map = graphicTexture(graphic, base, length, width, flip);
      if (map) this.graphicMaps.push(map);
      this.gearMaterials.get(part)?.forEach((m) => {
        m.map = map;
        m.color.setHex(map ? 0xffffff : base);
        m.needsUpdate = true;
      });
    };
    dress('graphic', gear.board.color, BOARD_LENGTH - 0.02, BOARD_WIDTH - 0.02, true);
    // A snowboard's top sheet takes the board colour too; the stock one keeps its blue. Its
    // centre stripe would cut through a graphic: it's only on the plain board.
    if (this.snowStripe) this.snowStripe.visible = graphic === 'stock';
    dress('snowTop', gear.board.price === 0 ? COLORS.snowTop : gear.board.color, SNOWBOARD.length - 0.01, SNOWBOARD.width - 0.008, false);
    // SMOKE: the cig, the joint, or nothing in the mouth (and no smoke); the joint's is greener.
    // (Nothing smoked through a sheet.)
    this.smokeId = ghost ? 'none' : (gear.smoke?.id ?? 'stock');
    for (const [id, piece] of this.smokes) piece.visible = id === this.smokeId;
    this.puffMaterial?.color.setHex(this.smokeId === 'joint' ? COLORS.jointSmoke : COLORS.smoke);
    // The drawstrings in the hoodie's trim colour. NOODLE (an EXTRA, on any hoodie) swaps them for
    // its long ones, down to the knees in its own colour.
    const noodle = extras.find((e) => e.id === 'noodle');
    // STORMRIDER's a puffer: its quilting on, seams in its seam colour; the hood and drawstrings as
    // on the hoodie, the strings brought out to hang over the quilting rather than inside it.
    const puffer = gear.hoodie.id === 'stormrider';
    this.shortStrings.forEach((s, i) => {
      s.visible = !noodle && !ghost && !sweater && top.strings;
      s.position.z = this.stringRest[i] + (puffer ? PUFF_STRINGS : 0);
    });
    this.longStrings.forEach((s, i) => {
      s.visible = !!noodle;
      s.position.z = this.longRest[i] + (puffer ? PUFF_STRINGS : 0);
    });
    for (const m of this.stringMaterials) m.color.setHex(gear.hoodie.trim ?? COLORS.string);
    if (noodle) for (const m of this.longStringMaterials) m.color.setHex(noodle.color);
    for (const part of this.pufferParts) part.visible = puffer && !ghost;
    for (const part of this.sweaterParts) part.visible = sweater && !ghost;
    for (const part of this.pocket) part.visible = !sweater && top.pocket;
    for (const m of this.stripeMaterials) m.color.setHex(gear.hoodie.trim ?? COLORS.string);
    if (ghost) this.hideUnderSheet();
    for (const m of this.pufferSeams) m.color.setHex(gear.hoodie.seam ?? COLORS.pufferSeam);
  }

  /**
   * GHOST SHEET on: everything it covers is hidden (the hoodie, arms and hands, the pants,
   * whatever's worn on them), so nothing pokes through it; only the shoes show under its hem. The
   * arms still move it: the sheet's laid out over them (see GhostDrape). What was showing is
   * remembered, to show again when it comes off.
   */
  private hideUnderSheet(): void {
    const hide = (o: THREE.Object3D) => {
      if (o === this.head) return;
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && o.visible) {
        o.visible = false;
        this.underSheet.push(o);
      }
      for (const c of o.children) hide(c);
    };
    hide(this.torso);
    for (const leg of [this.frontLeg, this.backLeg]) for (const part of [leg.thigh, leg.knee, leg.shin]) hide(part);
  }

  /**
   * What's shaped fresh each frame rather than moved, the ghost sheet and the cape, laid again
   * over the rider as posed now: each frame a replay poses the rider (see Replay.onPose), the
   * sheet's hem waving at `time` (the replay's clock), and leaving it. Nothing at all with
   * neither on.
   */
  drapeAgain(time = this.clothTime): void {
    if (!this.ghostDrape.mesh.visible && !this.capeCloth.parent?.visible) return;
    this.root.updateMatrixWorld(true);
    this.ghostDrape.drape(this.body, this.head, this.chest, [this.frontLeg.shoe, this.backLeg.shoe], this.sheetArms, time);
    this.drapeCape();
  }

  /**
   * Lets the clothes move after the body is posed: the loose pieces swing, and the sleeves
   * and pant legs puff out with speed, in the air and on landing, shivering in the wind.
   */
  private moveCloth(airborne: number, dt: number): void {
    this.clothTime += dt;
    this.hangWaist();
    this.root.updateMatrixWorld(true);
    // The ghost sheet, laid over the head and the arms down to where the feet are now.
    this.ghostDrape.drape(this.body, this.head, this.chest, [this.frontLeg.shoe, this.backLeg.shoe], this.sheetArms, this.clothTime);
    // Gear that isn't worn doesn't swing (most of the extras, most of the time): it starts again
    // from hanging still when it's put on.
    for (let i = 0; i < this.swings.length; i++) {
      const swing = this.swings[i];
      if (!this.worn(swing.pivot)) {
        this.swingIdle[i] = true;
        continue;
      }
      if (this.swingIdle[i]) {
        this.swingIdle[i] = false;
        swing.reset();
      }
      swing.step(dt, this.clothTime);
    }
    this.fitHoodie(dt);
    this.keepOffBody();
    this.measureJingle(dt);
    this.drapeCape();
    const shiver = this.billow.step(this.hips.getWorldPosition(turnV), airborne, dt, this.clothTime);
    const puff = this.billow.amount;
    for (const a of [this.frontArm, this.backArm]) {
      const r = 1 + puff + shiver;
      a.sleeve.scale.set(r, 1, r);
      a.lower.scale.set(r, 1, r);
      // Holding a grab, the arm is locked on the board: no sway.
      if (this.grabBlend > 0.01) {
        a.sway.quaternion.slerp(NO_TURN, this.grabBlend);
        a.forearmSway.quaternion.slerp(NO_TURN, this.grabBlend);
      }
    }
    for (const l of [this.frontLeg, this.backLeg]) {
      const r = (1 + (puff + shiver) * 0.6) * this.fit.shin;
      l.shin.scale.set(r, 1, r);
    }
  }

  /**
   * The waist the hem hangs from takes only some of the body's bend, twist and lean above it:
   * a hem folded right over with the body would swing its front back in between the legs and
   * its back up off the pants.
   */
  private hangWaist(): void {
    const r = this.torso.rotation;
    waistTurn.set(r.x * WAIST_FOLLOWS.fold, r.y * WAIST_FOLLOWS.twist, r.z * WAIST_FOLLOWS.lean, 'YXZ');
    this.waist.quaternion.copy(this.torso.quaternion).invert().multiply(tmpQ.setFromEuler(waistTurn));
  }

  /**
   * The corners of the tops of the legs, down as far as the hoodie might come over them, in the
   * world. Needs the rig's world matrices. The same array every time, rewritten: read it straight
   * away (the drapes copy what they need).
   */
  private legTops(): THREE.Vector3[] {
    const corners = this.legCorners;
    let n = 0;
    for (let leg = 0; leg < 2; leg++) {
      const l = leg === 0 ? this.frontLeg : this.backLeg;
      for (let d = 0; d <= 0.24; d += 0.04) {
        // The thigh's a square tube, widening down from its top (see leg).
        const half = THREE.MathUtils.lerp(0.08, 0.1075, d / THIGH);
        for (const [sx, sz] of TUBE_CORNERS) l.thigh.localToWorld((corners[n++] ??= new THREE.Vector3()).set(sx * half, -d, sz * half));
      }
    }
    corners.length = n;
    return corners;
  }
  private legCorners: THREE.Vector3[] = [];

  /**
   * How far the tops of the legs come out through the bottom of the hoodie (the belly or the
   * hem band), as a share of how far it reaches there: 1 or less, all covered.
   */
  clothReach(): number {
    this.root.updateMatrixWorld(true);
    const legs = this.legTops();
    return Math.max(this.belly.overhang(legs), this.hem.overhang(legs));
  }

  /**
   * Keeps what hangs off the rider out of them: NOODLE's long strings off the hoodie's front, its
   * pocket and the legs, the lift ticket off the leg. After the swings: any segment whose end has
   * gone into the body (the hoodie, the pocket, a thigh or a shin) is turned out until it's
   * clear, top down, so what hangs below goes with it. Only pushes out, never in: on the puffer
   * the strings hang further out still, and stay there. Near enough, not exact: a string can sit
   * a centimetre into a leg where one comes up hard against the hoodie.
   */
  private keepOffBody(): void {
    const chains: { pivots: THREE.Object3D[]; tip: THREE.Vector3 }[] = [];
    if (this.longStrings[0]?.visible) for (const pivots of this.noodlePivots) chains.push({ pivots, tip: NOODLE_TIP });
    if (this.extraShapes.get('liftticket')?.visible) chains.push({ pivots: [this.ticket], tip: TICKET_TIP });
    if (!chains.length) return;
    const solids = this.bodySolids();
    for (const { pivots, tip } of chains) {
      pivots.forEach((pivot, i) => {
        // A few times: out of one solid can be into the next (the belly and a thigh, where they meet).
        for (let pass = 0; pass < 3; pass++) {
          pivot.updateMatrixWorld(true);
          const from = pivot.getWorldPosition(bodyA);
          const end = i + 1 < pivots.length ? pivots[i + 1].getWorldPosition(bodyB) : pivot.localToWorld(bodyB.copy(tip));
          const clear = bodyC.copy(end);
          for (const out of solids) out(clear);
          if (clear.distanceToSquared(end) < 1e-10) break;
          // Turn the segment (in its parent's frame) to point at where it's clear.
          bodyQ.setFromUnitVectors(end.sub(from).normalize(), clear.sub(from).normalize());
          pivot.parent!.getWorldQuaternion(bodyP);
          pivot.quaternion.premultiply(bodyP.clone().invert().multiply(bodyQ).multiply(bodyP));
        }
      });
      pivots[0].updateMatrixWorld(true);
    }
  }

  /**
   * The body as simple solids, each moving a point (in the world) out of it to its surface plus
   * a little room: the hoodie below the ribs and the chest as its own octagon at each height
   * (so a string comes to rest on the fabric), the kangaroo pocket standing proud of it, the
   * thighs and shins as capsules (their square tubes' corners inside, the shins' baggy puff
   * too). Needs the rig's world matrices.
   */
  private bodySolids(): ((p: THREE.Vector3) => void)[] {
    // The hoodie's own octagon (squashed front to back) at each height, by its lathe's radius
    // there ([radius, height], bottom up), with `room` (m) left in front of its face.
    const tube = (frame: THREE.Object3D, profile: [number, number][], room: number) => (p: THREE.Vector3) => {
      const local = frame.worldToLocal(bodyL.copy(p));
      const top = profile.length - 1;
      if (local.y < profile[0][1] || local.y > profile[top][1]) return;
      let i = 0;
      while (i < top - 1 && local.y > profile[i + 1][1]) i++;
      const radius = THREE.MathUtils.mapLinear(local.y, profile[i][1], profile[i + 1][1], profile[i][0], profile[i + 1][0]);
      // The radius an octagon this shape needs to reach the point.
      const back = local.z / HOODIE_DEPTH;
      let out = 0;
      for (let k = 0; k < 4; k++) out = Math.max(out, Math.abs(local.x * Math.cos((k * Math.PI) / 4) + back * Math.sin((k * Math.PI) / 4)));
      out /= Math.cos(Math.PI / 8);
      const need = radius + room / (HOODIE_DEPTH * Math.cos(Math.PI / 8));
      if (out >= need) return;
      if (out < 1e-6) local.set(0, local.y, need * Math.cos(Math.PI / 8) * HOODIE_DEPTH);
      else local.set((local.x * need) / out, local.y, (local.z * need) / out);
      p.copy(frame.localToWorld(local));
    };
    const capsule = (a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number) => (p: THREE.Vector3) => {
      const ab = bodyD.subVectors(b, a);
      const t = THREE.MathUtils.clamp(bodyE.subVectors(p, a).dot(ab) / ab.lengthSq(), 0, 1);
      const near = bodyE.copy(a).addScaledVector(ab, t);
      const r = THREE.MathUtils.lerp(r0, r1, t);
      const away = bodyF.subVectors(p, near);
      const d = away.length();
      if (d >= r) return;
      if (d < 1e-6) away.set(0, 0, 1);
      p.copy(near).addScaledVector(away.normalize(), r);
    };
    // The kangaroo pocket (see buildTorso): over its face, in front of it.
    const pocket = (p: THREE.Vector3) => {
      const local = this.torso.worldToLocal(bodyL.copy(p));
      if (Math.abs(local.x) > POCKET.halfWidth || local.y < POCKET.bottom || local.y > POCKET.top || local.z < 0) return;
      if (local.z >= POCKET.front + NOODLE_ON_FABRIC) return;
      local.z = POCKET.front + NOODLE_ON_FABRIC;
      p.copy(this.torso.localToWorld(local));
    };
    const solids = [
      // The hem and belly (in the body below the ribs) and the chest, as buildTorso lathes them.
      tube(this.torso, [[HEM.rest.bottom, -0.2], [HEM.rest.top, BELLY.bottom], [BELLY.rest.top, BELLY.top], [0.28, 0.2], [0.274, CHEST_Y]], NOODLE_ON_FABRIC),
      tube(this.chest, [[0.266, -0.07], [0.274, 0], [0.268, 0.04], [0.26, 0.16], [0.254, 0.22], [0.228, 0.28], [0.18, 0.32]], NOODLE_ON_FABRIC),
      pocket,
    ];
    for (const l of [this.frontLeg, this.backLeg]) {
      const hip = l.thigh.getWorldPosition(new THREE.Vector3());
      const knee = l.thigh.localToWorld(new THREE.Vector3(0, -THIGH, 0));
      solids.push(capsule(hip, knee, 0.125, 0.165));
      const puff = l.shin.scale.x;
      solids.push(capsule(l.shin.getWorldPosition(new THREE.Vector3()), l.shin.localToWorld(new THREE.Vector3(0, -(SHIN - 0.13), 0)), 0.165 * puff, 0.172 * puff));
    }
    return solids;
  }

  /** Drapes the bottom of the hoodie over the tops of the legs (see Drape). After the swings. */
  private fitHoodie(dt: number): void {
    // The hem's swung since the rig's matrices were last brought up to date.
    this.waist.updateMatrixWorld(true);
    const legs = this.legTops();
    this.belly.fit(legs, dt);
    this.hem.fit(legs, dt);
  }

  /**
   * How hard the keys are knocking together: each key's swing changing speed is a knock on the
   * next. Read after the cloth moves; 0 when the keys aren't worn.
   */
  private measureJingle(dt: number): void {
    if (!this.extraShapes.get('chain')?.visible || dt <= 0) {
      this.keysJingle = 0;
      return;
    }
    let knock = 0;
    this.keySwings.forEach((swing, i) => {
      knock += Math.abs(swing.speed - this.keySpeeds[i]) / dt;
      this.keySpeeds[i] = swing.speed;
    });
    this.keysJingle = Math.min(1, knock / JINGLE_FULL);
  }

  /**
   * Lays the cape's sheet along its skeleton: a row of points across it at each joint, found
   * where the swinging pivots put them (its edges wrapped forward round the body, soft folds
   * across it), joined by a smooth curve down each column, so it bends as one piece of cloth
   * rather than a stack of boards.
   */
  private drapeCape(): void {
    const cape = this.capeCloth.parent;
    if (!cape || !cape.visible && this.capeCloth.geometry.getAttribute('position')) return;
    cape.updateMatrixWorld(true);
    capeToLocal.copy(cape.matrixWorld).invert();
    // Joint i (the top of every segment, then the bottom of the last), at u from -1 (one edge) to 1.
    const bones = this.capeBones;
    for (let c = 0; c < CAPE_COLUMNS; c++) {
      const u = (c / (CAPE_COLUMNS - 1)) * 2 - 1;
      for (let i = 0; i <= CAPE_SEGMENTS; i++) {
        const pivot = bones[Math.min(i, bones.length - 1)];
        const fold = Math.cos(u * Math.PI * 2.5) * capeFold(i);
        capeJoints[c * (CAPE_SEGMENTS + 1) + i].set((u * capeWidth(i)) / 2, i < bones.length ? 0 : -CAPE_SEGMENT, u * u * capeWrap(i) + fold).applyMatrix4(pivot.matrixWorld).applyMatrix4(capeToLocal);
      }
    }
    const rows = CAPE_SEGMENTS * CAPE_ROWS + 1;
    const g = this.capeCloth.geometry;
    let positions = g.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!positions) {
      positions = new THREE.BufferAttribute(new Float32Array(rows * CAPE_COLUMNS * 3), 3);
      positions.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('position', positions);
      const index: number[] = [];
      for (let k = 0; k < rows - 1; k++) {
        for (let c = 0; c < CAPE_COLUMNS - 1; c++) {
          const a = k * CAPE_COLUMNS + c;
          const b = a + CAPE_COLUMNS;
          index.push(a, b, a + 1, a + 1, b, b + 1);
        }
      }
      g.setIndex(index);
    }
    // Down each column, a smooth (Catmull-Rom) curve through its joints, sampled evenly by joint so
    // the rows line up across the columns; the ends carried on straight past the first and last.
    const out = positions.array as Float32Array;
    for (let c = 0; c < CAPE_COLUMNS; c++) {
      const j0 = c * (CAPE_SEGMENTS + 1);
      for (let k = 0; k < rows; k++) {
        const s = Math.min(Math.floor(k / CAPE_ROWS), CAPE_SEGMENTS - 1);
        const t = k / CAPE_ROWS - s;
        const p1 = capeJoints[j0 + s];
        const p2 = capeJoints[j0 + s + 1];
        const p0 = s > 0 ? capeJoints[j0 + s - 1] : capeEnd.copy(p1).multiplyScalar(2).sub(p2);
        const p3 = s < CAPE_SEGMENTS - 1 ? capeJoints[j0 + s + 2] : capeEnd2.copy(p2).multiplyScalar(2).sub(p1);
        const t2 = t * t;
        const t3 = t2 * t;
        const o = (k * CAPE_COLUMNS + c) * 3;
        for (let n = 0; n < 3; n++) {
          const axis = CAPE_AXES[n];
          const a = p0[axis];
          const b = p1[axis];
          const d = p2[axis];
          const e = p3[axis];
          out[o + n] = 0.5 * (2 * b + (d - a) * t + (2 * a - 5 * b + 4 * d - e) * t2 + (3 * b - a - 3 * d + e) * t3);
        }
      }
    }
    positions.needsUpdate = true;
    g.computeVertexNormals();
  }

  /** Clothes back at rest, for a respawn or anything else that jumps the rider somewhere new. */
  resetCloth(): void {
    for (const swing of this.swings) swing.reset();
    this.billow.reset();
    this.belly.reset();
    this.hem.reset();
  }

  /** Snowboard or skateboard: swaps the board, and puts on goggles, mittens and boots. */
  /**
   * Drops the board getting into no clip mode: a copy of it falls from where it is under the
   * feet, tumbling a little, to lie on the ground; the rider's own board is put away.
   */
  dropBoard(): void {
    this.root.updateMatrixWorld(true);
    const deck = this.snowboard ? this.snowDeck : this.skateDeck;
    deck.getWorldPosition(this.droppedBoard.position);
    deck.getWorldQuaternion(this.droppedBoard.quaternion);
    this.droppedSkate.visible = !this.snowboard;
    this.droppedSnow.visible = this.snowboard;
    this.droppedBoard.visible = true;
    this.dropVel.set(0, 1.2, 0);
    this.dropSpin.set((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 6);
    this.dropRest = false;
    this.board.visible = false;
  }

  /** The dropped board falling, to lie flat on `ground` (its height there). */
  stepDroppedBoard(ground: number, dt: number): void {
    if (!this.droppedBoard.visible || this.dropRest) return;
    const b = this.droppedBoard;
    this.dropVel.y -= 12.5 * dt;
    b.position.addScaledVector(this.dropVel, dt);
    const spin = this.dropSpin.length();
    if (spin > 0) b.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(this.dropSpin.clone().divideScalar(spin), spin * dt));
    // Lying on the ground: wheels (or base) down, a little bounce, then still.
    if (b.position.y <= ground + 0.02) {
      b.position.y = ground + 0.02;
      const yaw = new THREE.Euler().setFromQuaternion(b.quaternion, 'YXZ').y;
      b.quaternion.slerp(new THREE.Quaternion().setFromAxisAngle(UP, yaw), 0.5);
      if (this.dropVel.y < -1.5) {
        this.dropVel.y *= -0.3;
        this.dropSpin.multiplyScalar(0.3);
      } else {
        b.quaternion.setFromAxisAngle(UP, yaw);
        this.dropRest = true;
      }
    }
  }

  /** Back on the board: the dropped one's gone. */
  pickUpBoard(): void {
    this.droppedBoard.visible = false;
    this.board.visible = true;
  }

  /**
   * Floating in no clip mode (see NoClip): no board, arms out, legs hanging loose, a slow bob,
   * the whole body leaning into the way you fly, more the faster, clothes drifting as in the air.
   */
  updateFloating(f: NoClip, dt: number): void {
    const lerp = THREE.MathUtils.lerp;
    this.board.visible = false;
    // (Off the board: no bail going on.)
    if (this.ragdoll.active || this.getUp < GET_UP) this.clearBail();
    const speed = Math.hypot(f.vel.x, f.vel.z);
    const lean = Math.min(1, speed / 30);
    const bob = Math.sin(f.time * 2.2) * 0.07;
    this.root.position.copy(f.pos).add(new THREE.Vector3(0, bob - 0.75, 0));
    // Facing the way you fly, tipped forward into it (like flying), rising or sinking tips it too.
    const yaw = Math.atan2(f.forward.x, f.forward.z);
    const climb = THREE.MathUtils.clamp(f.vel.y / 20, -0.5, 0.5);
    this.root.quaternion.setFromEuler(new THREE.Euler(lean * 0.9 - climb * 0.6, yaw, 0, 'YXZ'));
    this.root.scale.set(1, 1, 1);
    this.body.rotation.set(0, 0, 0);
    this.body.position.set(0, 0, 0);
    this.airBlend = 1;
    this.pushBlend = 0;
    this.setupBlend = 0;
    for (const key in this.poseVel) this.poseVel[key as PoseScalar] = 0;

    const p = this.pose;
    const k = (rate: number) => 1 - Math.exp(-rate * dt);
    const body = k(6);
    const limbs = k(6);
    const sway = Math.sin(f.time * 1.7);
    p.hipHeight += (0.82 - p.hipHeight) * body;
    p.hipX += (0 - p.hipX) * body;
    p.hipZ += (0 - p.hipZ) * body;
    p.hipYaw += (sway * 0.06 - p.hipYaw) * body;
    p.torsoYaw += (-sway * 0.05 - p.torsoYaw) * body;
    p.torsoFold += (0.05 - p.torsoFold) * body;
    p.torsoSide += (0 - p.torsoSide) * body;
    // Arms out to the sides, floating, swept back as you speed up.
    p.frontArmX += (lerp(0.1, -0.6, lean) + sway * 0.12 - p.frontArmX) * limbs;
    p.frontArmZ += (lerp(1.25, 0.7, lean) - p.frontArmZ) * limbs;
    p.backArmX += (lerp(0.1, -0.6, lean) - sway * 0.12 - p.backArmX) * limbs;
    p.backArmZ += (lerp(-1.25, -0.7, lean) - p.backArmZ) * limbs;
    // Head up, looking where you're going however far you lean.
    p.headYaw += (0 - p.headYaw) * k(6);
    p.headPitch += (-lean * 0.7 - p.headPitch) * k(6);
    p.frontYaw += (0.1 - p.frontYaw) * body;
    p.backYaw += (-0.1 - p.backYaw) * body;
    // Legs hanging loose, one a touch behind the other, trailing back with speed.
    p.front.lerp(new THREE.Vector3(HIP_WIDTH + 0.02, 0.06 + sway * 0.03, 0.04 - lean * 0.25), k(8));
    p.back.lerp(new THREE.Vector3(-HIP_WIDTH - 0.02, 0.14 - sway * 0.03, -0.1 - lean * 0.3), k(8));
    p.frontKnee.lerp(new THREE.Vector3(0, 0, 1), body);
    p.backKnee.lerp(new THREE.Vector3(0, 0, 1), body);
    p.carve = 0;

    this.hips.position.set(p.hipX, p.hipHeight, p.hipZ);
    this.hips.rotation.set(0, p.hipYaw, 0);
    this.torso.position.set(0, 0.04, 0);
    this.torso.rotation.set(p.torsoFold, p.torsoYaw, p.torsoSide, 'YXZ');
    this.bendChest(0.05, dt);
    this.head.rotation.set(p.headPitch - this.chestFold * 0.8, p.headYaw - (p.hipYaw + p.torsoYaw), 0, 'YXZ');
    this.frontArm.pivot.rotation.set(p.frontArmX, 0, p.frontArmZ);
    this.backArm.pivot.rotation.set(p.backArmX, 0, p.backArmZ);
    this.elbowBend += (0.25 - this.elbowBend) * Math.min(1, dt * 6);
    this.frontArm.elbow.rotation.set(-this.elbowBend, 0, 0);
    this.backArm.elbow.rotation.set(-this.elbowBend, 0, 0);
    const hipY = p.hipHeight - 0.02;
    const cos = Math.cos(p.hipYaw);
    const sin = Math.sin(p.hipYaw);
    solveLeg(this.frontLeg, new THREE.Vector3(p.hipX + HIP_WIDTH * cos, hipY, p.hipZ - HIP_WIDTH * sin), p.front, p.frontKnee);
    solveLeg(this.backLeg, new THREE.Vector3(p.hipX - HIP_WIDTH * cos, hipY, p.hipZ + HIP_WIDTH * sin), p.back, p.backKnee);
    // Toes pointing down, hanging.
    this.frontLeg.shoe.rotation.set(0.5, p.frontYaw, 0, 'YXZ');
    this.backLeg.shoe.rotation.set(0.6, p.backYaw, 0, 'YXZ');
    this.moveCloth(1, dt);
  }

  /**
   * Casts a spell: the leading arm (the front one, whichever stance: riding switch or fakie that's
   * the tail's) snaps straight out toward `dir` (world), holds a moment and drops back. Returns
   * where the hand ends up, for the spell to start from.
   */
  cast(dir: THREE.Vector3): THREE.Vector3 {
    this.castAim.copy(dir).normalize();
    this.castTime = 0;
    this.castArm = this.riding < 0 ? this.backArm : this.frontArm;
    const shoulder = this.castArm.pivot.getWorldPosition(new THREE.Vector3());
    const size = this.castArm.pivot.getWorldScale(new THREE.Vector3()).y;
    return shoulder.addScaledVector(this.castAim, (UPPER_ARM + FOREARM + 0.12) * size);
  }

  /** The arm that's casting: the leading one when the cast began (see cast). */
  private castArm = this.frontArm;

  /** The casting arm out along castAim, on top of the pose: quickly out, held, then eased back. */
  private reachForCast(dt: number): void {
    this.castTime += dt;
    const t = this.castTime;
    const blend = t < 0.06 ? t / 0.06 : t < 0.22 ? 1 : Math.max(0, 1 - (t - 0.22) / 0.3);
    if (blend <= 0) return;
    const arm = this.castArm;
    this.root.updateMatrixWorld(true);
    const shoulder = arm.pivot.getWorldPosition(new THREE.Vector3());
    // Through world points, so a goofy (mirrored) rider aims true too.
    const reach = arm.pivot.parent!.worldToLocal(shoulder.add(this.castAim)).sub(arm.pivot.position).normalize();
    arm.pivot.quaternion.slerp(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), reach), blend);
    arm.elbow.rotation.x *= 1 - blend;
  }

  /** Points the grabbing arm's hand at its hold on the board edge. */
  private reachForGrab(): void {
    this.frontArm.pivot.scale.set(1, 1, 1);
    this.backArm.pivot.scale.set(1, 1, 1);
    if (!this.lastGrab || this.grabBlend < 0.01) return;
    const spec = GRABS[this.lastGrab];
    const deck = this.snowboard ? this.snowDeck : this.skateDeck;
    const halfLength = this.snowboard ? SNOWBOARD.length / 2 : 0.4;
    const halfWidth = this.snowboard ? SNOWBOARD.width / 2 : BOARD_WIDTH / 2;
    this.root.updateMatrixWorld(true);
    const holds: ['front' | 'back', number, number][] = [[spec.hand, spec.along, spec.edge]];
    if (this.lastGrab === 'Double Grab') holds.push(['front', DOUBLE_GRAB_FRONT.along, DOUBLE_GRAB_FRONT.edge]);
    for (const [hand, along, edge] of holds) {
      const hold = deck.localToWorld(new THREE.Vector3(along * halfLength, 0.1, edge * (halfWidth + 0.02)));
      const arm = (hand === 'front' ? this.frontArm : this.backArm).pivot;
      const reach = arm.parent!.worldToLocal(hold).sub(arm.position);
      const aim = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), reach.clone().normalize());
      arm.quaternion.slerp(aim, this.grabBlend);
      // The last few centimetres: a touch of stretch in the sleeve so the mitten meets the edge.
      const stretch = THREE.MathUtils.clamp(reach.length() / GRAB_ARM, 1, 1.15);
      arm.scale.set(1, THREE.MathUtils.lerp(1, stretch, this.grabBlend), 1);
    }
  }

  /** Bends the snowboard (and its bindings with it) for a butter. */
  private bendSnowboard(butter: number, bow = 0): void {
    // (Nothing redone for a change too small to see: a few millimetres at the tips.)
    if (Math.abs(butter - this.bent) < BEND_STEP && Math.abs(bow - this.bowed) < BEND_STEP) return;
    this.bent = butter;
    this.bowed = bow;
    this.snowDeck.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const p = o.geometry.getAttribute('position') as THREE.BufferAttribute;
      let rest = this.snowRest.get(p);
      if (!rest) {
        rest = new Float32Array(p.count);
        for (let i = 0; i < p.count; i++) rest[i] = p.getY(i);
        this.snowRest.set(p, rest);
        // Bounds once, big enough for it bent as far as it goes, so they needn't be worked out again every bend.
        o.geometry.computeBoundingSphere();
        o.geometry.boundingSphere!.radius += BEND_REACH;
      }
      for (let i = 0; i < p.count; i++) {
        const x = o.position.x + p.getX(i);
        p.setY(i, rest[i] + butterLift(x, butter) + bowLift(x, bow));
      }
      p.needsUpdate = true;
    });
  }

  setSnowboard(on: boolean): void {
    this.snowboard = on;
    this.skateDeck.visible = !on;
    this.snowDeck.visible = on;
    for (const g of this.snowGear) g.visible = on;
    this.glasses.visible = this.shadesOn && !on;
    this.displaySkate.visible = !on;
    this.displaySnow.visible = on;
  }

  /** Moves one part of the shown pose toward `target` on a spring, carrying its speed from frame to frame. */
  private spring(key: PoseScalar, target: number, spec: SpringSpec, dt: number): void {
    const w = 2 * Math.PI * spec.hz;
    const steps = Math.max(1, Math.ceil(dt / SPRING_STEP));
    const h = dt / steps;
    let x = this.pose[key];
    let v = this.poseVel[key];
    for (let i = 0; i < steps; i++) {
      v += (w * w * (target - x) - 2 * spec.damping * w * v) * h;
      x += v * h;
    }
    this.pose[key] = x;
    this.poseVel[key] = v;
  }

  /**
   * Bends the chest toward `target` (radians forward) on a soft spring, so it trails the
   * body a touch and gives a little past the mark on a landing before settling back.
   */
  private bendChest(target: number, dt: number): void {
    const step = Math.min(dt, 1 / 30);
    this.chestVel += ((target - this.chestFold) * 110 - this.chestVel * 14) * step;
    this.chestFold += this.chestVel * step;
    this.chestFold = Math.max(-0.1, Math.min(0.7, this.chestFold));
    this.chest.rotation.set(this.chestFold, 0, 0);
  }

  /**
   * The ember flickers, and banking a combo worth `PUFF_POINTS` or more breathes a little
   * cloud of pixel smoke out of the mouth, left hanging in the air as the rider rolls on.
   */
  private smoke(s: Skater, dt: number): void {
    this.smokeTime += dt;
    const flicker = 0.5 + 0.5 * Math.sin(this.smokeTime * 11) * Math.sin(this.smokeTime * 3.7);
    (this.ember.material as THREE.MeshBasicMaterial).color.setHex(flicker > 0.6 ? COLORS.emberHot : COLORS.ember);
    const message = s.score.message;
    if (message !== this.lastMessage && message?.kind === 'land' && message.points >= PUFF_POINTS && this.exhaleTime > EXHALE_REST) this.exhaleTime = 0;
    this.lastMessage = message;
    if (s.mode === 'bail') this.exhaleTime = Math.max(this.exhaleTime, EXHALE_TIME);
    this.exhaleTime += dt;
    if (this.smokeId !== 'none' && this.exhaleTime < EXHALE_TIME && Math.random() < dt * 22) {
      this.root.updateMatrixWorld(true);
      const lips = this.head.localToWorld(new THREE.Vector3(0, 0.1, 0.16));
      const big = this.smokeId === 'joint';
      const ahead = this.head.localToWorld(new THREE.Vector3(0, 0.25, 0.6)).sub(lips).normalize().multiplyScalar(big ? 0.11 : 0.18);
      this.puff(lips, ahead, 1, EXHALE_SMOKE * (big ? 1.5 : 1));
    }
    this.stepPuffs(dt);
  }

  /** Lets off up to `count` smoke cubes at `at` (in the world), drifting off at about `vel`, `scale` times the usual size. */
  private puff(at: THREE.Vector3, vel: THREE.Vector3, count: number, scale = 1): void {
    let spawned = 0;
    for (const puff of this.puffs) {
      if (puff.age < puff.life) continue;
      puff.mesh.position.copy(at).add(new THREE.Vector3((Math.random() - 0.5) * 0.03, Math.random() * 0.03, (Math.random() - 0.5) * 0.03));
      puff.vel.copy(vel).add(new THREE.Vector3((Math.random() - 0.5) * 0.1, Math.random() * 0.14, (Math.random() - 0.5) * 0.1));
      puff.age = 0;
      puff.life = 1.1 + Math.random() * 0.8;
      puff.size = (0.018 + Math.random() * 0.014) * scale;
      puff.mesh.visible = true;
      if (++spawned >= count) break;
    }
  }

  /** Every smoke cube out in the world gone at once (a rider taken away: see npc/bots.ts). */
  clearSmoke(): void {
    for (const puff of this.puffs) {
      puff.age = puff.life;
      puff.mesh.visible = false;
    }
  }

  /** The smoke cubes drift on, swell, and pop away. */
  private stepPuffs(dt: number): void {
    for (const puff of this.puffs) {
      if (puff.age >= puff.life) {
        puff.mesh.visible = false;
        continue;
      }
      puff.age += dt;
      const t = Math.min(1, puff.age / puff.life);
      puff.vel.multiplyScalar(Math.exp(-0.6 * dt));
      puff.mesh.position.addScaledVector(puff.vel, dt);
      // Swells as it spreads, then shrinks to nothing: pixel smoke doesn't fade, it pops away.
      const size = puff.size * (1 + t * 1.2) * Math.min(1, (1 - t) * 3);
      puff.mesh.scale.setScalar(Math.max(0.001, size));
    }
  }

  /** Restarts the flick or scoop footwork whenever a flip or shove starts, or another is added mid-air. */
  private trackFootwork(s: Skater, dt: number): void {
    this.flickTimer += dt;
    this.scoopTimer += dt;
    const m = s.trickMotion;
    const last = this.lastMotion;
    if (!m) {
      last.id = null;
      return;
    }
    const fresh = m.id !== last.id;
    if (m.flip !== 0 && (fresh || m.flip !== last.flip || m.flipTarget !== last.flipTarget)) {
      this.flickTimer = 0;
      // Only a shove still turning in this trick flips the foot; a board left turned round
      // by an earlier shove already has its roll turned back.
      this.flickFacing = Math.cos(s.trickRotation().yaw - (s.boardReversed ? Math.PI : 0)) < 0 ? -1 : 1;
    }
    if (m.shove !== 0 && (fresh || m.shove !== last.shove || m.shoveTarget !== last.shoveTarget)) this.scoopTimer = 0;
    Object.assign(last, m);
  }

  addTo(scene: THREE.Scene): void {
    scene.add(this.root);
    // Smoke lives in the world, so it hangs where it was puffed and the rider rolls away from it.
    const material = new THREE.MeshBasicMaterial({ color: this.smokeId === 'joint' ? COLORS.jointSmoke : COLORS.smoke });
    this.puffMaterial = material;
    const cube = new THREE.BoxGeometry(1, 1, 1);
    for (let i = 0; i < SMOKE_CUBES; i++) {
      const mesh = new THREE.Mesh(cube, material);
      mesh.visible = false;
      scene.add(mesh);
      this.puffs.push({ mesh, vel: new THREE.Vector3(), age: 0, life: 0, size: 0 });
    }
  }

  /** Light-up wheels on or off (see lightWheels), in the wheels' colour. */
  private wearGlow(wheels: GearItem): void {
    this.wheelGlow = wheels.glow === 'move';
    this.glowLevel = -1;
    for (const part of ['wheel', 'binding'] as const) this.gearMaterials.get(part)?.forEach((m) => m.emissive.setHex(this.wheelGlow ? wheels.color : 0));
    if (this.wheelGlow && this.lightWheels && !this.wheelLights.length) {
      // One at each wheel, just off the ground and a little out past it (where it shows round the deck).
      for (const x of [-TRUCK_X, TRUCK_X]) {
        for (const z of [-1, 1]) {
          const light = new THREE.PointLight(wheels.color, 0, WHEEL_LIGHT.distance, WHEEL_LIGHT.decay);
          light.position.set(x, WHEEL_LIGHT.height, z * (WHEEL_Z + WHEEL_LIGHT.out));
          this.board.add(light);
          this.wheelLights.push(light);
        }
      }
    }
    for (const light of this.wheelLights) {
      light.color.setHex(wheels.color);
      // (Hidden, not just dimmed, while they're off: no light to work out for every surface.)
      light.visible = this.wheelGlow;
    }
    if (!this.wheelGlow) this.gearMaterials.get('wheel')?.forEach((m) => (m.emissiveIntensity = 1));
  }

  /** Light-up wheels: brighter with speed (a glow even standing still), eased so it doesn't flicker. */
  private glowWheels(speed: number, dt: number): void {
    const target = Math.min(1, speed / WHEEL_LIGHT.fullAt);
    const level = this.glowLevel < 0 ? target : this.glowLevel + (target - this.glowLevel) * Math.min(1, dt * 6);
    // Only touched when it's changed enough to see.
    if (Math.abs(level - this.glowLevel) < 0.01) return;
    this.glowLevel = level;
    const intensity = WHEEL_LIGHT.idle + (1 - WHEEL_LIGHT.idle) * level;
    for (const part of ['wheel', 'binding'] as const) this.gearMaterials.get(part)?.forEach((m) => (m.emissiveIntensity = intensity * WHEEL_LIGHT.glow));
    for (const light of this.wheelLights) light.intensity = WHEEL_LIGHT.light * level;
  }

  /** The JETPACK's flames: lit while it fires, stretching and flickering, shrinking out when it stops. */
  private burnJet(firing: boolean, dt: number): void {
    this.jetTime += dt;
    const worn = !!this.extraShapes.get('jetpack')?.visible;
    this.jetFlames.forEach((flame, i) => {
      const was = flame.visible ? flame.scale.y : 0;
      const want = firing && worn ? 1 + 0.25 * Math.sin(this.jetTime * 47 + i * 2.1) + 0.15 * Math.sin(this.jetTime * 83 + i) : 0;
      const grow = THREE.MathUtils.lerp(was, want, 1 - Math.exp(-dt * (want > was ? 30 : 14)));
      flame.visible = grow > 0.05;
      flame.scale.set(0.8 + 0.2 * Math.min(1, grow), grow, 0.8 + 0.2 * Math.min(1, grow));
    });
  }

  update(s: Skater, dt: number): void {
    if (this.wheelGlow) this.glowWheels(s.speed, dt);
    // On the ground they roll with the board; off it they coast down.
    this.wheelRate = s.mode === 'ground' ? (s.vel.dot(s.forward) / WHEEL_R) * (s.boardReversed ? -1 : 1) : this.wheelRate * Math.exp(-dt * WHEEL_COAST);
    this.wheelAngle = (this.wheelAngle - this.wheelRate * dt) % (Math.PI * 2);
    for (const wheel of this.wheels) wheel.rotation.z = this.wheelAngle;
    this.burnJet(s.jetThrust > 0, dt);
    const lerp = THREE.MathUtils.lerp;
    this.board.visible = true;
    // Orient the whole rig from the skater's board basis.
    this.side.crossVectors(s.forward, s.up).normalize();
    const up = new THREE.Vector3().crossVectors(this.side, s.forward).normalize();
    this.basis.makeBasis(s.forward, up, this.side);
    this.root.quaternion.setFromRotationMatrix(this.basis);
    this.root.position.copy(s.pos);
    // On a wall the physics holds the rider's middle a collision radius off the face: draw the rig
    // in against it so the wheels nearest it (bottoms and outer edges) roll on it, not in the air.
    // The face is the way the board's tipped over (up leans out of it).
    let wallIn = 0;
    if (s.wall && Math.hypot(up.x, up.z) > 0.1) {
      const n = this.wallOut.set(up.x, 0, up.z).normalize();
      const un = up.dot(n);
      const fn = Math.abs(s.forward.dot(n));
      const sn = Math.abs(this.side.dot(n));
      const nearest = WHEEL_R * un - TRUCK_X * fn - WHEEL_Z * sn - WHEEL_R * Math.hypot(un, fn) - WHEEL_HALF * sn;
      wallIn = Math.max(0, RADIUS + nearest);
    }
    this.wallIn += (wallIn - this.wallIn) * Math.min(1, dt * 40);
    this.root.position.addScaledVector(this.wallOut, -this.wallIn);
    this.root.scale.set(1, 1, this.goofy ? -1 : 1);
    if (this.snowboard) {
      // On the snow rather than up on trucks.
      this.root.position.addScaledVector(up, -(s.grind ? SNOWBOARD_GRIND_DROP : SNOWBOARD_DROP));
      // Pre-loading a flip: the rider rocks the board up on an edge (or onto the nose or tail)
      // the other way to the flip coming, winding up for it. It pivots on
      // the board, so it stays on the snow, and unwinds into the flip in the air.
      if (s.preloadLean.x !== 0 || s.preloadLean.y !== 0) {
        this.root.quaternion.multiply(turnQ.setFromAxisAngle(X_AXIS, s.preloadLean.x * PRE_LEAN));
        // Only a little onto the nose or tail, so loading a flip doesn't look like a butter.
        this.root.quaternion.multiply(turnQ.setFromAxisAngle(Z_AXIS, -s.preloadLean.y * PRE_LEAN * 0.35));
      }
    }
    // Body flips (a snowboard's, or a skater's holding a grab) turn rider and board together about
    // the rider's middle: across the board over the nose or tail, along it over either side.
    if (s.bodyFlip !== 0 || s.bodyRoll !== 0) {
      const before = turnV.copy(BODY_MIDDLE).applyQuaternion(this.root.quaternion);
      this.root.quaternion.multiply(turnQ.setFromAxisAngle(X_AXIS, s.bodyRoll));
      this.root.quaternion.multiply(turnQ.setFromAxisAngle(Z_AXIS, s.bodyFlip));
      const after = turnW.copy(BODY_MIDDLE).applyQuaternion(this.root.quaternion);
      this.root.position.add(before).sub(after);
    }
    // The rig is drawn in the rider's own frame, mirrored for goofy, but the physics' lean
    // and grind balance are left/right in the world. Mirror them once here so a goofy rider
    // leans into turns and balances the right way, exactly as a regular one does.
    const stance = this.goofy ? -1 : 1;
    const lean = s.lean * stance;
    const balance = (s.grind?.balance ?? 0) * stance;
    const manualBalance = s.manualBalance * stance;

    const along = s.vel.dot(s.forward);
    if (Math.abs(along) > 0.5) this.riding = Math.sign(along);
    const ease = (from: number, to: number, rate: number) => from + (to - from) * Math.min(1, dt * rate);
    this.airBlend = ease(this.airBlend, s.mode === 'air' ? 1 : 0, s.mode === 'air' ? 10 : 14);
    this.pushBlend = ease(this.pushBlend, s.pushPhase > 0 && s.mode === 'ground' ? 1 : 0, 12);
    if (s.setup) this.setupFamily = s.setup;
    this.setupBlend = ease(this.setupBlend, s.setup ? 1 : 0, s.setup ? 12 : 7);
    // Landing, the knees give and the hips sink (see Skater.landing), as deep as loading an ollie for a big drop.
    const landing = s.landing;
    const crouch = Math.max(s.crouch, landing * 0.95);
    const bailing = s.mode === 'bail';

    // Board: tricks, grind stance.
    const { roll, yaw, wrap = 0, pace = 0.5 } = s.trickRotation();
    // Positive pitch lifts the nose: tail down for 5-0s, nose down for nose tricks,
    // nose poked up when boning an ollie.
    // Boned: nose pressed down (front foot pushed up), or lifted when the stick is pulled down.
    let pitch = -s.tweak * 0.45;
    // A grab pulls the board up to the hand (see GRAB_POSE).
    // On the ground, a hand set on the board for a boneless or fastplant (see Skater.handOnBoard).
    const handDown = s.handOnBoard;
    if (s.grab) this.lastGrab = s.grab;
    else if (handDown) this.lastGrab = handDown === 'front' ? 'Melon' : 'Indy';
    const holding = !!s.grab || !!handDown;
    this.grabBlend = ease(this.grabBlend, holding ? 1 : 0, holding ? 14 : 9);
    // The board's only hauled about in the air; on the ground the hand just holds it where it is.
    const grabPose = this.lastGrab && this.grabBlend > 0.001 && !s.grind && s.mode !== 'ground' ? GRAB_POSE[this.lastGrab] : null;
    const gb = grabPose ? this.grabBlend : 0;
    if (grabPose) pitch += grabPose.board.pitch * gb;
    // A foot plant (see Skater.plant): stepped off at the pop and back on as it comes up. The planted
    // foot is off the board from just after the pop until about 0.4 s in.
    const plantT = s.plant && Number.isFinite(s.popTime) ? s.popTime : Infinity;
    const plantEnv = plantT < 0.06 ? plantT / 0.06 : 1 - THREE.MathUtils.smoothstep(plantT, 0.18, 0.42);
    // A no comply's tail popped by the back foot alone: the board swings up nose first along the
    // back leg, pivoting off the tail under the back foot (see noComplyLift).
    const noComply = s.plant === 'No Comply' ? NO_COMPLY_PITCH * plantEnv : 0;
    pitch += noComply;
    // The pop: the tail (or nose) slams down and strikes the ground while the rider springs off
    // it, then the front foot drags the board up level. `strike` is how much it's on the ground.
    const popEnd = this.setupFamily === 'ollie' ? 1 : -1;
    let strike = 0;
    if (s.mode === 'air' && Number.isFinite(s.popTime) && !this.snowboard) {
      if (s.popTime < this.lastPopTime) this.popGround = s.pos.y - s.vel.y * (s.popTime + 1 / 120);
      strike = Math.min(1, s.popTime / 0.025) * (1 - THREE.MathUtils.smoothstep(s.popTime, POP_STRIKE, POP_STRIKE + 0.09));
      const snap = Math.max(0, 1 - s.popTime / 0.22);
      pitch += popEnd * lerp(0.42 * snap * snap, POP_STRIKE_ANGLE, strike);
    }
    this.lastPopTime = s.mode === 'air' ? s.popTime : Infinity;
    // Manuals ride up on the back wheels (nose up), nose manuals on the front.
    if (s.manualPitch > 0.01) pitch = -s.manualEnd * s.manualPitch * MANUAL_TIP;
    // Grinds carry their own pitch, worked with the feet (a crooked sits nose pressed down).
    // Coming off one, the board eases back level instead of snapping (a stood-up blunt most of all).
    const unwind = Math.exp(-dt * 14);
    if (s.grind) pitch = this.grindPitch = s.grind.pitch;
    else pitch += this.grindPitch *= unwind;
    // (A goofy rider's rig is mirrored across the board, so its turn is too.)
    const boardTurn = s.grind ? s.grind.boardAngle * (this.goofy ? -1 : 1) : 0;
    const hingeTo = s.grind ? grindHinge(s.grind.name, s.grind.pitch, boardTurn) : 0;
    this.grindHinge += (hingeTo - this.grindHinge) * Math.min(1, dt * GRIND_HINGE_RATE);
    const crooked = s.grind?.name === 'Crooked Grind' || s.grind?.name === 'Overcrook';
    // The wheel on the side the pressed end points, whichever way the board's turned: the nose, or the
    // tail in a suski or salad (a crook the other way round).
    const tailPressed = s.grind?.name === 'Suski' || s.grind?.name === 'Salad';
    const pinchAngle = s.grind && HINGED.has(s.grind.name) && Number.isFinite(boardTurn) ? boardTurn : 0;
    let pinchTo = (tailPressed ? 1 : -1) * Math.sign(Math.sin(pinchAngle) * Math.cos(pinchAngle)) * (s.grind?.edge.kind === 'rail' ? GRIND_PINCH_Z : GRIND_PINCH_LIP);
    // A straight grind on a ledge or coping (a 50-50, 5-0 or nosegrind) is locked in: the board in
    // over the top, the hanger along the lip and only the outside wheel hanging off, its inside face
    // against the face, so the whole truck grinds it. On a rail a 5-0 or nosegrind is pinched like a crook, only straight:
    // carried just past the rail, the board's middle over the far side and the rail against the inside
    // of the wheel you came in on (the toe side of the truck coming backside, the heel side frontside).
    // (`over` is the ledge's top, or the rail's far side: across the board in the rider's own frame.)
    const far = s.grind?.over;
    const rail = s.grind?.edge.kind === 'rail';
    // (Rotating about up by +θ swings the nose toward -z: a cross lock's nose goes to the far side.)
    const farSide = far ? Math.sign(turnV.copy(far).applyQuaternion(turnQ.copy(this.root.quaternion).invert()).z * this.root.scale.z) || 1 : 1;
    if (s.grind && far && !this.snowboard && (rail ? RAIL_PINCHED.has(s.grind.name) : LOCKED_IN.has(s.grind.name))) pinchTo = -farSide * (rail ? GRIND_PINCH_Z : GRIND_PINCH_LIP);
    const crossTo = s.grind?.crossLock && rail && !this.snowboard ? -farSide * CROSS_LOCK_YAW : 0;
    this.crossYaw += (crossTo - this.crossYaw) * Math.min(1, dt * GRIND_HINGE_RATE);
    this.grindPinch += (pinchTo - this.grindPinch) * Math.min(1, dt * GRIND_HINGE_RATE);
    // The physics counts a kickflip's roll negative, and that's the way it's shown: the grip
    // turns toward the heels, the toe edge coming up and over (counterclockwise seen from
    // behind, riding regular); a heelflip turns toward the toes. A board left turned round by
    // a shove-it rolls about its own length the other way, so its roll is turned back: a
    // kickflip always goes toward the rider's heels.
    // Pitch tips the rider's front or back end (where the feet are, and what the physics
    // calls nose and tail) even when the board is turned round under them after a shove-it,
    // so it goes on first, then the board's own spin and flip.
    // Carving: the deck leans into the turn (toward the toes or heels), mirrored for goofy.
    const deckLean = s.mode === 'ground' ? lean * DECK_LEAN : 0;
    // A darkslide flips the board onto its grip (the way it was flicked); off it, the flip out's in
    // the trick itself, so it's gone at once.
    const dark = s.grind?.dark ? Math.PI * (s.grind.darkFlip || -1) : 0;
    this.darkRoll = dark === 0 ? 0 : this.darkRoll + (dark - this.darkRoll) * Math.min(1, dt * 18);
    // While the board turns it floats up under the tucked feet: quick up off the flick, and
    // stomped back down on the catch.
    // A snapped flick comes up high and spins true; a lazy one stays low and loose, steezed out.
    const steez = Math.max(0, Math.min(1, (pace - 0.6) / 0.4));
    const liftTo = s.mode === 'air' && !s.boardCaught ? FLIP_LIFT * (1 - FLIP_STEEZ_LOW * steez) : 0;
    this.flipLift = ease(this.flipLift, liftTo, liftTo > this.flipLift ? FLIP_LIFT_UP : FLIP_LIFT_DOWN);
    // Off its axis a little as it goes round, most at mid-flip, gone by the catch.
    const wobble = (this.flipLift / FLIP_LIFT) * (FLIP_CLEAN + (FLIP_STEEZ_LOOSE - FLIP_CLEAN) * steez);
    const nod = wobble * FLIP_WOBBLE_PITCH * Math.sin(roll + yaw);
    // The board's own pitch as it goes round (about its width, after the shove's turned it): a tre
    // (or a varial: the flip and the shove going the same way) is scooped, the tail kicked down and
    // back, the nose up, early on, level again by the catch.
    const shoveTo = Math.abs(s.trickMotion?.shoveTarget ?? 0) || Math.PI;
    // (Only this trick's own shove: a board already ridden turned round from an earlier one is
    // drawn a half turn round in `yaw` too, and a plain flip on it is no varial.)
    const shove = yaw - (s.boardReversed ? Math.PI : 0);
    const shoveDone = Math.min(1, Math.abs(shove) / shoveTo);
    const varial = s.mode === 'air' && !s.boardCaught && roll * shove > 1e-6;
    const ownPitch = varial ? FLIP_SCOOP_TILT * Math.sin(Math.PI * Math.pow(shoveDone, 0.6)) * (shoveTo > Math.PI ? 1 : 0.5) : 0;
    const swim = wobble * FLIP_WOBBLE_YAW * Math.sin(2 * roll);
    // An impossible: the whole board wrapped end over end round a foot (the back one, wrap positive,
    // the nose coming up and back over; or the front one), so the spin's turned about the middle of
    // that shoe's lace panel, where it stands now, rather than the board's middle. Off the shoe, the
    // grip stands out from that line far enough to clear the whole upper all the way round (it's
    // back down onto the sole as it comes level).
    // The line's along the shoe, turned WRAP_TILT away from the board's middle (the back foot's toes
    // toward the tail, the front foot's toward the nose).
    const foot = wrap > 0 ? this.pose.back : this.pose.front;
    const wrapTilt = wrap > 0 ? WRAP_TILT : -WRAP_TILT;
    const wrapLean = WRAP_LEAN;
    const wrapTurn = wrapQ.setFromAxisAngle(
      wrapLine.set(Math.sin(wrapTilt) * Math.cos(wrapLean), Math.sin(wrapLean), Math.cos(wrapTilt) * Math.cos(wrapLean)),
      wrap,
    );
    // Scooped round as it goes up, the way a tre's scooped, still about the same shoe.
    wrapTurn.premultiply(turnQ.setFromAxisAngle(UP, wrapScoop(wrap)));
    const pivot = wrapPivot.set(foot.x, WRAP_FOOT_Y, foot.z);
    // Turned about the pivot: where the spin's middle goes, and the grip stood off the shoe.
    const moved = wrapMoved.copy(pivot).negate().applyQuaternion(wrapTurn).add(pivot);
    moved.add(wrapOff.set(0, -WRAP_CLEAR * wrapEnvelope(wrap), 0).applyQuaternion(wrapTurn));
    moved.z += (WRAP_TOE_SLIDE * (1 - Math.cos(wrap))) / 2;
    this.boardSpin.position.set(moved.x, BOARD_SPIN_Y + moved.y, moved.z);
    this.boardSpin.quaternion
      .copy(wrapTurn)
      .multiply(turnQ.setFromAxisAngle(Z_AXIS, pitch + nod))
      .multiply(turnQ.setFromAxisAngle(X_AXIS, this.grindHinge))
      // A wiggled manual swivels the board a little under the feet, nose toward the sway.
      .multiply(turnQ.setFromAxisAngle(UP, yaw + swim - manualBalance * 0.18 + this.crossYaw))
      .multiply(turnQ.setFromAxisAngle(Z_AXIS, ownPitch))
      .multiply(turnQ.setFromAxisAngle(X_AXIS, (s.boardReversed ? -roll : roll) + deckLean + this.darkRoll));
    // Like a real truck, the lean turns each hanger on its kingpin: the front one steers into
    // the turn and the back one the other way, while the wheels stay flat on the ground.
    this.hangers.forEach((hanger, i) => {
      const steer = (i === 1 ? -1 : 1) * (deckLean / DECK_LEAN) * TRUCK_STEER;
      // Hinged in a dipped grind, the truck on the edge stays flat on it, the deck tipped down onto its wheel.
      const onEdge = i === ((crooked ? 1 : 0) ^ (s.boardReversed ? 1 : 0));
      const flat = onEdge ? THREE.MathUtils.clamp(this.grindHinge, -GRIND_WHEEL_ROOM, GRIND_WHEEL_ROOM) * (s.boardReversed ? 1 : -1) : 0;
      hanger.quaternion.setFromAxisAngle(X_AXIS, flat - deckLean).multiply(truckTurn.setFromAxisAngle(UP, steer));
    });
    const flipLift = this.flipLift;
    // Landing, the deck sinks onto its bushings with the knees.
    const squash = s.mode === 'ground' && !s.grind ? landing * LAND_SQUASH : 0;
    // Grinding, the board pivots on the part that's on the edge, so pitching it never
    // sinks that truck into the ledge or lifts it off.
    // A blunt instead sits where its seat puts it: on a ledge top, or hooked round a rail (see blunt.ts).
    // (Pivoting about the tail, not the middle: the tail stays under the back foot as the nose comes up.)
    let boardY = flipLift - squash + (this.grindLift *= unwind) + (grabPose ? grabPose.board.y * gb : 0) + Math.sin(noComply) * -BACK_FOOT.x;
    if (s.grind) {
      const name = s.grind.name;
      boardY = BLUNTS.has(name)
        ? bluntSeat(name === 'Bluntslide' ? -1 : 1, pitch, s.grind.edge.kind === 'rail').boardY
        : -0.02 + (SLIDES.has(name) ? 0 : s.grind.edge.kind === 'rail' ? GRIND_RAIL_SEAT : GRIND_LEDGE_SEAT) - s.edgeAlongBoard() * Math.sin(pitch);
      this.grindLift = boardY;
    } else if (s.manualPitch > 0.01) {
      // A manual tips the board about its middle, which would swing the truck that's down into
      // the ground: lift it so that truck's wheels stay resting on it. (The wheel centres sit
      // 0.068 under the spin's middle, their bottoms 0.032 under that, on the ground at -0.1.)
      const truck = s.manualEnd * TRUCK_X;
      const wheels = truck * Math.sin(pitch) - WHEEL_CENTRE * Math.cos(pitch);
      boardY += -WHEEL_CENTRE - wheels;
    }
    // (A no comply's board slid back so its tail stays under the back foot as it swings up.)
    // Pinched on the edge (see GRIND_PINCH_Z): rolled about that point, not the board's middle, and slid over onto it.
    const hinged = Math.min(1, Math.abs(this.grindPinch) / GRIND_PINCH_Z);
    const pinchZ = this.grindPinch;
    const seatZ = -(GRIND_PINCH_Y * Math.sin(this.grindHinge) + pinchZ * Math.cos(this.grindHinge));
    // The board tips about its middle, which swings the truck back along it (a few cm, dug in): slid
    // on so the point on the edge stays there, however far it's turned across it.
    const truckGrind = s.grind && !SLIDES.has(s.grind.name) && !this.snowboard;
    const under = GRIND_PINCH_Y * Math.cos(this.grindHinge) - pinchZ * Math.sin(this.grindHinge);
    if (truckGrind) {
      const along = s.edgeAlongBoard();
      this.grindSeatX = along - (along * Math.cos(pitch) - under * Math.sin(pitch));
    } else this.grindSeatX *= unwind;
    const seatX = this.grindSeatX;
    // And kept down on it: the hanger hangs under the middle the board tips about, so tipping lifts it off.
    boardY += GRIND_PINCH_Y - under * (truckGrind ? Math.cos(pitch) : 1);
    this.board.position.set(BACK_FOOT.x * (1 - Math.cos(noComply)) + seatX, boardY, (grabPose ? grabPose.board.z * gb : 0) + seatZ);
    if (strike > 0) {
      // Through the snap the rider is still low at the ground, springing up as it lets go,
      // and the board is pinned with the tip of its kick on the ground.
      const rise = Math.max(0, s.pos.y - this.popGround);
      this.root.position.y -= rise * 0.85 * strike;
      const tip = -popEnd * KICK_TIP.x * Math.sin(pitch) + KICK_TIP.y * Math.cos(pitch);
      const pinned = this.popGround - this.root.position.y - 0.1 - tip;
      this.board.position.y = lerp(boardY, pinned, strike);
    }
    this.board.quaternion.identity();
    if (grabPose) {
      this.board.quaternion
        .setFromAxisAngle(UP, (grabPose.board.yaw ?? 0) * gb)
        .multiply(turnQ.setFromAxisAngle(X_AXIS, grabPose.board.roll * gb));
    }

    // ---- Pose. Body space: +X toward the nose, +Z toward the toes and chest, y = 0 the deck top.
    // Work out where everything wants to be, then ease toward it (see the end of this block).
    const speed = s.speed;
    const flipping = s.mode === 'air' && !s.boardCaught;
    // Relaxed athletic stance: knees a little softer at speed and in carves; deep squat to load.
    let hipHeight = lerp(0.79 - Math.min(0.05, speed * 0.005) - Math.abs(s.lean) * 0.05, 0.46, crouch);
    let hipX = 0;
    // Loading sits the hips back toward the heels.
    let hipZ = -crouch * 0.1;
    // In the air the knees tuck up under the chest.
    hipHeight = lerp(hipHeight, 0.62, this.airBlend * 0.6);
    // Carving at speed, the rider banks into the turn, hips over the inside edge.
    const bankTo = s.mode === 'ground' && !s.grind ? lean * Math.min(1, speed / BANK_SPEED) : 0;
    this.bank = ease(this.bank, bankTo, 6);
    hipZ += this.bank * BANK_HIPS;
    let hipYaw = 0;
    let torsoYaw = 0;
    let torsoFold = crouch * 0.38 + this.airBlend * 0.12;
    // Winding up for a spin: shoulders and hips twist back against the way you'll spin.
    const wind = s.windup * (this.goofy ? -1 : 1);
    hipYaw += wind * 0.25;
    torsoYaw += wind * 0.6;
    const feetY = this.board.position.y + 0.06 * (flipLift / FLIP_LIFT);
    // Feet ride the deck, so a tilted board lifts one foot and drops the other.
    const tilt = Math.sin(pitch);
    // Ollie setup: back foot on the tail, front foot just behind the front bolts; in the
    // air the front foot slides up the board. Nollies mirror it on the nose.
    // A snowboarder's feet stay in the bindings: no ollie setup, no sliding up the board.
    const w = this.snowboard ? 0 : this.setupBlend;
    const nollie = this.setupFamily === 'nollie';
    const slide = this.snowboard ? 0 : this.airBlend;
    const popperX = OLLIE_POP_FOOT;
    const otherX = lerp(OLLIE_OTHER_FOOT, OLLIE_SLIDE_FOOT, slide);
    const frontX = lerp(FRONT_FOOT.x, nollie ? popperX : otherX, w);
    const backX = lerp(BACK_FOOT.x, nollie ? -otherX : -popperX, w);
    // Feet ride the deck: the tilt of the board and the kick of the nose and tail; on a
    // snowboard, its bend in a butter.
    // A snowboard flexes: bent in a butter, onto the tail loading a pop, sprung back through when
    // it's let go, and bowed coming down.
    let butter = 0;
    let bow = 0;
    if (this.snowboard) {
      const load = s.mode === 'ground' && s.setup ? (s.setup === 'nollie' ? 1 : -1) * Math.min(1, s.crouch) * LOAD_FLEX : 0;
      // On a rail or box: a press bends onto the pressed end, and leaning about rocks it.
      const g = s.grind;
      const grindFlex = g ? (SNOW_GRIND_FLEX[g.name] ?? 0) * (0.7 + 0.3 * Math.min(1, g.pressure)) + g.balance * 0.25 : 0;
      const want = s.butter + load + grindFlex;
      const w0 = 2 * Math.PI * FLEX_HZ;
      this.flexVel += (w0 * w0 * (want - this.flex) - 2 * FLEX_DAMP * w0 * this.flexVel) * Math.min(dt, 1 / 30);
      this.flex = Math.max(-1.2, Math.min(1.2, this.flex + this.flexVel * Math.min(dt, 1 / 30)));
      butter = this.flex;
      // Down on the snow it bows up at the tips; across a rail or over its end, the tips sag over it.
      bow = s.mode === 'ground' ? Math.min(1, landing) : s.grind ? (SNOW_GRIND_BOW[s.grind.name] ?? 0) : 0;
      this.bendSnowboard(butter, bow);
    }
    const deckY = (x: number) => feetY + x * tilt + kickRise(Math.abs(x) - KICK_START) + butterLift(x, butter) + bowLift(x, bow);
    // Buttering, the hips shift out over the pressed end.
    hipX += (this.snowboard ? s.butter : 0) * 0.14;
    hipHeight -= Math.abs(butter) * 0.04;
    const front = new THREE.Vector3(frontX, deckY(frontX), FRONT_FOOT.z);
    const back = new THREE.Vector3(backX, deckY(backX), BACK_FOOT.z);
    const blunt = s.grind && BLUNTS.has(s.grind.name) ? (s.grind.name === 'Bluntslide' ? -1 : 1) : 0;
    if (s.grind) {
      // A grind can stand the board right up (a blunt), so the feet go exactly where the pitched
      // deck holds them. In a blunt the jammed end's foot moves out over its truck to press it in.
      if (blunt > 0) front.x = 0.3;
      if (blunt < 0) back.x = -0.32;
      for (const f of [front, back]) {
        const d = pitched(f.x, BOARD.gripTop + kickRise(Math.abs(f.x) - KICK_START), pitch);
        f.set(d.x, this.board.position.y + d.y - BODY_Y, f.z);
      }
    }
    // Boning: the front leg pokes out straight.
    // (A snowboarder's foot stays in its binding; the leg still straightens.)
    if (!this.snowboard) front.x += Math.abs(s.tweak) * 0.08;
    hipHeight = lerp(hipHeight, 0.72, Math.abs(s.tweak) * 0.6);
    // Snowboard shifty: the board turned under you, the hips part way back and the shoulders
    // nearly all the way, so the chest keeps facing where it was (mirrored in a goofy rig).
    if (this.snowboard) {
      const back = s.shifty * SHIFTY * (this.goofy ? -1 : 1);
      torsoYaw += back * 0.45;
      hipYaw += back * 0.4;
    }
    const frontKnee = new THREE.Vector3(0.35, 0, 0.8);
    const backKnee = new THREE.Vector3(-0.35, 0, 0.8);
    let frontYaw = 0;
    let backYaw = 0;
    /** Toe-down tilt of each shoe, for the heel flick at the end of a push. */
    let frontPitch = 0;
    let backPitch = 0;

    // Trick footwork in the air: the flicking foot kicks off the board's edge for a flip,
    // the scooping foot sweeps the tail (or nose) round for a shove-it.
    this.trackFootwork(s, dt);
    if (s.mode === 'air' && !this.snowboard && this.grabBlend < 0.5) {
      // Like Skater XL, the feet follow the sticks in the air: up slides that foot toward the
      // nose, down toward the tail, and sideways across the board, toward the heels the way a
      // kickflip flicks. While the board's turning under them they lift off it a little too.
      const across = s.feetSwapped ? -1 : 1;
      const lift = flipping ? 0.05 : 0;
      for (const [foot, stick] of [[front, s.footSticks.front], [back, s.footSticks.back]] as const) {
        foot.x += stick.y * FOOT_REACH;
        foot.z += stick.x * across * FOOT_REACH;
        foot.y += Math.hypot(stick.x, stick.y) * lift;
      }
    }
    // Crossed over the rail in a cross lock, the feet turn with the board.
    if (this.crossYaw !== 0) {
      const c = Math.cos(this.crossYaw);
      const n = Math.sin(this.crossYaw);
      // (Each foot written out: no array made every frame of a cross lock.)
      front.set(front.x * c + front.z * n, front.y, -front.x * n + front.z * c);
      back.set(back.x * c + back.z * n, back.y, -back.x * n + back.z * c);
    }
    if (s.mode === 'air') {
      const m = s.trickMotion;
      const nollie = m?.family === 'nollie';
      // Ollies: front foot flicks, back foot scoops. Nollies swap them.
      const flicker = nollie ? back : front;
      const scooper = nollie ? front : back;
      const toward = nollie ? -1 : 1;
      const flick = footworkEnvelope(this.flickTimer, 0.07, 0.22);
      if (m && m.flip !== 0 && (flick > 0 || kickflipFoot(this.flickTimer))) {
        // Which way the board rolls as the rider sees it: a board turned round under them
        // (after a shove, riding it backwards) rolls the other way for the same trick.
        if (m.flip * this.flickFacing < 0) {
          // Kickflip (fakie or nollie too), the board turning toward the heels: the foot drags up to the end,
          // flicks off its heel-side corner, tucks and comes back to catch (see KICKFLIP_FOOT).
          const k = kickflipFoot(this.flickTimer);
          if (k) {
            flicker.add(new THREE.Vector3(k.x * toward, k.y, k.z));
            if (nollie) {
              backPitch = k.pitch;
              backYaw = -k.yaw;
            } else {
              frontPitch = k.pitch;
              frontYaw = k.yaw;
            }
          }
        } else {
          // Heelflip, the board turning toward the toes: the heel kicks forward and out off the edge, toes up.
          flicker.add(new THREE.Vector3(0.42 * toward, 0.24, 0.16).multiplyScalar(flick));
          if (nollie) {
            backPitch = -0.5 * flick;
            backYaw = -0.5 * flick;
          } else {
            frontPitch = -0.5 * flick;
            frontYaw = 0.5 * flick;
          }
        }
      }
      if (m && m.shove !== 0 && this.scoopTimer < SCOOP_TIME) {
        // Scoop: the foot stays low on the tail (or nose), dragging back off the end and a little
        // round the way it turns, toes dipped to push it, then comes back over the board.
        const u = this.scoopTimer / SCOOP_TIME;
        const sweep = Math.sin(u * Math.PI);
        const side = Math.sign(m.shove) * toward;
        // A 360 scoop (a tre, a 360 shove-it) whips round further behind, the knee tucking up after it.
        const big = Math.abs(m.shoveTarget ?? 0) > Math.PI + 0.1 ? 1 : 0;
        scooper.add(new THREE.Vector3((-0.1 - 0.06 * big) * toward * sweep, (0.02 + 0.07 * big) * sweep, (0.12 + 0.04 * big) * side * sweep));
        if (nollie) frontPitch = 0.35 * sweep;
        else backPitch = 0.35 * sweep;
      }
    }

    // Arms. Rolling: hanging loose a little out from the body, reaching into carves.
    // Loading: arms stay down at the sides. Air: out and up for balance, higher while the board turns.
    let frontArmZ = lerp(0.3 + Math.abs(s.lean) * 0.35, 0.12, crouch);
    let backArmZ = lerp(-0.3 - Math.abs(s.lean) * 0.2, -0.12, crouch);
    let frontArmX = -lean * 0.5 * (1 - crouch);
    let backArmX = -lean * 0.3 * (1 - crouch);
    const airArms = flipping ? 1.75 : 1.45;
    frontArmZ = lerp(frontArmZ, airArms, this.airBlend);
    backArmZ = lerp(backArmZ, -airArms, this.airBlend);
    frontArmX = lerp(frontArmX, -0.25, this.airBlend);
    backArmX = lerp(backArmX, -0.1, this.airBlend);
    if (landing > 0.01) {
      // Soaking up a landing, the arms come out from the sides for balance instead of dropping in.
      frontArmZ = lerp(frontArmZ, 0.85, landing);
      backArmZ = lerp(backArmZ, -0.85, landing);
    }
    if (s.manualPitch > 0.01 || Math.abs(manualBalance) > 0.01) {
      // Balancing a manual: arms up and out, see-sawing with the wiggle (the arm on the side
      // you're swaying toward dips, the other rises), hips over the wheels it's riding.
      const m = Math.min(1, s.manualPitch / 0.5);
      frontArmZ = lerp(frontArmZ, 1.5 + manualBalance * 0.35, m);
      backArmZ = lerp(backArmZ, -1.5 + manualBalance * 0.35, m);
      frontArmX = lerp(frontArmX, -0.15 + manualBalance * 0.7, m);
      backArmX = lerp(backArmX, -0.05 + manualBalance * 0.7, m);
      hipX += s.manualEnd * 0.06 * m;
    }

    // Head: looks the way you're actually travelling, and into turns. In the air it leads
    // the spin, turning toward where you'll land. Glances down at the board while it flips
    // or while loading. Keeps the face level as the chest folds.
    const mirror = stance;
    const travelX = s.vel.dot(s.forward);
    const travelZ = s.vel.dot(this.side) * mirror;
    let gaze = Math.hypot(travelX, travelZ) > 0.5 ? Math.atan2(travelX, travelZ) : this.riding * HEAD_TURN;
    // Travelling toward the heels can't be looked at straight: look over the shoulder on the riding side.
    if (Math.abs(gaze) > HEAD_TURN) gaze = Math.sign(travelX || this.riding) * HEAD_TURN;
    const spinning = s.mode === 'air' ? -s.spinRate * mirror : 0;
    gaze = lerp(gaze, Math.sign(spinning) * HEAD_TURN, Math.min(1, Math.abs(spinning) / 4));
    // Powersliding, the head holds the line you were travelling. Kicked out backside that's
    // behind you, so the hips and chest twist back toward it and the head turns the rest.
    this.slideBlend = ease(this.slideBlend, s.powersliding && s.mode === 'ground' ? 1 : 0, 10);
    const sliding = this.slideBlend;
    const line = Math.hypot(travelX, travelZ) > 0.5 ? Math.atan2(travelX, travelZ) : gaze;
    const behind = Math.sign(line) * Math.max(0, Math.abs(line) - HEAD_TURN);
    const twist = THREE.MathUtils.clamp(behind, -SLIDE_TWIST, SLIDE_TWIST) * sliding;
    torsoYaw += twist * 0.65;
    hipYaw += twist * 0.35;
    if (s.mode === 'ground') gaze -= lean * 0.45 * (1 - sliding);
    gaze = lerp(gaze, line, sliding);
    const reach = HEAD_TURN + Math.abs(twist);
    let headYaw = THREE.MathUtils.clamp(gaze, -reach, reach);
    let headPitch = -torsoFold * 0.6 + crouch * 0.18;
    if (sliding > 0.01) {
      // Sat down into it, arms out wide for balance.
      hipHeight -= 0.08 * sliding;
      torsoFold += 0.1 * sliding;
      frontArmZ = lerp(frontArmZ, 1.25, sliding);
      backArmZ = lerp(backArmZ, -1.25, sliding);
      frontArmX = lerp(frontArmX, 0.15, sliding);
      backArmX = lerp(backArmX, -0.15, sliding);
    }
    if (flipping) {
      headYaw *= 0.5;
      headPitch = 0.5;
    }

    if (this.pushBlend > 0.01) {
      // A powerful push, beat by beat (positions along the direction of travel, from the planted foot):
      //   knee up  – the pushing knee drives up high
      //   reach    – the foot kicks out in front
      //   drive    – it plants ahead and shoves hard and long back along the ground; the front knee
      //              sinks deep and the chest folds down over it with the front hand on the knee
      //   kickback – the heel flicks up behind, showing the bottom of the shoe
      //   recover  – the leg swings back through, ready to go again
      const pw = this.pushBlend;
      const dir = s.pushDirection;
      const t = 1 - s.pushPhase;
      const beat = pushBeat(t);
      const footX = beat.x;
      const footY = beat.y;
      const drive = beat.drive;
      const kneeLift = Math.max(0, beat.knee.y);
      const planted = dir > 0 ? front : back;
      const pusher = dir > 0 ? back : front;
      pusher.lerp(new THREE.Vector3(planted.x + footX * dir, GROUND + footY, 0.24), pw);
      if (dir > 0) backPitch = beat.pitch * pw;
      else frontPitch = beat.pitch * pw;
      // The foot on the board turns about 45° toward travel; the pushing foot points straight down the line.
      const plantedYaw = lerp(0, dir * (Math.PI / 4), pw);
      const pusherYaw = lerp(0, dir * (Math.PI / 2), pw);
      if (dir > 0) {
        frontYaw = plantedYaw;
        backYaw = pusherYaw;
      } else {
        backYaw = plantedYaw;
        frontYaw = pusherYaw;
      }
      // Hips ride forward over the planted foot, sinking into the drive.
      hipX = lerp(hipX, planted.x + (0.02 + drive * 0.05) * dir, pw);
      hipZ = lerp(hipZ, 0.05, pw);
      hipHeight = lerp(hipHeight, 0.58 - drive * 0.1 + kneeLift * 0.02, pw);
      hipYaw = lerp(0, dir * 0.9, pw);
      torsoYaw = lerp(0, dir * 0.3, pw);
      torsoFold = lerp(torsoFold, 0.44 + drive * 0.14, pw);
      // Planted knee drives down the line; the pushing knee follows the beat.
      frontKnee.lerp(new THREE.Vector3(dir, 0, 0.3), pw);
      backKnee.lerp(new THREE.Vector3(beat.knee.x * dir, beat.knee.y, beat.knee.z), pw);
      if (dir < 0) {
        const swap = frontKnee.clone();
        frontKnee.copy(backKnee);
        backKnee.copy(swap);
      }
      // Arms swing front to back against the pushing leg.
      const swing = Math.max(-1, Math.min(1, -footX / 0.9)) * 0.85;
      const pusherArm = dir > 0 ? -swing : swing;
      frontArmX = lerp(frontArmX, -pusherArm, pw);
      backArmX = lerp(backArmX, pusherArm, pw);
      frontArmZ = lerp(frontArmZ, 0.22, pw);
      backArmZ = lerp(backArmZ, -0.22, pw);
    }
    if (grabPose && this.lastGrab && gb > 0.01) {
      // Folded over to the board, the knees tucked (or a leg kicked out); the free arm flung out
      // for style (the hand itself is aimed at the board once the body is posed, below).
      const spec = GRABS[this.lastGrab];
      const g = gb;
      hipHeight = lerp(hipHeight, grabPose.hip, g);
      hipX += grabPose.hipX * g;
      torsoFold = lerp(torsoFold, grabPose.fold, g);
      torsoYaw = lerp(torsoYaw, grabPose.twist, g);
      // The free arm out for style: thrown back and up by default, or where the pose puts it.
      const arm = grabPose.arm ?? { x: -0.5, z: 1.5 };
      if (spec.hand === 'front') {
        backArmX = lerp(backArmX, arm.x, g);
        backArmZ = lerp(backArmZ, -arm.z, g);
      } else {
        frontArmX = lerp(frontArmX, arm.x, g);
        frontArmZ = lerp(frontArmZ, arm.z, g);
      }
      headPitch = lerp(headPitch, 0.2, g);
      // The feet ride the board where the hand's hauled it: turned under you, about its length, and over.
      // (Its pitch and lift are in the deck already; its turn and roll are the board group's.)
      const pivotY = this.board.position.y - BODY_Y;
      for (const f of [front, back]) {
        f.y -= pivotY;
        f.applyQuaternion(this.board.quaternion);
        f.y += pivotY;
        f.z += this.board.position.z;
      }
      // A foot kicked off the board (the hand holds it on); never on a snowboard, strapped in.
      if (!this.snowboard) {
        const kick = grabPose.kick;
        if (kick?.front) front.lerp(turnV.fromArray(kick.front), g);
        if (kick?.back) back.lerp(turnV.fromArray(kick.back), g);
        const knee = grabPose.knee;
        if (knee?.front) frontKnee.lerp(turnV.fromArray(knee.front), g);
        if (knee?.back) backKnee.lerp(turnV.fromArray(knee.back), g);
      }
    }
    if (s.mode === 'grind') {
      frontArmZ = 1.2;
      backArmZ = -1.2;
      frontArmX = backArmX = balance * 0.8;
      headPitch = 0.3;
      // Pressing a nose or tailslide in harder, the rider leans out over that end and sinks into it.
      const end = s.grind!.name === 'Noseslide' ? 1 : s.grind!.name === 'Tailslide' ? -1 : 0;
      const dig = s.grind!.pressure;
      hipX += end * 0.12 * dig;
      hipHeight -= Math.abs(end) * 0.07 * dig;
      torsoFold += Math.abs(end) * 0.18 * dig;
      const style = GRIND_STYLE[s.grind!.name];
      // Done dark, on the grip: standing it out tall, arms wide.
      if (s.grind!.dark) {
        hipHeight += 0.03;
        frontArmZ = 1.55;
        backArmZ = -1.55;
      } else if (style) {
        hipX += style.hipX;
        hipHeight -= style.sink;
        torsoFold += style.fold;
        torsoYaw += style.twist;
        frontArmZ = style.arms[0];
        backArmZ = style.arms[1];
      }
    }
    if (s.grind && hinged > 0 && Number.isFinite(boardTurn)) {
      // Dipped, the rider stacks up over the edge, not out over the board's middle: the hips come
      // square across to the line it runs on, through the truck.
      const acrossX = -Math.sin(boardTurn);
      const acrossZ = Math.cos(boardTurn);
      const out = (hipX - s.edgeAlongBoard()) * acrossX + hipZ * acrossZ;
      hipX -= out * acrossX * hinged;
      hipZ -= out * acrossZ * hinged;
    }
    if (blunt !== 0) {
      // Blunts: weight stacked on the jammed foot, the other knee tucked up to the high end.
      // Only the hips turn with the board; the shoulders stay square down the line you're
      // sliding, front shoulder leading. You sit over the jammed foot, leaning a touch away from
      // the edge to lock it, the same on a ledge or a rail (see blunt.ts).
      const gr = s.grind!;
      const planted = blunt > 0 ? front : back;
      const high = blunt > 0 ? back : front;
      // Pressed in deeper, the weight sinks into it and goes further out over the jammed end.
      const deep = gr.pressure;
      hipX = planted.x - blunt * 0.08 + blunt * 0.05 * deep;
      hipZ = -0.04;
      // Sat down into it, knees bent.
      hipHeight = Math.max(planted.y + 0.56 - 0.05 * deep, high.y + 0.22);
      const down = Math.sign(travelZ || 1);
      hipYaw = -down * 0.2;
      torsoYaw = -down * 0.75;
      torsoFold = 0.3 + 0.12 * deep;
      // The raised knee tucks up toward its end rather than flaring out sideways.
      (blunt > 0 ? backKnee : frontKnee).set(-blunt * 0.55, 0.75, 0.4);
      (blunt > 0 ? frontKnee : backKnee).set(-blunt * 0.5, 0, 0.8);
      // The high end's arm up and out for balance, the jammed end's low over the edge.
      frontArmZ = blunt > 0 ? 0.65 : 1.35;
      backArmZ = blunt > 0 ? -1.55 : -0.7;
      frontArmX = -0.3 + balance * 0.6;
      backArmX = 0.25 + balance * 0.6;
      headPitch = 0.4;
    }

    if (handDown && this.grabBlend > 0.01) {
      // Crouched down to the board, the hand on it, set to plant and jump.
      const g = this.grabBlend;
      hipHeight = Math.min(hipHeight, lerp(hipHeight, 0.5, g));
      torsoFold = lerp(torsoFold, 0.85, g);
      torsoYaw = lerp(torsoYaw, handDown === 'front' ? 0.25 : -0.25, g);
      if (handDown === 'front') backArmZ = lerp(backArmZ, -1.2, g);
      else frontArmZ = lerp(frontArmZ, 1.2, g);
    }
    if (s.plant && !this.snowboard && plantEnv > 0.001) {
      // The planted foot down on the ground beside the board while the board comes up off the
      // other; the knee straightening into it. The ground's where you popped from. A no comply's
      // front foot steps off behind, to the heel side; a fastplant's back foot (and a boneless's
      // front) out the toe side. It goes out over the deck's edge before it comes down, and back
      // up over it before it comes in, never through the board.
      const fastplant = s.plant === 'Fastplant';
      const foot = fastplant ? back : front;
      const knee = fastplant ? backKnee : frontKnee;
      const rise = Math.max(0, s.pos.y - this.popGround);
      const side = s.plant === 'No Comply' ? -1 : 1;
      const out = Math.min(1, plantEnv / PLANT_OUT_FIRST);
      const down = THREE.MathUtils.smoothstep(plantEnv, PLANT_OUT_FIRST * 0.8, 1);
      const to = turnV.set((fastplant ? -1 : 1) * TRUCK_X, -BODY_Y - rise + 0.04, side * PLANT_SIDE);
      foot.set(lerp(foot.x, to.x, out), lerp(foot.y, to.y, down) + PLANT_STEP_UP * Math.sin(Math.PI * out) * (1 - down), lerp(foot.z, to.z, out));
      knee.lerp(turnW.set(fastplant ? -0.2 : 0.25, -0.2, 0.9), plantEnv);
      hipHeight = lerp(hipHeight, Math.max(hipHeight, 0.6), plantEnv * 0.5);
      // The free arm up and out for the step.
      if (fastplant) frontArmZ = lerp(frontArmZ, 1.6, plantEnv);
      else backArmZ = lerp(backArmZ, -1.6, plantEnv);
    }
    if (s.grind && this.lastGrab && this.grabBlend > 0.01) {
      // A grab mid-grind: the board stays on the edge, so the rider sinks and folds down to the
      // free end (or both, a Double Grab), shoulders turned toward it, the free arm out for balance.
      const spec = GRABS[this.lastGrab];
      const g = this.grabBlend;
      const end = this.lastGrab === 'Double Grab' ? 0 : Math.sign(spec.along);
      hipHeight = lerp(hipHeight, 0.5, g);
      hipX = lerp(hipX, hipX + end * 0.08, g);
      torsoFold = lerp(torsoFold, Math.min(1.05, spec.fold), g);
      torsoYaw = lerp(torsoYaw, end * 0.35, g);
      headPitch = lerp(headPitch, 0.35, g);
    }
    // The soles stay flat on a deck hinged along the edge (see grindHinge), and go with it.
    backPitch += this.grindHinge;
    frontPitch += this.grindHinge;
    back.z += seatZ;
    front.z += seatZ;
    back.x += seatX;
    front.x += seatX;
    back.y -= BACK_FOOT.z * Math.sin(this.grindHinge);
    front.y -= FRONT_FOOT.z * Math.sin(this.grindHinge);
    // Grinding, the hips sink as far as it takes for both legs to reach the deck: a foot past a leg's
    // reach stops short of it, floating (the nose dipped away, the hips stacked over the other truck).
    if (s.grind) {
      for (const [foot, side] of [[front, 1], [back, -1]] as const) {
        const spare = GRIND_LEG_REACH * GRIND_LEG_REACH - (hipX + side * HIP_WIDTH - foot.x) ** 2 - (hipZ - foot.z) ** 2;
        hipHeight = Math.min(hipHeight, foot.y + 0.02 + Math.sqrt(Math.max(0.04, spare)));
      }
    }
    if (wrap !== 0) {
      // Mid-impossible the other foot's off, out over the toe side and up, out of the board's way
      // as it wraps; it steps back on as the board comes round level. The foot it wraps round turns
      // square across the board and flat, so the board goes round the laces along the shoe.
      const off = wrapEnvelope(wrap);
      const free = wrap > 0 ? front : back;
      free.z += WRAP_FOOT_OUT * off;
      free.y += WRAP_FOOT_UP * off;
      if (wrap > 0) {
        backYaw = lerp(backYaw, WRAP_TILT + wrapScoop(wrap) * WRAP_SCOOP_FOOT, off);
        backPitch = lerp(backPitch, WRAP_TOE_DIG, off);
      } else {
        frontYaw = lerp(frontYaw, -WRAP_TILT + wrapScoop(wrap) * WRAP_SCOOP_FOOT, off);
        frontPitch = lerp(frontPitch, WRAP_TOE_DIG, off);
      }
    }

    // ---- Spring the shown pose toward the target. Feet follow the deck closely; the body
    // rides springs that carry momentum, so it gives past the mark and settles, each part a
    // touch slower than the one it hangs off: hips, then the chest, the head, the arms last.
    const p = this.pose;
    const k = (rate: number) => 1 - Math.exp(-rate * dt);
    const body = k(bailing ? 30 : 11);
    const feet = k(this.pushBlend > 0.05 ? 26 : 20);
    const spring = (key: PoseScalar, target: number, part: SpringSpec) => this.spring(key, target, bailing ? BAIL_SPRING : part, dt);
    spring('hipHeight', hipHeight, POSE_SPRING.hips);
    spring('hipX', hipX, POSE_SPRING.hips);
    spring('hipZ', hipZ, POSE_SPRING.hips);
    spring('hipYaw', hipYaw, POSE_SPRING.hips);
    spring('torsoYaw', torsoYaw, POSE_SPRING.torso);
    spring('torsoFold', torsoFold, POSE_SPRING.torso);
    spring('torsoSide', s.mode === 'grind' ? balance * 0.6 + blunt * 0.12 : manualBalance * 0.5, POSE_SPRING.torso);
    // Soles stay flat on a pitched deck in grinds.
    p.footRoll += ((s.grind ? pitch : 0) - p.footRoll) * feet;
    spring('frontArmX', frontArmX, POSE_SPRING.arms);
    spring('frontArmZ', frontArmZ, POSE_SPRING.arms);
    spring('backArmX', backArmX, POSE_SPRING.arms);
    spring('backArmZ', backArmZ, POSE_SPRING.arms);
    spring('headYaw', headYaw, POSE_SPRING.head);
    spring('headPitch', headPitch, POSE_SPRING.head);
    p.frontYaw += (frontYaw - p.frontYaw) * body;
    p.backYaw += (backYaw - p.backYaw) * body;
    p.frontPitch += (frontPitch - p.frontPitch) * feet;
    p.backPitch += (backPitch - p.backPitch) * feet;
    p.front.lerp(front, feet);
    p.back.lerp(back, feet);
    p.frontKnee.lerp(frontKnee, body);
    p.backKnee.lerp(backKnee, body);
    // Feet never sink into the deck while easing.
    p.front.y = Math.max(p.front.y, front.y - 0.02);
    p.back.y = Math.max(p.back.y, back.y - 0.02);

    // Hips carry the pants band and the torso; torso folds toward the chest, then turns.
    this.hips.position.set(p.hipX, p.hipHeight, p.hipZ);
    this.hips.rotation.set(0, p.hipYaw, 0);
    this.torso.position.set(0, 0.04, 0);
    this.torso.rotation.set(p.torsoFold + lean * 0.15 + this.bank * BANK, p.torsoYaw, p.torsoSide, 'YXZ');
    // The chest bends in on its own hinge: curling over a loaded pop, tucked in the air, giving
    // with the knees on a landing, and rocking a little into each push and powerslide.
    const chestFold = bailing
      ? 0
      : 0.04 + crouch * 0.24 + this.airBlend * 0.1 + landing * 0.22 + this.pushBlend * 0.1 + this.slideBlend * 0.08;
    this.bendChest(chestFold, dt);
    // Head yaw is relative to the board, so it holds its look while the hips and chest twist;
    // it lifts back against the chest bend to keep looking ahead.
    this.head.rotation.set(p.headPitch - this.chestFold * 0.8, p.headYaw - (p.hipYaw + p.torsoYaw), 0, 'YXZ');
    this.smoke(s, dt);
    this.frontArm.pivot.rotation.set(p.frontArmX, 0, p.frontArmZ);
    this.backArm.pivot.rotation.set(p.backArmX, 0, p.backArmZ);
    // Elbows: relaxed and a little bent, more when crouched or out for balance in the air or
    // a powerslide; straight to reach down for a grab.
    const bend = (0.22 + crouch * 0.35 + this.airBlend * 0.15 + this.slideBlend * 0.12) * (1 - this.grabBlend);
    this.elbowBend = ease(this.elbowBend, bend, 10);
    this.frontArm.elbow.rotation.set(-this.elbowBend, 0, 0);
    this.backArm.elbow.rotation.set(-this.elbowBend * 1.1, 0, 0);
    this.reachForGrab();
    this.reachForCast(dt);

    // Hip joints turn with the hips, then the legs reach for the feet.
    const hipY = p.hipHeight - 0.02;
    const cos = Math.cos(p.hipYaw);
    const sin = Math.sin(p.hipYaw);
    const frontHip = new THREE.Vector3(p.hipX + HIP_WIDTH * cos, hipY, p.hipZ - HIP_WIDTH * sin);
    const backHip = new THREE.Vector3(p.hipX - HIP_WIDTH * cos, hipY, p.hipZ + HIP_WIDTH * sin);
    solveLeg(this.frontLeg, frontHip, p.front, p.frontKnee);
    solveLeg(this.backLeg, backHip, p.back, p.backKnee);
    this.frontLeg.shoe.rotation.set(p.frontPitch, p.frontYaw, p.footRoll, 'YXZ');
    this.backLeg.shoe.rotation.set(p.backPitch, p.backYaw, p.footRoll, 'YXZ');
    // Holding a grab, the soles stay flat on the board wherever it's hauled (tipped up behind for a
    // method, pitched for a nose or tail grab), except a foot kicked off it.
    if (grabPose && gb > 0.01 && !this.snowboard) {
      const sole = turnQ.copy(this.board.quaternion).multiply(grabSole.setFromAxisAngle(Z_AXIS, grabPose.board.pitch * gb));
      if (!grabPose.kick?.front) this.frontLeg.shoe.quaternion.premultiply(sole);
      if (!grabPose.kick?.back) this.backLeg.shoe.quaternion.premultiply(sole);
    }

    // Pushing: the hand on the planted side reaches down and rests on that knee.
    if (this.pushBlend > 0.01) {
      const planted = s.pushDirection > 0;
      const arm = (planted ? this.frontArm : this.backArm).pivot;
      const knee = (planted ? this.frontLeg : this.backLeg).knee;
      this.root.updateMatrixWorld(true);
      const target = arm.parent!.worldToLocal(knee.getWorldPosition(new THREE.Vector3()));
      target.y += 0.06;
      const reach = target.sub(arm.position).normalize();
      arm.quaternion.slerp(new THREE.Quaternion().setFromUnitVectors(DOWN, reach), this.pushBlend);
    }

    // Lean into carves: body tips toward the inside of the turn, and a little past it as it
    // settles in, coming back up the same way.
    spring('carve', s.mode === 'ground' && this.pushBlend < 0.5 ? lean : 0, POSE_SPRING.hips);
    // On a wall the board stands up on it, but the rider doesn't lie over with it: the body leans
    // back up toward upright, part of the way (more in a wallie, the board only up there a moment),
    // the bent knees taking the rest. A wallride rolls the board onto its side (lean back about its
    // length), a wallie stands it up nose first (lean on over the nose).
    let wallRoll = 0;
    let wallPitch = 0;
    if (s.wall) {
      const across = new THREE.Vector3().crossVectors(s.forward, s.up).normalize();
      const boardUp = new THREE.Vector3().crossVectors(across, s.forward).normalize();
      const upright = s.wall.kind === 'wallie' ? WALLIE_UPRIGHT : WALLRIDE_UPRIGHT;
      wallRoll = Math.atan2(across.y, boardUp.y) * upright * stance;
      wallPitch = -Math.atan2(s.forward.y, boardUp.y) * upright;
    }
    this.wallRoll = ease(this.wallRoll, wallRoll, 12);
    this.wallPitch = ease(this.wallPitch, wallPitch, 12);
    this.body.rotation.set(p.carve * 0.14 + this.wallRoll, 0, this.wallPitch);
    this.body.position.set(0, 0.12, 0);
    // Bailing, the board goes flying off on its own (not when the rider's stood to be beamed away, board and all).
    if (s.mode === 'bail' && this.bailKind !== 'stand') {
      const t = s.bailTime;
      if (this.bailKind === 'tumble') {
        this.body.rotation.set(s.bailSpin.x * t * 0.6, s.bailSpin.y * t * 0.3, Math.min(1.5, t * 3) + s.bailSpin.z * t * 0.2);
        this.body.position.y = 0.12 + Math.max(-0.1, 0.4 - t * 1.2);
      }
      this.board.position.set(Math.sin(t * 4) * 0.4, Math.max(0, 0.6 * t - 0.8 * t * t), t * 1.2);
      this.boardSpin.rotation.set(t * 9, t * 5, 0);
    }
    // A ragdoll (drawn over where the bail's sliding, so it's up where it lies), or getting up from one.
    if (this.ragdoll.active) {
      this.ragdoll.step(dt, s.pos);
      this.poseRagdoll();
    } else if (this.getUp < GET_UP) this.gettingUp(dt);
    this.moveCloth(this.airBlend, dt);
  }

  /**
   * On foot: walking or running toward the chest (+Z), the board carried overgrip in the
   * back hand at the side, nose tipped down. Shares the eased pose with riding, so
   * stepping off and back on flows between the two.
   */
  updateOnFoot(w: Walker, dt: number): void {
    const lerp = THREE.MathUtils.lerp;
    this.board.visible = true;
    if (this.ragdoll.active || this.getUp < GET_UP) this.clearBail();
    this.root.position.copy(w.pos);
    this.root.quaternion.setFromAxisAngle(UP, Math.atan2(w.forward.x, w.forward.z));
    this.root.scale.set(1, 1, 1);
    this.body.rotation.set(0, 0, 0);
    this.body.position.set(0, 0, 0);
    this.airBlend = 0;
    this.pushBlend = 0;
    this.setupBlend = 0;
    // Walking eases the pose itself; stepping back on, the springs start from rest.
    for (const key in this.poseVel) this.poseVel[key as PoseScalar] = 0;

    // Gait: how much the legs move, and how much of it is a run.
    const moving = Math.min(1, w.speed / WALK_SPEED);
    const run = w.running;
    const inAir = w.mode === 'air' ? 1 : 0;
    const phase = w.phase;
    const stride = lerp(0.26, 0.5, run) * moving;
    const lift = lerp(0.09, 0.22, run) * moving;
    const foot = (offset: number, x: number) => {
      const s = Math.sin(phase + offset);
      // Forward through the swing with the foot lifted, back along the ground through the stance.
      return new THREE.Vector3(x, lift * Math.max(0, Math.cos(phase + offset)) + inAir * 0.12, stride * s);
    };
    const front = foot(0, HIP_WIDTH + 0.02);
    const back = foot(Math.PI, -HIP_WIDTH - 0.02);
    // Hips dip as the feet pass wide, and sit lower running.
    const bob = Math.abs(Math.sin(phase)) * lerp(0.025, 0.05, run) * moving;
    const hipHeight = 0.8 - bob - run * 0.05 - inAir * 0.05;
    const swing = Math.sin(phase) * moving;

    const p = this.pose;
    const k = (rate: number) => 1 - Math.exp(-rate * dt);
    const body = k(10);
    const limbs = k(12);
    p.hipHeight += (hipHeight - p.hipHeight) * k(14);
    p.hipX += (0 - p.hipX) * body;
    p.hipZ += (0.02 + run * 0.04 - p.hipZ) * body;
    p.hipYaw += (swing * 0.14 - p.hipYaw) * body;
    p.torsoYaw += (-swing * 0.22 - p.torsoYaw) * body;
    p.torsoFold += (0.04 + run * 0.2 - p.torsoFold) * body;
    p.torsoSide += (0 - p.torsoSide) * body;
    // The free arm swings against the front leg; the board arm hangs, holding it clear of the leg.
    p.frontArmX += (swing * lerp(0.35, 0.9, run) - p.frontArmX) * limbs;
    p.frontArmZ += (0.1 - p.frontArmZ) * limbs;
    p.backArmX += (-swing * 0.08 - p.backArmX) * limbs;
    p.backArmZ += (-0.2 - p.backArmZ) * limbs;
    p.headYaw += (0 - p.headYaw) * k(6);
    p.headPitch += (0.06 - p.headPitch) * k(6);
    p.frontYaw += (0 - p.frontYaw) * body;
    p.backYaw += (0 - p.backYaw) * body;
    // Toes point down as each foot pushes off behind.
    const frontToe = Math.max(0, -Math.sin(phase)) * 0.4 * moving;
    const backToe = Math.max(0, Math.sin(phase)) * 0.4 * moving;
    // Feet follow the gait closely; they only ease in from the riding stance.
    p.front.lerp(front, k(30));
    p.back.lerp(back, k(30));
    p.frontKnee.lerp(new THREE.Vector3(0, 0, 1), body);
    p.backKnee.lerp(new THREE.Vector3(0, 0, 1), body);
    p.carve = 0;

    this.hips.position.set(p.hipX, p.hipHeight, p.hipZ);
    this.hips.rotation.set(0, p.hipYaw, 0);
    this.torso.position.set(0, 0.04, 0);
    this.torso.rotation.set(p.torsoFold, p.torsoYaw, p.torsoSide, 'YXZ');
    // Running, the chest leans into it a little more.
    this.bendChest(0.03 + run * 0.1, dt);
    this.head.rotation.set(p.headPitch - this.chestFold * 0.8, p.headYaw - (p.hipYaw + p.torsoYaw), 0, 'YXZ');
    this.frontArm.pivot.rotation.set(p.frontArmX, 0, p.frontArmZ);
    this.backArm.pivot.rotation.set(p.backArmX, 0, p.backArmZ);
    // Walking: the free arm's elbow swings a little bent; the one carrying the board hangs straight.
    this.elbowBend += (0.35 - this.elbowBend) * Math.min(1, dt * 8);
    this.frontArm.elbow.rotation.set(-this.elbowBend, 0, 0);
    this.backArm.elbow.rotation.set(-0.06, 0, 0);
    const hipY = p.hipHeight - 0.02;
    const cos = Math.cos(p.hipYaw);
    const sin = Math.sin(p.hipYaw);
    solveLeg(this.frontLeg, new THREE.Vector3(p.hipX + HIP_WIDTH * cos, hipY, p.hipZ - HIP_WIDTH * sin), p.front, p.frontKnee);
    solveLeg(this.backLeg, new THREE.Vector3(p.hipX - HIP_WIDTH * cos, hipY, p.hipZ + HIP_WIDTH * sin), p.back, p.backKnee);
    this.frontLeg.shoe.rotation.set(frontToe, p.frontYaw, 0, 'YXZ');
    this.backLeg.shoe.rotation.set(backToe, p.backYaw, 0, 'YXZ');

    this.reachForCast(dt);

    // The board hangs from the hand by its top edge: deck on its side, grip toward the leg,
    // nose pointing ahead and tipped down, swaying a little with the walk.
    this.root.updateMatrixWorld(true);
    const hand = this.root.worldToLocal(this.backArm.hand.getWorldPosition(new THREE.Vector3()));
    const tip = 0.3 + swing * 0.06;
    const length = new THREE.Vector3(0, -Math.sin(tip), Math.cos(tip));
    const grip = new THREE.Vector3(1, 0, 0);
    const width = new THREE.Vector3().crossVectors(length, grip);
    this.board.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(length, grip, width));
    this.boardSpin.quaternion.identity();
    // Hand over the top edge: the deck's middle sits half its width below the grip.
    const centre = hand.addScaledVector(width, -BOARD_WIDTH / 2 - 0.02);
    this.board.position.copy(centre).addScaledVector(grip, -0.09);
    this.moveCloth(0, dt);
  }

  /**
   * Sitting on the title's logo (see titleRider.ts): on the top of a letter, legs hanging over
   * its front and kicking slowly, the board put away. Every SIT_CYCLE seconds the cigarette comes
   * up in the hand off the knee to the mouth for a drag (the ember burning hot), goes back down, and
   * the rider tips their head back and blows the smoke out. `time` runs on from 0.
   */
  updateSitting(time: number, dt: number): void {
    this.board.visible = false;
    this.root.scale.set(1, 1, 1);
    this.body.rotation.set(0, 0, 0);
    this.body.position.set(0, 0, 0);
    this.airBlend = 0;
    this.pushBlend = 0;
    this.setupBlend = 0;
    // Nothing to smoke (SMOKE: NONE): just sitting back, the hand on the knee.
    const { up, drag, exhale } = this.dragCycle(time, SIT_CYCLE);
    const kick = Math.sin(time * 1.3);

    const p = this.pose;
    p.hipHeight = SIT_HIP;
    p.hipX = 0;
    p.hipZ = 0;
    p.hipYaw = 0;
    p.torsoFold = 0.3 - exhale * 0.18;
    p.torsoYaw = 0.08;
    p.torsoSide = 0;
    p.headPitch = 0.12 - exhale * 0.5;
    p.headYaw = 0.1 * (1 - up);
    this.hips.position.set(0, p.hipHeight, 0);
    this.hips.rotation.set(0, 0, 0);
    this.torso.position.set(0, 0.04, 0);
    this.torso.rotation.set(p.torsoFold, p.torsoYaw, 0, 'YXZ');
    this.bendChest(0.15, dt);
    this.head.rotation.set(p.headPitch - this.chestFold * 0.8, p.headYaw - p.torsoYaw, 0, 'YXZ');
    // Thighs out along the top of the letter, shins hanging down its front, kicking in turn.
    const hipY = p.hipHeight - 0.02;
    p.front.set(HIP_WIDTH + 0.05, hipY - 0.5 + kick * 0.03, 0.4 + kick * 0.07);
    p.back.set(-HIP_WIDTH - 0.05, hipY - 0.53 - kick * 0.03, 0.37 - kick * 0.07);
    solveLeg(this.frontLeg, new THREE.Vector3(HIP_WIDTH, hipY, 0), p.front, FORWARD);
    solveLeg(this.backLeg, new THREE.Vector3(-HIP_WIDTH, hipY, 0), p.back, FORWARD);
    this.frontLeg.shoe.rotation.set(0.55, 0.15, 0, 'YXZ');
    this.backLeg.shoe.rotation.set(0.6, -0.15, 0, 'YXZ');
    this.moveCloth(0, dt);

    // Hands: the cigarette hand on the knee, or up pinching the cigarette at the mouth; the
    // other planted on the letter beside the hip, leaning back on it.
    this.root.updateMatrixWorld(true);
    const knee = this.frontLeg.knee.getWorldPosition(new THREE.Vector3());
    // Resting on the knee, the hand out past it, so the cigarette in it shows.
    const rest = this.root.localToWorld(this.root.worldToLocal(knee).add(new THREE.Vector3(0.03, 0.08, 0.13)));
    const mouth = this.head.localToWorld(new THREE.Vector3(0.05, 0.12, 0.19));
    const out = this.root.localToWorld(new THREE.Vector3(1, -0.6, -0.3)).sub(this.root.getWorldPosition(new THREE.Vector3()));
    this.reachArm(this.frontArm, rest.lerp(mouth, up), out);
    const back = this.root.localToWorld(new THREE.Vector3(-0.32, 0.03, -0.12));
    const behind = this.root.localToWorld(new THREE.Vector3(-1, 0, -1)).sub(this.root.getWorldPosition(new THREE.Vector3()));
    this.reachArm(this.backArm, back, behind);
    this.smokeInHand(up, drag, exhale, dt);
  }

  /**
   * Stopped a good while, sat down on the board: the deck a bench under you, feet out on the
   * ground in front, leant forward with the forearms on the knees, looking about now and then.
   * Laid over the standing pose update() has just set, by `blend` (0 stood, 1 sat), so it eases
   * down into it and back up out of it. `time` runs on while sat (for the looking about).
   */
  sitOnBoard(time: number, blend: number): void {
    if (blend <= 0.001 || this.snowboard) return;
    const b = blend * blend * (3 - 2 * blend);
    const lerp = THREE.MathUtils.lerp;
    const p = this.pose;
    const look = Math.sin(time * 0.31) * 0.5 + Math.sin(time * 0.83 + 1) * 0.2;
    const hipHeight = lerp(p.hipHeight, BOARD_SIT_HIP, b);
    const hipX = lerp(p.hipX, 0, b);
    const hipZ = lerp(p.hipZ, -0.03, b);
    const hipYaw = lerp(p.hipYaw, 0, b);
    this.hips.position.set(hipX, hipHeight, hipZ);
    this.hips.rotation.set(0, hipYaw, 0);
    const fold = lerp(p.torsoFold, 0.5 + Math.sin(time * 0.5) * 0.03, b);
    const torsoYaw = lerp(p.torsoYaw, look * 0.15, b);
    this.torso.rotation.set(fold, torsoYaw, lerp(p.torsoSide, 0, b), 'YXZ');
    this.head.rotation.set(lerp(p.headPitch, -0.25 - Math.max(0, Math.sin(time * 0.23)) * 0.15, b) - this.chestFold * 0.8, lerp(p.headYaw, look, b) - (hipYaw + torsoYaw), 0, 'YXZ');
    // Feet out on the ground in front of the board, knees up.
    const hipY = hipHeight - 0.02;
    const front = sitFoot.set(HIP_WIDTH + 0.07, GROUND + 0.05, 0.4).lerp(p.front, 1 - b);
    const back = sitFoot2.set(-HIP_WIDTH - 0.07, GROUND + 0.05, 0.36).lerp(p.back, 1 - b);
    solveLeg(this.frontLeg, sitHip.set(hipX + HIP_WIDTH, hipY, hipZ), front, sitKnee.copy(p.frontKnee).lerp(SIT_KNEE, b));
    solveLeg(this.backLeg, sitHip.set(hipX - HIP_WIDTH, hipY, hipZ), back, sitKnee.copy(p.backKnee).lerp(SIT_KNEE, b));
    this.frontLeg.shoe.rotation.set(0, lerp(p.frontYaw, 0.2, b), 0, 'YXZ');
    this.backLeg.shoe.rotation.set(0, lerp(p.backYaw, -0.2, b), 0, 'YXZ');
    // Forearms on the knees, hands hanging between them (from wherever they were).
    if (b > 0.02) {
      this.root.updateMatrixWorld(true);
      for (const [arm, leg] of [
        [this.frontArm, this.frontLeg],
        [this.backArm, this.backLeg],
      ] as const) {
        const knee = leg.knee.getWorldPosition(sitHand);
        const rest = this.root.worldToLocal(knee).add(sitOffset.set(0, 0.04, 0.12));
        rest.x *= 0.6;
        this.root.localToWorld(rest);
        const now = arm.hand.getWorldPosition(sitNow);
        const out = this.root.localToWorld(sitOut.set(arm === this.frontArm ? 1 : -1, -0.6, 0.2)).sub(this.root.getWorldPosition(sitOffset));
        this.reachArm(arm, now.lerp(rest, b), out);
      }
    }
  }

  /**
   * A smoke every `cycle` seconds (SMOKE: NONE, never): `up` how far the hand's come up to the
   * mouth (raised over a second, held for the drag, lowered again), `drag` while it's drawn on, and
   * `exhale` how far into breathing it out, head back.
   */
  private dragCycle(time: number, cycle: number): { up: number; drag: boolean; exhale: number } {
    if (this.smokeId === 'none') return { up: 0, drag: false, exhale: 0 };
    const smooth = (x: number) => {
      const t = THREE.MathUtils.clamp(x, 0, 1);
      return t * t * (3 - 2 * t);
    };
    const c = time % cycle;
    return {
      up: smooth(c / 1) * (1 - smooth((c - 2.2) / 0.8)),
      drag: c > 1 && c < 2.2,
      exhale: smooth((c - 2.5) / 0.4) * (1 - smooth((c - 4.3) / 0.8)),
    };
  }

  /**
   * The smoke in the front hand, as `dragCycle` has it: taken out of the mouth at the first drag and
   * held from then on (see resetSmoke), the ember burning hot through each drag, smoke curling off
   * it and breathed out after.
   */
  private smokeInHand(up: number, drag: boolean, exhale: number, dt: number): void {
    const smoking = this.smokeId !== 'none';
    // The cigarette (or the joint: whatever's worn in SMOKE) starts in the mouth. At the first drag
    // the fingers take it, just where it is, and from then on it's in the hand: it leaves the mouth
    // with it and comes back each drag.
    const held = this.smokes.get(this.smokeId);
    if (held && held.parent === this.head && up > 0.999) {
      this.root.updateMatrixWorld(true);
      this.frontArm.hand.attach(held);
    }
    // Its lit end, where smoke curls off: the cig's ember, or the joint's tip (lit with the same material).
    const lit = held?.children.find((o) => (o as THREE.Mesh).material === this.ember.material) ?? this.ember;

    // The ember burns hot through the drag, flickers otherwise; smoke curls off it now and
    // then, and pours out of the mouth breathing out.
    this.smokeTime += dt;
    const flicker = 0.5 + 0.5 * Math.sin(this.smokeTime * 11) * Math.sin(this.smokeTime * 3.7);
    (this.ember.material as THREE.MeshBasicMaterial).color.setHex(drag || flicker > 0.6 ? COLORS.emberHot : COLORS.ember);
    this.root.updateMatrixWorld(true);
    if (exhale > 0.3 && Math.random() < dt * 22) {
      const lips = this.head.localToWorld(new THREE.Vector3(0, 0.1, 0.16));
      const ahead = this.head.localToWorld(new THREE.Vector3(0, 0.25, 0.6)).sub(lips).normalize().multiplyScalar(0.18);
      this.puff(lips, ahead, 1, this.smokeScale);
    }
    if (smoking && !drag && Math.random() < dt * 1.5) this.puff(lit.getWorldPosition(new THREE.Vector3()), new THREE.Vector3(0, 0.08, 0), 1, this.smokeScale * 0.6);
    this.stepPuffs(dt);
  }

  /** The smoke back in the mouth, where it started (taken into the hand for a drag: see smokeInHand). */
  resetSmoke(): void {
    for (const [o, home] of this.smokeHome) {
      if (o.parent === this.head) continue;
      this.head.add(o);
      o.position.copy(home.position);
      o.quaternion.copy(home.quaternion);
    }
  }

  /**
   * Leant back against a wall (behind, -Z: the rider's back to it, LEAN_WALL off it), stood on the back
   * foot with the front one flat up against the wall, having a smoke now and then; the board put away.
   * `time` runs on from 0.
   */
  updateLeaning(time: number, dt: number): void {
    this.board.visible = false;
    this.root.scale.set(1, 1, 1);
    this.body.rotation.set(0, 0, 0);
    this.body.position.set(0, 0, 0);
    this.airBlend = 0;
    this.pushBlend = 0;
    this.setupBlend = 0;
    const { up, drag, exhale } = this.dragCycle(time, LEAN_CYCLE);
    const p = this.pose;
    p.hipHeight = 0.79;
    p.hipX = 0;
    p.hipZ = -0.05;
    p.hipYaw = 0.12;
    p.torsoFold = -0.12 - exhale * 0.05;
    p.torsoYaw = -0.1;
    p.headPitch = 0.04 - exhale * 0.45;
    p.headYaw = 0.3 * (1 - up) * Math.sin(time * 0.21);
    this.hips.position.set(p.hipX, p.hipHeight, p.hipZ);
    this.hips.rotation.set(0, p.hipYaw, 0);
    this.torso.position.set(0, 0.04, 0);
    this.torso.rotation.set(p.torsoFold, p.torsoYaw, 0, 'YXZ');
    this.bendChest(0.04, dt);
    this.head.rotation.set(p.headPitch - this.chestFold * 0.8, p.headYaw - (p.hipYaw + p.torsoYaw), 0, 'YXZ');
    const hipY = p.hipHeight - 0.02;
    const c = Math.cos(p.hipYaw);
    const sn = Math.sin(p.hipYaw);
    const frontHip = new THREE.Vector3(p.hipX + HIP_WIDTH * c, hipY, p.hipZ - HIP_WIDTH * sn);
    const backHip = new THREE.Vector3(p.hipX - HIP_WIDTH * c, hipY, p.hipZ + HIP_WIDTH * sn);
    // Stood on the back foot, the front knee up and its sole flat on the wall behind.
    p.back.set(-HIP_WIDTH - 0.07, 0, 0.1);
    p.front.set(HIP_WIDTH + 0.03, 0.36, 0.06 - LEAN_WALL);
    solveLeg(this.backLeg, backHip, p.back, FORWARD);
    solveLeg(this.frontLeg, frontHip, p.front, FORWARD);
    this.backLeg.shoe.rotation.set(0, -0.25, 0, 'YXZ');
    this.frontLeg.shoe.rotation.set(1.3, 0.1, 0, 'YXZ');
    this.moveCloth(0, dt);

    // The cigarette hand down by the front hip, or up at the mouth; the other in a pocket.
    this.root.updateMatrixWorld(true);
    const rest = this.root.localToWorld(new THREE.Vector3(0.26, 0.7, 0.1));
    const mouth = this.head.localToWorld(new THREE.Vector3(0.05, 0.12, 0.19));
    const origin = this.root.getWorldPosition(new THREE.Vector3());
    this.reachArm(this.frontArm, rest.lerp(mouth, up), this.root.localToWorld(new THREE.Vector3(1, -0.4, 0.3)).sub(origin));
    this.reachArm(this.backArm, this.root.localToWorld(new THREE.Vector3(-0.22, 0.68, 0.05)), this.root.localToWorld(new THREE.Vector3(-1, -0.2, -0.2)).sub(origin));
    this.smokeInHand(up, drag, exhale, dt);
  }

  /** On foot (see updateOnFoot), and every so often a drag on a smoke as you go (SMOKE: NONE, just walking). `time` runs on from 0. */
  updateStrolling(w: Walker, time: number, dt: number): void {
    this.updateOnFoot(w, dt);
    const { up, drag, exhale } = this.dragCycle(time, STROLL_CYCLE);
    if (exhale > 0) this.head.rotation.x -= exhale * 0.4;
    if (up > 0.001) {
      this.root.updateMatrixWorld(true);
      const hand = this.frontArm.hand.getWorldPosition(new THREE.Vector3());
      const mouth = this.head.localToWorld(new THREE.Vector3(0.05, 0.12, 0.19));
      const origin = this.root.getWorldPosition(new THREE.Vector3());
      this.reachArm(this.frontArm, hand.lerp(mouth, up), this.root.localToWorld(new THREE.Vector3(1, -0.4, 0.3)).sub(origin));
    }
    this.smokeInHand(up, drag, exhale, dt);
  }

  /** Bends an arm so its hand reaches `target` (in the world), the elbow out toward `hint` (a world direction). */
  private reachArm(a: Arm, target: THREE.Vector3, hint: THREE.Vector3): void {
    const chest = a.pivot.parent!;
    const toChest = chest.getWorldQuaternion(new THREE.Quaternion()).invert();
    const shoulder = a.pivot.position;
    const reachTo = chest.worldToLocal(target.clone()).sub(shoulder);
    const lower = FOREARM - 0.02;
    const reach = THREE.MathUtils.clamp(reachTo.length(), 0.05, (UPPER_ARM + lower) * 0.999);
    const dir = reachTo.normalize();
    const out = hint.clone().applyQuaternion(toChest);
    const bend = out.addScaledVector(dir, -out.dot(dir));
    if (bend.lengthSq() < 1e-6) bend.set(0, 0, 1);
    bend.normalize();
    const shoulderAngle = Math.acos(THREE.MathUtils.clamp((UPPER_ARM * UPPER_ARM + reach * reach - lower * lower) / (2 * UPPER_ARM * reach), -1, 1));
    const upper = dir.clone().multiplyScalar(Math.cos(shoulderAngle)).addScaledVector(bend, Math.sin(shoulderAngle));
    const elbowAngle = Math.acos(THREE.MathUtils.clamp((UPPER_ARM * UPPER_ARM + lower * lower - reach * reach) / (2 * UPPER_ARM * lower), -1, 1));
    // The arm's frame: down its length is -Y, and the elbow folds the forearm toward +Z.
    const hand = dir.clone().multiplyScalar(reach);
    const forearm = hand.sub(upper.clone().multiplyScalar(UPPER_ARM)).normalize();
    const y = upper.clone().negate();
    const z = forearm.addScaledVector(upper, -forearm.dot(upper)).normalize();
    const x = new THREE.Vector3().crossVectors(y, z);
    a.pivot.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
    a.sway.quaternion.identity();
    a.forearmSway.quaternion.identity();
    a.elbow.rotation.set(-(Math.PI - elbowAngle), 0, 0);
  }
}

/** Scratch for SkaterModel.stepPunch. */
const punchTo = new THREE.Vector3();
const punchQ = new THREE.Quaternion();
