import type { PopGesture } from './gesture';

export interface FlipTrick {
  name: string;
  points: number;
  /** Full rolls of the board about its long axis; sign is direction (-1 kickflip, +1 heelflip). */
  flips: number;
  /** Half turns of the board about its vertical axis; sign is direction (-1 backside, +1 frontside). */
  shoves: number;
}

interface Entry {
  name: string;
  points: number;
}

/** Keyed by `${flip},${shoveSide},${shoveCount}` for a regular-stance skater. */
const TABLE: Record<string, Entry> = {
  '0,0,0': { name: 'Ollie', points: 100 },
  '-1,0,0': { name: 'Kickflip', points: 250 },
  '1,0,0': { name: 'Heelflip', points: 250 },
  '0,-1,1': { name: 'BS Pop Shove-it', points: 200 },
  '0,1,1': { name: 'FS Pop Shove-it', points: 200 },
  '0,-1,2': { name: '360 Shove-it', points: 350 },
  '0,1,2': { name: 'FS 360 Shove-it', points: 350 },
  '-1,-1,1': { name: 'Varial Kickflip', points: 400 },
  '-1,1,1': { name: 'Hardflip', points: 450 },
  '1,1,1': { name: 'Varial Heelflip', points: 400 },
  '1,-1,1': { name: 'Inward Heelflip', points: 450 },
  '-1,-1,2': { name: '360 Flip', points: 600 },
  '1,1,2': { name: 'Laser Flip', points: 650 },
  '-1,1,2': { name: '360 Hardflip', points: 700 },
  '1,-1,2': { name: '360 Inward Heelflip', points: 700 },
};

/**
 * The impossible (Rodney Mullen, 1982): the popping foot scoops the board up and it wraps end over
 * end round that foot, a vertical 360, grip round the laces, while the other foot comes off and
 * steps back on once it's round. Off the tail it's the impossible, off the nose a nollie impossible
 * (round the front foot); rolling backwards, fakie and switch (see rotationTrick).
 */
const IMPOSSIBLE: Entry = { name: 'Impossible', points: 550 };
/** Off the tail but wrapped round the front foot instead, the nose scooped back under (Andy Anderson's). */
const FRONT_IMPOSSIBLE: Entry = { name: 'Front Impossible', points: 600 };

/**
 * Foot plants: a foot off the board onto the ground for the pop. A no comply steps the front foot
 * off and pops the tail up with the back; a boneless grabs the board with the front hand, plants
 * the front foot and jumps off it; a fastplant the same, planting the back foot.
 */
export type PlantTrick = 'No Comply' | 'Boneless' | 'Fastplant';
const PLANT_POINTS: Record<PlantTrick, number> = { 'No Comply': 200, Boneless: 250, Fastplant: 250 };

/**
 * A plant trick's name, in the stance it's done in like any flip ("Fakie No Comply", "Nollie
 * Boneless"), with the flip or shove-it done off it after ("No Comply 180" is a shove: "No Comply
 * BS Pop Shove-it"; "Boneless Kickflip").
 */
export function plantTrick(plant: PlantTrick, flips: number, shoves: number, family: PopGesture['family'], fakie: boolean): { name: string; points: number } {
  const off = rotationTrick(flips, shoves * shoveSense(family, fakie));
  const stance = family === 'nollie' ? (fakie ? 'Switch ' : 'Nollie ') : fakie ? 'Fakie ' : '';
  const name = `${stance}${plant}${off.name === 'Ollie' ? '' : ` ${off.name}`}`;
  const points = Math.round((PLANT_POINTS[plant] + (off.name === 'Ollie' ? 0 : off.points - 100)) * (stance ? 1.2 : 1));
  return { name, points };
}

/**
 * How a shove-it's side is named from the board's turn, by stance, as skaters name it: backside is
 * the popped end swinging behind you, toward your heels; frontside, round in front, toward your toes.
 * The board's turn is signed as an ollie's: negative the way its backside shove-it turns it.
 *
 * Popped off the tail, rolling forward (an ollie) or backward (fakie), that's the tail toward the
 * heels, the same turn of the board: a fakie backside shove-it is the same scoop of the back foot
 * as an ollie's. Popped off the nose (a nollie, or switch rolling backward), it's the nose toward
 * the heels, the board turning the other way round: a nollie or switch backside shove-it turns the
 * board as an ollie's frontside one, their varial kickflip as an ollie's hardflip.
 * Returns 1 off the tail, -1 off the nose.
 */
export function shoveSense(family: PopGesture['family'], _fakie = false): -1 | 1 {
  return family === 'nollie' ? -1 : 1;
}

/** Rotations a flick asks for: whole flips and half-turn shoves, signed by direction. */
export function trickFor(g: PopGesture, fakie: boolean): FlipTrick {
  return rotationTrick(g.flip, g.shoveSide * g.shoveCount, g.family, fakie);
}

/**
 * Names a trick from how far the board actually turned.
 * @param flips  Whole flips, signed: negative kickflip, positive heelflip.
 * @param turns Half turns of the board, signed: negative the way an ollie's backside shove-it turns
 * it, positive frontside. Named by the end popped (see shoveSense).
 */
export function rotationTrick(flips: number, turns: number, family: PopGesture['family'] = 'ollie', fakie = false, wraps = 0): FlipTrick {
  const shoves = turns * shoveSense(family, fakie);
  const extraShoves = Math.max(0, Math.abs(shoves) - 2);
  // Round the front foot off the tail (negative), it's a front impossible; off the nose that's just the nollie impossible.
  const entry =
    wraps !== 0 ? (wraps < 0 && family === 'ollie' ? FRONT_IMPOSSIBLE : IMPOSSIBLE) : (TABLE[`${Math.sign(flips)},${Math.sign(shoves)},${Math.min(2, Math.abs(shoves))}`] ?? TABLE['0,0,0']);
  let name = entry.name;
  let points = entry.points + Math.max(0, Math.abs(flips) - 1) * 300 + extraShoves * 200 + Math.max(0, Math.abs(wraps) - 1) * 400;
  if (Math.abs(wraps) >= 2) name = `${Math.abs(wraps) === 2 ? 'Double' : `${Math.abs(wraps)}x`} ${name}`;
  if (Math.abs(flips) >= 2) {
    const count = Math.abs(flips);
    name = `${count === 2 ? 'Double' : count === 3 ? 'Triple' : `${count}x`} ${name}`;
  }
  if (extraShoves > 0) {
    const degrees = Math.abs(shoves) * 180;
    name = flips === 0 ? `${shoves > 0 ? 'FS ' : ''}${degrees} Shove-it` : `${name} ${degrees}`;
  }
  // The four stances, as Skater XL names them, from which way you're rolling and which end
  // pops: rolling forward, the tail is an ollie and the nose a nollie; rolling backwards, the
  // tail (now in front) is fakie and the nose (now behind) is switch.
  const stance = family === 'nollie' ? (fakie ? 'Switch' : 'Nollie') : fakie ? 'Fakie' : '';
  if (stance) name = name === 'Ollie' ? (stance === 'Nollie' ? 'Nollie' : `${stance} Ollie`) : `${stance} ${name}`;
  if (family === 'nollie' || fakie) points = Math.round(points * 1.2);
  return { name, points, flips, shoves: turns };
}

/** The grabs you pick with a hand and the stick (see pickGrab). */
export type BaseGrab =
  | 'Indy'
  | 'Melon'
  | 'Nose Grab'
  | 'Tail Grab'
  | 'Mute'
  | 'Method'
  | 'Stalefish'
  | 'Crail'
  | 'Roast Beef'
  | 'Seatbelt';
/** Grabs you get to by tweaking one (see tweakedGrab): the board hauled round, or a foot kicked off it. */
export type TweakGrab = 'Japan' | 'Judo' | 'Madonna' | 'Airwalk' | 'Benihana' | 'Nosebone' | 'Tailbone';
export type GrabName = BaseGrab | TweakGrab | 'Double Grab';

/**
 * Where each grab takes hold: which hand, how far along the board (-1 the tail tip .. 1 the
 * nose tip), which edge (1 the toe edge, -1 the heel edge, 0 the middle of a tip), and how far
 * the rider folds over to get there.
 * - Indy: back hand, toe edge between the feet. Melon: front hand, heel edge between the feet.
 * - Mute: front hand, toe edge. Stalefish: back hand round behind the back leg, heel edge.
 * - Method: front hand on the heel edge, knees bent and the board hauled up behind.
 * - Nose and tail grabs: the tips.
 * - Crail: the back hand reaching right up to the nose, toe edge. Seatbelt: the front hand across
 *   the body to the tail, toe edge. Roast Beef: the back hand down between the legs, heel edge.
 * - Japan: a mute with the knees tucked and the board hauled up behind, nose down.
 * - Judo, Madonna, Airwalk: the front hand on the nose and the front foot kicked off it (forward,
 *   down behind, and scissored with the back foot). Benihana: a tail grab, the back foot kicked off.
 * - Nosebone, Tailbone: a nose or tail grab with the legs pushed out straight.
 *
 * Append new grabs at the end: the order is the multiplayer wire format (see net/snapshot.ts).
 */
export const GRABS: Record<GrabName, { hand: 'front' | 'back'; along: number; edge: -1 | 0 | 1; fold: number; points: number }> = {
  Indy: { hand: 'back', along: 0, edge: 1, fold: 0.9, points: 150 },
  Melon: { hand: 'front', along: 0.05, edge: -1, fold: 0.65, points: 150 },
  Mute: { hand: 'front', along: 0.15, edge: 1, fold: 0.9, points: 175 },
  Stalefish: { hand: 'back', along: -0.2, edge: -1, fold: 0.55, points: 200 },
  Method: { hand: 'front', along: 0.1, edge: -1, fold: 0.4, points: 250 },
  'Nose Grab': { hand: 'front', along: 0.95, edge: 0, fold: 0.9, points: 175 },
  'Tail Grab': { hand: 'back', along: -0.95, edge: 0, fold: 0.85, points: 175 },
  Crail: { hand: 'back', along: 0.85, edge: 1, fold: 1.05, points: 225 },
  'Roast Beef': { hand: 'back', along: 0.02, edge: -1, fold: 0.85, points: 225 },
  Seatbelt: { hand: 'front', along: -0.85, edge: 1, fold: 0.95, points: 225 },
  Japan: { hand: 'front', along: 0.1, edge: 1, fold: 0.75, points: 325 },
  Judo: { hand: 'front', along: 0.85, edge: -1, fold: 0.55, points: 375 },
  Madonna: { hand: 'front', along: 0.8, edge: 1, fold: 0.5, points: 400 },
  Airwalk: { hand: 'front', along: 0.85, edge: -1, fold: 0.45, points: 400 },
  Benihana: { hand: 'back', along: -0.9, edge: 0, fold: 0.7, points: 375 },
  Nosebone: { hand: 'front', along: 0.95, edge: 0, fold: 0.7, points: 275 },
  Tailbone: { hand: 'back', along: -0.95, edge: 0, fold: 0.7, points: 275 },
  // Both hands at once, the front on the nose and the back on the tail (see DOUBLE_GRAB_FRONT).
  'Double Grab': { hand: 'back', along: -0.92, edge: 0, fold: 1, points: 300 },
};

/** Where a Double Grab's front hand takes hold (the back hand's is in GRABS). */
export const DOUBLE_GRAB_FRONT = { along: 0.92, edge: 0 as const };

/**
 * A grab in a grind only reaches the part of the board that's free, so it's turned into one that
 * makes sense for the grind (you can't grab the nose of a crook):
 * - Nose on the edge (a crook, nosegrind, noseslide, noseblunt): the tail. The back hand a Tail
 *   Grab, the front across to it, a Seatbelt.
 * - Tail on it (a 5-0, smith, feeble, tailslide, blunt): the nose. The front hand a Nose Grab, the
 *   back up to it, a Crail.
 * - The middle (a 50-50, board or lipslide): either end or an edge, as asked, and both hands, a Double Grab.
 * @param asked The grab the hand and stick (or key) went for.
 * @param both  Both hands are going for it (both bumpers, triggers, or J and L).
 */
export function grindGrab(grind: GrindName, asked: GrabName, both: boolean): GrabName {
  const part = GRIND_PART[grind];
  const hand = GRABS[asked].hand;
  if (part === 'nose' || part === 'front') return hand === 'back' ? 'Tail Grab' : 'Seatbelt';
  if (part === 'tail' || part === 'back') return hand === 'front' ? 'Nose Grab' : 'Crail';
  if (both) return 'Double Grab';
  // A foot can't come off mid-grind, and the board can't be hauled anywhere: the plain grab.
  return asked in FOOT_OFF_BASE ? FOOT_OFF_BASE[asked as keyof typeof FOOT_OFF_BASE] : asked;
}

/** The grab a tweaked one came from, for a grind (where the board stays on the edge). */
const FOOT_OFF_BASE = { Japan: 'Mute', Judo: 'Nose Grab', Madonna: 'Nose Grab', Airwalk: 'Melon', Benihana: 'Tail Grab', Nosebone: 'Nose Grab', Tailbone: 'Tail Grab' } as const;

/** How far the stick has to be pushed to pick a grab other than the hand's own (see pickGrab). */
export const GRAB_PICK = 0.5;

/**
 * The grab a hand goes for, Shredders style: the hand's own grab with the stick left alone (the
 * back hand an Indy, the front a Melon), or the one the stick points at. `across` is the stick
 * toward the toes (positive) or the heels, `along` toward the nose (positive) or the tail.
 * - Back hand: up a Crail, down a Tail Grab, toward the heels a Stalefish, toward the toes a Roast Beef.
 * - Front hand: up a Nose Grab, down a Seatbelt, toward the toes a Mute, toward the heels a Method.
 */
export function pickGrab(hand: 'front' | 'back', across: number, along: number): BaseGrab {
  const pushed = Math.hypot(across, along) >= GRAB_PICK;
  const upDown = Math.abs(along) >= Math.abs(across);
  if (hand === 'back') {
    if (!pushed) return 'Indy';
    if (upDown) return along > 0 ? 'Crail' : 'Tail Grab';
    return across < 0 ? 'Stalefish' : 'Roast Beef';
  }
  if (!pushed) return 'Melon';
  if (upDown) return along > 0 ? 'Nose Grab' : 'Seatbelt';
  return across > 0 ? 'Mute' : 'Method';
}

/**
 * The grab a tweak turns this one into, if it has a name of its own: toward the toes (`way` 1) or
 * the heels (-1). Feet only come off a skateboard. Null: it's the same grab, tweaked (STEEZY).
 */
export function tweakedGrab(grab: GrabName, way: -1 | 1, snowboard: boolean): TweakGrab | null {
  switch (grab) {
    case 'Mute':
      return 'Japan';
    case 'Nose Grab':
      return snowboard ? 'Nosebone' : way > 0 ? 'Judo' : 'Madonna';
    case 'Melon':
      return snowboard ? null : 'Airwalk';
    case 'Tail Grab':
      return snowboard ? 'Tailbone' : 'Benihana';
    default:
      return null;
  }
}

/** The grabs that kick a foot off the board, and which one. */
export const FOOT_OFF: Partial<Record<GrabName, 'front' | 'back' | 'both'>> = { Judo: 'front', Madonna: 'front', Airwalk: 'both', Benihana: 'back' };

export type GrindName =
  | '50-50'
  | '5-0'
  | 'Nosegrind'
  | 'Crooked Grind'
  | 'Smith Grind'
  | 'Feeble Grind'
  | 'Boardslide'
  | 'Lipslide'
  | 'Noseslide'
  | 'Tailslide'
  | 'Bluntslide'
  | 'Nosebluntslide'
  // Skater XL's other angled grinds (append new ones: the order is the wire format). Any grind can
  // also be done dark, the board flipped onto its grip (see GrindState.dark): a darkslide.
  | 'Overcrook'
  | 'Willy'
  | 'Suski'
  | 'Salad';

/** How far across the edge (degrees) the board must be turned for a blunt. */
export const BLUNT_ACROSS = 50;
/**
 * The edge counts as on an end's kick (a tail or noseslide, or a blunt) from `tolerance` (m)
 * inside that end's truck, the wheels' width; nearer the middle it's between the trucks.
 */
export const BLUNT_TRUCK_OVER = { tolerance: 0.03 };
/**
 * Crooks (and overcrooks) are angled less than you'd think: pressing the nose, the board from this
 * many degrees off the edge is on its front truck angled, not a nosegrind.
 */
export const CROOK_FROM = 16;
/**
 * Short of square across (under 60°), it's only a blunt with the edge well out on the kick, this far
 * past the truck (m): on the truck itself, steeply angled, it's still a crook (or a smith).
 */
export const BLUNT_KICK_IN = 0.05;

export const SLIDES: ReadonlySet<GrindName> = new Set(['Boardslide', 'Lipslide', 'Noseslide', 'Tailslide', 'Bluntslide', 'Nosebluntslide']);
/** An end jammed right over the edge, the board stood up steeply: see skater/blunt.ts. */
export const BLUNTS: ReadonlySet<GrindName> = new Set(['Bluntslide', 'Nosebluntslide']);

/** Parts of the board that can land on an edge, as distance from the centre toward the nose. */
export const BOARD_PARTS = { tail: -0.42, back: -0.27, middle: 0, front: 0.27, nose: 0.42 } as const;
export type BoardPart = keyof typeof BOARD_PARTS;

/** Where along the board each grind rides the edge. */
export const GRIND_PART: Record<GrindName, BoardPart> = {
  '50-50': 'middle',
  '5-0': 'back',
  Nosegrind: 'front',
  'Crooked Grind': 'front',
  'Smith Grind': 'back',
  'Feeble Grind': 'back',
  Boardslide: 'middle',
  Lipslide: 'middle',
  Noseslide: 'nose',
  Tailslide: 'tail',
  Bluntslide: 'back',
  Nosebluntslide: 'front',
  Overcrook: 'front',
  Willy: 'front',
  Suski: 'back',
  Salad: 'back',
};

/**
 * The angled grinds, by the truck on the edge and where the free end goes:
 * - Front truck: a crooked grind has the nose over the edge (the tail back on your side); an
 *   overcrook is turned the other way, the tail over; a willy is a crook with the tail pushed down.
 * - Back truck: a smith dips the nose down on your side, a feeble over the far side; a suski and a
 *   salad are the same with the nose held up level instead of dipped.
 */
export const ANGLED: ReadonlySet<GrindName> = new Set(['Crooked Grind', 'Overcrook', 'Willy', 'Smith Grind', 'Feeble Grind', 'Suski', 'Salad']);
/** Angled on the front truck (see ANGLED). */
export const FRONT_ANGLED: ReadonlySet<GrindName> = new Set(['Crooked Grind', 'Overcrook', 'Willy']);

/** Each angled grind's tail-down form, on the same truck the same way round. */
const TAIL_DOWN: Partial<Record<GrindName, GrindName>> = { 'Smith Grind': 'Suski', 'Feeble Grind': 'Salad', 'Crooked Grind': 'Willy', Overcrook: 'Willy' };
/** The board's pitch (rad) that tips an angled grind into its tail-down form, and back: apart, so it can't flicker between them. */
const TAIL_DOWN_IN = 0.14;
const TAIL_DOWN_OUT = 0.05;

/** The tail-down form of the angled grind `base`, if there's one. */
export function tailDownOf(base: GrindName): GrindName | null {
  return TAIL_DOWN[base] ?? null;
}

/** On the foot sticks an angled grind is named by how the board's pitched: `base` dipped, its tail-down form past level. */
export function grindFromPitch(base: GrindName, current: GrindName, pitch: number): GrindName {
  const down = TAIL_DOWN[base];
  if (!down) return base;
  return pitch > (current === down ? TAIL_DOWN_OUT : TAIL_DOWN_IN) ? down : base;
}

/**
 * An angled grind with the nose lifted (the front-foot stick pulled down, as it lifts the nose in the
 * air; W on the keyboard): a smith comes up into a suski, a feeble into a salad, and a crook's tail
 * drops into a willy (the tail pushed down does that too). Let go and it's the grind it locked into.
 */
export function angledVariant(base: GrindName, noseLift: number, tailPress: number): GrindName {
  if (base === 'Crooked Grind') return tailPress > 0.5 || noseLift > 0.5 ? 'Willy' : base;
  if (base === 'Smith Grind' || base === 'Suski') return noseLift > 0.5 ? 'Suski' : 'Smith Grind';
  if (base === 'Feeble Grind' || base === 'Salad') return noseLift > 0.5 ? 'Salad' : 'Feeble Grind';
  return base;
}

/**
 * Skater XL style: the grind comes from which part of the board lands on the edge and
 * the board's angle to it, with the feet (lean: -1 tail, 1 nose) able to press an end down.
 * @param part  Part of the board touching the edge.
 * @param angle Unsigned angle between the board and the edge, 0..π/2.
 * @param trucksEven Both trucks landed together (a flat 50-50).
 * @param canBlunt There's somewhere for a blunt to sit: a rail, or a ledge's top under the board gone over (not the drop).
 * @param noseOver The nose points over the far side (a ledge's top, or a rail's far side from
 *   where you came in): on the back truck that's a feeble, turned the other way a smith.
 * @param contact Where the board really is at contact, when known (the game always knows):
 *   `crossAt`, where the edge crosses the board in metres from its middle toward the nose, and
 *   `crossed`, the board's middle over on the far side from where you came. Then, as on a real
 *   board and in Skater XL, it's geometry alone: the kick of the end reaching back across the
 *   edge rides it, a tail or noseslide with the board on your side, the blunt with both trucks
 *   over and the board on the far side; the edge between the trucks is a board or lipslide.
 */
export function grindFromContact(part: BoardPart, angle: number, noseCrossed: boolean, lean: number, trucksEven: boolean, canBlunt = true, noseOver = false, contact?: { crossAt: number; crossed: boolean }): GrindName {
  const deg = (angle * 180) / Math.PI;
  const nose = part === 'nose' || part === 'front';
  if (contact && deg >= BLUNT_ACROSS) {
    // How far out toward the reaching end the edge crosses: past its truck, it's on the kick.
    const out = noseCrossed ? contact.crossAt : -contact.crossAt;
    if (out >= BOARD_PARTS.front - BLUNT_TRUCK_OVER.tolerance) {
      if (contact.crossed && canBlunt && (deg >= 60 || out >= BOARD_PARTS.front + BLUNT_KICK_IN)) return noseCrossed ? 'Nosebluntslide' : 'Bluntslide';
      if (deg >= 60) return noseCrossed ? 'Noseslide' : 'Tailslide';
    } else if (deg >= 60) {
      // Between the trucks: a board or lipslide, unless you're pressing the end reaching across
      // from your side, which settles it onto that end's kick.
      const pressingIt = noseCrossed ? lean > 0.5 : lean < -0.5;
      if (pressingIt && !contact.crossed) return noseCrossed ? 'Noseslide' : 'Tailslide';
      return noseCrossed ? 'Boardslide' : 'Lipslide';
    }
  }
  // Coming in within 30° lines the board up for a straight grind: a 50-50 unless you
  // press an end down, or come in a little angled onto one truck.
  if (deg < 30) {
    if (lean < -0.5) return '5-0';
    // Pressing the nose angled a little, it's a crook (or turned back off the edge, an overcrook), not a nosegrind.
    if (lean > 0.5 && deg >= CROOK_FROM) return noseOver ? 'Crooked Grind' : nose ? 'Overcrook' : 'Nosegrind';
    if (lean > 0.5) return 'Nosegrind';
    if (deg < 12 || trucksEven || part === 'middle') return '50-50';
    return nose ? 'Nosegrind' : '5-0';
  }
  // Properly angled, like Skater XL: the way the nose points picks it, and pressing an end can move
  // it onto that truck. The nose over the edge, it's a crook on the front truck, a feeble on the back
  // (holding the tail, or the back truck landing). The nose turned back off it toward your side, it's a smith (on the back
  // truck), an overcrook if it's the front truck that landed. A lifted nose makes a crook a willy, a smith
  // a suski and a feeble a salad (see angledVariant). The board keeps the way it landed.
  if (deg < 60) {
    // (Over the edge, pressing neither end, the truck that landed is the one you're on.)
    if (noseOver) return lean > 0.5 || (Math.abs(lean) <= 0.5 && nose) ? 'Crooked Grind' : 'Feeble Grind';
    // Turned back off the edge it's whichever truck landed on it: the back truck a smith, the front
    // truck (the board's middle gone over, the tail over the far side) an overcrook, unless you're
    // holding the tail down, which keeps you on the back truck in a smith.
    return nose && lean >= -0.5 ? 'Overcrook' : 'Smith Grind';
  }
  // Pressing an end down is a tail or noseslide, never a board or lipslide. It's the end over
  // the edge that sits on it (the rest of the board back on the side you came from): the one
  // you pressed, or if that's still on your side, the one that did go over.
  const slid: GrindName = noseCrossed ? 'Boardslide' : 'Lipslide';
  if (Math.abs(lean) > 0.5) return noseCrossed ? 'Noseslide' : 'Tailslide';
  if (part === 'nose' && noseCrossed) return 'Noseslide';
  if (part === 'tail' && !noseCrossed) return 'Tailslide';
  return slid;
}

/**
 * Changing grind mid-grind by pressing an end down. Along the edge, where the trucks ride it,
 * you rock from one truck to the other: 50-50, 5-0, nosegrind. Across it, a skateboard's trucks
 * are in the way: the edge can't pass a truck to reach another part of the board, so a slide
 * stays the slide it landed as (a boardslide pushed toward the tail hangs up on the back truck
 * instead: see Skater's `hang`). A snowboard has no trucks, so its slides shift freely.
 * (Jamming a tail or noseslide into a blunt, the same end, is in Skater.)
 */
export function grindWithLean(base: GrindName, lean: number, trucks = true): GrindName {
  const straight = base === '50-50' || base === '5-0' || base === 'Nosegrind';
  if (straight) return lean < -0.5 ? '5-0' : lean > 0.5 ? 'Nosegrind' : base;
  const slide = base === 'Boardslide' || base === 'Lipslide' || base === 'Noseslide' || base === 'Tailslide';
  if (slide && !trucks) return lean < -0.5 ? 'Tailslide' : lean > 0.5 ? 'Noseslide' : base;
  // Slides on a skateboard, and smith or feeble (which side the nose points, not which foot presses), stay put.
  return base;
}

export interface GrindChoice {
  name: GrindName;
  /** Board yaw relative to the direction of travel, radians. */
  boardAngle: number;
}

/**
 * Picks the grind from how the board meets the edge.
 * @param angle   Unsigned angle between the board and the edge, 0..π/2.
 * @param noseLeads Whether the nose points in the direction of travel.
 * @param noseCrossed For perpendicular slides: the nose went over the edge (boardslide) rather than the tail (lipslide).
 * @param lean    Left stick Y at contact: +1 forward (nose), -1 back (tail).
 */
export function chooseGrind(angle: number, noseLeads: boolean, noseCrossed: boolean, lean: number): GrindChoice {
  const deg = (angle * 180) / Math.PI;
  const forwardYaw = noseLeads ? 0 : Math.PI;
  if (deg < 22) {
    if (lean > 0.5) return { name: 'Nosegrind', boardAngle: forwardYaw };
    if (lean < -0.5) return { name: '5-0', boardAngle: forwardYaw };
    return { name: '50-50', boardAngle: forwardYaw };
  }
  if (deg < 58) {
    const tilt = (35 * Math.PI) / 180;
    if (noseLeads) return { name: 'Crooked Grind', boardAngle: tilt };
    return { name: lean < -0.5 ? 'Feeble Grind' : 'Smith Grind', boardAngle: Math.PI - tilt };
  }
  const across = Math.PI / 2;
  if (lean > 0.5) return { name: 'Noseslide', boardAngle: across };
  if (lean < -0.5) return { name: 'Tailslide', boardAngle: -across };
  return noseCrossed ? { name: 'Boardslide', boardAngle: across } : { name: 'Lipslide', boardAngle: -across };
}

/**
 * The air's trick with the spin landed with it named in, as skaters say it: a Fakie Ollie that went
 * round backside is a Fakie BS 180, a Kickflip a BS 180 Kickflip, a Nollie a Nollie FS 180.
 */
export function spinName(label: string, side: 'FS' | 'BS', spun: number): string {
  const s = /^(Fakie|Nollie|Switch) /.exec(label);
  const stance = s ? s[1] : label === 'Nollie' ? 'Nollie' : '';
  const rest = s ? label.slice(s[0].length) : label === 'Nollie' ? 'Ollie' : label;
  const spin = `${side} ${spun}`;
  const name = rest === 'Ollie' ? spin : `${spin} ${rest}`;
  return stance ? `${stance} ${name}` : name;
}
