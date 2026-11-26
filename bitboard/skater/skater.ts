import * as THREE from 'three';
import { FeetReader, sticksAsFeet, type Stick } from '../feet';
import type { PopGesture } from '../gesture';
import type { InputFrame } from '../input';
import { Score, type ComboEntry } from '../score';
import {
  BLUNTS,
  BOARD_PARTS,
  pickGrab,
  plantTrick,
  type PlantTrick,
  ANGLED,
  angledVariant,
  FRONT_ANGLED,
  grindGrab,
  tweakedGrab,
  BLUNT_ACROSS,
  GRABS,
  GRIND_PART,
  grindFromPitch,
  tailDownOf,
  grindFromContact,
  grindWithLean,
  rotationTrick,
  shoveSense,
  SLIDES,
  spinName,
  type BoardPart,
  type GrabName,
  type GrindName,
} from '../tricks';
import { snowGrindFromContact, snowGrindWithLean } from '../snowGrinds';
import { StickLock } from '../stickLock';
import { closestOnEdge, pointOnEdge, type GrindEdge } from '../world/grind';
import { BLUNT_ANGLES, bluntSeat, NOSEBLUNT_DEPTH, RAIL_BLUNT_ANGLES } from './blunt';
import type { Solid } from '../world/solids';
import { STEP_UP, World, type GroundHit, type Surface, type WallHit } from '../world/world';

export type Mode = 'ground' | 'air' | 'grind' | 'bail';

const WORLD_UP = new THREE.Vector3(0, 1, 0);
/** How hard speed over a map's soft top speed bleeds off: m/s² per (m/s over) squared (see World.speedLimit). */
const OVER_LIMIT_DRAG = 0.06;
/** Coming down harder than this (m/s into the ground) is a slam; powder soaks up a little more. */
const SLAM = 17;
/** On a snowboard: twice the skateboard's slam (soft snow, strapped in), and a wall hit twice as hard before it's a bail. */
const SNOW_SLAM = SLAM * 2;
const SNOW_WALL_BAIL = 2;
/** Snowboard flips: top rate with the stick held (rad/s), and how far off feet-down you can land one. */
const SNOW_FLIP_RATE = 6.6;
/** A snowboard's full ollie, as a share of a skateboard's (strapped in, a heavier board: it jumped too high), and how much of the hang off a ramp it keeps (see TUNING.airFloat). */
const SNOW_POP = 0.82;/** A snowboard's smallest hop (m/s): the old small ollie, still enough to get up onto a rail (a skateboard's tap is a baby hop: see TUNING.popMin). */
const SNOW_HOP = 3.2;
/** An impossible takes this much longer than a flip flicked as hard: the board's swung right round the foot, end over end. */
const WRAP_TIME = 1.15;
/** An impossible takes over the shove-it its scoop started this soon into the air (s), swinging the board back square in WRAP_UNSHOVE. */
const WRAP_TAKEOVER = 0.7;
const WRAP_UNSHOVE = 0.12;
/** A stick scoop's shove-it holds this long (s) before the board starts turning, in case it's going on round into an impossible. */
const SCOOP_HOLD = 0.1;
const SNOW_FLOAT = 0.85;
const SNOW_LAND_FLIP = (85 * Math.PI) / 180;
/** Skateboard flips, holding a grab: the rate (rad/s) a flip turns at. */
const SKATE_FLIP_RATE = 7.6;
/** How far off feet-down (radians) a skateboard flip still lands. */
const SKATE_LAND_FLIP = (65 * Math.PI) / 180;
/** Seconds a grab has to be held tweaked to count. */
const GRAB_TWEAK_HOLD = 0.2;
/** A boneless or fastplant jumps off the planted foot: its pop, as a share of an ollie's. */
const PLANT_POP = 1.1;
/** Seconds the stick has to point at another grab to change to it, and under which a grab just taken is renamed, not counted twice. */
const GRAB_SETTLE = 0.1;
const GRAB_RENAME = 0.25;
/** How far a tweak bones out a grab that hasn't a name of its own (see Skater.tweak). */
const GRAB_TWEAK_BONE = 0.8;
/** A full shifty turns the snowboard this far under you: sideways, set for a boardslide. */
const SNOW_SHIFTY = Math.PI / 2;
/** Where along a snowboard (m from its middle) its pressed end rides the edge, in the grinds that press one. */
const SNOW_PRESS: Partial<Record<GrindName, number>> = { '5-0': -0.58, Nosegrind: 0.58 };
/**
 * How far the lean has to go before a grind pop-out aims off to that side, skateboard and
 * snowboard (see TUNING.popOutAngle for how far it then aims).
 */
const POP_OUT_DEAD = 0.25;
/** The back stick all the way into a bottom corner (partway there's a smith or feeble: see the trick list). */
const tailCornered = (s: Stick): boolean => s.y < -0.35 && Math.abs(s.x) > 0.35 && Math.hypot(s.x, s.y) > 0.85;
/**
 * A pop out of a sloped rail follows the rail: you keep going along it, and the pop's scaled by this
 * much per unit of its slope (sine of the angle), so down a rail it's a small nudge rather than a
 * flight over the drop, and up one it's enough to clear the rail rising ahead. Held to GRIND_POP_RANGE.
 */
const GRIND_POP_SLOPE = 1.2;
const GRIND_POP_RANGE = [0.35, 1.6] as const;
/**
 * Least a pop off bowl coping aimed into the bowl turns in (radians): the lip curves away from a
 * straight line off it, so a pop-out's usual small aim would carry you across the lip and back
 * out over it onto the deck, never down the wall.
 */
const DROP_IN_TURN = 0.6;
/**
 * Stalls (see stepGrind): a grind come to a stop on a level edge holds there, named for the grind
 * it was (a 50-50 an axle stall), stopped STALL_SETTLE (s) on an edge no steeper than STALL_LEVEL
 * (its direction's y). The brake held in a grind slows it STALL_BRAKE (m/s a second) to a stop for
 * one, and held keeps it there. Steering past STALL_EXIT (after STALL_MIN, so the lean you came in
 * on doesn't drop you straight off) comes off that side; let go of the brake, after STALL_MAX it
 * tips off by itself. Off a coping into the ramp you drop back in, DROP_IN_SPEED (m/s) off it.
 */
const STALL_BRAKE = 9;
const STALL_SETTLE = 0.12;
const STALL_LEVEL = 0.03;
const STALL_EXIT = 0.6;
const STALL_MIN = 0.25;
const STALL_MAX = 3;
const DROP_IN_SPEED = 1.2;
const STALL_POINTS = 150;
/** Up a quarter pipe at its coping going for it, slower than this (m/s up) you stall on it (see stallOntoCoping); faster, you go on up into the air. */
const STALL_RISE = 6;
/** What a grind's called stalled. */
const STALL_NAMES: Record<GrindName, string> = {
  '50-50': 'Axle Stall',
  '5-0': '5-0 Stall',
  Nosegrind: 'Nosegrind Stall',
  'Crooked Grind': 'Crooked Stall',
  'Smith Grind': 'Smith Stall',
  'Feeble Grind': 'Feeble Stall',
  Boardslide: 'Rock N Roll',
  Lipslide: 'Lip Stall',
  Noseslide: 'Nose Stall',
  Tailslide: 'Tail Stall',
  Bluntslide: 'Blunt Stall',
  Nosebluntslide: 'Noseblunt Stall',
  Overcrook: 'Overcrook Stall',
  Willy: 'Willy Stall',
  Suski: 'Suski Stall',
  Salad: 'Salad Stall',
};
const SNOW_POP_OUT_DEAD = 0.4;
/**
 * How fast (per second) the lean held through a grind is taken as the grind's own: in the grinds
 * the lean steers (crooks, smiths, feebles, turned-in 5-0s and nosegrinds), only leaning on past
 * it aims the pop-out, so popping out of a pinched crook doesn't throw you off sideways.
 */
const LEAN_SETTLE = 3;
/** The grinds where leaning steers the board on the edge (see pinch), so a held lean isn't an aim. */
const LEAN_STEERED: ReadonlySet<GrindName> = new Set<GrindName>([...ANGLED, 'Nosegrind', '5-0', 'Noseslide', 'Tailslide']);
/** The grinds along the edge on the trucks: a cross lock can be held from any of them (see stepGrind). */
const STRAIGHT: ReadonlySet<GrindName> = new Set<GrindName>(['50-50', '5-0', 'Nosegrind']);
/** How far the left stick has to be held while loading to pre-lean for a flip. */
const SNOW_PRELOAD = 0.5;
/** On a run-in ramp (see Solid.guide), how quickly you're swung onto its line (1/s) and drawn onto its middle (m/s per m off it). */
const GUIDE_TURN = 6;
const GUIDE_CENTER = 3;
/** A run-in ramp only lines you up if you're already riding along it within this much (radians). */
const GUIDE_CATCH = (25 * Math.PI) / 180;
/** Ollied off a run-in ramp, you top out this far over what it's aimed at (m). */
const GUIDE_CLEAR = 0.2;
/** Only this far under what it's aimed at (m), up by its lip, does a run-in ramp put you onto it. */
const GUIDE_REACH = 1.2;
/** Seconds a pre-lean holds after it's let go (the pop comes on the release). */
const PRELOAD_KEEP = 0.25;
/** The snowboard's left stick in the air: within this of straight up or down (radians) a push is up or down, further over sideways (see StickLock). */
const SNOW_FLIP_CONE = (32 * Math.PI) / 180;
/** In the air, the stick pushed this far against the pre-lean throws the flip. */
const SNOW_AIR_THROW = 0.5;
/** Held on past this share of the way round, a flip goes round again. */
const FLIP_AGAIN = 0.8;
/** Seconds into the air a pre-leaned snowboarder's left alone to throw the flip (see flipPending). */
const FLIP_PENDING = 0.4;

/**
 * The pre-lean the left stick holds while loading a snowboard ollie (see Skater.preLean): along
 * the board (up or down) for a flip, across it for a roll, and which way it leans. In the air a
 * push the other way throws it.
 */
export function snowLean(f: Stick): { axis: 'flip' | 'roll'; sign: 1 | -1 } | null {
  if (Math.hypot(f.x, f.y) < SNOW_PRELOAD) return null;
  return Math.abs(f.x) > Math.abs(f.y) ? { axis: 'roll', sign: f.x > 0 ? 1 : -1 } : { axis: 'flip', sign: f.y > 0 ? 1 : -1 };
}
/** For this long (s) after landing, a press already held is a butter straight away. */
const LAND_BUTTER = 0.3;
/** Seconds a press has to be held to be a butter rather than an ollie being loaded. */
const BUTTER_SETTLE = 0.3;
/** Past this far the stick loads a pop (see FeetReader's LOAD) rather than buttering. */
const BUTTER_FULL = 0.6;
/** Seconds a stick sits in the light-press zone before the board starts to bend. */
const BUTTER_PRESS = 0.1;
/**
 * Snowboard turning (see `snowTurn`): how fast steering twists the board (rad/s) rolling and
 * standing, and pressed into a butter; how fast it swings sideways for a hockey stop and eases
 * back onto its line with the stick let go; the edge's grip carving and skidding (1/s); the
 * board's angle to the travel where the carve starts to break loose into a skid; and how hard
 * a fully sideways board scrubs speed off (m/s²).
 */
const SNOW_TURN = 2.6;
const SNOW_PIVOT = 2.2;
const SNOW_BUTTER_SPIN = 2;
const SNOW_STOP_SWING = 7;
/**
 * A speed check (the skateboard's powerslide input on a snowboard: the foot sticks pushed opposite
 * ways, or brake while turning): the board kicked this far across the line (rad), skidding to
 * scrub speed off, then back on its edge when let go; above this speed (m/s). Brake alone is
 * still the hockey stop, square across.
 */
const SNOW_CHECK_ANGLE = (55 * Math.PI) / 180;
const SNOW_CHECK_MIN = 2;
const SNOW_STRAIGHTEN = 1.5;
const SNOW_CARVE_GRIP = 7;
const SNOW_SKID_GRIP = 0.4;
const SNOW_CARVE = (18 * Math.PI) / 180;
const SNOW_SCRUB = 9;
/**
 * A speed check or hockey stop scrubs this hard instead (m/s² at a board right across): a sharp
 * check, like the skateboard's powerslide, even down a face steep enough to pull most of a carve's
 * scrub straight back.
 */
const SNOW_CHECK_SCRUB = 16;
/**
 * Reverts (see Skater.startRevert): how soon after landing the powerslide input makes one (s),
 * the least speed for one (m/s), how fast the board comes round (rad/s), the speed it scrubs off
 * (m/s²) and what it scores.
 */
const REVERT_WINDOW = 0.55;
const REVERT_MIN = 2;
const REVERT_TURN = 9;
const REVERT_SCRUB = 1;
const REVERT_POINTS = 150;
/** A boned ollie or a tweaked trick (STEEZY, tagged under it as it lands): what it adds to the trick. */
const STEEZY_POINTS = 150;
/** A foot stick pushed this far loads a pop (FeetReader's LOAD), so manuals stop short of it. */
const MANUAL_MAX = 0.6;
/**
 * Manual balance (see stepManual), in the board's tip where 1 is the middle of the balance:
 * the stick depth that holds it there (about halfway), the tip that counts as balanced, past
 * which the end scrapes, how far the wobble moves it, and how hard a scrape drags (m/s²).
 */
const MANUAL_SWEET = 0.43;
const MANUAL_BALANCE = [0.5, 1.5] as const;
const MANUAL_SCRAPE = 1.5;
const MANUAL_WOBBLE = 0.2;
/**
 * The stick depths that hold the board at the bottom and the top of the balance: most of the
 * way from the lean line to where a pop loads (MANUAL_MAX), so there's plenty of room to work
 * it; only the last bit before the pop scrapes.
 */
const MANUAL_STICK = [0.3, 0.54] as const;
const SCRAPE_DRAG = 5;
/**
 * The SKATE. scheme's right stick held in the air to pick a grind (see Skater.flickItFeet): held
 * at least this far out; within FLICK_IT_STRAIGHT° of straight up or down it presses that end,
 * down to FLICK_IT_ANGLED° the board turns partway (FLICK_IT_ANGLE of a quarter turn) with that end
 * pressed, down to FLICK_IT_SIDE° it turns right across pressed, and nearer the side across unpressed.
 */
const FLICK_IT_HELD = 0.5;
/** Rolling backward or forward faster than this (m/s) turns the sticks round for it, or back (see Skater.ownFeet). */
const STICKS_TURN = 0.3;
/** Both sticks this near the middle count as let go, for turning the sticks round (see Skater.ownFeet). */
const STICKS_FREE = 0.35;
const FLICK_IT_STRAIGHT = 70;
const FLICK_IT_ANGLED = 40;
const FLICK_IT_SIDE = 15;
const FLICK_IT_ANGLE = 0.4;
const FLICK_IT_PRESS = 0.6;
/** A controller's board turned right across, no end pressed: the air drift stops this short (m), the edge between the trucks (see airDrift). */
const BOARDSLIDE_DRIFT_SHORT = 0.08;
/** Landing squat (see Skater.landing): seconds to sink into it, and to stand back up (plus more the deeper it was). */
const LAND_SINK = 0.07;
const LAND_RISE = 0.22;
const LAND_RISE_DEEP = 0.35;
/**
 * After landing, no popping again for this long (s), plus up to LAND_POP_COOLDOWN_HARD more the
 * harder you came down (a big drop): the board settles before it'll go again. A manual still
 * catches straight off the landing; only the pop waits.
 */
const LAND_POP_COOLDOWN = 0.18;
const LAND_POP_COOLDOWN_HARD = 0.17;
/** Popping out of a grind: how far past centre the stick must flick, and how soon after letting go. */
const GRIND_FLICK_THROUGH = 0.25;
const GRIND_FLICK_WINDOW = 0.2;
/**
 * Or a quick pop, like off the ground: a foot stick pressed past GRIND_PRESS (back down,
 * front up) for no longer than GRIND_TAP and let go. Held longer, it's a press (5-0,
 * nosegrind), and letting go just settles back into the grind.
 */
const GRIND_PRESS = 0.5;
const GRIND_TAP = 0.2;
const GRIND_SNAP = 0.07;
/** Largest gap between two boxes' edges lined up end to end that you grind straight across. */
const CONTINUE_GAP = 0.35;
/** Parallel edges closer than this to the one you left are off limits until you land: dropping off, or popping. */
const SIBLING_DROP = 1.2;
const SIBLING_HOP = 0.7;
/** Seconds into a pop out of a grind before you can lock back onto the same edge. */
const REGRIND_AIR = 0.2;
/**
 * Pinching an angled grind (crooked, smith, feeble), like the real thing: lean toward the
 * ledge and the wheel pinches against the edge, opening the angle up and locking you in;
 * lean away and the board straightens until it slips into a straight grind (a crook into a
 * nosegrind, a smith or feeble into a 5-0). Rate is how fast the angle moves (rad/s at full
 * lean), SLIP the angle below which it's straight.
 */
const PINCH_RATE = 0.9;
const PINCH_SLIP = (14 * Math.PI) / 180;
/**
 * Skater XL's triggers turn the board on round on the edge: hold a crook or smith pinched all the
 * way in (leaning at least TURN_ON_STEER, for TURN_ON_HOLD s) and it keeps turning, past
 * SLIDE_TURN_ON (degrees off the line) into the slide on that end of the board: a crook into a
 * noseslide, a smith into a tailslide. Lean back the other way and the slide turns back, under
 * SLIDE_TURN_BACK, into the crook or smith. (Apart, so it can't flicker between them.)
 */
const TURN_ON_STEER = 0.6;
const TURN_ON_HOLD = 0.25;
const SLIDE_TURN_ON = (68 * Math.PI) / 180;
const SLIDE_TURN_BACK = (60 * Math.PI) / 180;
const TURNED_ON: Partial<Record<GrindName, GrindName>> = { 'Crooked Grind': 'Noseslide', Willy: 'Noseslide', 'Smith Grind': 'Tailslide', Suski: 'Tailslide' };
const TURNED_BACK: Partial<Record<GrindName, GrindName>> = { Noseslide: 'Crooked Grind', Tailslide: 'Smith Grind' };
/** Within this far of a joint in a rail (m), the board's heading blends into the next piece's. */
const JOINT_BLEND = 0.25;
/** How hard you have to lean on one truck to start swinging it into a crooked or smith. */
const TURN_IN_STEER = 0.35;
/** How fast a half-turned board swings back straight when you stop leaning (rad/s). */
const TURN_BACK_RATE = 1.6;
/** A foot stick's sideways push mid-grind shifts its truck only past this (see stepGrind), so a stick held down to press isn't a shift. */
const SHIFT_DEAD = 0.3;
/** Too much weight on the nose (or tail) in a grind brakes it: extra drag per radian pressed past rest. */
const PRESS_DRAG = 5;
/**
 * Pressing in too deep (a heavy nose or tail, a truck hung up in a boardslide) only ever slows
 * you down to this speed (m/s), never to a stop: digging in costs speed, it doesn't end the grind.
 */
const PRESS_FLOOR = 1.5;

/**
 * A kink's bend, taken as rounded over this much rail (m): a real joint isn't a point, and this
 * is what decides how fast you have to be going to fly off one (see liftsOff).
 */
const KINK_BEND = 1.2;
/** The least a joint has to bend down (rad, about 6°) to be a kink you can fly off: see liftsOff. */
const KINK_MIN = 0.1;
/**
 * A nose or tailslide rides the edge here along the board (m from its middle): just out past the
 * truck, the wheels locked against the edge's face, not out on the tip.
 */
const SLIDE_SEAT = 0.31;

/**
 * Whether a joint bending the rail down out from under you (`into` the way you're going, `onto`
 * the next piece's way) throws you off it at `speed`: like the real thing (and Skater XL, whose
 * rails are just physics), when the bend asks for more pull down than gravity has. Slow, you
 * follow it round; hauling, you carry on straight off it. `bend` is the pieces' average length:
 * a curve made of short pieces bends tighter than a kink between two long ones.
 */
export function liftsOff(into: THREE.Vector3, onto: THREE.Vector3, bend: number, speed: number): boolean {
  const drop = Math.asin(THREE.MathUtils.clamp(into.y, -1, 1)) - Math.asin(THREE.MathUtils.clamp(onto.y, -1, 1));
  // A smooth curve (a rainbow rail's hump, a rope over a rise) is cut into short pieces each bent
  // only a little: you hold on round it at any speed, as in Skater XL. Only a real kink throws you.
  if (drop < KINK_MIN) return false;
  const curvature = drop / Math.min(KINK_BEND, bend);
  return speed * speed * curvature > TUNING.gravity * Math.sqrt(1 - Math.min(1, into.y * into.y));
}

/** Most pieces of a line `lineOf` walks each way: plenty for a pool's coping all the way round. */
const LINE_MAX = 400;

/** Every edge joined to `edge` end to end (its whole rail, ledge run or ring of coping), itself included. */
export function lineOf(edge: GrindEdge): Set<GrindEdge> {
  const line = new Set<GrindEdge>([edge]);
  for (const way of ['next', 'prev'] as const) {
    let e = edge[way];
    for (let i = 0; e && !line.has(e) && i < LINE_MAX; i++, e = e[way]) line.add(e);
  }
  return line;
}

/** Takes `amount` off a grind's speed, but not below PRESS_FLOOR (see there). */
function pressDrag(gr: { speed: number }, amount: number): void {
  if (gr.speed > PRESS_FLOOR) gr.speed = Math.max(PRESS_FLOOR, gr.speed - amount);
}
/**
 * Landing slides: a board that comes down off your line swivels round the rest of the way
 * instead of bailing, if you're going fast enough. Needs SLIDE_BASE m/s plus SLIDE_PER_RAD for
 * every radian it's off (fully sideways needs about 7 m/s). A shove this close to a half turn
 * slides round too.
 */
const SLIDE_BASE = 1.5;
const SLIDE_PER_RAD = 3.5;
const SLIDE_SHOVE = (75 * Math.PI) / 180;
/** How fast the board swivels round in a slide (rad/s, plus a bit more with speed), and the drag while it's across. */
const SLIDE_TURN = 3.2;
const SLIDE_DRAG = 4;
/**
 * Powerslides: how far across the travel the board is kicked (rad), how fast it swings out
 * (rad/s), how hard it scrubs fully sideways (m/s²), and the slowest you can still hold one (m/s).
 * You need to be going half top push speed to kick one out.
 */
const POWERSLIDE_ANGLE = (80 * Math.PI) / 180;
const POWERSLIDE_SWING = 7;
const POWERSLIDE_SCRUB = 6;
const POWERSLIDE_MIN = 1.5;
/** How far off the line of travel an angled grind (crooked, smith, feeble) sits. */
const ANGLED_GRIND_MIN = (20 * Math.PI) / 180;
const ANGLED_GRIND_MAX = (55 * Math.PI) / 180;
/** Crooks and smiths lock in no deeper than this across the edge; pinching takes them further. */
const ANGLED_GRIND_START = (26 * Math.PI) / 180;
/**
 * How hard the nose (crooked) or tail-side truck (smith) is pressed, from a shallow lock-in
 * to fully pinched in: the pinch works the board over the edge and presses it down together.
 */
const ANGLED_PRESS: Partial<Record<GrindName, { shallow: number; deep: number }>> = {
  'Crooked Grind': { shallow: -0.22, deep: -0.62 },
  Overcrook: { shallow: -0.22, deep: -0.62 },
  'Smith Grind': { shallow: -0.15, deep: -0.45 },
  // The smith on the rail's other side.
  'Feeble Grind': { shallow: -0.15, deep: -0.45 },
  // The crook's mirror on the back truck: pressed down on the tail, the nose up, pinched in deeper.
  Suski: { shallow: 0.35, deep: 0.62 },
  Salad: { shallow: 0.35, deep: 0.62 },
};
/**
 * Board pitch in each grind (positive lifts the nose): where it rests, and how far the
 * foot sticks can press it either way. A crooked rests with the nose pressed all the way
 * down and the tail up; pulling the back foot down levels it out.
 */
/**
 * How far a board or lipslide on a rail rocks either way on it, like a teeter-totter (about
 * 30°): the nose dipped and the tail up, or the other way, with the same foot presses as every
 * grind's pitch, the board pivoting on the rail (see edgeAlongBoard). Not every one's dead level.
 * Only on a rail: on a ledge the deck lies on its top (see GRIND_PITCH).
 */
const BOARDSLIDE_TILT = 0.52;
const GRIND_PITCH: Record<GrindName, { rest: number; min: number; max: number }> = {
  '50-50': { rest: 0, min: -0.08, max: 0.08 },
  '5-0': { rest: 0.32, min: 0.14, max: 0.48 },
  Nosegrind: { rest: -0.2, min: -0.32, max: -0.08 },
  'Crooked Grind': { rest: -0.55, min: -0.72, max: -0.1 },
  'Smith Grind': { rest: -0.35, min: -0.55, max: 0 },
  'Feeble Grind': { rest: -0.05, min: -0.3, max: 0.2 },
  // (On a rail they rock much further: see BOARDSLIDE_TILT.)
  Boardslide: { rest: 0, min: -0.08, max: 0.08 },
  Lipslide: { rest: 0, min: -0.08, max: 0.08 },
  // Pressed in hard, like Skater XL, the end digs in much deeper (and drags more: PRESS_DRAG).
  // Flat on the end, pressed in only a little further up (about 15°).
  // (Resting pressed down a little, about 6°: the end weighted onto the edge, not lying flat.)
  Noseslide: { rest: -0.1, min: -0.37, max: 0 },
  Tailslide: { rest: 0.1, min: 0, max: 0.37 },
  // Blunts stand up much steeper: see grindPitch (these are only placeholders).
  Bluntslide: { rest: 0.7, min: 0.7, max: 0.95 },
  Nosebluntslide: { rest: -0.7, min: -0.95, max: -0.7 },
  // An overcrook sits on the nose like a crook. A willy's tail is pushed down (the nose up); a
  // suski's and a salad's nose is pressed right up, not dipped like a smith's.
  Overcrook: { rest: -0.5, min: -0.7, max: -0.1 },
  Willy: { rest: 0.35, min: 0.2, max: 0.55 },
  // Stood all the way down on the back truck: the nose up high, like a 5-0 pressed right in.
  Suski: { rest: 0.42, min: 0.3, max: 0.55 },
  Salad: { rest: 0.42, min: 0.3, max: 0.55 },
};
/**
 * Dark grinds (darkslides): come down onto an edge with the board this close (rad) to halfway
 * through a kickflip or heelflip, upside down (or caught there: see catchDark), and whatever grind
 * it is, it's done on the grip: a dark boardslide, a dark 50-50. Pop out and the board flips on
 * round the rest of the way, over DARK_FLIP_OUT s.
 */
const DARK_CATCH = (40 * Math.PI) / 180;
const DARK_FLIP_OUT = 0.3;
/** What a grind's worth on top for being done dark. */
const DARK_POINTS = 150;
/** Caught upside down mid-flip (see catchDark): how fast it settles there, and finishes round when let go (s). */
const DARK_SETTLE = 0.1;
const DARK_FINISH = 0.25;
/** Blunts are aimed a little off square, the end hanging off the edge trailing behind. */
const BLUNT_TRAIL = (12 * Math.PI) / 180;
/** How far either side of an edge to look for a ledge top (see ledgeTop), inside the narrowest bench. */
const LEDGE_PROBE = 0.12;
/**
 * Across an edge, the tail and nose tips are only 15cm from the trucks, so a tailslide
 * (noseslide) overshot a touch would land on the truck and turn into a blunt. The tips get
 * this head start (metres) in picking which part lands, so a blunt takes the truck put right on it.
 */
const TIP_BIAS = 0.08;
/**
 * How far an end has to be pressed (0..1: the foot stick's depth, or Shift+Q/E) to jam it into a
 * blunt, and how far it has to stay pressed to hold one. Partway is a tail or noseslide.
 */
/**
 * A stick out at its rim counts as jammed in only when it's also pushed at least this far toward
 * that end (down for the tail): a diagonal swing down and across is a blunt, but mostly sideways
 * with a little down (turning the board for a tailslide) stays a tailslide.
 */
const JAM_DOWN = 0.5;
/** Where along the board (m from its middle) a blunt's kick hooks the lip: just past the truck. */
const BLUNT_HOOK = 0.36;
/** How far (m) to look for the edge a pressed turn aims at (see aimShift). */
const AIM_REACH = 5;
/** The air drift toward an edge stops this far (m) short of its line, the board reaching over it (see airDrift). */
const DRIFT_SHORT = 0.25;
/** Half the skateboard's width (m), matching the model (see SkaterModel's BOARD_WIDTH). */
const BOARD_HALF_WIDTH = 0.155;
/** Taking off within this (m) of an edge's line, there's no telling which side you came at it from (see cameFrom). */
const ON_LINE = 0.05;
/**
 * Riding onto a coping without an ollie (see rideOntoCoping): only up a wall steeper than this
 * (the board's up, its y: about 30° and over, a quarter's top, not a gentle bank), and only
 * arriving at it running along it, within this angle of it (radians): any steeper and you air out.
 */
const COPING_WALL = 0.87;
const COPING_ANGLE = (45 * Math.PI) / 180;
/** Going up off a quarter pipe steeper than this (the share of your speed that's upward: about 44°), it's off vert, keeping all its lift. */
const VERT_CLIMB = 0.7;
/**
 * Off a quarter pipe with the board steeper than this (its up's y: about 40° and over, the top of
 * any quarter), it's off vert too, whichever way you were carving: you come back down into it.
 */
const VERT_UP = 0.77;
/**
 * An ollie on a transition (a quarter pipe or a bowl's wall) goes straight up, as much of a full
 * pop as the board's up is upright, but never less than this of it: up the face low on the curve,
 * a little extra air off the top.
 */
const TRANSITION_POP_MIN = 0.35;
/**
 * Airs or coping grinds off the top of a ramp's wall, by how steeply you go up it to its lip (at
 * takeoff), as Skate and Skater XL share them out. Carving up at an angle, up to COPING_AUTO, you
 * can come down onto the coping and grind it, no input needed (Skate: grind the coping by carving
 * up to it at an angle). Steeper it's an air, out and back in, unless a foot stick (or on the
 * keyboard the lean, shift or tweak key) is held coming up to the coping, up to COPING_REACH
 * (Skater XL: a stick moved just before the coping rolls you into a grind; sticks still, you air).
 * Steeper still, all but square on, it's always an air.
 */
const COPING_AUTO = (56 * Math.PI) / 180;
const COPING_REACH = (75 * Math.PI) / 180;
/** Off vert, the board turns this fast (rad/s) onto the way you'll ride back in (or onto the coping, going for a grind). */
/** Leaving a wall this near (m, across) a coping, it's that wall's coping, to grind (see copingHere). */
const COPING_NEAR = 0.8;
/** Off vert going for the coping, it draws you over the coping's line from up to this high (m) over it (see grindMagnet). */
const COPING_PULL_HEIGHT = 6;
/** Off vert going for the coping, come down this far (m) past where you took off without catching it: missed, back into the ramp. */
const MISSED_COPING = 0.3;
const REENTRY_TURN = 4;
/** In the air, going up away from a surface faster than this (m/s) is passing it, never landing on it. */
const SEPARATING = 0.5;
/** Off vert, how fast (m/s) you're sent back in over the ramp, so you come down into it, not onto the lip. */
const VERT_IN = 0.35;
/**
 * Popped low on a quarter pipe and come up against its top in the air (see upTheLip): how much of
 * the speed into the wall is carried on up it, the rest lost as landing on it would.
 */
const LIP_CARRY = 0.5;
/** How far below a coping (m) riding up to it still catches it: the board's this near the top of a steep wall. */
const COPING_BELOW = 0.6;
/** At contact, the board's middle this far (m) or more to one side of an edge shows which end is over it (see startGrind). */
const BODY_SIDE = 0.08;
/** How far pressed in (see TUNING.bluntPress) jams a slide into a blunt, and holds one: a little less, so it doesn't flicker at the line. */
const bluntPress = () => TUNING.bluntPress;
const bluntHold = () => Math.max(TUNING.leanStick, TUNING.bluntPress - 0.25);
/**
 * In a board or lipslide the edge can sit anywhere between the trucks, up to this far (m) from
 * the middle, where the wheels meet it and that truck catches, and no further; caught, the
 * truck drags this hard (m/s²).
 */
const HANG_REACH = 0.2;
const HANG_DRAG = 1.2;
/** In a board or lipslide, a press up to this deep only weights the board; past it the board creeps, at up to this (of the middle-to-truck distance per second) at full press. */
const HANG_DEADZONE = 0.35;
const HANG_CREEP = 1.3;
function tipBias(part: BoardPart, boardDir: THREE.Vector3, edgeDir: THREE.Vector3): number {
  if (part !== 'tail' && part !== 'nose') return 0;
  const along = Math.abs(boardDir.dot(edgeDir)) / Math.hypot(edgeDir.x, edgeDir.z);
  return along < Math.cos(Math.PI / 3) ? TIP_BIAS : 0;
}

/** Each grind's pitch range; blunts sit the same on a rail as on a ledge top (see blunt.ts). */
/**
 * Between two edges close together (both sides of a box or a narrow ledge), the one you're
 * coming at: how far the rider's body is from the edge's line, as a score penalty. With the
 * board across, its nose or tail can already reach past the near edge to the far one; this
 * keeps you on the side you came from instead of locking onto the far edge. It's the same for
 * every part of the board on an edge, so it only picks the edge, never the grind.
 */
function nearSide(edge: GrindEdge, body: THREE.Vector3): number {
  return closestOnEdge(edge, body).horizontal * 0.5;
}

function grindPitch(name: GrindName, boardAngle = 0, rail = false): { rest: number; min: number; max: number } {
  const press = ANGLED_PRESS[name];
  if (press) {
    // How far across the edge the board is, 0 just angled to 1 pinched all the way in.
    const off = Math.abs(boardAngle) < Math.PI / 2 ? Math.abs(boardAngle) : Math.PI - Math.abs(boardAngle);
    const depth = THREE.MathUtils.clamp((off - PINCH_SLIP) / (ANGLED_GRIND_MAX - PINCH_SLIP), 0, 1);
    const rest = THREE.MathUtils.lerp(press.shallow, press.deep, depth);
    // Pressed on the nose (negative) it can go a little deeper and lift back to level; on the tail, the mirror.
    if (press.deep > 0) return { rest, min: Math.min(rest - 0.3, 0), max: Math.max(rest, press.deep) + 0.12 };
    return { rest, min: Math.min(rest, press.deep) - 0.12, max: Math.max(rest + 0.3, 0) };
  }
  if (!BLUNTS.has(name)) return GRIND_PITCH[name];
  const { rest, max: limit } = rail ? RAIL_BLUNT_ANGLES : BLUNT_ANGLES;
  const max = Math.max(rest, Math.min(limit, (TUNING.bluntMaxAngle * Math.PI) / 180));
  // Pressing it in only stands it up further: flatter, a ledge top would stop the tail.
  return name === 'Bluntslide' ? { rest, min: rest, max } : { rest: -rest, min: -Math.max(rest, max * NOSEBLUNT_DEPTH), max: -rest };
}
/** An angled grind's whole pitch on the foot sticks: from its own deepest dip right up to its tail-down form's. */
function posedPitch(base: GrindName, boardAngle: number): { rest: number; min: number; max: number } {
  const dipped = grindPitch(base, boardAngle);
  const down = tailDownOf(base);
  return down ? { ...dipped, max: grindPitch(down, boardAngle).max } : dipped;
}
/** How far a full stick press moves the pitch from rest, radians. */
const GRIND_PITCH_CONTROL = 0.45;
/** On the foot sticks, how far into a press toward the tail-down form (a willy, suski, salad) an angled grind's board comes up level. */
const POSED_LEVEL = 0.3;
/** A tail or noseslide eases from its resting angle into your press over this long (s) after locking on. */
const SLIDE_SETTLE = 0.35;
/**
 * A blunt's press is soft, then digs in: up to BLUNT_DIG_FROM of the way past the lean line it
 * only stands the board up BLUNT_SOFT of the way to its steepest, eased so a wobbling stick
 * barely moves it; past that, the rest of the way. It settles in over BLUNT_SETTLE (s), like a
 * tail or noseslide, and follows the press at BLUNT_FOLLOW (1/s), slower than other grinds.
 */
const BLUNT_SOFT = 0.35;
const BLUNT_DIG_FROM = 0.8;
const BLUNT_SETTLE = 0.3;
const BLUNT_FOLLOW = 5;
/** How far a blunt stands up (0 at rest, 1 steepest) for `stand`, the press past the lean line (0..1): soft, then dug in. */
export function bluntStand(stand: number): number {
  const s = THREE.MathUtils.clamp(stand, 0, 1);
  if (s < BLUNT_DIG_FROM) return BLUNT_SOFT * THREE.MathUtils.smoothstep(s, 0, BLUNT_DIG_FROM);
  return BLUNT_SOFT + (1 - BLUNT_SOFT) * THREE.MathUtils.smoothstep(s, BLUNT_DIG_FROM, 1);
}
export const RADIUS = 0.3;

/**
 * Wallies and wallrides: ollie into a wall and the wheels roll up onto it instead of bouncing
 * off. It's the ollie that gets you there, so only this soon (s) after leaving the ground, and
 * only on a face wide enough to roll on (WALL_WIDTH either side of where you hit: not a lamp post
 * or a palm trunk).
 *
 * Square on it's a wallie: the front wheels hit the face of a ledge, the board stands up vertical
 * against it for a moment and your momentum carries you on up and over onto it, still rolling
 * forward. Only a ledge no taller than you can ollie (see maxOllie), and close enough that the
 * speed going in carries you up to it. A taller wall square
 * on is just a wall.
 *
 * At an angle it's a wallride, carried along a face standing at least WALL_FACE above the board.
 */
const WALL_WINDOW = 0.6;
/** A snowboard jib (see Solid.jib) is taken this long (s) after leaving the snow. */
const JIB_WINDOW = 0.9;
const WALL_FACE = 0.9;
/** A wallride needs a face at least this tall off the ground in front of it. */
const WALLRIDE_TALL = 1.5;
const WALL_WIDTH = 0.6;
/**
 * A ledge's face (lower than WALL_FACE above the board, too low to wallride) wallies from well off
 * square too: down to this (cos of the angle off square, about 83°: nearly alongside it), so ollieing
 * into the side of a ledge you ride beside is a wallie up it (and on into a grind), not a bounce off it.
 */
const WALLIE_LEDGE_ANGLE = 0.12;
/** Share of the speed you came at the face with that a wallie carries on over the top. */
const WALLIE_CARRY = 0.85;
/**
 * Wallies are forgiving (the user asked for it): you can wallie pretty much anything no higher than
 * your chest (WALLIE_MAX_HEIGHT, m off the ground in front of it), as narrow as WALLIE_WIDTH either side
 * of where you hit it. One still catches up to WALLIE_WINDOW s into the air and falling as fast as
 * WALLIE_FALL m/s, from WALLIE_MIN_SPEED m/s with WALLIE_MIN_INTO of it into the face, off any
 * takeoff; and short of the top by up to WALLIE_BOOST m/s of climb, the wheels carry you the rest.
 */
const WALLIE_WINDOW = 1;
const WALLIE_FALL = 3.5;
const WALLIE_MIN_SPEED = 2;
const WALLIE_MIN_INTO = 0.3;
const WALLIE_MAX_HEIGHT = 1.4;
const WALLIE_WIDTH = 0.15;
const WALLIE_BOOST = 4;
/**
 * Wallies up walls too tall to get on top of: anywhere from square on to this off square (cos of the
 * angle, about 35°), the front wheels ride up the face along your line, diagonally if you came at it
 * that way (almost a wallride, more head on), then you come back off it. Shallower is a wallride. It
 * takes a proper stretch of wall, not a post or a trunk.
 */
const WALLIE_DIAGONAL = 0.82;
/**
 * A wallie keeps your momentum: back off a wall you roll away with this share of the speed you came
 * into it with, the wheels hardly drag on the face (WALLIE_FRICTION, m/s²), and into a grind off a
 * ledge you carry this share of your whole speed along it.
 */
const WALLIE_RETURN = 0.85;
const WALLIE_FRICTION = 0.3;
const WALLIE_GRIND_CARRY = 0.9;
/** After a wallie over a ledge, how long (s) before its edge can catch you in a grind. */
const WALLIE_NO_GRIND = 0.3;
/**
 * Wallie into a grind: carried along the ledge at least this fast (m/s) as you top out (you came at
 * it at an angle), you set down on its edge, just this far (m) in over the lip, and it's a grind.
 */
const WALLIE_GRIND_ALONG = 1.5;
const WALLIE_ONTO_EDGE = 0.05;
/** A wallie into a grind pops you up off the lip this fast (m/s): a little air, then down onto the edge. */
const WALLIE_HOP = 2;
/** Least speed to ride a wall at all (m/s), and least of it going into the wall. */
const WALL_MIN_SPEED = 3;
const WALL_MIN_INTO = 0.6;
/** Within this of square to the wall (cos of the angle off it) it's a wallie, up the face; shallower, a wallride along it. */
const WALLIE_SQUARE = 0.75;
/** A tall face rides as a wallride coming at it from anything short of this square on (cos of the angle off square, about 20°). */
const WALLRIDE_SQUARE = 0.94;
/** Share of the speed into the wall turned upward as the wheels roll onto it, and the most upward speed it gives (m/s). */
const WALL_LIFT = { wallie: 0.85, wallride: 0.55 };
const WALL_RISE = { wallie: 5.5, wallride: 4.5 };
/** Gravity on the wall, eased so a wallride hangs a moment, and the wheels' drag along it (m/s²). */
const WALL_GRAVITY = 0.75;
const WALL_FRICTION = 1.2;
/** How far the board tips over onto the wall from flat (rad), and how fast: a wallie stands right up the face, quickly, a wallride rolls nearly onto its side. */
const WALL_TILT = { wallie: 1.4, wallride: 1.3 };
const WALL_TILT_RATE = { wallie: 30, wallride: 14 };
/** Longest you stay on (s), and how fast you can be sliding back down before you come off (m/s). */
const WALL_MAX = { wallie: 0.8, wallride: 1.4 };
const WALL_SLIP = { wallie: 0.5, wallride: 2.5 };
/** Pushed off the face as you come away (m/s), and a pop off it a little softer than off the ground. */
const WALL_PUSH = { wallie: 2.5, wallride: 1.5 };
const WALL_POP = 0.8;
/** How deep the knees bend riding a wall (as the crouch in the air, 0..1). */
const WALL_CROUCH = 0.55;
/** The most of the climb up the wall (m/s upward) a pop off it keeps on top of its own. */
const WALL_POP_CARRY = 1.5;

/**
 * Pole jams: a rail sloping up out of the ground at least this steeply (dir.y, about 20°) is a pole
 * to roll straight up onto, front truck first, without an ollie. Lined up within POLE_LINE (rad)
 * of it, at POLE_MIN_SPEED or more, with the board's middle within POLE_SIDE (m) of its line.
 */
const POLE_SLOPE = 0.35;
const POLE_LINE = (25 * Math.PI) / 180;
const POLE_MIN_SPEED = 2;
const POLE_SIDE = 0.35;
/** A rail steep enough to be a pole jam. */
const isPole = (e: GrindEdge) => e.kind === 'rail' && Math.abs(e.dir.y) >= POLE_SLOPE;
/** Scratch for the pole jam check, which runs every step on the ground. */
const poleTravel = new THREE.Vector3();
const poleClimb = new THREE.Vector3();
const poleTruck = new THREE.Vector3();

/** Tuning, grouped so it can be tweaked in one place while playtesting. */
/**
 * Where each grind decision goes, for tuning grinds by feel: the dev build sends them to a log
 * file (see main.ts); otherwise nothing listens.
 */
export const grindLog: { sink: ((entry: Record<string, unknown>) => void) | null } = { sink: null };

export const TUNING = {
  /** Downward pull, m/s². Real life is 9.8; a bit more feels snappier. */
  gravity: 12.5,
  /** Push drive while the foot is on the ground (m/s²). */
  pushForce: 12.5,
  /** Seconds per push stroke, the share of it with the foot on the ground, and time between pushes. */
  pushStroke: 0.68,
  pushContact: 0.65,
  pushInterval: 0.7,
  /** Speed each push adds (m/s), up to top push speed; pushing at the top just holds it there. */
  pushGain: 3.75,
  maxPushSpeed: 18.5,
  grip: 12,
  turnRate: 2.6,
  airSpin: 5.2,
  /**
   * Wind-up, like Skater XL: loaded for a pop, turning only turns this share as much and
   * winds the shoulders up instead, taking windupTime to wind fully. The pop releases it:
   * you start spinning that way, and spinning goes up to windupSpin faster for that air.
   */
  windupTurn: 0.1,
  windupTime: 0.4,
  windupSpin: 0.7,
  popBase: 4,
  popCharge: 1.4,
  /** Pop of the smallest ollie, barely loaded (m/s): a quick tap or flick is a baby hop, about 20 cm. A full crouch pops popBase + popCharge. */
  popMin: 2.3,
  /**
   * Share of a kicker's upward speed kept as you roll off it (the rest is soaked up in the knees),
   * and the most upward speed a kicker can hand you, rolled off or ollied off (m/s).
   */
  rampLift: 0.225,
  maxLaunch: 2.25,
  /** Gravity at the top of an air off a ramp, as a share of normal: lower hangs longer. */
  airFloat: 0.55,
  brake: 7,
  // Snow: a waxed snowboard on powder, a little draggier than wheels on concrete.
  friction: { concrete: 0.15, wood: 0.3, sand: 5.5, water: 8, fall: 8, snow: 0.35 } as Record<Surface, number>,
  /**
   * How close the board must come to an edge to lock on, past the board itself (m): like Skater
   * XL, where a grind rail is a tube about 0.1 thick around its line and the board locks on when
   * any of it (its full width, turned however it is) touches the tube; a little more here for the
   * wheels and the deck's edge, which the board's contact points (down its middle) leave out.
   */
  grindCapture: 0.15,
  /** Gentle pull onto a ledge you're lined up with and coming down on; 0 is pure Skater XL (no pull). */
  grindMagnet: 0.6,
  /** Grind friction (m/s²): metal rails are slicker than concrete ledges; slides drag more. */
  grindFriction: 0.3,
  railFriction: 0.18,
  slideFriction: 0.8,
  /** Popping out of a grind is softer than an ollie off the ground: about two thirds of a normal pop,
   * soft to hard by how long it was loaded, the same as an ollie. */
  grindPop: 0.675,
  /** Sideways hop when bumping out of a grind. */
  bumpOut: 1.8,
  /**
   * Popping out of a grind leaning one way, like Skater XL: you keep your speed and it turns up
   * to this far (radians) off the line of the rail, plus a nudge (m/s) to clear it. Skateboard,
   * then snowboard (aimed with the triggers, or the stick when it isn't pre-leaning a flip).
   */
  popOutAngle: 0.21,
  popOutNudge: 0.54,
  snowPopOutAngle: 0.08,
  snowPopOutNudge: 0.35,
  landingTolerance: (52 * Math.PI) / 180,
  wallBailSpeed: 9,
  /** Stick flicks and scoops: seconds for the board to come round, plus a little per extra turn. */
  flickTime: 0.7,
  /** A flip (kickflip, heelflip) takes this long instead, slower than a shove-it's scoop. */
  flipTime: 0.88,
  flickExtra: 0.05,
  /**
   * Keyboard and touch flicks have no stick speed to go by: every press is the same sharp one (see
   * `flickPace`), nothing to time or hold. Only a controller's sticks set how fast a trick goes.
   */
  keyFlickPace: 0.55,
  /**
   * Keyboard: pressing tweak or shift while the board's still flipping catches it early, so the
   * tweak starts at once instead of after the whole flip. From this far through the flip (0..1),
   * the rest of the turn takes this long (s).
   */
  keyCatchFrom: 0.3,
  keyCatchTime: 0.08,
  /** Landing with a flicked board this close to done still counts as caught. */
  landingCatch: (35 * Math.PI) / 180,
  /**
   * Coming down on a rail or ledge with a flip or shove this close to done: it's caught onto the
   * edge, so a shove-it locks in from about two thirds of the way round (a full shove takes most
   * of a pop's air to finish on its own).
   */
  grindCatch: (25 * Math.PI) / 180,
  /** Tapping a flip key this soon before touching a ledge picks a nose/tail grind instead of flipping. */
  grindTap: 0.15,
  /** A foot stick pulled this far (not all the way, which loads a pop) leans on that end: manuals, and grinds. */
  leanStick: 0.25,
  /**
   * Blunt leniency (radians): pressing an end over a ledge or rail, a spin (the triggers) that
   * comes within this of square across it catches there, that end over, and stops. 0 is off
   * (pure Skater XL: let go of the spin yourself).
   */
  bluntLeniency: 0.5,
  /** How far an end has to be pressed in (0..1) to jam a tail or noseslide up into a blunt. */
  bluntPress: 0.75,
  /** How steep a blunt stands at a full press (degrees, up to the 85° limit in blunt.ts). */
  bluntMaxAngle: 75,
  /** How long a stick has to sit partway before a manual starts, so pulling through to a pop doesn't count. */
  manualDelay: 0.12,
  /** Seconds after take-off before shifting and tweaking kick in (just clear of the pop itself). */
  tweakWindow: 0.1,
  /** Air drift from shifting in the air, for lining up with a ledge: acceleration and total. */
  airDrift: 2.5,
  airDriftMax: 1.2,
  /** How fast the board swings round when shifted 90° (per second, eased). */
  shiftRate: 10,
};

/**
 * One way the board turns in a trick: roll for flips, yaw for shove-its.
 * Stick flicks give a target to turn to; held keys spin it freely and letting
 * go tries to catch it at the nearest whole turn.
 */
interface BoardAxis {
  angle: number;
  /** Angle it's settling to. */
  target: number | null;
  /** Direction of turn: -1, 0 or 1. */
  dir: number;
  /** Easing toward the target: where it started, how long it's been going, and how long it takes. */
  from: number;
  elapsed: number;
  duration: number;
}

interface ActiveTrick {
  entry: ComboEntry;
  family: 'ollie' | 'nollie';
  fakie: boolean;
  points: number;
  time: number;
  roll: BoardAxis;
  yaw: BoardAxis;
  /**
   * An impossible: the board end over end round the popping foot (positive the nose coming up
   * and back over: round the back foot off the tail; negative round the front foot off the nose).
   */
  wrap: BoardAxis;
  /** Whole flips, half-turn shoves and wraps the current name is based on. */
  named: { flips: number; shoves: number; wraps: number };
  /** How fast the last flick sent it round (see `flickPace`): low a clean snap, high a lazy, steezy one. */
  pace: number;
  /** When (trick time) a flip key was tapped, for picking a nose/tail grind instead (see grindTap). */
  keyFlipAt: number | null;
  /** Popped with a foot planted on the ground (a no comply, boneless or fastplant: see Skater.plantFor). */
  plant?: PlantTrick;
  /** A kickflip or heelflip caught upside down, held there for a darkslide (see catchDark). */
  darkHold?: boolean;
}

function axis(turns: number, unit: number, base = TUNING.flickTime): BoardAxis {
  return { angle: 0, target: turns * unit, dir: Math.sign(turns), from: 0, elapsed: 0, duration: flickDuration(turns, base) };
}

/** A flick of n turns comes round in about the time of one, a touch longer for doubles and 360s. */
/** A flick in the air: which way, and how fast the flip goes (see `flickPace`). */
interface Flick {
  dir: -1 | 1;
  pace: number;
}

/** A sharp snap comes round quick; the laziest flick that counts floats round slow. */
export function flickPace(speed: number): number {
  return THREE.MathUtils.lerp(1.3, 0.55, Math.max(0, Math.min(1, speed)));
}

/**
 * A shove-it goes round as fast as the stick scooped it, over a wider range than a flip: snapped,
 * quicker than a flick; scooped slow, a lazy float that needs the air to come round.
 */
export function shovePace(speed: number): number {
  return THREE.MathUtils.lerp(1.5, 0.5, Math.max(0, Math.min(1, speed)));
}

/** How loaded a pop is from how far down the rider is crouched: 0 barely, 1 all the way. */
export function popLoad(crouch: number): number {
  return Math.max(0, Math.min(1, (crouch - 0.3) / 0.65));
}

function flickDuration(turns: number, base = TUNING.flickTime): number {
  return base + TUNING.flickExtra * Math.max(0, Math.abs(turns) - 1);
}

/** Points the axis at a new target, easing from wherever it is now. */
function aim(a: BoardAxis, target: number, duration: number): void {
  a.from = a.angle;
  a.target = target;
  a.elapsed = 0;
  a.duration = duration;
}

function axisCaught(a: BoardAxis): boolean {
  if (a.target === null) return a.dir === 0;
  return Math.abs(a.angle - a.target) < 1e-4;
}

interface GrindState {
  edge: GrindEdge;
  s: number;
  /** +1 travelling a→b, -1 b→a. */
  travel: 1 | -1;
  speed: number;
  name: GrindName;
  /** The grind you locked into; pressing an end down changes it, letting go comes back to it. */
  base: GrindName;
  /** Board yaw relative to the direction of travel. */
  boardAngle: number;
  /** Board pitch, positive lifting the nose: each grind's own, worked with the foot sticks. */
  pitch: number;
  /** Which way the board crosses the edge in slides, for keeping the rider's side. */
  side: number;
  /**
   * The far side of the edge, flat in the world: a ledge's top, or on a rail the side away
   * from where you came in (null when you came straight down it). A back-truck grind with the
   * nose over this side is a feeble, turned away from it a smith.
   */
  over: THREE.Vector3 | null;
  /** Came at the edge with it on your toe side (frontside), not behind your heels (see slideLabel). */
  frontside: boolean;
  /** Which blunt this slide can stand up into: -1 a bluntslide, 1 a nosebluntslide, 0 neither (nowhere for the truck to go). */
  bluntable: -1 | 0 | 1;
  /**
   * A jam can stand this slide up into a blunt. On a ledge, always. On a rail only once the
   * press has eased off (under bluntHold) and comes in again: holding the stick jammed from
   * the start digs the tail or noseslide in deeper, and jamming it in again is the blunt.
   */
  jamArmed: boolean;
  /**
   * A board or lipslide pushed toward an end: how far the board has slid that way across the
   * edge, -1 (the back truck caught on it) to 1 (the front truck). See HANG_REACH.
   */
  hang: number;
  /** How hard the grinding end is pressed in past where it rests, 0..1: slides dig in, blunts stand up. */
  pressure: number;
  /** Eases the rider from where they were onto the edge instead of teleporting. */
  settle: THREE.Vector3;
  /** How long it's been held pinched all the way in, turning on toward a slide (see TURN_ON_HOLD). */
  turnHold: number;
  /** Turned round into this grind by leaning this way (pinching +1, straightening -1): held there till the lean's let go. 0: free. */
  turnLock: number;
  /** A cross lock 50-50 on a rail: each truck pinched on the other side of it (see stepGrind). */
  crossLock: boolean;
  /** On one truck because the other was shifted off a 50-50 (see turnIn): let go straight, it's a 50-50 again. */
  shifted: boolean;
  /** The back stick's sideways push shifts the back truck: false while one held into the grind is still held (see SHIFT_DEAD). */
  shiftArmed: boolean;
  /** Time since the grind last changed, and time spent stalled. */
  sinceChange: number;
  stalled: number;
  /** In a stall (see STALL_NAMES): seconds held (-1: not stalled), and its line in the combo. */
  stall: number;
  stallEntry: ComboEntry | null;
  balance: number;
  drift: number;
  /** The lean held through the grind, catching up with the stick (see LEAN_SETTLE). */
  leanHeld: number;
  /** The stance it was done in, for its name: '' (regular), 'Fakie', 'Nollie' or 'Switch'. */
  stance: string;
  /** Done dark: the board flipped over onto its grip (a darkslide, a dark 50-50). */
  dark: boolean;
  /** Which way the board flipped into it (-1 a kickflip, 1 a heelflip), to flip out of it the same way. */
  darkFlip: number;
  /** The brake can stall it: false while a brake held as it locked on (catching a darkslide with B) is still held. */
  brakeArmed: boolean;
  entry: ComboEntry;
}

/** Riding a wall (still in the air as far as everything else goes: see stepWall). */
export interface WallState {
  solid: Solid;
  /** Out of the face, level. */
  normal: THREE.Vector3;
  /** The way you were going as you hit it, level: a wallie's board points up the face along it. */
  heading: THREE.Vector3;
  /** A wallie rolls up the face (you came at it square), a wallride along it. */
  kind: 'wallie' | 'wallride';
  time: number;
  /** How far the board has tipped over onto the wall so far (rad from flat). */
  tilt: number;
  /** The level speed you came at the face with (m/s): a wallie carries most of it on over the top. */
  carry: number;
  entry: ComboEntry;
}

const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();

export class Skater {
  /** Bottom of the board (the contact point). */
  pos = new THREE.Vector3();
  vel = new THREE.Vector3();
  /** Unit direction the board's nose points. */
  forward = new THREE.Vector3(1, 0, 0);
  /** Board up / surface normal. */
  up = new THREE.Vector3(0, 1, 0);
  mode: Mode = 'ground';
  surface: Surface = 'concrete';

  feet = new FeetReader();
  score = new Score();

  // Presentation state read by the model.
  crouch = 0;
  pushPhase = 0;
  /** +1 pushing while riding forward, -1 riding fakie (the other foot pushes). */
  pushDirection = 1;
  lean = 0;
  /** Manualling: -1 on the back wheels, 1 on the front (a nose manual), 0 not. */
  manual: -1 | 0 | 1 = 0;
  private manualEntry: ComboEntry | null = null;
  /** How long a stick has sat partway, asking for a manual. */
  private manualHold = 0;
  /**
   * Balancing a manual, -1..1 (+ toward the right of the board, as for a grind's balance): the
   * sticks (or triggers) pushed sideways wiggle it, over a small wobble of its own.
   */
  manualBalance = 0;
  private manualDrift = 0;
  /**
   * How far the board's tipped up onto its wheels for a manual: 0 flat, 1 right in the middle
   * of the balance, past MANUAL_SCRAPE the end scraping. `manualEnd` is which end: -1 the back
   * wheels, 1 the front.
   */
  manualPitch = 0;
  manualEnd: -1 | 1 = -1;
  private manualPitchVel = 0;
  private pitchDrift = 0;
  /** Just landed: a stick already held partway tips it straight up rather than springing up. */
  private manualLanded = false;
  /** The last landing: how deep it squats (0..1, from how hard you came down) and how long ago. */
  private landDepth = 0;
  private landTime = Infinity;

  /**
   * The landing squat right now, 0..1: the knees give quickly as you come down, then you stand
   * back up, taking longer after a bigger landing.
   */
  get landing(): number {
    if (this.mode !== 'ground') return 0;
    const t = this.landTime;
    if (t < LAND_SINK) return this.landDepth * Math.sin(((t / LAND_SINK) * Math.PI) / 2);
    const u = Math.min(1, (t - LAND_SINK) / (LAND_RISE + LAND_RISE_DEEP * this.landDepth));
    return this.landDepth * (1 - u * u * (3 - 2 * u));
  }
  powerslide = 0;
  /** The JETPACK's upward push this frame (m/s², set from outside: see jetpack.ts), against gravity in the air. */
  jetThrust = 0;
  grab: GrabName | null = null;
  /** The grab the hand and stick picked (see pickGrab): `grab` is this, or what a tweak turned it into. */
  private grabBase: GrabName | null = null;
  /** Seconds the grab's been held tweaked, and whether it's counted (STEEZY, or renamed: see tweakedGrab). */
  private grabTweakTime = 0;
  private grabTweaked = false;
  /** Seconds this grab's been held, and the stick's been pointing at another one. */
  private grabHeld = 0;
  private grabSwitch = 0;
  /**
   * Skateboard flips, holding a grab: the whole turns (signed, radians) the flip is carried round to,
   * and the end leading as it started (1 the nose, rolling forward; -1 the tail, fakie).
   */
  private flipGoal = 0;
  private flipLead: 1 | -1 = 1;
  /**
   * The flip stick has been back in the middle since you left the ground or the rail, so a push now
   * means a flip (a stick still held pressing the nose of a crook as you pop out doesn't).
   */
  private flipArmed = false;
  /** Caught upside down coming onto an edge (see DARK_CATCH): the grind it locks into is a darkslide, flipping this way. */
  private darkEntry = 0;
  /** The brake (B) is held this step. */
  private brakeDown = false;
  /** On SKATE. this step (see InputFrame.flickIt): its stick picks the grind outright. */
  private flickItAt = false;
  /** In an angled grind on the foot sticks, the back stick's pressing the tail (see stepGrind). */
  private tailArmed = false;
  /** A hand held on the board on the ground (see handOnBoard). */
  private reaching: 'front' | 'back' | null = null;
  /** The keyboard's tweak key (X) was down last step: a tap of it in a slide flips the board into a darkslide. */
  private tweakWas = false;
  trick: ActiveTrick | null = null;
  grind: GrindState | null = null;
  /** On a wall, in a wallie or wallride (mode stays 'air'). */
  wall: WallState | null = null;
  /** The wall you last came off: it won't catch you again until you land. */
  private lastWall: Solid | null = null;
  /** Just wallied over a ledge: nothing catches you in a grind for this long (s). */
  private noGrind = 0;
  /** How long since you were rolling on a quarter pipe's curve (s): off its lip, you've just left it (see VERT_CLIMB). */
  private sinceQuarter = Infinity;
  /**
   * Off vert: in the air off the top of a ramp's wall (see offVert). Going for its coping (carving
   * up at an angle, or going for it: see COPING_AUTO), the board swings onto the coping's line;
   * otherwise (or past it, missed) it comes back down into the ramp, the board turning onto the way
   * back in, landing in along the face however it's turned.
   */
  private vertTakeoff = false;
  /**
   * Off vert steeply (see COPING_AUTO): no coping or rail catches you on the way, unless it's within
   * reach of a grind (`vertReach`) and you're going for one (see wantsGrind).
   */
  private vertAir = false;
  private vertReach = false;
  /** This air step, whether an edge can catch you (see vertAir). */
  private grindOk = true;
  bailTime = 0;
  bailSpin = new THREE.Vector3();
  /** The board is turned nose-to-tail after an odd number of shove-its (only the look changes). */
  boardReversed = false;
  /**
   * Which end the feet are set up to pop, for the look: while crouching to pop and
   * through the air after a pop. Tail for ollies (and fakie ollies), nose for nollies.
   */
  setup: 'ollie' | 'nollie' | null = null;
  /** Seconds since the pop, for the tail snap. */
  popTime = Infinity;
  /** How far the ollie is tweaked: positive boned nose-down (front foot pushed up), negative nose-up. */
  tweak = 0;
  /** Goofy riders face the other way, which flips frontside and backside. */
  goofy = false;
  /** The foot sticks as this rider's own feet (see ownFeet), for the model to move the feet with. */
  footSticks: { front: Stick; back: Stick } = { front: { x: 0, y: 0 }, back: { x: 0, y: 0 } };
  /** The sticks are swapped round this frame (see ownFeet): riding goofy, or regular rolling backward, so the stick's left and right are the other way round to the rider's. */
  feetSwapped = false;

  private spinVel = 0;
  /**
   * Snowboarding: the board is strapped on, so it never flips or shoves on its own. Instead
   * the left stick throws rider and board together the way you push it: up over the nose,
   * down over the tail, left or right over that side (keyboard W/S and Q/E). Spin is on the
   * triggers (A/D).
   */
  snowboard = false;
  /** Rider and board flipping together about the axis across the board: + over the tail (nose up and over). */
  bodyFlip = 0;
  private flipVel = 0;
  /** Rider and board rolling together about the board's length: + over to the right of the board. */
  bodyRoll = 0;
  /** The axis this air's flip is locked to, once it starts. */
  private flipAxis: 'flip' | 'roll' | null = null;
  /** Where a snowboard roll's going to come round to, feet down (see snowFlip). */
  private rollGoal = 0;
  /** This air's snowboard pre-lean, from the takeoff (see snowLean). */
  private airLean: { axis: 'flip' | 'roll'; sign: 1 | -1 } | null = null;
  /** The left stick's been back to the middle since leaving the snow (see snowStick). */
  private airArmed = true;
  /** The snowboard's left stick in the air, and the skateboard's front-foot stick while grabbing: one axis a push. */
  private airStick = new StickLock(SNOW_FLIP_CONE);
  private grabStick = new StickLock();
  /** The front-foot stick as the grab reads it this tick, locked to flipping or tweaking (see grabStick). */
  private grabFront = { x: 0, y: 0 };
  /**
   * Snowboard flip pre-lean, on a controller: the left stick held while the ollie is loaded
   * leans the rider that way, and only a flip the other way can be thrown in the air (lean
   * right, then flip left: see snowFlip). `flipPreload` is the last good pre-lean and how long
   * since it was held; `airPreload` is what was held at takeoff; `preloadLean` is the lean shown
   * (x across the board, y along it), unwinding into the flip.
   */
  private flipPreload = new THREE.Vector2();
  private preloadAge = Infinity;
  private airPreload = new THREE.Vector2();
  preloadLean = new THREE.Vector2();
  /** How wound up the shoulders are for a spin, -1..1 (the sign is the way you'll spin). */
  windup = 0;
  /** This air's spin boost from the wind-up (0..1), and the spin it's still unwinding into. */
  private spinBoost = 0;
  private unwind = 0;
  private spinTotal = 0;
  /** Seconds since leaving the ground, the board's current 90° shift, and tweak scoring. */
  private airTime = 0;
  private airShift = 0;
  private tweakTime = 0;
  private boned = false;
  /** Sideways speed added by air drift this jump. */
  private drifted = 0;
  private grabEntry: ComboEntry | null = null;
  /** Snowboard butter, -1 pressed onto the tail .. 1 onto the nose; the board bends with it. */
  butter = 0;
  /** Snowboard shifty in the air, -1..1: the upper body twisted against the board. */
  shifty = 0;
  private butterEntry: ComboEntry | null = null;
  /** How long the board's been pressed right in: a butter once it's held, not a quick ollie load. */
  private butterHeld = 0;
  /** How long a stick has sat in the light-press zone (a full push only passes through it). */
  private butterPress = 0;
  /** How far this butter has spun the board round (rad), and the spin already scored (degrees). */
  private butterSpin = 0;
  private butterSpun = 0;
  /** The snowboard's edge has broken loose into a skid (see `snowTurn`). */
  private edgeLoose = false;
  /** Speed-checking or hockey-stopping this tick: the board kicked across to bite and scrub (see SNOW_CHECK_SCRUB). */
  private snowChecking = false;
  private pushTimer = 0;
  /** How long the ollie has been held down (stick or Space), for the sinking crouch. */
  private crouchHeld = 0;
  /** Flip and shove keys down last tick: one already held when leaving the ground has to be pressed again. */
  private keysDown = { flip: 0, shove: 0 };
  private edgeCooldown = 0;
  /** Where the last air started: which side of an edge you came at it from (see cameFrom). */
  private takeoff = new THREE.Vector3();
  /** Whether you were rolling fakie when the air started (see grindLog). */
  private takeoffFakie = false;
  /** The way the board was aimed across this air (see shiftAndTweak), held till you land: 0 not yet. */
  private aimLock: -1 | 0 | 1 = 0;
  /**
   * Going for a blunt this air: the end (-1 the tail, 1 the nose) jammed all the way in as the
   * board turned across. That end turns back toward you, the other over the edge, and the
   * board's carried right over so its kick hooks the lip from the far side (see grindMagnet).
   */
  private bluntAim: -1 | 0 | 1 = 0;
  /** The sticks as held this step, before a goofy rider's swap (for grindLog). */
  private sticks: InputFrame['feet'] = { front: { x: 0, y: 0 }, back: { x: 0, y: 0 } };
  /** This air launched off a ramp, so it hangs at the top (see `TUNING.airFloat`). */
  private floaty = false;
  /** Sliding round after landing off line: which way the board is heading for, +1 forward or -1 fakie (0 when not). */
  private slideLine: -1 | 0 | 1 = 0;
  /** A powerslide held: which side of the travel the nose is kicked, +1 right, -1 left (0 when not). */
  private slideKick: -1 | 0 | 1 = 0;
  /** Held in a powerslide (the board kicked across the travel). */
  get powersliding(): boolean {
    return this.slideKick !== 0;
  }
  private slideEntry: ComboEntry | null = null;
  /**
   * The powerslide input was held as you landed: the landing goes straight into a powerslide
   * (at any speed you could hold one at) instead of swivelling back round, until you let go.
   */
  private slideFromLanding = false;
  /** Seconds since landing, for a revert (see startRevert). */
  private sinceLand = Infinity;
  /** A revert swinging round: which way the nose goes, how far it's come, and where it ends up pointing. */
  private revert: { dir: -1 | 1; turned: number; end: THREE.Vector3; entry: ComboEntry } | null = null;
  /** Reverting right now (for the sound and the look). */
  get reverting(): boolean {
    return this.revert !== null;
  }
  /** The speed the push in progress is driving up to. */
  private pushGoal = 0;
  /** A stick pop in a grind, waiting to see if the stick flicks on through centre (see `grindPop`). */
  private pendingGrindPop: { gesture: PopGesture; age: number } | null = null;
  /** In a grind, how long each foot stick has been pressed, and how long since it left the press. */
  private grindHeld = { front: 0, back: 0 };
  private grindSincePress = { front: Infinity, back: Infinity };
  private lastEdge: GrindEdge | null = null;
  /**
   * Every piece of the line the last edge is part of (a bowl's coping all the way round, a curved
   * rail), which counts as that same edge: hopping off one piece of coping into the bowl mustn't
   * catch you on the next piece along.
   */
  private lastLine = new Set<GrindEdge>();
  /** Flown off a kink (see liftsOff): the rail on past it is where you come back down. */
  private lastEdgeKink = false;
  /** Whether you popped off the last edge (a transfer can reach a nearby ledge) or dropped off it. */
  private lastEdgeHop = false;
  /** Popped off to one side of the last edge (aimed away from it), so it won't catch you again. */
  private lastEdgeAside = false;
  private safePoints: { pos: THREE.Vector3; forward: THREE.Vector3 }[] = [];
  private safeTimer = 0;
  private ground: GroundHit = { height: 0, normal: new THREE.Vector3(0, 1, 0), solid: null, surface: 'concrete' };
  /** Reused for looking at the ground somewhere other than underfoot, so it makes no garbage. */
  private probe: GroundHit = { height: 0, normal: new THREE.Vector3(0, 1, 0), solid: null, surface: 'concrete' };
  private random: () => number;

  constructor(
    private world: World,
    random: () => number = Math.random,
  ) {
    this.random = random;
    this.respawnAt(world.spawn, world.spawnHeading);
  }

  /** How fast the rider is turning about the up axis (rad/s), spinning in the air. */
  get spinRate(): number {
    return this.spinVel;
  }

  get speed(): number {
    return this.vel.length();
  }

  /** Board rotation from the trick in progress: roll about the nose axis and yaw about up. */
  /**
   * The flip and shove in progress, for animating the feet: which way each is turning
   * (roll and yaw direction of the board's turn), where it's headed, and whether
   * a key is holding it. `id` changes with every new trick.
   */
  get trickMotion(): {
    id: object;
    family: 'ollie' | 'nollie';
    flip: number;
    flipTarget: number | null;
    shove: number;
    shoveTarget: number | null;
  } | null {
    const t = this.trick;
    if (!t) return null;
    return {
      id: t,
      family: t.family,
      flip: t.roll.dir,
      flipTarget: t.roll.target,
      shove: t.yaw.dir,
      shoveTarget: t.yaw.target,
    };
  }

  /** The board's turn in a trick: its flip (roll), shove (yaw) and impossible's wrap (0 when there's none, as from an older friend's game). */
  trickRotation(): { roll: number; yaw: number; wrap?: number; pace?: number } {
    const reversed = this.boardReversed ? Math.PI : 0;
    const t = this.trick;
    return t ? { roll: t.roll.angle, yaw: t.yaw.angle + reversed, wrap: t.wrap.angle, pace: t.pace } : { roll: 0, yaw: reversed, wrap: 0 };
  }

  /**
   * The board is caught, or coming round into the catch: the feet are free again
   * to bone, tweak and shift it.
   */
  private get nearlyCaught(): boolean {
    const t = this.trick;
    if (!t) return true;
    const settling = (a: BoardAxis) => a.target !== null && Math.abs(a.target - a.angle) <= TUNING.landingCatch;
    return [t.roll, t.yaw, t.wrap].every((a) => axisCaught(a) || settling(a));
  }

  /** Caught, or near enough round to be caught onto an edge it comes down on (see grindCatch). */
  private get grindReady(): boolean {
    const t = this.trick;
    const near = (a: BoardAxis) => axisCaught(a) || (a.target !== null && Math.abs(a.target - a.angle) <= TUNING.grindCatch);
    return !t || (near(t.roll) && near(t.yaw) && near(t.wrap));
  }

  /** True when there's no trick or the board has been caught level. */
  get boardCaught(): boolean {
    const t = this.trick;
    return !t || (axisCaught(t.roll) && axisCaught(t.yaw) && axisCaught(t.wrap));
  }

  respawnAt(p: THREE.Vector3, heading: THREE.Vector3): void {
    const g = this.world.groundAt(p.x, p.z, p.y + 50);
    this.pos.set(p.x, g.height, p.z);
    this.vel.set(0, 0, 0);
    this.up.copy(g.normal);
    this.forward.copy(heading).setY(0).normalize();
    this.mode = 'ground';
    this.vertTakeoff = false;
    this.vertAir = false;
    this.grindOk = true;
    this.bodyFlip = 0;
    this.flipVel = 0;
    this.bodyRoll = 0;
    this.flipGoal = 0;
    this.rollGoal = 0;
    this.airStick.reset();
    this.flipArmed = false;
    this.flipAxis = null;
    this.preloadLean.set(0, 0);
    this.windup = 0;
    this.spinBoost = 0;
    this.unwind = 0;
    this.trick = null;
    this.grind = null;
    this.wall = null;
    this.lastWall = null;
    this.noGrind = 0;
    this.grab = null;
    this.grabEntry = null;
    this.grabBase = null;
    this.feet.reset();
    this.sticksBack = false;
    // Start clean: nothing from before the respawn (a board left turned round by a shove,
    // a spin, bone, shift or crouch in progress) carries over.
    this.boardReversed = false;
    this.crouch = 0;
    this.crouchHeld = 0;
    this.setup = null;
    this.popTime = Infinity;
    this.tweak = 0;
    this.tweakTime = 0;
    this.boned = false;
    this.spinVel = 0;
    this.spinTotal = 0;
    this.airShift = 0;
    this.pushPhase = 0;
    this.pushTimer = 0;
    this.powerslide = 0;
    this.lean = 0;
    this.floaty = false;
    this.slideLine = 0;
    this.slideKick = 0;
    this.slideEntry = null;
    this.endManual();
    this.revert = null;
    this.sinceLand = Infinity;
    this.manualHold = 0;
    this.pendingGrindPop = null;
    this.lastEdge = null;
    this.edgeCooldown = 0;
  }

  respawnSafe(): void {
    const point = this.safePoints.length > 1 ? this.safePoints[this.safePoints.length - 2] : this.safePoints[0];
    if (point) this.respawnAt(point.pos, point.forward);
    else this.respawnAt(this.world.spawn, this.world.spawnHeading);
  }

  /**
   * Back on the board out of no clip mode, right where you are: up in the air it drops from
   * there, keeping some of the way you were flying (at most `carry` m/s); close to the ground
   * it just puts you down on it.
   */
  dropInAt(p: THREE.Vector3, heading: THREE.Vector3, vel: THREE.Vector3, carry = 10): void {
    const g = this.world.groundAt(p.x, p.z, p.y);
    if (p.y - g.height < 0.4) {
      this.respawnAt(p, heading);
      return;
    }
    this.respawnAt(p, heading);
    this.pos.copy(p);
    this.up.set(0, 1, 0);
    this.vel.set(vel.x, 0, vel.z);
    if (this.vel.length() > carry) this.vel.setLength(carry);
    this.enterAir();
  }

  /**
   * PVE's BLINK: straight to `to`, keeping your speed and the way you're going. In the air you
   * stay in the air (the trick and all, `to` at the same height over the ground); otherwise you
   * land on the ground there rolling (off a grind or a wall as you go). Not while bailing.
   */
  blink(to: THREE.Vector3): boolean {
    if (this.mode === 'bail') return false;
    if (this.mode === 'air' && !this.wall) {
      this.pos.copy(to);
      return true;
    }
    // (Copies of their own: respawnAt might use the scratch vectors.)
    const vel = this.vel.clone();
    const forward = this.forward.clone();
    const reversed = this.boardReversed;
    this.respawnAt(to, forward);
    const g = this.world.groundAt(to.x, to.z, to.y + STEP_UP, this.probe);
    this.pos.y = g.height;
    this.up.copy(g.normal);
    this.boardReversed = reversed;
    this.vel.copy(vel).addScaledVector(this.up, -vel.dot(this.up));
    return true;
  }

  /** Back to a session marker (see main.ts): where it was set, rolling as you were then. */
  returnTo(p: THREE.Vector3, heading: THREE.Vector3, vel: THREE.Vector3): void {
    this.score.bail('Reset');
    this.respawnAt(p, heading);
    this.vel.copy(vel).addScaledVector(this.up, -vel.dot(this.up));
  }

  step(input: InputFrame, dt: number): void {
    this.sticks = input.feet;
    this.brakeDown = input.brake;
    this.flickItAt = !!input.flickIt;
    input = this.ownFeet(input);
    this.landTime += dt;
    this.edgeCooldown = Math.max(0, this.edgeCooldown - dt);
    this.noGrind = Math.max(0, this.noGrind - dt);
    // Only on the snow: in a grind the left stick's leaning on the rail, not loading a flip.
    if (this.snowboard && this.mode === 'ground') this.preLean(input, dt);
    else if (this.mode !== 'air') this.flipPreload.set(0, 0);
    this.lean += (Math.max(-1, Math.min(1, this.turnInput(input))) - this.lean) * Math.min(1, dt * 8);
    if (input.resetPressed && this.mode !== 'bail') {
      this.score.bail('Reset');
      this.respawnSafe();
      return;
    }
    switch (this.mode) {
      case 'ground':
        this.stepGround(input, dt);
        break;
      case 'air':
        this.stepAir(input, dt);
        break;
      case 'grind':
        this.stepGrind(input, dt);
        break;
      case 'bail':
        this.stepBail(dt);
        break;
    }
    if (this.mode !== 'air') this.shifty *= Math.exp(-dt * 10);
    if (this.mode !== 'ground') {
      // Off the snow the board springs straight back flat.
      this.butter = 0;
      this.butterPress = 0;
      this.butterEntry = null;
    }
    // A butter holds the combo open like a grind.
    if (this.mode !== 'ground') {
      this.endManual();
      this.revert = null;
    }
    const linking = this.mode === 'air' || this.mode === 'grind' || this.butterEntry !== null || this.slideEntry !== null || this.manual !== 0 || this.revert !== null;
    this.score.tick(dt, linking);
    this.updateSetup(input, dt);
    this.keepInBounds();
  }

  /**
   * Goofy on a controller, like Skater XL: each stick is its own foot, so with the right foot
   * forward the left stick is the back foot (it pops) and the right stick the front (it flicks).
   * Phone thumbs keep their layout, and a snowboarder's feet are strapped in, so neither swaps.
   */
  private ownFeet(input: InputFrame): InputFrame {
    if (input.flickIt) {
      this.feetSwapped = false;
      const feet = this.flickItFeet(input);
      this.footSticks = feet;
      return { ...input, feet };
    }
    const own = !this.snowboard && !input.touch;
    // Rolling backward (fakie or switch) the back stick is the trailing foot (see sticksAsFeet).
    // The flicks follow feetSwapped: seen this way round the heels are on the other side.
    const back = own && this.rollingBack(input);
    this.feetSwapped = own && this.goofy !== back;
    const feet = own ? sticksAsFeet(input.feet, this.goofy, back) : input.feet;
    this.footSticks = feet;
    return feet === input.feet ? input : { ...input, feet };
  }

  /** The sticks are turned round for rolling backward (see ownFeet), kept as you took off through the air and on rails. */
  private sticksBack = false;

  private rollingBack(input: InputFrame): boolean {
    // Only on the ground, and only with both sticks let go: a stick held (a powerslide swinging the
    // board past across, a revert, a manual) keeps meaning what it did till it's let back up.
    if (this.mode !== 'ground') return this.sticksBack;
    const { front, back } = input.feet;
    if (Math.hypot(front.x, front.y) > STICKS_FREE || Math.hypot(back.x, back.y) > STICKS_FREE) return this.sticksBack;
    const along = this.vel.dot(this.forward);
    if (along < -STICKS_TURN) this.sticksBack = true;
    else if (along > STICKS_TURN) this.sticksBack = false;
    return this.sticksBack;
  }

  /**
   * The controller on the SKATE. scheme (see flickIt.ts): its tricks come in as pops, and the right
   * stick held is read here as the feet the rest of the skater works by. Rolling, held partway
   * down or up it's a manual or nose manual (the back or front foot pressing), all the way the
   * wind-up. In the air (not grabbing) and grinding, it picks the grind as skate. does, the
   * board turned the way the stick points: straight down a 5-0, up a nosegrind; out to the
   * side a board or lipslide (toward the edge the nose goes over it, a boardslide); a little
   * down or up from the side the tail or noseslide; the diagonals a smith or feeble (down) or
   * crooked (up), turned partway.
   */
  private flickItFeet(input: InputFrame): InputFrame['feet'] {
    const { x, y } = input.feet.back;
    const none = { x: 0, y: 0 };
    if (this.mode === 'ground') return { front: { x: 0, y: Math.max(0, y) }, back: { x: 0, y: Math.min(0, y) } };
    if (input.grab || Math.hypot(x, y) < FLICK_IT_HELD) return { front: none, back: none };
    // Degrees up (or down) from the side.
    const tilt = (Math.atan2(Math.abs(y), Math.abs(x)) * 180) / Math.PI;
    const press = (amount: number) => (y > 0 ? { front: { x: 0, y: amount }, back: { x: 0, y: 0 } } : { front: { x: 0, y: 0 }, back: { x: 0, y: -amount } });
    const turned = (shift: number, amount: number) => {
      const p = press(amount);
      return { front: p.front, back: { x: Math.sign(x) * shift, y: p.back.y } };
    };
    if (tilt >= FLICK_IT_STRAIGHT) return press(Math.abs(y));
    if (tilt >= FLICK_IT_ANGLED) return turned(FLICK_IT_ANGLE, FLICK_IT_PRESS);
    if (tilt >= FLICK_IT_SIDE) return turned(1, FLICK_IT_PRESS);
    return turned(1, 0);
  }

  // ---------------------------------------------------------------- ground

  private updateSetup(input: InputFrame, dt: number): void {
    if (this.mode === 'ground') {
      this.popTime = Infinity;
      if (this.feet.loadedFamily) this.setup = this.feet.loadedFamily;
      else if (input.crouch) this.setup = input.ly > 0 ? 'nollie' : 'ollie';
      else this.setup = null;
    } else if (this.mode === 'air' && this.trick) {
      this.setup = this.trick.family;
      this.popTime = this.popTime === Infinity ? 0 : this.popTime + dt;
    } else {
      this.setup = null;
      this.popTime = Infinity;
    }
  }

  /** Pops, flicks and scoops this tick, from the controller's foot sticks or the keyboard. */
  private readTricks(input: InputFrame, dt: number): { pop: PopGesture | null; flips: Flick[]; shoves: Flick[]; wraps: Flick[] } {
    const out = { pop: input.keyGesture, flips: [] as Flick[], shoves: [] as Flick[], wraps: [] as Flick[] };
    // The SKATE. scheme's pops are read already (see flickIt.ts): the feet don't pop or flick.
    if (input.flickIt) {
      this.feet.reset();
      return out;
    }
    for (const e of this.feet.update(input.feet.front, input.feet.back, dt)) {
      if (e.type === 'pop') out.pop ??= { type: 'pop', family: e.family, flip: 0, shoveSide: 0, shoveCount: 0, preload: e.preload };
      else if (this.snowboard) continue;
      else if (e.type === 'flip') out.flips.push({ dir: e.dir, pace: flickPace(e.speed) });
      else if (e.type === 'wrap') out.wraps.push({ dir: e.dir, pace: flickPace(e.speed) });
      else out.shoves.push({ dir: e.dir, pace: shovePace(e.speed) });
    }
    return out;
  }

  /**
   * Turning. Triggers (or A/D) always turn. Like Skater XL, while rolling and not
   * setting up a pop, the foot sticks carve too: one stick turns, both turn tighter.
   */
  private turnInput(input: InputFrame): number {
    if (this.mode !== 'ground' || this.crouching) return input.lx;
    const carve = (x: number, y: number) => (Math.abs(x) > 0.2 && y > -0.5 ? x : 0);
    const sticks = (carve(input.feet.front.x, input.feet.front.y) + carve(input.feet.back.x, input.feet.back.y)) * 0.75;
    return Math.max(-1.4, Math.min(1.4, input.lx + sticks));
  }

  private get crouching(): boolean {
    return this.feet.crouching;
  }

  private stepGround(input: InputFrame, dt: number): void {
    this.armKeys(input);
    this.reaching = input.grab === 'Melon' ? 'front' : input.grab === 'Indy' ? 'back' : null;
    const tricks = this.readTricks(input, dt);
    // How far down you'd got when you let go decides how high you pop.
    const loaded = popLoad(this.crouch);
    // Loading sinks you: as deep as the stick is pulled on the controller (it takes a
    // moment to get all the way down), deeper the longer Space is held on the keyboard.
    const holding = this.crouching || input.crouch;
    this.crouchHeld = holding ? this.crouchHeld + dt : 0;
    const depth = this.crouching ? this.feet.loadDepth : Math.min(1, this.crouchHeld / 0.4);
    const sink = holding ? 0.35 + 0.65 * depth : 0;
    this.crouch += (sink - this.crouch) * Math.min(1, dt * (this.crouching ? 8 : 12));
    if (this.snowboard) this.stepButter(input, dt);
    // Turning while loaded winds the shoulders up; let the load go without popping and it unwinds.
    if (holding) this.windup = Math.max(-1, Math.min(1, this.windup + ((input.lx * dt)) / TUNING.windupTime));
    else this.windup *= Math.exp(-dt * 6);
    // Just down off a landing, the board's still settling: no popping again straight away (a
    // manual still catches it). Longer the harder you came down.
    if (tricks.pop && this.landTime < LAND_POP_COOLDOWN + LAND_POP_COOLDOWN_HARD * this.landDepth) {
      tricks.pop = null;
      tricks.flips = [];
      tricks.shoves = [];
    }
    if (tricks.pop) {
      // Pops go as high as you loaded them: the controller by how far down the stick was
      // pulled, the keyboard by how long Space was held (a tap is a small ollie).
      const keyPop = tricks.pop === input.keyGesture;
      // A foot planted on the ground for it: a no comply, or a boneless or fastplant (a hand on the
      // board, jumping off the planted foot: a touch higher).
      const plant = this.plantFor(input);
      this.pop(tricks.pop, this.up, plant === 'Boneless' || plant === 'Fastplant' ? PLANT_POP : 1, keyPop ? Math.min(1, tricks.pop.preload / 0.4) : loaded);
      const t = this.trick;
      if (plant && t) {
        t.plant = plant;
        const named = plantTrick(plant, 0, Math.round((t.yaw.target ?? 0) / Math.PI), t.family, t.fakie);
        this.score.accrue(t.entry, named.points - t.points);
        t.points = named.points;
        t.entry.label = named.name;
      }
      this.applyFlicks(tricks);
      return;
    }

    const n = this.up;
    let speed = this.vel.length();
    this.stepManual(input, speed, dt);
    let slideAngle: number;
    if (this.snowboard) {
      slideAngle = this.snowTurn(n, input, holding, dt);
      if (this.ground.solid?.guide) this.followGuide(this.ground.solid, dt);
    } else {
      // Reverts: the powerslide input, pressed just after landing, swings the board right round.
      this.sinceLand += dt;
      const flick = holding || this.revert ? 0 : this.powerslideSticks(input);
      if (flick !== 0 && this.sinceLand < REVERT_WINDOW && !this.slideFromLanding && this.slideKick === 0 && speed > REVERT_MIN) this.startRevert(n, flick);
      const kick = this.revert ? 0 : this.powerslideInput(input, speed);
      if (this.revert) slideAngle = this.stepRevert(n, dt);
      else slideAngle = kick !== 0 || this.slideKick !== 0 ? this.kickPowerslide(n, kick, dt) : this.swivelSlide(n, speed, dt);
      const along = this.vel.dot(this.forward);
      // The board's velocity turns with it; sideways slip bleeds off through grip.
      const turn = this.revert ? 0 : -this.turnInput(input) * (speed < 0.6 ? 1.8 : TUNING.turnRate / (1 + speed * 0.05)) * (holding ? TUNING.windupTurn : 1);
      const lateral = tmp.copy(this.vel).addScaledVector(this.forward, -along);
      this.forward.applyAxisAngle(n, turn * dt);
      lateral.applyAxisAngle(n, turn * dt);
      this.powerslide += (((input.brake && speed > 2) || this.slideKick !== 0 || this.revert ? 1 : 0) - this.powerslide) * Math.min(1, dt * 10);
      // Sliding round (a powerslide, a revert, or after a landing) keeps its line: the wheels barely grip until it's straight.
      const grip = TUNING.grip * (1 - this.powerslide * 0.85) * (this.slideLine !== 0 || this.slideKick !== 0 || this.revert ? 0.08 : 1);
      lateral.multiplyScalar(Math.exp(-grip * dt));
      const scrub = 1 - Math.abs(turn) * 0.04 * dt;
      this.vel.copy(this.forward).multiplyScalar(along * scrub).add(lateral);
    }
    const along = this.vel.dot(this.forward);
    const riding = Math.sign(along) || 1;

    // Pushing: start a stroke, then drive while the foot is on the ground.
    this.pushTimer = Math.max(0, this.pushTimer - dt);
    this.pushPhase = Math.max(0, this.pushPhase - dt / TUNING.pushStroke);
    const canPush = this.manualPitch < 0.3 && !this.crouching && !input.crouch;
    if (input.push && this.pushTimer === 0 && canPush) {
      this.pushTimer = TUNING.pushInterval;
      this.pushPhase = 1;
      this.pushDirection = riding;
      // Each push is worth one step more speed, up to top push speed; at the top it just holds it.
      const going = Math.abs(along);
      // (Never holding you over a map's soft top speed, though: see World.speedLimit.)
      this.pushGoal = going >= TUNING.maxPushSpeed ? Math.min(going, this.world.speedLimit ?? Infinity) : Math.min(TUNING.maxPushSpeed, going + TUNING.pushGain);
    }
    const stroke = 1 - this.pushPhase;
    const footDown = this.pushPhase > 0 && stroke < TUNING.pushContact;
    if (footDown && canPush) {
      // The shove builds through the stroke and peaks as the foot pushes off (averages 1).
      const u = stroke / TUNING.pushContact;
      const shape = 2.5 * Math.pow(u, 1.5);
      const short = Math.max(0, this.pushGoal - along * this.pushDirection);
      this.vel.addScaledVector(this.forward, this.pushDirection * Math.min(TUNING.pushForce * shape * dt, short));
    }

    // Gravity along the surface.
    tmp2.set(0, -TUNING.gravity, 0);
    tmp2.addScaledVector(n, -n.dot(tmp2));
    this.vel.addScaledVector(tmp2, dt);

    // Friction and braking.
    speed = this.vel.length();
    if (speed > 0) {
      // A snowboard has no brake of its own: it stops by being skidded sideways (the slide scrub).
      const brake = input.brake && !this.snowboard ? TUNING.brake * (0.4 + this.powerslide * 0.6) : 0;
      // A snowboarder stands up in the wind and the board ploughs a little powder: more drag,
      // so a steep mountain tops out fast but controllable.
      const drag = this.snowboard ? 0.0075 : 0.0035;
      const slideDrag = this.snowboard ? (this.snowChecking || input.brake ? SNOW_CHECK_SCRUB : SNOW_SCRUB) : this.slideKick !== 0 ? POWERSLIDE_SCRUB : SLIDE_DRAG;
      // Over a map's soft top speed (see World.speedLimit), it bleeds off, the further over the quicker.
      const limit = this.world.speedLimit;
      const over = limit !== null && speed > limit ? (speed - limit) * (speed - limit) * OVER_LIMIT_DRAG : 0;
      // Balanced up on a manual it keeps the speed you rolled into it with (there's no pushing in one):
      // only the brake, a slide or a map's top speed takes it off. Pressed too far it scrapes (stepManual).
      const manualling = this.manualPitch >= MANUAL_BALANCE[0] && this.manualPitch <= MANUAL_BALANCE[1];
      const rolling = manualling ? 0 : TUNING.friction[this.surface] + drag * speed * speed;
      const decel = rolling + brake + slideDrag * Math.abs(Math.sin(slideAngle)) + over;
      const next = Math.max(0, speed - decel * dt);
      this.vel.multiplyScalar(next / speed);
    }

    if (this.tryPoleJam(dt)) return;
    this.move(dt, input);
  }

  /**
   * Rolling straight at the foot of a pole jam (a rail sloping up out of the ground): the front
   * truck rides up onto it and you grind on up, no ollie needed. Uphill on the rail takes speed
   * off you as any uphill grind does: fast enough and you launch off the top, slow and you stall
   * and roll back down.
   */
  private tryPoleJam(dt: number): boolean {
    if (this.edgeCooldown > 0) return false;
    const speed = Math.hypot(this.vel.x, this.vel.z);
    if (speed < POLE_MIN_SPEED) return false;
    // Runs every step on the ground: only a pole nearby makes anything (see isPole), so riding
    // past ordinary rails and ledges costs nothing.
    const hit = this.world.grinds.nearest(this.pos, 1.2, isPole);
    if (!hit) return false;
    const e = hit.edge;
    const up: 1 | -1 = e.dir.y > 0 ? 1 : -1;
    const foot = up > 0 ? e.a : e.b;
    if (foot.y - this.pos.y > 0.3 || foot.y - this.pos.y < -0.2) return false;
    const travel = poleTravel.set(this.vel.x / speed, 0, this.vel.z / speed);
    const climb = poleClimb.set(e.dir.x, 0, e.dir.z).normalize().multiplyScalar(up);
    if (travel.dot(climb) < Math.cos(POLE_LINE)) return false;
    // The front truck coming up to the foot this step, on its line.
    const truck = poleTruck.copy(this.pos).addScaledVector(travel, BOARD_PARTS.front).sub(foot).setY(0);
    const ahead = truck.dot(climb);
    const aside = truck.addScaledVector(climb, -ahead).length();
    if (ahead < -0.1 || ahead > speed * dt + 0.3 || aside > POLE_SIDE) return false;
    // All the speed you had goes on up the pole.
    this.vel.copy(e.dir).multiplyScalar(up * speed);
    this.takeoff.copy(this.pos);
    this.takeoffFakie = this.vel.dot(this.forward) < -0.3;
    this.spinTotal = 0;
    this.startGrind(e, up > 0 ? 0.05 : e.length - 0.05, this.pos.clone(), 'middle', true, 0);
    return true;
  }

  /**
   * Riding up a quarter pipe's wall at a slant along it: reaching the coping running along it
   * (see COPING_ANGLE) locks into a grind on it, no ollie needed, which grind picked by how the
   * sticks (or Q/E) are pressed coming up to it, as landing on one. Coming up at it steeper, with
   * speed to spare, you go on up and out: an air, as ever.
   */
  /**
   * Up a quarter pipe to its coping, going for it (Skate's coping stall, held up the ramp; Skater
   * XL's stick moved before the coping: see wantsStall), steeply and not too fast: the board swings
   * round onto the coping and both trucks set down on it, an axle stall (see STALL_NAMES).
   */
  private stallOntoCoping(to: THREE.Vector3, input: InputFrame): boolean {
    if (this.snowboard || this.up.y > COPING_WALL || this.vel.y <= 0 || this.vel.y > STALL_RISE || this.edgeCooldown > 0 || this.noGrind > 0) return false;
    if (!this.wantsStall(input) || this.lipAngle() <= COPING_AUTO) return false;
    let best: { edge: GrindEdge; s: number; gap: number } | null = null;
    for (const near of this.world.grinds.within(to, 0.8)) {
      const edge = near.edge;
      if (edge.kind !== 'coping' || this.edgeBlocked(edge)) continue;
      const hit = closestOnEdge(edge, to);
      if (hit.horizontal > 0.4 || hit.above < -COPING_BELOW || hit.above > 0.15) continue;
      if (!best || hit.horizontal < best.gap) best = { edge, s: hit.s, gap: hit.horizontal };
    }
    if (!best) return false;
    // Swung round to lie along it, the nearer way.
    const along = new THREE.Vector3(best.edge.dir.x, 0, best.edge.dir.z).normalize();
    if (along.dot(this.forward) < 0) along.negate();
    this.forward.copy(along);
    this.vel.set(0, 0, 0);
    this.pos.copy(to);
    this.startGrind(best.edge, best.s, this.pos.clone(), 'middle', true, 0, 0);
    const gr = this.grind;
    if (gr) {
      gr.speed = 0;
      gr.stall = 0;
      gr.entry.label = STALL_NAMES[gr.name];
      gr.stallEntry = gr.entry;
    }
    return true;
  }

  /**
   * Going for a coping on the way up to it (see stallOntoCoping): the brake held, either foot stick
   * pushed across, the front pulled down or the back pushed up (not loading a pop), or on the keyboard
   * the lean (Q/E), shift or tweak key held.
   */
  private wantsStall(input: InputFrame): boolean {
    const { front, back } = input.feet;
    return input.brake || Math.abs(front.x) > 0.4 || Math.abs(back.x) > 0.4 || front.y < -0.4 || back.y > 0.4 || input.ly !== 0 || input.shift !== 0 || input.tweak !== 0;
  }

  private rideOntoCoping(to: THREE.Vector3, input: InputFrame): boolean {
    // (Only on the way up to it: rolling back down a bowl's wall off its coping, you drop in.)
    if (this.up.y > COPING_WALL || this.vel.y <= 0 || this.edgeCooldown > 0 || this.noGrind > 0) return false;
    if (this.vel.length() < 1.5) return false;
    let best: { edge: GrindEdge; s: number; gap: number } | null = null;
    for (const near of this.world.grinds.within(to, 0.8)) {
      const edge = near.edge;
      if (edge.kind !== 'coping' || this.edgeBlocked(edge)) continue;
      const dir = new THREE.Vector3(edge.dir.x, 0, edge.dir.z).normalize();
      // Running along it, not up at it: the way you're going up the wall (vertical speed and all,
      // not just across the ground, which near the top of a steep wall is mostly along it however
      // you came) within COPING_ANGLE of the coping. Steeper, you go on up and out: an air.
      const along = Math.abs(this.vel.x * dir.x + this.vel.z * dir.z);
      const up = Math.sqrt(Math.max(0, this.vel.lengthSq() - along * along));
      if (along < 1 || up > along * Math.tan(COPING_ANGLE)) continue;
      // Just short of it: the wall's steep there, so a little way below it (or level with it).
      const hit = closestOnEdge(edge, to);
      if (hit.horizontal > 0.4 || hit.above < -COPING_BELOW || hit.above > 0.15) continue;
      if (!best || hit.horizontal < best.gap) best = { edge, s: hit.s, gap: hit.horizontal };
    }
    if (!best) return false;
    this.pos.copy(to);
    this.startGrind(best.edge, best.s, this.pos.clone(), 'middle', true, this.leanInput(input), this.jammed(input));
    return true;
  }

  /**
   * What you'd run into rolling from `from` to `to` (moved off it, as World.collide does), except
   * that riding up a quarter pipe its own deck behind the lip is never a wall: a gentle quarter's
   * lip is still a good way off when you're near the top, so the deck's front would be within
   * your reach, bouncing you back down before you can air out or reach the coping.
   */
  private wallAhead(from: THREE.Vector3, to: THREE.Vector3): WallHit | null {
    const quarter = this.ground.solid?.profile.kind === 'quarter' ? this.ground.solid : null;
    const probe = to.clone();
    const wall = this.world.collide(from, probe, RADIUS);
    if (wall && quarter && wall.solid.maxTop() <= quarter.maxTop() + 0.2) return null;
    to.copy(probe);
    return wall;
  }

  /** Grinding up a pole that sticks up out of the ground, steep: a pole jam. */
  private poleJam(edge: GrindEdge, travel: 1 | -1): boolean {
    if (edge.kind !== 'rail' || edge.dir.y * travel < POLE_SLOPE) return false;
    const foot = travel > 0 ? edge.a : edge.b;
    return foot.y - this.world.heightAt(foot.x, foot.z, foot.y + 0.1) < 0.3;
  }

  /** Moves along the ground, handling walls, step-ups, and leaving the ground over lips. */
  private move(dt: number, input: InputFrame): void {
    this.sinceQuarter = this.ground.solid?.profile.kind === 'quarter' ? 0 : this.sinceQuarter + dt;
    const from = this.pos.clone();
    const to = this.pos.clone().addScaledVector(this.vel, dt);
    // Up a quarter pipe along its lip: onto the coping, no ollie needed (before its deck behind
    // the lip can turn you away as a wall).
    if (this.stallOntoCoping(to, input) || this.rideOntoCoping(to, input)) return;
    const wall = this.wallAhead(from, to);
    // Carving up a bank into a wall standing on top of it: the bank carries the wheels on up onto
    // the wall, no ollie needed (on the flat it takes one: see stepAir).
    // A billboard's snow bank on a snowboard carries you onto it however steeply the face drops.
    if (wall && this.up.y < 0.97 && (this.vel.y > 0.3 || (this.snowboard && wall.solid.jib)) && this.startWall(wall, true)) {
      this.pos.copy(to);
      return;
    }
    if (wall) {
      const into = -this.vel.dot(wall.normal);
      if (into > TUNING.wallBailSpeed * (this.snowboard ? SNOW_WALL_BAIL : 1)) {
        this.pos.copy(to);
        this.bail('Hit a wall');
        return;
      }
      if (into > 0) this.vel.addScaledVector(wall.normal, into * 1.1);
    }
    // What you were rolling on, before the ground's looked for again (a kicker's own launch: see Solid.launch).
    const on = this.ground.solid;
    const g = this.world.groundAt(to.x, to.z, from.y, this.ground);
    const snap = 0.08 + this.vel.length() * dt * 0.8;
    const drop = to.y - g.height;
    const leaving = this.vel.dot(g.normal) > 0.8;
    if (drop > snap || (drop > 0.01 && leaving)) {
      // Rolled off a lip or launched off a kicker.
      this.pos.copy(to);
      const launched = this.up.y < 0.98 && this.vel.y > 0;
      // Kickers and banks give back most of their lift, never an absurd amount; vert walls
      // (quarter pipes) keep all of it so you come back down onto the ramp. Vert by the wall, or off
      // a quarter pipe by how steeply you're going up off it: the board's lean lags its last steep stretch.
      const vert = this.up.y < 0.5 || (this.sinceQuarter < 0.1 && (this.up.y < VERT_UP || this.vel.y > VERT_CLIMB * this.vel.length()));
      if (launched && !vert) this.vel.y = Math.min(this.vel.y * (on?.launch?.lift ?? TUNING.rampLift), on?.launch?.max ?? TUNING.maxLaunch);
      const lip = this.lipAngle();
      const coping = this.copingHere();
      this.vertAssist(vert, lip > COPING_AUTO || !coping ? VERT_IN : 0);
      this.enterAir();
      this.offVert(vert, lip, coping);
      this.floaty = launched;
      // Off the end of a run-in ramp without an ollie: onto the rail all the same.
      const runIn = this.runInLip(on);
      if (runIn) this.popOntoRail(runIn);
      return;
    }
    to.y = g.height;
    this.pos.copy(to);
    this.surface = g.surface;
    if (this.surface === 'water' || this.surface === 'fall') {
      this.bail(this.surface === 'water' ? 'Splash' : this.world.fallName);
      return;
    }
    // Follow the surface: keep speed, turn velocity and board onto the new plane.
    this.up.lerp(g.normal, 1 - Math.exp(-dt * 30)).normalize();
    const speed = this.vel.length();
    this.vel.addScaledVector(this.up, -this.vel.dot(this.up));
    const tangential = this.vel.length();
    if (tangential > 1e-4) this.vel.multiplyScalar(speed / tangential);
    this.forward.addScaledVector(this.up, -this.forward.dot(this.up)).normalize();
    this.recordSafe(dt);
  }

  /**
   * Going up a steep wall (bowl, quarter pipe) and off the lip would drift you out over the deck.
   * Take out the outward drift so you come back in, ollie or not, and send you `back` m/s in over
   * the ramp besides (an air: see VERT_IN; carving up at the coping, none, kept over its line).
   */
  private vertAssist(vert = this.up.y < 0.5, back = VERT_IN): void {
    if (!vert || this.vel.y <= 0) return;
    const inward = tmp.set(this.up.x, 0, this.up.z).normalize();
    const outward = -this.vel.dot(inward);
    if (outward > 0) this.vel.addScaledVector(inward, outward + back);
  }

  /** How steeply you're going up the wall you're on to its lip (radians: 0 along it, a right angle straight up it). */
  private lipAngle(): number {
    const inward = tmp.set(this.up.x, 0, this.up.z);
    if (inward.lengthSq() < 1e-6) return 0;
    inward.normalize();
    const along = Math.abs(this.vel.z * inward.x - this.vel.x * inward.z);
    return Math.atan2(Math.sqrt(Math.max(0, this.vel.lengthSq() - along * along)), along);
  }

  /**
   * Just off the top of a wall (`vert`, going up it at `lip` to its lip: see lipAngle): an air or a
   * coping grind to come (see COPING_AUTO). With no `coping` along its lip, always an air.
   */
  private offVert(vert: boolean, lip: number, coping: boolean): void {
    this.vertTakeoff = vert;
    this.vertAir = vert && (lip > COPING_AUTO || !coping);
    this.vertReach = coping && lip < COPING_REACH;
  }

  /** A coping along the lip you're at, to grind (see offVert). */
  private copingHere(): boolean {
    return !!this.world.grinds.nearest(this.pos, COPING_NEAR, (e) => e.kind === 'coping');
  }

  /**
   * Going for a grind in the air (see COPING_AUTO): a foot stick pushed, or on the keyboard the lean
   * (Q/E), shift or tweak key held, once past the pop and the flick.
   */
  private wantsGrind(input: InputFrame): boolean {
    if (this.airTime <= TUNING.tweakWindow) return false;
    const { front, back } = input.feet;
    return Math.hypot(front.x, front.y) > 0.4 || Math.hypot(back.x, back.y) > 0.4 || input.ly !== 0 || input.shift !== 0 || input.tweak !== 0;
  }

  /**
   * Manuals, like Skater XL: the back foot's stick pulled partway down tips the board up onto
   * its back wheels, the front foot's pressed partway (up or down, as picks a nosegrind) onto
   * its front wheels; Q/E on the keyboard. How far you press sets how far it tips, springing
   * there with a little wobble of its own, so you keep working the stick. There's a happy
   * medium about halfway: that's balanced, and it's a manual. Too light and the wheels come
   * back down; too far and the tail (or nose) scrapes, dragging you to a stop. All the way loads
   * the pop instead, so a full pull and let go pops out of a manual, and the stick has to sit
   * partway a moment first so pulling straight through to a pop doesn't count. Held as you
   * land, you land in it.
   */
  private stepManual(input: InputFrame, speed: number, dt: number): void {
    const { front, back } = input.feet;
    // How hard each foot presses its end: short of where a full push loads the pop.
    const pressing = (y: number) => (Math.abs(y) > TUNING.leanStick && Math.abs(y) < MANUAL_MAX ? Math.abs(y) : 0);
    const able = !this.crouching && !this.snowboard && speed > 0.8 && this.slideKick === 0;
    const tail = able && back.y < 0 ? pressing(back.y) : 0;
    const nose = able ? pressing(front.y) : 0;
    this.manualHold = tail || nose ? this.manualHold + dt : 0;
    let end: -1 | 0 | 1 = 0;
    let depth = 0;
    if (able && input.ly !== 0 && !input.crouch) {
      // The keyboard has no depth to it: holding the key sits it in the middle of the balance.
      end = input.ly < 0 ? -1 : 1;
      depth = MANUAL_SWEET;
    } else if (this.manualHold >= TUNING.manualDelay) {
      end = tail ? -1 : 1;
      depth = tail || nose;
    }
    // Tipped onto one end, it has to come back down before it can go up on the other.
    if (this.manualPitch > 0.05 && end !== 0 && end !== this.manualEnd) end = 0;
    if (end !== 0) this.manualEnd = end;
    const [low, high] = MANUAL_STICK;
    const want = end === 0 ? 0 : Math.max(0, MANUAL_BALANCE[0] + ((depth - low) / (high - low)) * (MANUAL_BALANCE[1] - MANUAL_BALANCE[0]));
    if (this.manualLanded && end !== 0) this.manualPitch = Math.min(want, MANUAL_SCRAPE);
    this.manualLanded = false;
    // It springs toward where the stick holds it, over a slow wobble you have to keep correcting.
    this.pitchDrift = THREE.MathUtils.clamp(this.pitchDrift + (this.random() - 0.5) * dt * 2.4, -MANUAL_WOBBLE, MANUAL_WOBBLE);
    const target = want === 0 ? 0 : want + this.pitchDrift;
    this.manualPitchVel += ((target - this.manualPitch) * 45 - this.manualPitchVel * 11) * dt;
    this.manualPitch = THREE.MathUtils.clamp(this.manualPitch + this.manualPitchVel * dt, 0, MANUAL_SCRAPE + 0.25);
    if (this.manualPitch === 0) this.manualPitchVel = Math.max(0, this.manualPitchVel);

    const balanced = this.manualPitch >= MANUAL_BALANCE[0] && this.manualPitch <= MANUAL_BALANCE[1];
    // Pressed too far, the end scrapes the ground and drags you down.
    if (this.manualPitch > MANUAL_SCRAPE && speed > 0) this.vel.multiplyScalar(Math.max(0, speed - SCRAPE_DRAG * dt) / speed);
    const manual: -1 | 0 | 1 = balanced ? this.manualEnd : 0;
    if (manual !== this.manual) {
      this.manual = manual;
      // The four stances, as for flips: rolling forward on the tail wheels a manual, on the nose's a
      // nose manual; rolling backwards on the tail wheels (in front as you go) a fakie manual, on
      // the nose's (behind) a switch manual.
      const backwards = this.vel.dot(this.forward) < 0;
      const label = backwards ? (manual > 0 ? 'Switch Manual' : 'Fakie Manual') : manual > 0 ? 'Nose Manual' : 'Manual';
      this.manualEntry = manual ? this.score.add(label, 50) : null;
    }
    if (this.manualEntry) this.score.accrue(this.manualEntry, 140 * dt);
    // Wiggling it: the sticks pushed sideways (and the triggers) sway the board and rider that
    // way, like a grind's balance, over a little wobble of its own.
    if (this.manual !== 0) {
      this.manualDrift = THREE.MathUtils.clamp(this.manualDrift + (this.random() - 0.5) * dt * 3, -0.25, 0.25);
      const sway = THREE.MathUtils.clamp(front.x + back.x + input.lx, -1, 1);
      this.manualBalance += (this.manualDrift + sway * 0.8 - this.manualBalance) * Math.min(1, dt * 7);
    } else {
      this.manualBalance *= Math.exp(-dt * 8);
    }
  }

  private endManual(): void {
    this.manual = 0;
    this.manualEntry = null;
    this.manualBalance = 0;
    this.manualPitch = 0;
    this.manualPitchVel = 0;
  }

  private recordSafe(dt: number): void {
    this.safeTimer += dt;
    if (this.safeTimer < 0.5 || this.surface === 'sand' || this.manual !== 0) return;
    this.safeTimer = 0;
    this.safePoints.push({ pos: this.pos.clone(), forward: this.forward.clone() });
    if (this.safePoints.length > 12) this.safePoints.shift();
  }

  private enterAir(): void {
    this.vertTakeoff = false;
    this.vertAir = false;
    this.vertReach = false;
    this.grindOk = true;
    this.takeoff.copy(this.pos);
    this.takeoffFakie = this.vel.dot(this.forward) < -0.3;
    this.aimLock = 0;
    this.bluntAim = 0;
    this.airPreload.copy(this.flipPreload);
    this.airLean = snowLean(this.airPreload);
    // A stick already held as you leave the snow (carving, leaning on a rail) doesn't spin or flip you
    // until it's let back to the middle.
    this.airArmed = Math.hypot(this.footSticks.front.x, this.footSticks.front.y) < 0.25;
    this.flipPreload.set(0, 0);
    this.preloadAge = Infinity;
    this.bodyFlip = 0;
    this.flipVel = 0;
    this.bodyRoll = 0;
    this.flipGoal = 0;
    this.rollGoal = 0;
    this.airStick.reset();
    this.flipArmed = false;
    this.flipAxis = null;
    this.windup = 0;
    this.spinBoost = 0;
    this.unwind = 0;
    this.mode = 'air';
    this.revert = null;
    this.floaty = false;
    this.slideLine = 0;
    this.slideKick = 0;
    this.slideEntry = null;
    this.airTime = 0;
    this.airShift = 0;
    this.tweakTime = 0;
    this.boned = false;
    this.drifted = 0;
    this.spinTotal = 0;
    this.spinVel = 0;
  }

  /**
   * `load` (0..1) is how loaded a pop off the ground was: a barely-loaded pop is a small
   * ollie, a full crouch a full-height one. Without it (grind pops) the hold time only adds
   * a little on top of a solid pop.
   */
  private pop(g: PopGesture, normal: THREE.Vector3, strength: number, load?: number): void {
    const fakie = this.vel.dot(this.forward) < -0.3;
    const charge = Math.min(1, g.preload / 0.4);
    // On steep walls pop mostly upward, so an ollie at the lip carries you out onto the deck.
    const dir = (normal.y < 0.5 ? tmp2.copy(normal).multiplyScalar(0.3).add(WORLD_UP) : tmp2.copy(normal)).normalize();
    // Going up a kicker its slope leans back against you: pop off it without losing any
    // forward speed, however hard you pop.
    const travel = tmp.set(this.vel.x, 0, this.vel.z);
    if (normal.y >= 0.5 && travel.lengthSq() > 0.01) {
      travel.normalize();
      const back = dir.dot(travel);
      if (back < 0) dir.addScaledVector(travel, -back).normalize();
    }
    // On a snowboard the full ollie's lower (a little hop isn't: it still gets you onto a rail).
    const full = (TUNING.popBase + TUNING.popCharge) * (this.snowboard ? SNOW_POP : 1);
    // (A snowboard's smallest hop stays big enough to get up onto a rail.)
    const least = this.snowboard ? Math.max(TUNING.popMin, SNOW_HOP) : TUNING.popMin;
    const amount = (load === undefined ? Math.min(full, TUNING.popBase + TUNING.popCharge * charge) : THREE.MathUtils.lerp(least, full, load)) * strength;
    const onRamp = normal.y < 0.98;
    const rising = Math.max(0, this.vel.y);
    // On a transition (a quarter pipe, a bowl's wall) the pop goes straight up, never out away
    // from the face nor launched over its lip as off a kicker: you go on up it, or off the top
    // straight up and back down into it (see vertAssist).
    const transition = this.mode === 'ground' && !this.snowboard && onRamp && (this.ground.solid ? this.ground.solid.profile.kind === 'quarter' : true);
    if (transition) {
      this.vel.y += amount * Math.max(TRANSITION_POP_MIN, normal.y);
      const vert = normal.y < 0.5 || (this.ground.solid?.profile.kind === 'quarter' && normal.y < VERT_UP);
      const lip = this.lipAngle();
      const coping = this.copingHere();
      this.vertAssist(vert, lip > COPING_AUTO || !coping ? VERT_IN : 0);
      this.pos.addScaledVector(normal, 0.04);
      const wound = this.windup;
      this.enterAir();
      this.offVert(vert, lip, coping);
      this.afterPop(g, fakie, wound, true);
      return;
    }
    this.vel.addScaledVector(dir, amount);
    // Popping on the way up a kicker gives the full pop on top of what rolling off it would, so
    // it always goes higher than rolling off and faster gets more; and always enough to clear the
    // rest of the face, or you'd sink straight back onto it mid-trick. The face's rise comes from
    // its slope, since the board and velocity take a moment to turn onto it.
    if (onRamp && normal.y >= 0.5) {
      const s = this.world.groundAt(this.pos.x, this.pos.z, this.pos.y + 0.05, this.probe).normal;
      const across = Math.hypot(this.vel.x, this.vel.z);
      const face = s.y < 0.5 ? rising : Math.max(rising, (-(s.x * travel.x + s.z * travel.z) * across) / s.y);
      const popUp = amount * dir.y;
      const launch = this.ground.solid?.launch;
      if (face > 0) this.vel.y = Math.max(this.liftToClear(travel, across), Math.min(face * (launch?.lift ?? TUNING.rampLift), launch?.max ?? TUNING.maxLaunch) + popUp * (launch?.pop ?? 1));
    }
    this.pos.addScaledVector(normal, 0.04);
    const wound = this.windup;
    const runIn = this.runInLip(this.ground.solid);
    this.enterAir();
    this.afterPop(g, fakie, wound, onRamp);
    if (runIn) this.popOntoRail(runIn);
  }

  /**
   * Ollied off a run-in ramp (see Solid.guide): straight on along its line, and up just enough to
   * come over what it's aimed at (Solid.clear: a rail's top) and drop onto it, however fast you
   * hit it. No hang at the top: you come down onto the rail, not past it.
   */
  /**
   * The run-in ramp (see Solid.guide) you're on, if you're up near its lip, close enough under
   * what it's aimed at to be put onto it; lower down it's just snow, and an ollie there an ollie.
   */
  private runInLip(solid: Solid | null | undefined): Solid | null {
    // (Not pre-leaned for a flip: then it's a jump off it, the flip yours to throw.)
    if (!this.snowboard || !solid?.guide || solid.clear === undefined || this.airLean) return null;
    const under = solid.clear - this.pos.y;
    if (under <= 0 || under > GUIDE_REACH) return null;
    // Riding along it, toward what it's aimed at (not across its lip on the way past).
    const flat = Math.hypot(this.vel.x, this.vel.z);
    const along = this.vel.x * Math.cos(solid.yaw) + this.vel.z * Math.sin(solid.yaw);
    return flat > 0.5 && along >= flat * Math.cos(GUIDE_CATCH) ? solid : null;
  }

  private popOntoRail(run: Solid): void {
    const line = tmp.set(Math.cos(run.yaw), 0, Math.sin(run.yaw));
    const flat = Math.hypot(this.vel.x, this.vel.z);
    if (line.x * this.vel.x + line.z * this.vel.z < 0) line.negate();
    this.vel.x = line.x * flat;
    this.vel.z = line.z * flat;
    this.vel.y = Math.sqrt(2 * TUNING.gravity * Math.max(0.2, run.clear! + GUIDE_CLEAR - this.pos.y));
    this.floaty = false;
  }

  /** Into the air off a pop: the wind-up let go into the spin, the trick started. */
  private afterPop(g: PopGesture, fakie: boolean, wound: number, floaty: boolean): void {
    // The wind-up lets go into the spin: already turning that way, and faster all air.
    this.spinBoost = Math.abs(wound);
    this.unwind = wound;
    this.spinVel = wound * TUNING.airSpin * (1 + TUNING.windupSpin);
    this.floaty = floaty;
    // The gesture's side is the trick's (see shoveSense): the board turns as that names it.
    this.startTrick(g.family, fakie, 0, g.shoveSide * g.shoveCount * shoveSense(g.family, fakie));
    // A flip key tapped while crouched (the keyboard's pop flip) kicks off the pop like a flick.
    if (g.flip !== 0 && !this.snowboard) {
      this.flickFlip(g.flip, g.pace ?? TUNING.keyFlickPace);
    }
    this.crouch = 0;
  }

  /**
   * The least upward speed that carries you over what's left of the ramp you're popping off, going
   * `across` m/s along `travel`: the face followed ahead up to its lip (stopping where it stops
   * rising, or steps up like a wall, so nothing past the ramp counts), with a little to spare.
   */
  private liftToClear(travel: THREE.Vector3, across: number): number {
    if (across < 0.5) return 0;
    let need = 0;
    let last = this.pos.y;
    for (let d = 0.15; d <= 4; d += 0.15) {
      const h = this.world.heightAt(this.pos.x + travel.x * d, this.pos.z + travel.z * d, last + 0.3);
      if (h <= last || h - last > 0.3) break;
      last = h;
      const t = d / across;
      need = Math.max(need, (h - this.pos.y) / t + (TUNING.gravity * t) / 2);
    }
    return need > 0 ? need + 0.4 : 0;
  }

  private startTrick(family: 'ollie' | 'nollie', fakie: boolean, flips: number, shoves: number): void {
    const named = rotationTrick(flips, shoves, family, fakie);
    this.trick = {
      entry: this.score.add(named.name, named.points),
      family,
      fakie,
      points: named.points,
      time: 0,
      roll: axis(flips, Math.PI * 2, TUNING.flipTime),
      yaw: axis(shoves, Math.PI),
      wrap: axis(0, Math.PI * 2),
      named: { flips, shoves, wraps: 0 },
      pace: 0.5,
      keyFlipAt: null,
    };
  }

  /** Keys held while on the ground or a rail don't start tricks once airborne until pressed again. */
  private armKeys(input: InputFrame): void {
    this.keysDown = { flip: input.flipHold, shove: input.shoveHold };
  }

  /**
   * Keyboard: a press of Q/E flips the board once and W/S shoves it a half turn, just like a
   * flick of the stick. Holding the key on doesn't add any more.
   */
  private keyFlicks(input: InputFrame): void {
    const flip = input.flipHold !== this.keysDown.flip ? input.flipHold : 0;
    const shove = input.shoveHold !== this.keysDown.shove ? input.shoveHold : 0;
    this.keysDown = { flip: input.flipHold, shove: input.shoveHold };
    if (flip !== 0) {
      const fresh = !this.trick || this.trick.roll.dir === 0;
      this.flickFlip(flip, TUNING.keyFlickPace);
      if (fresh) this.trick!.keyFlipAt = this.trick!.time;
    }
    // W and S shove backside and frontside off whichever end you popped (see shoveSense).
    if (shove !== 0) this.flickShove((shove * (this.trick ? shoveSense(this.trick.family, this.trick.fakie) : 1)) as -1 | 1, TUNING.keyFlickPace);
    if (input.wrapPressed) this.wrapBoard(TUNING.keyFlickPace);
  }

  /** Renames the combo entry when the board has turned through another whole flip or half shove. */
  private renameTrick(): void {
    const t = this.trick!;
    const flips = Math.round(t.roll.angle / (Math.PI * 2));
    const shoves = Math.round(t.yaw.angle / Math.PI);
    const wraps = Math.round(t.wrap.angle / (Math.PI * 2));
    if (flips === t.named.flips && shoves === t.named.shoves && wraps === t.named.wraps) return;
    const named = t.plant ? plantTrick(t.plant, flips, shoves, t.family, t.fakie) : rotationTrick(flips, shoves, t.family, t.fakie, wraps);
    this.score.accrue(t.entry, named.points - t.points);
    t.points = named.points;
    t.entry.label = named.name;
    t.named = { flips, shoves, wraps };
  }

  /**
   * The foot plant going with a pop off the ground, if any. A hand on the board (a bumper or a grab
   * key, held before you pop) is a boneless with the front hand, a fastplant with the back. The
   * front-foot stick held down as you pop (S on the keyboard, the left stick straight down on SKATE.)
   * is a no comply.
   */
  private plantFor(input: InputFrame): PlantTrick | null {
    if (this.snowboard) return null;
    if (input.grab === 'Melon') return 'Boneless';
    if (input.grab === 'Indy') return 'Fastplant';
    if (input.noComply) return 'No Comply';
    if (input.flickIt || input.touch) return null;
    return input.feet.front.y < -0.4 ? 'No Comply' : null;
  }

  /**
   * On the ground with a hand going for the board (a bumper or grab key held), set for a boneless
   * (the front hand) or a fastplant (the back): the rider reaches down and takes hold before the pop.
   */
  get handOnBoard(): 'front' | 'back' | null {
    return this.mode === 'ground' && !this.snowboard ? this.reaching : null;
  }

  /** The foot plant this air was popped with, for the rider to step it off and back (see SkaterModel). */
  get plant(): PlantTrick | null {
    return this.mode === 'air' ? (this.trick?.plant ?? null) : null;
  }

  /**
   * Darkslides from the air: B held mid-kickflip or heelflip (Shift on the keyboard) stops the board
   * upside down, the next half turn on the way it's flipping, and holds it there: turn it across (like
   * a boardslide) and come down on a rail or ledge, and it's a darkslide. Let go and the flip comes on
   * round to its wheels. Only a kickflip or heelflip, no shove-it in it, catches.
   */
  private catchDark(input: InputFrame): void {
    const t = this.trick;
    if (!t || this.snowboard || this.grab) return;
    const r = t.roll;
    const holding = !!input.catchDark;
    if (holding && !t.darkHold && r.dir !== 0 && t.yaw.dir === 0 && !axisCaught(r)) {
      const half = Math.PI;
      // The next odd half turn on from here, the way it's flipping: upside down.
      let k = Math.ceil((r.angle * r.dir) / half - 1e-3);
      if (k % 2 === 0) k += 1;
      aim(r, r.dir * k * half, DARK_SETTLE);
      t.darkHold = true;
    } else if (!holding && t.darkHold) {
      t.darkHold = false;
      aim(r, r.target! + r.dir * Math.PI, DARK_FINISH);
    }
  }

  /** A stick flick in the air: one more whole flip in that direction. */
  /** Controller: front-foot flicks flip the board, back-foot scoops shove it (including a scoop in the pop itself). */
  private applyFlicks(tricks: { flips: Flick[]; shoves: Flick[]; wraps?: Flick[] }): void {
    // The popping stick swept a full circle: an impossible, nothing else on top. Which way round,
    // frontside or backside like a shove-it's scoop (mirrored goofy), picks the foot it wraps round.
    for (const w of tricks.wraps ?? []) this.wrapBoard(w.pace, this.goofy ? w.dir : (-w.dir as -1 | 1));
    // Goofy with the sticks swapped, the flick mirrors like the rider: toward the heels (right
    // on screen) is a kickflip, so the foot kicks out the way the stick went.
    for (const f of tricks.flips) this.flickFlip(this.feetSwapped ? (-f.dir as -1 | 1) : f.dir, f.pace);
    // The tail swings the way the stick scoops on screen in either stance. A goofy rider
    // faces the other way, so the same scoop is the other side of them: backside for regular,
    // frontside for goofy (and the trick is named that way, see shoveSense).
    // A scoop's shove waits a moment (SCOOP_HOLD) before the board turns, in case the stick's going
    // on round into an impossible: then it never shows as a shove-it at all.
    // The end you popped swings the way you scoop: off the trailing end (an ollie, or rolling
    // backward a switch ollie) that's the tail-swings-with-the-stick above; off the leading end (a
    // nollie, or rolling backward a fakie ollie) the nose leads the scoop, so it turns the other way.
    const leading = this.trick?.family === 'nollie' ? !this.sticksBack : this.sticksBack;
    const scoopWay = (this.goofy ? -1 : 1) * (leading ? -1 : 1);
    for (const s of tricks.shoves) this.flickShove((s.dir * scoopWay) as -1 | 1, s.pace, SCOOP_HOLD);
  }

  /**
   * A front-foot flick: the board flips once that way. One flip an air: once it's flipping,
   * a flick or a stick still held out doesn't add another, so after the catch the stick is
   * free to tweak and shift.
   */
  private flickFlip(dir: -1 | 1, pace = 1): void {
    if (this.trick && this.trick.roll.dir !== 0) return;
    this.flickAxis('roll', dir, Math.PI * 2, pace);
  }

  /** A back-foot scoop in the air: one more half-turn shove that way; a first one held `hold` seconds before it starts turning. */
  private flickShove(dir: -1 | 1, pace = 1, hold = 0): void {
    const idle = !this.trick || this.trick.yaw.dir === 0;
    // Still held (a scoop swept on round into a 360 before it's started turning): it keeps waiting.
    const waiting = this.trick && this.trick.yaw.elapsed < 0 ? this.trick.yaw.elapsed : 0;
    this.flickAxis('yaw', dir, Math.PI, pace);
    const yaw = this.trick?.yaw;
    if (yaw && yaw.dir === dir) {
      if (hold > 0 && idle) yaw.elapsed = -hold;
      else if (waiting < 0) yaw.elapsed = waiting;
    }
  }

  /**
   * An impossible: the board wrapped end over end round a foot, once. Only on its own (not on top
   * of a flip already going, nor a second one), and not on a snowboard. Off the tail, `side` 1 wraps
   * it round the back foot, the nose coming up and back over (the impossible: it turns the way a BS
   * shove-it does, on a slant, so the stick sweeps it backside); -1 round the front foot the other
   * way (a front impossible, swept frontside). Off the nose it's always round the front foot (the
   * nollie impossible).
   */
  private wrapBoard(pace = 1, side: -1 | 1 = 1): void {
    if (this.snowboard) return;
    const t = this.trick;
    if (t && (t.wrap.dir !== 0 || t.roll.dir !== 0)) return;
    if (t && t.yaw.dir !== 0) {
      // The stick swept on round from the scoop into the full circle: the shove-it it started
      // turns into the impossible, the board swung back square as it wraps. (A shove-it thrown
      // on its own, well into the air, stays one.)
      if (t.time > WRAP_TAKEOVER) return;
      aim(t.yaw, Math.round(t.yaw.angle / (Math.PI * 2)) * Math.PI * 2, WRAP_UNSHOVE);
      t.yaw.dir = 0;
    }
    this.flickAxis('wrap', (t?.family ?? 'ollie') === 'nollie' ? -1 : side, Math.PI * 2, pace * WRAP_TIME);
    if (this.trick) this.trick.pace = pace;
  }

  /** `pace` scales how long the turn takes: under 1 for a sharp flick, over 1 for a lazy one. */
  private flickAxis(which: 'roll' | 'yaw' | 'wrap', dir: -1 | 1, unit: number, pace = 1): void {
    if (!this.trick) this.startTrick('ollie', this.vel.dot(this.forward) < -0.3, 0, 0);
    // Mid-impossible the feet are busy wrapping it: no flip or shove on top.
    if (which !== 'wrap' && this.trick!.wrap.dir !== 0) return;
    this.trick!.pace = pace;
    const a = this.trick![which];
    if (a.dir !== 0 && a.dir !== dir) return;
    a.dir = dir;
    const target = (a.target ?? Math.round(a.angle / unit) * unit) + dir * unit;
    aim(a, target, flickDuration(Math.round(Math.abs(target - a.angle) / unit), which === 'roll' ? TUNING.flipTime : TUNING.flickTime) * pace);
  }

  /** A flip or shove nearly round as the board comes down on an edge is caught onto it (see grindCatch). */
  private catchOntoEdge(): void {
    const t = this.trick;
    if (!t || !this.grindReady) return;
    for (const a of [t.roll, t.yaw, t.wrap]) if (a.target !== null) a.angle = a.target;
    this.renameTrick();
  }

  /**
   * Which way the air's spin went, as skaters name it: frontside is the body turning chest first
   * (riding regular, anticlockwise from above), backside back first, for your stance. Rolling fakie
   * you're still in your stance (a fakie frontside 180 is a frontside 180 going backwards; the half
   * cab's the fakie backside 180), so it's named the same; riding switch you're in the other one, so
   * it's the other way round, as it is goofy.
   */
  private spinSide(): 'FS' | 'BS' {
    const switchStance = this.takeoffFakie && this.trick?.family === 'nollie';
    return this.spinTotal * (this.goofy ? -1 : 1) * (switchStance ? -1 : 1) > 0 ? 'FS' : 'BS';
  }

  /**
   * A spin landed (or spun into a grind): named into the air's trick (a Fakie BS 180, a BS 180
   * Kickflip), still counting as a trick of its own for the multiplier; on its own (no pop, rolled
   * off something) it's just the spin.
   */
  private addSpin(spun: number): void {
    const side = this.spinSide();
    const t = this.trick;
    if (!t) {
      this.score.add(`${side} ${spun}`, spun);
      return;
    }
    t.entry.label = spinName(t.entry.label, side, spun);
    t.entry.counts = (t.entry.counts ?? 1) + 1;
    this.score.accrue(t.entry, spun);
  }

  /** A flicked board that's nearly round when you land is caught by the feet. */
  private catchOnLanding(): void {
    const t = this.trick;
    if (!t) return;
    for (const a of [t.roll, t.yaw, t.wrap]) {
      if (a.target === null) continue;
      if (Math.abs(a.target - a.angle) <= TUNING.landingCatch) a.angle = a.target;
    }
    this.renameTrick();
  }

  /** Turns one board axis for a tick: quick off the flick, slowing as it comes round to be caught. */
  private turnAxis(a: BoardAxis, dt: number): void {
    if (a.target === null) return;
    a.elapsed += dt;
    // (Negative while it's held before it starts: see flickShove.)
    const p = a.duration > 0 ? Math.min(1, Math.max(0, a.elapsed) / a.duration) : 1;
    const eased = 1 - (1 - p) * (1 - p);
    a.angle = p >= 1 ? a.target : a.from + (a.target - a.from) * eased;
  }

  // ---------------------------------------------------------------- air

  private stepAir(input: InputFrame, dt: number): void {
    const tricks = this.readTricks(input, dt);
    this.crouch += ((this.crouching || input.crouch ? 0.6 : 0.25) - this.crouch) * Math.min(1, dt * 10);
    if (this.wall) {
      this.stepWall(input, tricks, dt);
      return;
    }
    // Holding a grab, the board's in your hand: the sticks pick the grab, tweak it and flip you,
    // they don't flick or scoop the board.
    if (this.grab && input.grab) {
      tricks.flips = [];
      tricks.shoves = [];
    }
    this.applyFlicks(tricks);

    if (this.snowboard) {
      this.stepSnowAir(input, tricks, dt);
      return;
    }
    // Holding a grab, the front-foot stick flips or tweaks, one or the other a push.
    const front = input.feet.front;
    if (input.grab) this.grabFront = this.grabStick.read(front.x, front.y);
    else {
      this.grabStick.reset();
      this.grabFront = { x: front.x, y: front.y };
    }
    // Grabs, once the board is caught.
    this.updateGrab(input, dt, this.boardCaught);
    if (this.grab) this.armKeys(input);
    else this.keyFlicks(input);
    const t = this.trick;
    if (t) {
      t.time += dt;
      this.turnAxis(t.roll, dt);
      this.turnAxis(t.yaw, dt);
      this.turnAxis(t.wrap, dt);
      this.renameTrick();
    }

    this.airTime += dt;
    if (!this.grab) {
      this.shiftAndTweak(input, dt);
      this.airDrift(input, dt);
    }
    this.catchDark(input);
    if (this.skateFlip(input, dt)) return;


    // Spin with the left stick.
    // With nothing held, a released wind-up keeps unwinding you round, easing off.
    this.unwind *= Math.exp(-dt * 2);
    const target = (input.lx !== 0 ? input.lx : this.unwind) * TUNING.airSpin * (1 + TUNING.windupSpin * this.spinBoost);
    this.spinVel += (target - this.spinVel) * Math.min(1, dt * 9);
    const spin = -this.spinVel * dt;
    this.forward.applyAxisAngle(WORLD_UP, spin);
    this.spinTotal += spin;
    this.catchSpin(input);

    // Lean to match the surface you're about to land on (banks, transitions), otherwise upright.
    const below = this.world.groundAt(this.pos.x, this.pos.z, this.pos.y, this.probe);
    const landingUp = this.pos.y - below.height < 2.5 ? below.normal : WORLD_UP;
    const overQuarter = below.solid?.profile.kind === 'quarter' ? below.solid : null;
    // Just off a wall the board's still tipped over on its side: bring it back round quickly.
    const offWall = this.lastWall !== null && this.airTime < 0.5;
    this.up.lerp(landingUp, 1 - Math.exp(-dt * (offWall ? 9 : 2.5))).normalize();
    this.grindOk = !this.vertAir || (this.vertReach && this.wantsGrind(input));
    // Off vert going for the coping (Skater XL: a stick moved coming up to it): the board swings onto
    // the coping's line, the way you're carried along it, and its middle's drawn on. Otherwise,
    // coming back down, onto the way back in.
    const forCoping = this.vertTakeoff && this.grindOk && this.pos.y > this.takeoff.y - MISSED_COPING;
    if (input.lx === 0 && forCoping && !this.boardslideHeld(input)) this.turnOnto(tmp.set(this.vel.x, 0, this.vel.z), dt);
    else if (input.lx === 0 && this.vertTakeoff && !forCoping && this.vel.y < 0) this.turnOnto(tmp.copy(this.vel).addScaledVector(this.up, -this.vel.dot(this.up)), dt);
    this.grindMagnet(dt, this.boardslideHeld(input) || forCoping, forCoping);
    this.forward.addScaledVector(this.up, -this.forward.dot(this.up)).normalize();

    // Off a ramp, gravity eases off around the top of the air so you hang there a moment.
    const float = this.floaty ? THREE.MathUtils.lerp(TUNING.airFloat, 1, Math.min(1, Math.abs(this.vel.y) / 4)) : 1;
    this.vel.y += (this.jetThrust - TUNING.gravity * float) * dt;
    const from = this.pos.clone();
    const to = this.pos.clone().addScaledVector(this.vel, dt);
    const wall = this.world.collide(from, to, RADIUS);
    // Up against the top of the quarter pipe you're over (its deck behind the lip, in reach before
    // you're up level with it): carried on up the wall as riding up it would, never bounced back
    // out over the ramp, nor stuck to the deck's front in a wallride.
    if (wall && overQuarter && wall.solid.maxTop() <= overQuarter.maxTop() + 0.2) this.upTheLip(wall);
    else if (wall && this.flipUpright && this.startWall(wall)) {
      this.pos.copy(to);
      return;
    } else if (wall) {
      const into = -this.vel.dot(wall.normal);
      if (into > 0) this.vel.addScaledVector(wall.normal, into * 1.2);
    }

    // Only onto a rail or ledge feet first.
    if (this.flipUpright && this.tryGrind(from, to, input)) {
      this.endBodyFlip();
      return;
    }

    const g = this.world.groundAt(to.x, to.z, from.y, this.ground);
    if (to.y <= g.height) {
      to.y = g.height;
      this.pos.copy(to);
      // Going up away from it (a vert wall's very top edge, level with its coping, passed on the
      // way up out of the ramp): carried up over it, still in the air, not landed on it.
      if (this.vel.dot(g.normal) > SEPARATING) return;
      if (!this.flipUpright) {
        this.bail(Math.cos(this.bodyFlip) * Math.cos(this.bodyRoll) < 0 ? 'Landed on your head' : 'Over-rotated');
        return;
      }
      this.scoreBodyFlips();
      this.endBodyFlip();
      this.land(g, input);
      return;
    }
    this.pos.copy(to);
    // Measured from the ground, so endless downhill maps can go as low as they like.
    if (this.pos.y < this.world.terrain.height(this.pos.x, this.pos.z) - 30) this.bail('Fell out of the world');
  }

  /**
   * Popped on a quarter pipe and come up against its top in the air: some of the speed into the
   * wall turns upward (on the way up: see LIP_CARRY), and you're off vert from there, an air or a
   * coping grind by how square on you came at it (see COPING_AUTO).
   */
  private upTheLip(wall: WallHit): void {
    const n = wall.normal;
    const into = -this.vel.dot(n);
    if (into <= 0) return;
    this.vel.addScaledVector(n, into);
    const along = Math.hypot(this.vel.x, this.vel.z);
    if (this.vel.y > 0) this.vel.y = Math.hypot(this.vel.y, into * LIP_CARRY);
    if (!this.vertTakeoff) this.offVert(true, Math.atan2(into, along), this.copingHere());
    if (this.vertAir) this.vel.addScaledVector(n, VERT_IN);
  }

  /**
   * Off vert, the board turning onto `line` (fakie or forward, whichever's nearer): the way you're
   * about to ride back in along the face, so you come in clean, not across it; or the coping's line,
   * to come down along it in a grind.
   */
  private turnOnto(line: THREE.Vector3, dt: number): void {
    if (line.lengthSq() < 1) return;
    line.normalize();
    if (line.dot(this.forward) < 0) line.negate();
    const angle = this.forward.angleTo(line);
    if (angle < 1e-3) return;
    this.forward.lerp(line, Math.min(1, (REENTRY_TURN * dt) / angle)).normalize();
  }

  /**
   * In the air on a snowboard. The left stick is the rider: side to side spins, up and down
   * flips (up a frontflip, down a backflip), rider and board together. W/S flip on the keyboard,
   * A/D and the triggers spin, and a wind-up from the pop spins you faster. Grabs as usual.
   */
  private stepSnowAir(input: InputFrame, tricks: { pop: PopGesture | null }, dt: number): void {
    // Style with the right stick (free on a snowboard): up and down bones it, the board
    // pitched out with a leg straightened; side to side is a shifty, the upper body twisting
    // against the board. Keyboard: X bones, Z/C shifty. Holding a grab, the stick picks the grab.
    const style = input.grab ? { x: 0, y: 0 } : input.feet.back;
    const boneIn = Math.max(-1, Math.min(1, input.tweak + style.y));
    this.tweak += (boneIn - this.tweak) * Math.min(1, dt * 10);
    const shiftyIn = Math.max(-1, Math.min(1, input.shift + style.x));
    // The shifty really turns the board (like the skate shift), so shiftying onto a rail locks
    // into a boardslide or frontboard; let go and it swings back.
    const shiftyWas = this.shifty;
    this.shifty += (shiftyIn - this.shifty) * Math.min(1, dt * 10);
    this.forward.applyAxisAngle(WORLD_UP, -(this.shifty - shiftyWas) * SNOW_SHIFTY);
    void tricks;
    this.airTime += dt;
    // Grabs: the bumper is the hand (right the back hand, left the front), the right stick
    // which grab it goes for (see pickGrab).
    this.updateGrab(input, dt, true);
    // The left stick is the rider, as in Shredders: side to side spins, up and down flips (up over
    // the nose, down over the tail), and pulled down and out to a side rolls you over that side
    // (regular, left is over your heels: a backflip). One push is one or the other, never both
    // (see StickLock): a spin pushed a little off level stays a spin.
    const stick = this.snowStick(input);
    this.snowFlip(input, dt);
    this.preloadLean.multiplyScalar(Math.exp(-dt * 6));
    // Spin: the left stick, the triggers or A/D.
    this.unwind *= Math.exp(-dt * 2);
    const spinInput = Math.max(-1, Math.min(1, input.lx + stick.x));
    const target = (spinInput !== 0 ? spinInput : this.unwind) * TUNING.airSpin * (1 + TUNING.windupSpin * this.spinBoost);
    this.spinVel += (target - this.spinVel) * Math.min(1, dt * 9);
    const spin = -this.spinVel * dt;
    this.forward.applyAxisAngle(WORLD_UP, spin);
    this.spinTotal += spin;

    const below = this.world.groundAt(this.pos.x, this.pos.z, this.pos.y, this.probe);
    const landingUp = this.pos.y - below.height < 2.5 ? below.normal : WORLD_UP;
    this.up.lerp(landingUp, 1 - Math.exp(-dt * 2.5)).normalize();
    if (this.flipUpright && !this.flipPending) this.grindMagnet(dt);
    this.forward.addScaledVector(this.up, -this.forward.dot(this.up)).normalize();

    // A snowboard hangs less at the top than a skateboard off a ramp (it read as floaty).
    const float = this.floaty ? THREE.MathUtils.lerp(SNOW_FLOAT, 1, Math.min(1, Math.abs(this.vel.y) / 4)) : 1;
    this.vel.y += (this.jetThrust - TUNING.gravity * float) * dt;
    const from = this.pos.clone();
    const to = this.pos.clone().addScaledVector(this.vel, dt);
    const wall = this.world.collide(from, to, RADIUS);
    // Into a billboard's face, feet first: a wallride along it (see startWall).
    if (wall && wall.solid.jib && this.flipUpright && !this.flipPending && this.startWall(wall)) {
      this.pos.copy(to);
      return;
    }
    if (wall) {
      const into = -this.vel.dot(wall.normal);
      if (into > 0) this.vel.addScaledVector(wall.normal, into * 1.2);
    }
    // Only onto a rail or box feet first.
    if (this.flipUpright && !this.flipPending && this.tryGrind(from, to, input)) {
      this.endBodyFlip();
      return;
    }
    const g = this.world.groundAt(to.x, to.z, from.y, this.ground);
    if (to.y <= g.height) {
      to.y = g.height;
      this.pos.copy(to);
      if (!this.flipUpright) {
        this.bail(Math.cos(this.bodyFlip) * Math.cos(this.bodyRoll) < 0 ? 'Landed on your head' : 'Over-rotated');
        return;
      }
      this.scoreBodyFlips();
      this.endBodyFlip();
      this.land(g);
      return;
    }
    this.pos.copy(to);
    if (this.pos.y < this.world.terrain.height(this.pos.x, this.pos.z) - 30) this.bail('Fell out of the world');
  }

  /**
   * Scores the body flips done this air (whole turns only): on landing, or locking onto a rail.
   * Sideways, named from the rider: over their back a backflip; over their chest a frontflip on a
   * skateboard, a tamedog on a snowboard. A snowboard can also go over its nose or tail.
   */
  private scoreBodyFlips(): void {
    const times = (n: number) => (n === 2 ? 'Double ' : n === 3 ? 'Triple ' : n > 3 ? `${n}x ` : '');
    const flips = Math.round(this.bodyFlip / (Math.PI * 2));
    // A skater's flip is named by the way you were going: the leading end up and back over, a backflip.
    const flipName = this.snowboard ? (flips > 0 ? 'Tail Flip' : 'Frontflip') : flips * this.flipLead > 0 ? 'Backflip' : 'Frontflip';
    if (flips !== 0) this.score.add(`${times(Math.abs(flips))}${flipName}`, (this.snowboard ? 400 : 500) * Math.abs(flips));
    const rolls = Math.round(this.bodyRoll / (Math.PI * 2));
    if (rolls !== 0) {
      const overChest = rolls > 0 !== this.goofy;
      const name = overChest ? (this.snowboard ? 'Tamedog' : 'Frontflip') : 'Backflip';
      this.score.add(`${times(Math.abs(rolls))}${name}`, (this.snowboard ? 400 : 500) * Math.abs(rolls));
    }
  }

  /** Feet down and done flipping: on landing, onto a rail, or a bail. */
  private endBodyFlip(): void {
    this.bodyFlip = 0;
    this.flipVel = 0;
    this.bodyRoll = 0;
    this.flipGoal = 0;
    this.rollGoal = 0;
    this.airStick.reset();
    this.flipArmed = false;
    this.flipAxis = null;
    this.preloadLean.set(0, 0);
  }

  /**
   * The grab the hand's going for: the bumper (or trigger, or key) names the hand, and the
   * back-foot stick picks which grab (see pickGrab). A key that names its grab outright keeps it.
   */
  private resolveGrab(input: InputFrame): GrabName | null {
    const g = input.grab;
    // Mid-grind the sticks are working the grind: the hand (or key) asks, and the grind says what it
    // can reach (see grindGrab).
    if (g && this.grind) return grindGrab(this.grind.name, g, !!input.grabBoth);
    if (g !== 'Indy' && g !== 'Melon') return g;
    const { x, y } = input.feet.back;
    // Riding regular the toes point right on screen; goofy, left.
    return pickGrab(g === 'Indy' ? 'back' : 'front', this.goofy ? -x : x, y);
  }

  /**
   * How hard a grab's being tweaked, signed toward the toes (+) or the heels: the front-foot stick
   * sideways, X (toward the toes) or Z/C on the keyboard, the other trigger on SKATE. On a snowboard
   * the left stick's spinning you, so both bumpers tweak (toward the toes).
   */
  private grabTweakInput(input: InputFrame): number {
    const stance = this.goofy ? -1 : 1;
    const key = input.shift !== 0 ? stance * Math.sign(input.shift) : input.tweak !== 0 ? 1 : 0;
    const stick = this.snowboard ? (input.grabBoth ? 1 : 0) : stance * this.grabFront.x;
    return Math.max(-1, Math.min(1, (input.grabTweak ?? 0) + key + stick));
  }

  /**
   * Grabs, skateboard and snowboard. The hand takes hold where the stick points (scored once, then
   * a little more for every moment it's held); change where it points and it's another grab. Held
   * tweaked a moment, a grab with a name of its own turns into it (a Mute into a Japan, a nose
   * grab into a Judo or Madonna: see tweakedGrab), any other is boned out, STEEZY.
   */
  private updateGrab(input: InputFrame, dt: number, canGrab: boolean): void {
    const want = canGrab ? this.resolveGrab(input) : null;
    if (!want) {
      this.grab = null;
      this.grabEntry = null;
      this.grabBase = null;
      return;
    }
    // Moving the stick to another grab takes a moment to settle (so a stick springing back as you
    // let go isn't another grab); one only just taken is renamed rather than counted twice.
    this.grabHeld += dt;
    const first = this.grabBase === null;
    this.grabSwitch = want === this.grabBase ? 0 : this.grabSwitch + dt;
    if (first || this.grabSwitch >= GRAB_SETTLE) {
      if (this.grabEntry && !first && this.grabHeld < GRAB_RENAME) {
        this.score.accrue(this.grabEntry, GRABS[want].points - GRABS[this.grab ?? want].points);
        this.grabEntry.label = want;
      } else {
        const planted = this.trick?.plant === 'Boneless' || this.trick?.plant === 'Fastplant';
        this.grabEntry = first && planted && (want === 'Melon' || want === 'Indy') ? this.trick!.entry : this.score.add(want, GRABS[want].points);
        this.grabHeld = 0;
      }
      this.grabBase = want;
      this.grab = want;
      this.grabSwitch = 0;
      this.grabTweakTime = 0;
      this.grabTweaked = false;
    }
    const base = this.grabBase!;
    // Mid-grind the board stays on the edge: no tweaks.
    const tweak = this.grind ? 0 : this.grabTweakInput(input);
    this.grabTweakTime = Math.abs(tweak) > 0.6 ? this.grabTweakTime + dt : 0;
    if (!this.grabTweaked && this.grabTweakTime > GRAB_TWEAK_HOLD && this.grabEntry && this.grabEntry !== this.trick?.entry) {
      this.grabTweaked = true;
      const named = tweakedGrab(base, tweak > 0 ? 1 : -1, this.snowboard);
      if (named) {
        this.grab = named;
        this.grabEntry.label = named;
        this.score.accrue(this.grabEntry, GRABS[named].points - GRABS[base].points);
      } else {
        this.grabEntry.tags = [...(this.grabEntry.tags ?? []), 'STEEZY'];
        this.score.accrue(this.grabEntry, STEEZY_POINTS);
      }
    }
    // A plain grab tweaked is boned out: the board pitched and the front leg pushed straight.
    const bone = this.grabTweaked && this.grab === base ? Math.sign(tweak || 1) * GRAB_TWEAK_BONE : 0;
    this.tweak += (bone - this.tweak) * Math.min(1, dt * 10);
    this.score.accrue(this.grabEntry!, 120 * dt);
  }

  /**
   * Skateboard flips. Holding a grab, the front-foot stick throws you over with the board in your
   * hand: down a backflip, up a frontflip (keyboard S and W; SKATE. the left stick). Once started a
   * flip carries itself round to feet-down, grab or no grab (letting go mid-flip never drops you);
   * keep holding and it goes round again.
   */
  private skateFlip(input: InputFrame, dt: number): boolean {
    const turn = Math.PI * 2;
    // The stick is locked to one axis a push while grabbing (see grabFront): up and down flips,
    // sideways tweaks, never both.
    const pushed = input.airFlip ?? (this.grabFront.y || input.shoveHold);
    if (Math.abs(pushed) < 0.3) this.flipArmed = true;
    if (this.grab) {
      const started = this.flipGoal !== 0;
      if (!started) this.flipLead = this.vel.dot(this.forward) >= 0 ? 1 : -1;
      // Head over heels: a backflip takes the leading end (the nose, rolling forward) up and back
      // over; a frontflip takes it down and under. Positive bodyFlip lifts the nose.
      const way = this.flipArmed && Math.abs(pushed) > 0.5 ? -Math.sign(pushed) * this.flipLead : 0;
      if (way !== 0 && (!started || Math.sign(this.flipGoal) === way)) {
        const done = Math.floor(Math.abs(this.bodyFlip) / turn + 0.02);
        this.flipGoal = way * (done + 1) * turn;
      }
    }
    if (this.flipGoal === 0) return false;
    const left = this.flipGoal - this.bodyFlip;
    // At full pace, easing into feet-down for the last bit.
    this.flipVel = Math.sign(left) * Math.min(SKATE_FLIP_RATE, Math.abs(left) * 8 + 0.8);
    this.bodyFlip += Math.sign(left) * Math.min(Math.abs(left), Math.abs(this.flipVel) * dt);
    return false;
  }

  /**
   * The left stick in the air on a snowboard, for spinning: locked to one axis a push (see
   * StickLock), so a flip thrown up or down doesn't spin you and a spin doesn't flip you. A stick
   * already held as you left the snow waits till it's back in the middle. Pre-leaned for a roll,
   * sideways is the roll's (see snowFlip), not a spin. Phone thumbs steer (see touchTurn).
   */
  private snowStick(input: InputFrame): { x: number; y: number } {
    const f = input.feet.front;
    if (input.touch) return { x: 0, y: 0 };
    if (!this.airArmed) {
      if (Math.hypot(f.x, f.y) >= 0.25) return { x: 0, y: 0 };
      this.airArmed = true;
    }
    const l = this.airStick.read(f.x, f.y);
    const rollOwns = this.flipAxis === 'roll' || (this.flipAxis === null && this.airLean?.axis === 'roll');
    return { x: rollOwns ? 0 : l.x, y: l.y };
  }

  /**
   * Snowboard flips and rolls. On a controller only one you pre-leaned for (see preLean): lean while
   * loading, then in the air push the left stick the other way to throw it (lean back, flip
   * forward), so a plain jump never flips. The keys throw them straight off (W/S flip, Q/E roll).
   * Once thrown it comes round to feet-down by itself, like the skateboard's (a flip you meant
   * lands, and the stick's then free to spin you through it); pushed on near the end of a turn it
   * goes round again. One axis an air.
   */
  private snowFlip(input: InputFrame, dt: number): void {
    const turn = Math.PI * 2;
    const f = input.feet.front;
    const lean = input.touch ? null : this.airLean;
    // Pushed against the pre-lean, on its axis: the way that throws (flip + over the tail, roll + to the right).
    let push = 0;
    if (lean) {
      const v = lean.axis === 'flip' ? f.y : f.x;
      const other = lean.axis === 'flip' ? f.x : f.y;
      if (v * lean.sign < 0 && Math.abs(v) >= SNOW_AIR_THROW && Math.abs(v) >= Math.abs(other)) push = lean.axis === 'flip' ? (v < 0 ? 1 : -1) : v > 0 ? 1 : -1;
    }
    const keyFlip = input.shoveHold > 0 ? -1 : input.shoveHold < 0 ? 1 : 0;
    if (this.flipAxis === null) {
      let thrown: { axis: 'flip' | 'roll'; way: number } | null = push !== 0 ? { axis: lean!.axis, way: push } : null;
      if (!thrown && keyFlip !== 0) thrown = { axis: 'flip', way: keyFlip };
      if (!thrown && input.flipHold !== 0) thrown = { axis: 'roll', way: input.flipHold };
      if (thrown) {
        this.flipAxis = thrown.axis;
        if (thrown.axis === 'flip') this.flipGoal = thrown.way * turn;
        else this.rollGoal = thrown.way * turn;
      }
    }
    if (this.flipAxis === null) return;
    const roll = this.flipAxis === 'roll';
    // Which way it's pushed on now, on this air's axis.
    let way = lean?.axis === this.flipAxis ? push : 0;
    if (way === 0) way = roll ? input.flipHold : keyFlip;
    const goal = roll ? this.rollGoal : this.flipGoal;
    const angle = roll ? this.bodyRoll : this.bodyFlip;
    let next = goal;
    if (way !== 0 && way === Math.sign(goal) && Math.abs(goal - angle) <= (1 - FLIP_AGAIN) * turn) next = goal + way * turn;
    // At full pace, easing into feet-down for the last bit.
    const left = next - angle;
    const vel = Math.sign(left) * Math.min(SNOW_FLIP_RATE, Math.abs(left) * 8 + 0.8);
    const moved = angle + Math.sign(left) * Math.min(Math.abs(left), Math.abs(vel) * dt);
    if (roll) {
      this.rollGoal = next;
      this.bodyRoll = moved;
    } else {
      this.flipGoal = next;
      this.flipVel = vel;
      this.bodyFlip = moved;
    }
  }

  /**
   * Butters: lean onto the nose or tail and press it into the snow, the board flexing and the
   * other end lifting off. They score while held, like a manual, and keep the combo going.
   */
  /** Pressed into a butter and held there (not just loading an ollie). */
  private get buttering(): boolean {
    return this.butterHeld >= BUTTER_SETTLE;
  }

  private stepButter(input: InputFrame, dt: number): void {
    // Each foot presses its own end with a light press of its stick (a nudge past the deadzone): front-foot stick part way up
    // for the nose, back-foot stick part way down for the tail (I/K on the keyboard). The
    // further in, the harder the press, up to a full butter just short of where a full push
    // loads the nollie or ollie. Loading, the board only flexes onto that end for the pop; it
    // isn't a butter. And it counts as one (points, spins) once it's held a moment.
    const half = (v: number) => (Math.abs(v) >= BUTTER_FULL ? 0 : Math.max(0, Math.min(1, (Math.abs(v) - 0.12) / 0.28)));
    // Not with thumbs on a phone, where a resting thumb drifting would butter by accident.
    const sticks = !input.touch;
    const nose = sticks && input.feet.front.y > 0 ? half(input.feet.front.y) : 0;
    const tail = sticks && input.feet.back.y < 0 ? -half(input.feet.back.y) : 0;
    // Loading a pop doesn't bend the board, and neither does a stick on its way through to a
    // full push: the press has to sit there a moment first.
    const loading = this.feet.loadedFamily !== null;
    const press = (input.butter ?? 0) + nose + tail;
    this.butterPress = !loading && press !== 0 ? this.butterPress + dt : 0;
    // Coming down with the press already held, you land straight into the butter, either end.
    const landing = this.landTime < LAND_BUTTER && !loading && press !== 0;
    const want = this.butterPress >= BUTTER_PRESS || landing ? Math.max(-1, Math.min(1, press)) : 0;
    this.butter += (want - this.butter) * Math.min(1, dt * (landing ? 16 : 7));
    // Even a light press is a (gentle) butter.
    this.butterHeld = !loading && Math.abs(this.butter) > 0.3 ? this.butterHeld + dt : 0;
    if (landing && Math.abs(this.butter) > 0.3) this.butterHeld = Math.max(this.butterHeld, BUTTER_SETTLE);
    if (this.buttering && this.speed > 1) {
      const base = this.butter > 0 ? 'Nose Butter' : 'Tail Butter';
      if (!this.butterEntry?.label.startsWith(base)) {
        this.butterEntry = this.score.add(base, 50);
        this.butterSpin = 0;
        this.butterSpun = 0;
      }
      // Spun round on the pressed end: a butter 180, 360... (counted just before it's all the way round).
      const spun = Math.floor(Math.abs(this.butterSpin) / Math.PI + 0.15) * 180;
      if (spun > this.butterSpun) {
        this.score.accrue(this.butterEntry, spun - this.butterSpun);
        this.butterEntry.label = `${base} ${spun}`;
        this.butterSpun = spun;
      }
      this.score.accrue(this.butterEntry, 80 * dt);
    } else {
      this.butterEntry = null;
      this.butterSpin = 0;
    }
  }

  /**
   * Snowboard turning. There are no trucks: steering twists the board round under you, and the
   * edge decides how much of the travel follows it. Near the line of travel the edge bites and
   * carves, swinging the whole speed round with it; kicked further across it breaks loose and
   * skids, scrubbing speed off. Brake throws it sideways for a hockey stop, and a board left
   * across a slope sideslips down it. Pressed into a butter the board spins slowly on the
   * pressed end while you keep sliding the way you were going. Returns the board's angle off
   * the travel (radians), which sets the scrub.
   */
  private snowTurn(n: THREE.Vector3, input: InputFrame, holding: boolean, dt: number): number {
    this.slideLine = 0;
    this.snowChecking = false;
    const travel = tmp.copy(this.vel).addScaledVector(n, -this.vel.dot(n));
    const speed = travel.length();
    const moving = speed > 0.3;
    if (moving) travel.divideScalar(speed);
    // The board's angle off the travel, nose or tail first whichever's nearer (-π/2..π/2).
    const offLine = () => {
      if (!moving) return 0;
      const line = tmp2.copy(this.forward).multiplyScalar(Math.sign(this.forward.dot(travel)) || 1);
      return Math.atan2(n.dot(line.clone().cross(travel)), line.dot(travel));
    };
    const steer = this.turnInput(input);
    const buttering = this.buttering;
    let off = offLine();
    let twist: number;
    // A speed check: the powerslide input, as on the skateboard (see SNOW_CHECK_ANGLE).
    const check = !holding && !this.crouching && speed > SNOW_CHECK_MIN ? this.powerslideSticks(input) : 0;
    if (buttering) {
      twist = -steer * SNOW_BUTTER_SPIN;
      this.butterSpin += twist * dt;
    } else if (check !== 0) {
      // Kicked partway across the way the turn (or the sticks) say, skidding: speed scrubs off
      // (see the slide scrub in stepGround), and let go, it carves on.
      const side = input.brake && Math.abs(steer) > 0.1 ? Math.sign(steer) : check;
      const wanted = side * SNOW_CHECK_ANGLE;
      twist = Math.sign(off - wanted) * Math.min(SNOW_STOP_SWING, Math.abs(off - wanted) / dt);
      this.edgeLoose = true;
      this.snowChecking = true;
    } else if (input.brake && speed > 1.5) {
      // Hockey stop: swing it square across, toward the steer if there is one.
      const side = Math.abs(steer) > 0.1 ? Math.sign(steer) : Math.sign(off) || 1;
      const wanted = side * (Math.PI / 2 - 0.15);
      twist = Math.sign(off - wanted) * Math.min(SNOW_STOP_SWING, Math.abs(off - wanted) / dt);
    } else if (Math.abs(steer) > 0.1) {
      const rate = speed < 0.6 ? SNOW_PIVOT : SNOW_TURN / (1 + speed * 0.03);
      // Loaded for an ollie, like on the skateboard: turning only turns a tenth as much and winds
      // the shoulders up instead (see stepGround), for the pop to let go into a spin.
      twist = -steer * rate * (holding ? TUNING.windupTurn : 1);
    } else {
      // Stick let go: the rider brings the board back onto its line.
      twist = Math.sign(off) * Math.min(SNOW_STRAIGHTEN, Math.abs(off) / dt);
    }
    this.forward.applyAxisAngle(n, twist * dt);
    off = offLine();

    // The edge swings the travel round toward the board without losing speed: all of it in a
    // carve, a little in a skid, hardly any with the board pressed up on one end.
    // Once kicked out into a skid (or a stop) the edge stays loose until the board's back on line.
    if (input.brake || Math.abs(off) > SNOW_CARVE + 0.3) this.edgeLoose = true;
    else if (Math.abs(off) < 0.05) this.edgeLoose = false;
    const skid = this.edgeLoose ? 1 : THREE.MathUtils.smoothstep(Math.abs(off), SNOW_CARVE, SNOW_CARVE + 0.5);
    const grip = buttering ? 0.5 : THREE.MathUtils.lerp(SNOW_CARVE_GRIP, SNOW_SKID_GRIP, skid);
    this.vel.applyAxisAngle(n, -off * (1 - Math.exp(-grip * dt)));
    off = offLine();
    // A carve runs clean on its edge; a skid scrubs, and a butter rides on one end so barely does.
    const scrub = off * (buttering ? 0.15 : skid);
    this.powerslide = moving && speed > 2 ? Math.abs(Math.sin(scrub)) : 0;
    return scrub;
  }

  /**
   * On a run-in ramp (see Solid.guide): the board and the way you're going swing onto the ramp's
   * line (up it or back down it, whichever's nearer), and you're drawn in onto its middle, so you
   * leave its lip lined up with what it's aimed at.
   */
  private followGuide(solid: Solid, dt: number): void {
    const c = Math.cos(solid.yaw);
    const s = Math.sin(solid.yaw);
    const line = tmp.set(c, 0, s);
    const flat = tmp2.set(this.vel.x, 0, this.vel.z);
    const speed = flat.length();
    if (speed < 0.5) return;
    // Down it, never back up it (only riding up it lines you up for what it's aimed at), and only
    // if you're riding along it already: crossing it, or clipping it on the way past, it leaves you be.
    if (flat.dot(line) < speed * Math.cos(GUIDE_CATCH)) return;
    const { lz } = solid.toLocal(this.pos.x, this.pos.z);
    // Along the line, plus a pull back across onto the middle (the ramp's own Z is (-sin, cos)).
    const want = line.clone().multiplyScalar(speed).add(new THREE.Vector3(s, 0, -c).multiplyScalar(lz * GUIDE_CENTER));
    flat.lerp(want, 1 - Math.exp(-dt * GUIDE_TURN));
    flat.setLength(speed);
    this.vel.x = flat.x;
    this.vel.z = flat.z;
    const board = this.forward.dot(line) < 0 ? line.clone().negate() : line;
    this.forward.lerp(board, 1 - Math.exp(-dt * GUIDE_TURN)).normalize();
  }

  /**
   * Pre-leaning for a snowboard flip: while the ollie is loaded the left stick leans the rider
   * that way (see snowLean). The last good pre-lean counts even if the stick's let go the instant
   * you pop, and lapses a moment after it's let go.
   */
  private preLean(input: InputFrame, dt: number): void {
    const f = input.feet.front;
    // Not on a phone: there the thumb steered while loading winds up a spin (see touchTurn), and
    // flips are left out to keep it simple.
    const leaning = this.crouching && !input.touch && Math.hypot(f.x, f.y) >= SNOW_PRELOAD;
    if (leaning) {
      this.flipPreload.set(f.x, f.y);
      this.preloadAge = 0;
    } else if ((this.preloadAge += dt) > PRELOAD_KEEP) {
      this.flipPreload.set(0, 0);
    }
    const target = leaning ? f : { x: 0, y: 0 };
    this.preloadLean.x += (target.x - this.preloadLean.x) * Math.min(1, dt * 8);
    this.preloadLean.y += (target.y - this.preloadLean.y) * Math.min(1, dt * 8);
  }

  /**
   * Popped pre-leaned for a snowboard flip and not thrown it yet: for the first moment of the air
   * nothing grabs you (a rail, a ledge, a billboard to wallride), so there's time to throw it.
   */
  private get flipPending(): boolean {
    return this.snowboard && this.airLean !== null && this.flipAxis === null && this.airTime < FLIP_PENDING;
  }

  /** Feet down, near enough, from any number of whole flips. */
  private get flipUpright(): boolean {
    const off = (a: number) => Math.abs(a / (Math.PI * 2) - Math.round(a / (Math.PI * 2))) * Math.PI * 2;
    return Math.hypot(off(this.bodyFlip), off(this.bodyRoll)) <= (this.snowboard ? SNOW_LAND_FLIP : SKATE_LAND_FLIP);
  }

  /**
   * Snaps a flip or shove that's well under way round into the catch over the next few frames
   * (it still finishes its turn, so it scores the same), freeing the feet to tweak.
   */
  private hurryCatch(): void {
    const t = this.trick;
    if (!t) return;
    for (const a of [t.roll, t.yaw]) {
      if (a.target === null || axisCaught(a) || a.elapsed < a.duration * TUNING.keyCatchFrom) continue;
      if (a.duration - a.elapsed > TUNING.keyCatchTime) aim(a, a.target, TUNING.keyCatchTime);
    }
  }

  /**
   * Once the flip is done: shift the board 90° either way to set up board slides
   * (it swings back when you let go), and tweak or bone the ollie.
   * Controller: back-foot stick left/right shifts, front-foot stick up/down tweaks.
   */
  private shiftAndTweak(input: InputFrame, dt: number): void {
    // The keyboard's tweak and shift keys (no stick is busy flicking) catch a flip early.
    if (input.tweak !== 0 || input.shift !== 0) this.hurryCatch();
    const settled = this.nearlyCaught && this.airTime > TUNING.tweakWindow;
    let shiftInput = settled ? Math.max(-1, Math.min(1, input.shift + input.feet.back.x)) : 0;
    // Turning the board across while pressing an end (a tail or noseslide, or a blunt): it
    // turns whichever way puts that end over the edge you're coming down on, so you never have
    // to work out left or right for your stance and direction. A plain shift (no end pressed,
    // for a board or lipslide) turns the way you push.
    if (shiftInput !== 0) {
      const tail = this.pressDepth(input, -1) > TUNING.leanStick;
      const nose = this.pressDepth(input, 1) > TUNING.leanStick;
      // The way is settled the moment you start turning with an end pressed (aimed at the edge,
      // or the way you pushed with none in reach) and holds for the rest of the air: the board
      // must never swing back round the other way mid-air (and land on its nose).
      if (this.aimLock === 0 && tail !== nose) {
        // As on a real board, the way you turn and the end you press pick the trick, any press
        // will do: turning that end onto the edge is a tail or noseslide; turning it back toward
        // you (the other end over the edge) is going for the blunt, that end hooking back over.
        // Backside or frontside, regular or goofy, forward or fakie, it's the same.
        const end: -1 | 1 = tail ? -1 : 1;
        const way = Math.sign(shiftInput) as -1 | 1;
        const slideWay = this.aimShift(end);
        this.bluntAim = slideWay !== 0 && way !== slideWay ? end : 0;
        this.aimLock = way;
      }
      if (this.aimLock !== 0) shiftInput = this.aimLock * Math.abs(shiftInput);
    }
    const target = shiftInput * (Math.PI / 2);
    const next = this.airShift + (target - this.airShift) * Math.min(1, dt * TUNING.shiftRate);
    this.forward.applyAxisAngle(WORLD_UP, -(next - this.airShift));
    this.airShift = next;

    // Bone: front foot pushed up presses the nose down (keyboard X too); pulled down lifts it, and so does the back foot pulled down, stood on the tail.
    // (SKATE.'s one stick is held to pick the grind: that's no tweak.)
    const tailWeight = this.snowboard || this.flickItAt ? 0 : Math.min(0, input.feet.back.y);
    const tweakInput = settled ? Math.max(-1, Math.min(1, input.tweak + input.feet.front.y + tailWeight)) : 0;
    this.tweak += (tweakInput - this.tweak) * Math.min(1, dt * 12);
    this.tweakTime = Math.abs(this.tweak) > 0.7 ? this.tweakTime + dt : 0;
    if (!this.boned && this.tweakTime > 0.2) {
      this.boned = true;
      // Boned or tweaked: the trick keeps its name, STEEZY under it as it lands, and a bit more money.
      const entry = this.trick?.entry ?? this.score.combo[this.score.combo.length - 1];
      if (entry) {
        entry.tags = [...(entry.tags ?? []), 'STEEZY'];
        this.score.accrue(entry, STEEZY_POINTS);
      }
    }
  }

  /**
   * A little sideways drift in the air while shifting the board, so you can steer
   * your line onto a ledge you're slightly off. Limited per jump; spinning doesn't drift.
   */
  private airDrift(input: InputFrame, dt: number): void {
    if (!this.nearlyCaught || this.airTime <= TUNING.tweakWindow) return;
    let steer = Math.max(-1, Math.min(1, input.shift + input.feet.back.x));
    if (Math.abs(steer) < 0.05 || this.drifted >= TUNING.airDriftMax) return;
    const travel = tmp.set(this.vel.x, 0, this.vel.z);
    if (travel.lengthSq() < 0.5) return;
    travel.normalize();
    // Right of travel.
    const right = tmp2.set(-travel.z, 0, travel.x);
    // With an edge in reach, the drift goes toward it whichever way the board turns: which way
    // you turn picks the trick (a boardslide or lipslide, a tail or noseslide or the blunt), and
    // drifting with the stick would carry you off the edge for half of them. It stops a little
    // short of the edge's line (the board's turned across it, reaching over), except going for a
    // blunt, which carries on over so the end hooks back from the far side.
    const near = this.edgeBeside();
    if (near) {
      const want = this.bluntAim !== 0 ? near.distance + BLUNT_HOOK : near.distance - (this.boardslideHeld(input) ? BOARDSLIDE_DRIFT_SHORT : DRIFT_SHORT);
      if (want <= 0) return;
      steer = Math.abs(steer) * Math.sign(near.toward.dot(right));
    }
    const dv = Math.min(TUNING.airDrift * dt, TUNING.airDriftMax - this.drifted);
    this.vel.addScaledVector(right, steer * dv);
    this.drifted += dv * Math.abs(steer);
  }

  /**
   * Powerslides, like Skater XL: both foot sticks pushed sideways opposite ways (toward each
   * other or apart) kick the board across; the nose goes the way the front stick points and the
   * tail the way the back one does. Keyboard (or B on the pad): brake while turning, the nose
   * kicked the way you turn. Returns which side the nose goes, 0 for none.
   */
  private powerslideInput(input: InputFrame, speed: number): -1 | 0 | 1 {
    if (this.crouching || input.crouch) return 0;
    const side = this.powerslideSticks(input);
    if (side === 0) this.slideFromLanding = false;
    // Starting one takes some speed; one already going, or held as you land, holds until it's nearly stopped.
    const going = this.slideKick !== 0 || this.slideFromLanding;
    if (side === 0 || speed < (going ? POWERSLIDE_MIN : TUNING.maxPushSpeed / 2)) return 0;
    return side;
  }

  /**
   * A revert, like Skater XL: just after landing, the powerslide input (sticks together or
   * apart, or brake and turn) swings the board 180° the way it kicks the nose, sliding on along
   * the line you landed on, and rolls away the other way round. It carries the combo on.
   */
  private startRevert(n: THREE.Vector3, dir: -1 | 1): void {
    const travel = tmp2.copy(this.vel).addScaledVector(n, -this.vel.dot(n));
    if (travel.lengthSq() < 0.01) return;
    travel.normalize();
    // Frontside when the chest comes round to face where you're going first (the powerslide's rule).
    const frontside = dir * (this.goofy ? -1 : 1) < 0;
    this.revert = {
      dir,
      turned: 0,
      end: travel.clone().multiplyScalar(-Math.sign(travel.dot(this.forward)) || -1),
      entry: this.score.add(`${frontside ? 'FS' : 'BS'} Revert`, REVERT_POINTS),
    };
    this.slideLine = 0;
  }

  /** Turns a revert on round; returns how far off the line the board is (radians). */
  private stepRevert(n: THREE.Vector3, dt: number): number {
    const r = this.revert!;
    const step = Math.min(Math.PI - r.turned, REVERT_TURN * dt);
    this.forward.applyAxisAngle(n, -r.dir * step);
    r.turned += step;
    // A revert scrubs a little speed as it comes round.
    const speed = this.vel.length();
    if (speed > 0) this.vel.multiplyScalar(Math.max(0, speed - REVERT_SCRUB * dt) / speed);
    if (r.turned >= Math.PI - 1e-4) {
      // Round: straight on the line, rolling the other way round.
      this.forward.copy(r.end);
      this.revert = null;
      return 0;
    }
    return Math.min(r.turned, Math.PI - r.turned);
  }

  /** Which side the powerslide input kicks the nose (see powerslideInput), whatever the speed. */
  private powerslideSticks(input: InputFrame): -1 | 0 | 1 {
    // The SKATE. scheme: the left stick pulled down to one side.
    if (input.slide) return input.slide;
    const { front, back } = input.feet;
    if (Math.abs(front.x) > 0.5 && Math.abs(back.x) > 0.5 && Math.sign(front.x) !== Math.sign(back.x)) return Math.sign(front.x) as -1 | 1;
    if (input.brake && Math.abs(input.lx) > 0.5) return Math.sign(input.lx) as -1 | 1;
    return 0;
  }

  /**
   * Holds the board kicked across the travel while `kick` is held, scoring it frontside when
   * the tail goes out toward the toes (chest ending up facing where you're going), backside
   * toward the heels. Let go and it swings back onto whichever line is nearer, so one kicked
   * past halfway rolls away switch. Returns how far off the line the board is (radians).
   */
  private kickPowerslide(n: THREE.Vector3, kick: -1 | 0 | 1, dt: number): number {
    const travel = tmp.copy(this.vel).addScaledVector(n, -this.vel.dot(n));
    if (travel.lengthSq() < 0.01) kick = 0;
    else travel.normalize();
    if (kick === 0) {
      this.slideLine = travel.dot(this.forward) < 0 ? -1 : 1;
      this.slideKick = 0;
      this.slideEntry = null;
      return 0;
    }
    // The board's angle round from the travel; kicked out it's POWERSLIDE_ANGLE to the nose's side.
    const angle = Math.atan2(n.dot(tmp2.crossVectors(travel, this.forward)), travel.dot(this.forward));
    let d = -kick * POWERSLIDE_ANGLE - angle;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    const step = Math.sign(d) * Math.min(Math.abs(d), POWERSLIDE_SWING * dt);
    this.forward.applyAxisAngle(n, step);
    if (this.slideKick !== kick) {
      this.slideKick = kick;
      this.slideLine = 0;
      // Frontside, chest ending up facing the travel, when the nose goes left of it riding regular (right goofy).
      const frontside = kick * (this.goofy ? -1 : 1) < 0;
      this.slideEntry = this.score.add(`${frontside ? 'FS' : 'BS'} Powerslide`, 100);
    } else if (this.slideEntry) {
      this.score.accrue(this.slideEntry, 60 * dt);
    }
    return angle + step;
  }

  /**
   * Swivels the board round toward the line of travel while sliding out a landing, and
   * returns how far off the line it still is (radians).
   */
  private swivelSlide(n: THREE.Vector3, speed: number, dt: number): number {
    if (this.slideLine === 0) return 0;
    const travel = tmp.copy(this.vel).addScaledVector(n, -this.vel.dot(n));
    if (travel.lengthSq() < 0.25) {
      this.slideLine = 0;
      return 0;
    }
    const target = travel.normalize().multiplyScalar(this.slideLine);
    const angle = Math.atan2(n.dot(tmp2.crossVectors(this.forward, target)), this.forward.dot(target));
    const step = Math.min(Math.abs(angle), (SLIDE_TURN + speed * 0.25) * dt);
    this.forward.applyAxisAngle(n, Math.sign(angle) * step);
    if (Math.abs(angle) - step < 0.03) this.slideLine = 0;
    return angle;
  }

  /**
   * A shove that's come most of the way round when you land (roll caught, the turn within
   * SLIDE_SHOVE of a half turn): it counts as the nearest half turn, and whatever's left
   * over becomes the board's angle, for the landing slide to swivel round.
   */
  private slideOutShove(): void {
    const t = this.trick;
    if (!t || !axisCaught(t.roll)) return;
    const a = t.yaw;
    if (axisCaught(a)) return;
    const nearest = Math.round(a.angle / Math.PI) * Math.PI;
    const leftOver = a.angle - nearest;
    if (Math.abs(leftOver) > SLIDE_SHOVE) return;
    a.angle = nearest;
    a.target = nearest;
    this.renameTrick();
    // The board's turn under the rider shows mirrored for goofy.
    this.forward.applyAxisAngle(this.up, leftOver * (this.goofy ? -1 : 1));
  }

  private land(g: GroundHit, input?: InputFrame): void {
    if (this.trick?.darkHold) {
      this.bail('Landed on the grip');
      return;
    }
    this.catchOnLanding();
    this.slideOutShove();
    if (!this.boardCaught) {
      this.bail("Didn't catch the board");
      return;
    }
    // Came down on top of a ledge right by its edge while moving along it: that's a grind.
    if (g.solid && this.lockFromLanding(g)) return;
    const n = g.normal;
    const impact = -this.vel.dot(n);
    if (impact > (this.snowboard && g.surface === 'snow' ? SNOW_SLAM : SLAM)) {
      this.bail('Slammed');
      return;
    }
    const tangent = tmp.copy(this.vel).addScaledVector(n, -this.vel.dot(n));
    const board = tmp2.copy(this.forward).addScaledVector(n, -this.forward.dot(n)).normalize();
    let slideLine: -1 | 0 | 1 = 0;
    // Holding a powerslide as you come down (the sticks pushed together or apart, or brake and
    // turn) lands straight into one, as fast as you can hold one, and slides it out: Skater XL
    // lets you powerslide and revert right out of a landing.
    const slideSpeed = tangent.length();
    this.slideFromLanding = !this.snowboard && !!input && slideSpeed >= POWERSLIDE_MIN && this.powerslideSticks(input) !== 0;
    // Back down into a ramp off vert: in along the face, however the board's turned.
    const reentry = this.vertTakeoff && n.y < 0.97;
    if (tangent.length() > 1.2) {
      const c = board.dot(tangent.clone().normalize());
      const line: -1 | 1 = c < 0 ? -1 : 1;
      const off = Math.acos(Math.min(1, Math.abs(c)));
      const speed = tangent.length();
      // Well off line, fast, but not fast enough to slide it round: that's a slam.
      // A snowboard can come down sideways and skid it out, and so can a held powerslide.
      if (!this.snowboard && !this.slideFromLanding && !reentry && off > TUNING.landingTolerance && speed > 3.5 && speed < SLIDE_BASE + SLIDE_PER_RAD * off) {
        this.bail('Landed sideways');
        return;
      }
      if (off > 0.14 && !reentry && (speed > SLIDE_BASE || this.snowboard || this.slideFromLanding)) {
        // Land at the angle it came down at and slide the rest of the way round.
        this.forward.copy(board);
        slideLine = line;
      } else {
        // Nearly straight (or crawling): snap the board onto the line of travel, fakie if it's backwards.
        this.forward.copy(tangent.clone().normalize().multiplyScalar(line));
      }
    }
    const spun = Math.round(Math.abs(this.spinTotal) / Math.PI) * 180;
    if (spun >= 180) this.addSpin(spun);
    if (this.surface === 'water' || g.surface === 'water' || g.surface === 'fall') {
      this.bail(g.surface === 'fall' ? this.world.fallName : 'Splash');
      return;
    }
    this.vel.copy(tangent);
    this.up.copy(n);
    this.mode = 'ground';
    this.slideLine = slideLine;
    // A stick already held partway as you come down lands you straight in a manual.
    this.manualHold = TUNING.manualDelay;
    this.manualLanded = true;
    this.sinceLand = 0;
    this.feet.landed();
    this.lastEdge = null;
    this.lastWall = null;
    this.airShift = 0;
    this.tweak = 0;
    if (this.trick && Math.round(this.trick.yaw.angle / Math.PI) % 2 !== 0) this.boardReversed = !this.boardReversed;
    this.trick = null;
    this.grab = null;
    this.grabEntry = null;
    this.grabBase = null;
    this.surface = g.surface;
    this.crouch = Math.min(1, 0.4 + impact * 0.06);
    // Soak up the landing: deeper the harder you came down (a flat ollie lands at about 5 m/s).
    this.landDepth = THREE.MathUtils.clamp((impact - 1.5) / 9, 0.15, 1);
    this.landTime = 0;
  }

  // ---------------------------------------------------------------- wall

  /**
   * Ollied into a wall: the wheels catch it and you ride up it instead of bouncing off. Square on
   * it's a wallie, rolling up the face; at a shallower angle a wallride, carried along it. The
   * speed going into the wall turns upward, as rolling up a quarter pipe would.
   */
  private startWall(hit: WallHit, rolling = false): boolean {
    // Off the ground it takes the ollie that got you here (or rolling up a bank into it): soon after
    // it, or still on the way up. A flip nearly round as you hit it is caught on the wall, as it
    // would be landing (a kickflip wallride); further off, it's just a wall.
    // A snowboard only rides a jib (a billboard's face), and only along it: no wallies strapped in.
    const jib = this.snowboard;
    if ((jib && !hit.solid.jib) || !this.nearlyCaught || hit.solid === this.lastWall) return false;
    // A wallride takes it soon after the ollie (or still rising); a wallie much later (see WALLIE_WINDOW).
    // Down a mountain face you're always dropping, so a jib's only timed off the ollie.
    const rideTime = rolling || (jib ? this.airTime <= JIB_WINDOW : (this.airTime <= WALL_WINDOW || this.vel.y > 0) && this.vel.y >= -2);
    const wallieTime = !jib && !rolling && this.airTime <= WALLIE_WINDOW && this.vel.y >= -WALLIE_FALL;
    if (!rideTime && !wallieTime) return false;
    const n = hit.normal;
    const into = -this.vel.dot(n);
    const flat = Math.hypot(this.vel.x, this.vel.z);
    const rideFast = flat >= WALL_MIN_SPEED && into >= WALL_MIN_INTO;
    if (flat < WALLIE_MIN_SPEED || into < WALLIE_MIN_INTO) return false;
    const face = this.wallFace(hit, this.pos.y);
    if (!face) return false;
    const top = face.top;
    // How tall it stands off the ground in front of it.
    const tall = top - face.foot;
    // A ledge (too low to wallride) wallies from well off square; a taller face only near square,
    // and at an angle it's a wallride.
    const ledge = top - this.pos.y < WALL_FACE || tall < WALLRIDE_TALL;
    const square = into / flat;
    // A wallie has to get you up onto the ledge: not too tall, and the speed in reaching its top.
    const lift = (k: 'wallie' | 'wallride') => Math.min(WALL_RISE[k], Math.max(0, this.vel.y) + into * WALL_LIFT[k]);
    // The climb it takes to get up over the top (a little past it), and what the wheels give you
    // toward it: anything short by up to WALLIE_BOOST, they make up.
    const needed = Math.sqrt(2 * TUNING.gravity * WALL_GRAVITY * Math.max(0, top + 0.05 - this.pos.y));
    const wallieLift = needed <= lift('wallie') + WALLIE_BOOST ? Math.max(lift('wallie'), Math.min(needed, WALL_RISE.wallie + WALLIE_BOOST)) : 0;
    // Only up a face standing on the flat (never a bank's or a ramp's), not too tall to get up onto.
    const wallie = wallieTime && face.flat && square > (ledge ? WALLIE_LEDGE_ANGLE : WALLIE_SQUARE) && tall <= WALLIE_MAX_HEIGHT && wallieLift > 0;
    // A face too tall to get up onto: fairly head on, a wallie up it and back off (see WALLIE_DIAGONAL);
    // at a shallower angle, a wallride along it.
    const wallWallie = !wallie && wallieTime && face.wide && square >= WALLIE_DIAGONAL;
    const kind = wallie || wallWallie ? 'wallie' : rideTime && rideFast && face.wide && !ledge && square < WALLRIDE_SQUARE ? 'wallride' : null;
    if (!kind) return false;
    // Along the face carries on; into it turns upward.
    const rise = wallie ? wallieLift : lift(kind);
    // Off the bank and up onto the wall: in the air as far as the rest goes (fakie or not as you were rolling).
    if (rolling) this.enterAir();
    const heading = new THREE.Vector3(this.vel.x, 0, this.vel.z).divideScalar(flat);
    this.vel.set(this.vel.x + n.x * into, rise, this.vel.z + n.z * into);
    // Frontside with the wall in front of your toes, as for a grind (see cameToeSide).
    const along = new THREE.Vector3(this.vel.x, 0, this.vel.z);
    const label = kind === 'wallie' ? 'Wallie' : `${this.cameToeSide(along.normalize(), n) ? 'FS' : 'BS'} Wallride`;
    this.wall = { solid: hit.solid, normal: n.clone(), heading, kind, time: 0, tilt: 0, carry: into, entry: this.score.add(label, kind === 'wallie' ? 250 : 300) };
    // The trick that got you here is done: caught (a shove-it leaves the board turned round).
    this.catchOnLanding();
    if (this.trick && Math.round(this.trick.yaw.angle / Math.PI) % 2 !== 0) this.boardReversed = !this.boardReversed;
    this.trick = null;
    this.grab = null;
    this.grabEntry = null;
    this.grabBase = null;
    this.spinVel = 0;
    this.unwind = 0;
    this.spinTotal = 0;
    return true;
  }

  /**
   * A straight wall to ride, where you hit it: the side of a box (never a quarter pipe, bank or
   * kicker), coming down to about your feet, carrying on WALL_WIDTH either side (so not a post or a
   * trunk), and standing up out of the ground in front of it, not just the side of a deck sticking
   * up out of the top of a quarter pipe built against it. Its top, the ground at its foot, and
   * whether that's flat (a wallie needs the flat; a wallride can come up a bank into it).
   */
  private wallFace(hit: WallHit, y: number): { top: number; foot: number; flat: boolean; wide: boolean } | null {
    const { solid, normal: n } = hit;
    if (solid.profile.kind !== 'flat' || solid.base > y + STEP_UP) return null;
    const reach = RADIUS + 0.05;
    // Just inside the face, `d` along it.
    const inside = (d: number) => solid.contains(hit.x - n.x * reach - n.z * d, hit.z - n.z * reach + n.x * d);
    // Anything a wallie can get its wheels on; a wallride needs a proper stretch of wall (not a post or a trunk).
    if (!inside(-WALLIE_WIDTH) || !inside(WALLIE_WIDTH)) return null;
    const wide = inside(-WALL_WIDTH) && inside(WALL_WIDTH);
    const top = solid.topAt(hit.x - n.x * reach, hit.z - n.z * reach);
    // The ground just out from its face, looked for from its top down (a quarter pipe built against
    // it is up there, over your head as you ride up it).
    const out = RADIUS - 0.15;
    const g = this.world.groundAt(hit.x - n.x * out, hit.z - n.z * out, top - 0.05, this.probe);
    if (g.solid && g.solid.profile.kind === 'quarter') return null;
    return { top, foot: g.height, flat: g.normal.y > 0.97, wide };
  }

  /**
   * On the wall. Gravity pulls you back down it (eased: a wallride hangs a moment) and the wheels
   * drag along it. Pop to come off it into the air, flipping off it as off the ground; otherwise
   * you ride it till you run out of speed, time or wall and come away from it. Still going up at
   * the top, you roll over onto it (a wallie up onto a ledge).
   */
  private stepWall(input: InputFrame, tricks: { pop: PopGesture | null; flips: Flick[]; shoves: Flick[] }, dt: number): void {
    const w = this.wall!;
    const n = w.normal;
    this.armKeys(input);
    w.time += dt;
    // Knees bent on the wall, soaking it up.
    this.crouch += (WALL_CROUCH - this.crouch) * Math.min(1, dt * 10);
    if (tricks.pop) {
      this.leaveWall();
      // Off the wall's own pop, not on top of what's left of the climb, and no hang at the top of it.
      this.vel.y = THREE.MathUtils.clamp(this.vel.y, -1, WALL_POP_CARRY);
      this.pop(tricks.pop, n, WALL_POP);
      this.floaty = false;
      this.applyFlicks(tricks);
      return;
    }
    this.vel.y -= TUNING.gravity * WALL_GRAVITY * dt;
    const along = tmp.set(this.vel.x, 0, this.vel.z);
    const speed = along.length();
    const drag = w.kind === 'wallie' ? WALLIE_FRICTION : WALL_FRICTION;
    if (speed > 1e-4) along.multiplyScalar(Math.max(0, speed - drag * dt) / speed);
    this.vel.x = along.x;
    this.vel.z = along.z;
    this.score.accrue(w.entry, (w.kind === 'wallride' ? 140 : 80) * dt);

    // Tip over onto the wall: a wallie's nose (or tail, fakie) up the face, a wallride along it.
    w.tilt += (WALL_TILT[w.kind] - w.tilt) * Math.min(1, dt * WALL_TILT_RATE[w.kind]);
    this.up.copy(WORLD_UP).multiplyScalar(Math.cos(w.tilt)).addScaledVector(n, Math.sin(w.tilt));
    const face = w.kind === 'wallie' ? tmp2.copy(w.heading) : tmp2.set(-n.z, 0, n.x);
    const sign = this.forward.dot(face) < 0 ? -1 : 1;
    this.forward.copy(face).multiplyScalar(sign);
    this.forward.addScaledVector(this.up, -this.forward.dot(this.up)).normalize();
    if (w.kind === 'wallie') {
      // The board along the way you're going on the face: straight up it head on, diagonally across
      // it if you came at an angle, the end that went up first staying the end up.
      const ride = tmp2.copy(this.vel).addScaledVector(n, -this.vel.dot(n));
      if (ride.lengthSq() > 1) {
        if (ride.y < 0) ride.negate();
        ride.normalize().multiplyScalar(this.forward.y < 0 ? -1 : 1);
        ride.addScaledVector(this.up, -ride.dot(this.up));
        if (ride.lengthSq() > 1e-4) this.forward.copy(ride.normalize());
      }
    }
    // Held against the face as you move: off it means over the top or past its end.
    const from = this.pos.clone();
    const to = from.clone().addScaledVector(this.vel, dt).addScaledVector(n, -0.05);
    const hit = this.world.collide(from, to, RADIUS);
    if (hit && hit.solid === w.solid) {
      this.pos.copy(to);
      if (w.time > WALL_MAX[w.kind] || this.vel.y < -WALL_SLIP[w.kind] || (w.kind === 'wallride' && speed < 1.5)) this.leaveWall();
      return;
    }
    if (this.vel.y > -1 && this.overTheTop(to)) return;
    // Run off the end of it: straight on the way you were going, not pushed out from it.
    this.pos.copy(to).addScaledVector(n, 0.05);
    this.leaveWall(false);
  }

  /**
   * Up over the top of the wall you're on, if there's a top there (not just the end of the wall):
   * over the lip and on forward, a wallie carrying most of the speed you came in with, then down
   * onto the top (or on over a thin wall and down the far side). A wallie that came at it at an
   * angle, carried on along the ledge, sets down on its edge instead: a wallie into a grind.
   */
  private overTheTop(to: THREE.Vector3): boolean {
    const w = this.wall!;
    const n = w.normal;
    const along = Math.hypot(this.vel.x - n.x * this.vel.dot(n), this.vel.z - n.z * this.vel.dot(n));
    // Onto the edge only where there's one to grind along the lip (a ledge's, not a plain wall's top).
    // (`to` is the rider's middle, RADIUS out from the face.)
    const lip = tmp2.set(to.x - n.x * (RADIUS + WALLIE_ONTO_EDGE), 0, to.z - n.z * (RADIUS + WALLIE_ONTO_EDGE));
    lip.y = w.solid.topAt(lip.x, lip.z);
    const edge = w.kind === 'wallie' && along >= WALLIE_GRIND_ALONG ? this.world.grinds.nearest(lip, 0.35, (e) => e.kind !== 'rail') : null;
    const ontoEdge = edge !== null && Math.abs(edge.above) < 0.2;
    const inset = RADIUS + (ontoEdge ? WALLIE_ONTO_EDGE : 0.1);
    const x = to.x - n.x * inset;
    const z = to.z - n.z * inset;
    if (!w.solid.contains(x, z)) return false;
    const top = w.solid.topAt(x, z);
    if (top > to.y + STEP_UP) return false;
    this.wall = null;
    this.lastWall = w.solid;
    this.pos.set(x, Math.max(to.y, top + 0.02), z);
    // Onto the edge: no shove on over it, so you come down on it carrying on along it.
    const over = ontoEdge ? 0 : w.kind === 'wallie' ? Math.max(2, w.carry * WALLIE_CARRY) : Math.max(1.5, this.vel.y * 0.5);
    this.vel.set(this.vel.x - n.x * over, ontoEdge ? WALLIE_HOP : Math.min(1, Math.max(0, this.vel.y)), this.vel.z - n.z * over);
    if (ontoEdge) {
      // Into the grind with your momentum: the speed you came at the face with goes on along the ledge.
      const flat = Math.hypot(this.vel.x, this.vel.z);
      const keep = Math.hypot(flat, w.carry) * WALLIE_GRIND_CARRY;
      if (flat > 1e-3 && keep > flat) {
        this.vel.x *= keep / flat;
        this.vel.z *= keep / flat;
      }
    }
    if (ontoEdge) {
      // The board swings round onto the way you're carried along the ledge, as it sets down on its
      // edge: nose or tail first, whichever it's nearer.
      const way = tmp2.set(this.vel.x, 0, this.vel.z).normalize();
      this.forward.copy(this.forward.dot(way) < 0 ? way.negate() : way);
      this.up.copy(WORLD_UP);
    }
    this.enterAir();
    // Gone over the edge, not onto it: it doesn't catch you in a grind as you come down by it.
    if (w.kind === 'wallie' && !ontoEdge) this.noGrind = WALLIE_NO_GRIND;
    return true;
  }

  private leaveWall(push = true): void {
    const w = this.wall!;
    this.wall = null;
    this.lastWall = w.solid;
    // Off a wallie you roll away with most of the speed you came into the wall with, not a nudge.
    const out = w.kind === 'wallie' ? Math.max(WALL_PUSH.wallie, w.carry * WALLIE_RETURN) : WALL_PUSH[w.kind];
    if (push) this.vel.addScaledVector(w.normal, Math.max(0, out - Math.max(0, this.vel.dot(w.normal))));
    this.pos.addScaledVector(w.normal, 0.05);
    if (w.kind === 'wallie') {
      // Back off a wallie the board swings round onto the way you're rolling away, nose or tail
      // whichever's nearer, so you come down on it clean (forward or fakie), not sideways.
      const away = tmp2.set(this.vel.x, 0, this.vel.z);
      if (away.lengthSq() > 0.25) {
        away.normalize();
        const flat = tmp.set(this.forward.x, 0, this.forward.z);
        // Pointed up the wall, the board's flat heading is into it: rolling away from it, that's fakie.
        if (flat.lengthSq() < 1e-4) flat.copy(w.normal).negate();
        this.forward.copy(flat.dot(away) < 0 ? away.negate() : away);
        this.up.copy(WORLD_UP);
      }
    }
    this.enterAir();
  }

  // ---------------------------------------------------------------- grind

  /**
   * A controller turning the board right across with no end pressed (SKATER XL's back foot pushed
   * out to the side, SKATE.'s right stick straight out): a board or lipslide, as on a real board,
   * so the middle of the board goes over the edge (see airDrift, grindMagnet), not an end's kick.
   * The keyboard's Z and C and a phone's thumbs keep their own way.
   */
  private boardslideHeld(input: InputFrame): boolean {
    return !input.touch && Math.abs(input.feet.back.x) > 0.5 && this.pressDepth(input, -1) <= TUNING.leanStick && this.pressDepth(input, 1) <= TUNING.leanStick;
  }

  /**
   * The one thing Skater XL doesn't do: a gentle pull onto a ledge when you're already
   * lined up with it and coming down on it, so near misses still lock on. `middle`: pull the
   * middle of the board onto the edge (a board or lipslide: see boardslideHeld), not whichever
   * part's nearest. `coping`: off vert going for the coping, only copings pull, from the moment you
   * leave the wall and however high over it you go, so you come down on its line.
   */
  private grindMagnet(dt: number, middle = false, coping = false): void {
    if (TUNING.grindMagnet <= 0 || !this.grindReady || (!coping && this.vel.y > 3) || this.noGrind > 0 || !this.grindOk) return;
    const travel = tmp.set(this.vel.x, 0, this.vel.z);
    const speed = travel.length();
    if (speed < 1.5) return;
    travel.divideScalar(speed);
    const fh = new THREE.Vector3(this.forward.x, 0, this.forward.z).normalize();
    // Across every nearby edge, find the board part (a truck, the nose...) that's closest
    // to one, and pull that part onto that edge, so the grind you were lining up is the one you get.
    let best: { point: THREE.Vector3; from: THREE.Vector3; dir: THREE.Vector3; score: number } | null = null;
    // Going for a blunt with the board turned across: carry it right over, so the jammed end's kick
    // comes down on the edge from the far side (the end trails back over it, toward where you
    // took off).
    const across = Math.abs(fh.dot(travel)) < Math.cos((BLUNT_ACROSS * Math.PI) / 180);
    const hook = this.bluntAim !== 0 && across ? this.bluntAim : 0;
    for (const hit of this.world.grinds.within(this.pos, 1.4)) {
      if (coping && hit.edge.kind !== 'coping') continue;
      if (this.edgeBlocked(hit.edge) || hit.above < -0.05 || hit.above > (coping ? COPING_PULL_HEIGHT : 1.2)) continue;
      const dir = new THREE.Vector3(hit.edge.dir.x, 0, hit.edge.dir.z).normalize();
      // Lined up: travelling mostly along the edge.
      if (Math.abs(travel.dot(dir)) < Math.cos((55 * Math.PI) / 180)) continue;
      if (hook) {
        if (this.farEdge(hit.edge, hit.point)) continue;
        const kick = this.pos.clone().addScaledVector(fh, hook * BLUNT_HOOK);
        const h = closestOnEdge(hit.edge, kick);
        if (h.horizontal <= (hit.edge.reach ?? 1.2) && (!best || h.horizontal < best.score)) best = { point: h.point, from: kick, dir, score: h.horizontal };
        continue;
      }
      const body = nearSide(hit.edge, this.pos);
      const flatLength = Math.hypot(hit.edge.b.x - hit.edge.a.x, hit.edge.b.z - hit.edge.a.z);
      for (const part of Object.keys(BOARD_PARTS) as BoardPart[]) {
        if (middle && part !== 'middle') continue;
        const p = this.pos.clone().addScaledVector(fh, BOARD_PARTS[part]);
        // On a chain of pieces (a curved rail, a fountain's rim) only the piece you're alongside pulls:
        // past either end of it, its neighbour has that stretch, and this one's line runs off away
        // from the curve. (Not a bowl's coping, come at across it from the deck: that keeps its pull.)
        const along = (p.x - hit.edge.a.x) * dir.x + (p.z - hit.edge.a.z) * dir.z;
        if (hit.edge.kind !== 'coping' && ((along > flatLength + 0.05 && hit.edge.next) || (along < -0.05 && hit.edge.prev))) continue;
        const h = closestOnEdge(hit.edge, p);
        // Scored by how far to the side of the edge's line it is, not from its end.
        const side = new THREE.Vector3(h.point.x - p.x, 0, h.point.z - p.z);
        const score = side.addScaledVector(dir, -side.dot(dir)).length() - tipBias(part, fh, hit.edge.dir) + body;
        if (h.horizontal <= (hit.edge.reach ?? 1.2) && (!best || score < best.score)) best = { point: h.point, from: p, dir, score };
      }
    }
    if (!best) return;
    // Only ever pull sideways onto the line of the edge. Short of a ledge's end the nearest
    // point is its corner, and easing toward that would brake you and shove you on over it.
    const toward = new THREE.Vector3(best.point.x - best.from.x, 0, best.point.z - best.from.z);
    toward.addScaledVector(best.dir, -toward.dot(best.dir));
    const gap = toward.length();
    if (gap > 0.01) toward.divideScalar(gap);
    // Ease sideways speed toward a closing speed that shrinks as you arrive, so it never overshoots.
    const closing = this.vel.dot(toward);
    const want = Math.min(2, gap * 5) * TUNING.grindMagnet;
    const change = Math.max(-9 * dt, Math.min(9 * dt, want - closing)) * TUNING.grindMagnet;
    this.vel.addScaledVector(toward, change);
  }

  /**
   * Skater XL style lock-on: a grind starts when part of the board (tail, back truck,
   * middle, front truck or nose) comes down onto an edge while moving along it.
   */
  private tryGrind(from: THREE.Vector3, to: THREE.Vector3, input: InputFrame): boolean {
    if (this.edgeCooldown > 0 || this.noGrind > 0 || this.vel.y > 1.5 || !this.grindOk) return false;
    if (Math.hypot(this.vel.x, this.vel.z) < 1) return false;
    const fh = new THREE.Vector3(this.forward.x, 0, this.forward.z).normalize();
    let best: { edge: GrindEdge; s: number; part: BoardPart; score: number; gaps: Record<BoardPart, number> } | null = null;
    for (const near of this.world.grinds.within(to, 0.7)) {
      const edge = near.edge;
      if (this.edgeBlocked(edge)) continue;
      if (Math.abs(this.vel.dot(edge.dir)) < 0.8) continue;
      if (this.farEdge(edge, to)) continue;
      const body = nearSide(edge, from);
      // The board's own width reaches out across the edge as much as it lies along it (a 50-50 or
      // 5-0 catches with an edge of the deck over the rail, not just its middle), then the tube round the edge.
      const along = Math.abs(fh.dot(new THREE.Vector3(edge.dir.x, 0, edge.dir.z).normalize()));
      // (No wider than the edge's own reach, where it's kept tight: see GrindEdge.reach.)
      const capture = Math.min(TUNING.grindCapture + BOARD_HALF_WIDTH * along, edge.reach ?? Infinity);
      const gaps = {} as Record<BoardPart, number>;
      for (const part of Object.keys(BOARD_PARTS) as BoardPart[]) {
        const x = BOARD_PARTS[part];
        const now = closestOnEdge(edge, to.clone().addScaledVector(fh, x));
        const before = closestOnEdge(edge, from.clone().addScaledVector(fh, x));
        gaps[part] = now.horizontal;
        // Coming down onto it from above, not clipping it from underneath.
        if (now.horizontal > capture || now.above > 0.26 || now.above < -0.14 || before.above < -0.1) continue;
        const score = now.horizontal + Math.abs(now.above) * 0.3 - tipBias(part, fh, edge.dir) + body;
        if (!best || score < best.score) best = { edge, s: now.s, part, score, gaps };
      }
    }
    if (!best) return false;

    // Halfway through a kickflip or heelflip, upside down, coming down across it: a darkslide,
    // sliding on the grip (see DARK_CATCH).
    const tr = this.trick;
    if (!this.snowboard && tr && (tr.darkHold || !this.boardCaught) && tr.roll.dir !== 0 && tr.yaw.dir === 0) {
      const turn = Math.PI * 2;
      const half = ((tr.roll.angle % turn) + turn) % turn;
      // Whatever grind it comes down in, it's that grind done dark: across a boardslide, along a 50-50.
      if (Math.abs(half - Math.PI) < DARK_CATCH) {
        this.darkEntry = Math.sign(tr.roll.dir) || -1;
        // The grind shows the board upside down itself (see SkaterModel): the flip's done with.
        tr.roll.angle = 0;
        tr.roll.target = 0;
        tr.roll.dir = 0;
        this.startGrind(best.edge, best.s, this.cameFrom(best.edge, best.s), best.part, false, 0);
        return true;
      }
    }

    // Tail or nose weighted: Q/E, or a foot stick pressed down as you land.
    let lean = this.leanInput(input);
    let jammed = this.jammed(input);
    const t = this.trick;
    if (t && !this.boardCaught) this.catchOntoEdge();
    if (t && !this.boardCaught) {
      // A flip key tapped right on contact picks the tail (Q) or nose (E) grind instead.
      const roll = t.roll;
      const tapped = t.keyFlipAt !== null && t.time - t.keyFlipAt < TUNING.grindTap;
      if (!tapped || !axisCaught(t.yaw)) return false;
      lean = roll.dir;
      jammed = 0;
      roll.angle = 0;
      roll.target = 0;
      roll.dir = 0;
      t.keyFlipAt = null;
      this.renameTrick();
    }
    this.startGrind(best.edge, best.s, this.cameFrom(best.edge, best.s), best.part, Math.abs(best.gaps.back - best.gaps.front) < 0.06, lean, jammed);
    return true;
  }

  /**
   * Where you came at an edge from, to tell which side of it you're on: where the air started.
   * By the time you touch down you've been drawn in onto its line (and turning the board across
   * drifts you sideways too), so where you are then can't say. If the air started right on its
   * line (ollied up from in line with a rail) there's no side at all: the point on the edge itself,
   * and startGrind goes by the end you're pressing instead.
   */
  private cameFrom(edge: GrindEdge, s: number): THREE.Vector3 {
    const dh = new THREE.Vector3(edge.dir.x, 0, edge.dir.z).normalize();
    const on = pointOnEdge(edge, s);
    const off = this.takeoff.clone().sub(on).setY(0);
    off.addScaledVector(dh, -off.dot(dh));
    return off.lengthSq() > ON_LINE * ON_LINE ? this.takeoff.clone() : on;
  }

  /**
   * Landing on a ledge top within about half a metre of its edge, travelling along it,
   * locks into the grind instead of just rolling along the top.
   */
  private lockFromLanding(g: GroundHit): boolean {
    const travel = new THREE.Vector3(this.vel.x, 0, this.vel.z);
    const speed = travel.length();
    if (speed < 1.5 || this.noGrind > 0 || !this.grindOk) return false;
    travel.divideScalar(speed);
    const fh = new THREE.Vector3(this.forward.x, 0, this.forward.z).normalize();
    let best: { edge: GrindEdge; s: number; part: BoardPart; score: number; gaps: Record<BoardPart, number> } | null = null;
    for (const near of this.world.grinds.within(this.pos, 0.9)) {
      const edge = near.edge;
      if (this.edgeBlocked(edge) || Math.abs(near.above) > 0.15) continue;
      const dir = new THREE.Vector3(edge.dir.x, 0, edge.dir.z).normalize();
      if (Math.abs(travel.dot(dir)) < Math.cos((50 * Math.PI) / 180)) continue;
      const gaps = {} as Record<BoardPart, number>;
      for (const part of Object.keys(BOARD_PARTS) as BoardPart[]) {
        const hit = closestOnEdge(edge, this.pos.clone().addScaledVector(fh, BOARD_PARTS[part]));
        gaps[part] = hit.horizontal;
        const score = hit.horizontal - tipBias(part, fh, edge.dir);
        if (hit.horizontal <= Math.min(0.55, edge.reach ?? 0.55) && (!best || score < best.score)) best = { edge, s: hit.s, part, score, gaps };
      }
    }
    if (!best) return false;
    void g;
    // From where you took off, as any grind: off the ledge's top that's riding it onto its edge;
    // off the ground below, gone right over it (a blunt, its end hooked back over the lip).
    this.startGrind(best.edge, best.s, this.cameFrom(best.edge, best.s), best.part, Math.abs(best.gaps.back - best.gaps.front) < 0.06, 0);
    return true;
  }

  /**
   * Straight across toward the nearest edge within `reach` (m), level: from where you took off
   * (the side the grind will count you as coming from: see cameFrom, and shifting drifts you
   * sideways), or from here if that was on its line. Null with no edge near.
   */
  /** The nearest edge within AIM_REACH, level: straight across toward its line from here, and how far. */
  private edgeBeside(): { toward: THREE.Vector3; distance: number } | null {
    let best: { edge: GrindEdge; point: THREE.Vector3; horizontal: number } | null = null;
    for (const hit of this.world.grinds.within(this.pos, AIM_REACH)) {
      if (hit.above < -0.3) continue;
      if (!best || hit.horizontal < best.horizontal) best = hit;
    }
    if (!best) return null;
    const dh = new THREE.Vector3(best.edge.dir.x, 0, best.edge.dir.z).normalize();
    const across = best.point.clone().sub(this.pos).setY(0);
    across.addScaledVector(dh, -across.dot(dh));
    const distance = across.length();
    return distance < 1e-3 ? null : { toward: across.divideScalar(distance), distance };
  }

  private towardEdge(reach: number): THREE.Vector3 | null {
    let best: { edge: GrindEdge; point: THREE.Vector3; horizontal: number } | null = null;
    for (const hit of this.world.grinds.within(this.pos, reach)) {
      if (hit.above < -0.3) continue;
      if (!best || hit.horizontal < best.horizontal) best = hit;
    }
    if (!best) return null;
    const dh = new THREE.Vector3(best.edge.dir.x, 0, best.edge.dir.z).normalize();
    const across = (from: THREE.Vector3) => {
      const v = best!.point.clone().sub(from).setY(0);
      return v.addScaledVector(dh, -v.dot(dh));
    };
    let toward = across(this.takeoff);
    if (toward.lengthSq() < 0.03 * 0.03) toward = across(this.pos);
    return toward.lengthSq() < 0.03 * 0.03 ? null : toward.normalize();
  }

  /**
   * Blunt leniency: pressing an end (the stick for that foot, or Q/E) over a ledge or rail, a
   * spin that comes within TUNING.bluntLeniency of square across it catches there, with that end
   * pointing over the edge, and stops, so a spun blunt or tail/noseslide doesn't carry on round
   * to a 180. Let go of the press to spin freely.
   */
  private catchSpin(input: InputFrame): void {
    if (this.snowboard || TUNING.bluntLeniency <= 0) return;
    const tail = this.pressDepth(input, -1) > TUNING.leanStick;
    const nose = this.pressDepth(input, 1) > TUNING.leanStick;
    if (tail === nose) return;
    const toward = this.towardEdge(2.5);
    if (!toward) return;
    // Square across, the pressed end over the edge: the nose pointing at it, or the tail.
    const want = toward.multiplyScalar(nose ? 1 : -1);
    const fh = new THREE.Vector3(this.forward.x, 0, this.forward.z).normalize();
    const off = Math.atan2(fh.x * want.z - fh.z * want.x, fh.dot(want));
    if (Math.abs(off) > TUNING.bluntLeniency) return;
    // Caught: settle onto square and stop spinning.
    this.forward.applyAxisAngle(WORLD_UP, -off * 0.5);
    this.spinVel = 0;
    this.unwind = 0;
  }

  /**
   * Which way to turn the board across (the sign of the shift) so `end` (-1 the tail, 1 the
   * nose) points over the nearest edge, from the side you came at it; 0 with no edge near.
   */
  private aimShift(end: -1 | 1): -1 | 0 | 1 {
    const toward = this.towardEdge(AIM_REACH);
    if (!toward) return 0;
    // The board as it was before any shift this air, then turned each way in turn.
    const base = new THREE.Vector3(this.forward.x, 0, this.forward.z).normalize().applyAxisAngle(WORLD_UP, this.airShift);
    for (const sign of [1, -1] as const) {
      const turned = base.clone().applyAxisAngle(WORLD_UP, -sign * (Math.PI / 2));
      if (turned.dot(toward) * end > 0) return sign;
    }
    return 0;
  }

  /**
   * How far an end is pressed in, 0..1 (-1 the tail, 1 the nose): Q/E on the keyboard (0.7, or
   * all the way with Shift), or the foot stick on a controller. A stick pressing that end counts
   * how far out it is, not just how far down: the same stick's sideways push turns the board
   * across in the air, so a blunt is that stick pushed to the rim down and across in one motion
   * (straight down on its own it could never turn the board). See bluntPress.
   */
  private pressDepth(input: InputFrame, end: -1 | 1): number {
    const reach = (s: { x: number; y: number }, pressing: boolean) => (pressing ? Math.hypot(s.x, s.y) : 0);
    const { front, back } = input.feet;
    return end < 0
      ? Math.max(0, -back.y, reach(back, back.y < -JAM_DOWN), -input.ly)
      : Math.max(0, Math.abs(front.y), reach(front, Math.abs(front.y) > JAM_DOWN), input.ly);
  }

  /** The end jammed all the way in (Skater XL's blunt: the board stood up past its vertical angle), if any. */
  private jammed(input: InputFrame, threshold = bluntPress()): -1 | 0 | 1 {
    const tail = this.pressDepth(input, -1);
    const nose = this.pressDepth(input, 1);
    if (Math.max(tail, nose) < threshold) return 0;
    return tail >= nose ? -1 : 1;
  }

  /** Which end the feet are pressing: Q/E on the keyboard, a foot stick pulled down on the controller. */
  private leanInput(input: InputFrame): number {
    if (input.ly !== 0) return input.ly;
    if (input.feet.back.y < -TUNING.leanStick) return -1;
    // Front foot pushed up (boned down) or pressed down both weight the nose; except coming down
    // with the board tweaked nose up (the stick pulled down in the air), where it's lifting the nose,
    // not pressing it: the truck that lands picks the grind, into its lifted variant (see angledVariant).
    if (this.mode === 'air' && input.feet.front.y < -TUNING.leanStick && this.tweak < -0.4) return 0;
    if (Math.abs(input.feet.front.y) > TUNING.leanStick) return 1;
    return 0;
  }

  /**
   * The far side of an edge, flat in the world (see GrindState.over): the higher ground either
   * side of a ledge, or on a rail the side away from `approach` (where you came from).
   */
  private overSide(edge: GrindEdge, point: THREE.Vector3, travelDir: THREE.Vector3, approach: THREE.Vector3): THREE.Vector3 | null {
    const right = new THREE.Vector3(-travelDir.z, 0, travelDir.x).normalize();
    const top = this.ledgeTop(point, right);
    if (top !== 0) return right.multiplyScalar(top);
    if (edge.kind !== 'rail') return null;
    const across = approach.dot(right);
    return Math.abs(across) > 0.03 ? right.multiplyScalar(-Math.sign(across)) : null;
  }

  /**
   * Which side of the edge at `at` a ledge's top is, along `right`: +1, -1, or 0 with nothing
   * either side (a rail). Looked for just past the lip, so a narrow bench or hubba counts too:
   * probing further out would land beyond it on the ground both ways and read it as a rail.
   */
  private ledgeTop(at: THREE.Vector3, right: THREE.Vector3): -1 | 0 | 1 {
    const probe = (d: number) => this.world.groundAt(at.x + right.x * d, at.z + right.z * d, at.y + 0.5).height;
    const higher = probe(LEDGE_PROBE) - probe(-LEDGE_PROBE);
    return Math.abs(higher) > 0.05 ? (Math.sign(higher) as -1 | 1) : 0;
  }

  /**
   * The far edge of a ledge you came up at from the ground on the other side: its top is back
   * toward where you took off. Gone right over the near edge (a blunt), the far end can come down
   * by it, but that's not the edge you were going for: grinding it would put you on the wrong side.
   */
  private farEdge(edge: GrindEdge, at: THREE.Vector3): boolean {
    if (edge.kind === 'rail') return false;
    const point = closestOnEdge(edge, at).point;
    if (this.takeoff.y > point.y - 0.15) return false;
    const right = new THREE.Vector3(-edge.dir.z, 0, edge.dir.x).normalize();
    const top = this.ledgeTop(point, right);
    if (top === 0) return false;
    const toTakeoff = (this.takeoff.x - point.x) * right.x + (this.takeoff.z - point.z) * right.z;
    return Math.sign(toTakeoff) === top;
  }

  /**
   * Somewhere for a blunt's end to sit on the far side of the edge from `approach`: always on a
   * rail (the truck hooks round it, see blunt.ts), but a ledge or coping needs its top there,
   * not the drop you came up from.
   */
  private bluntFits(edge: GrindEdge, point: THREE.Vector3, approach: THREE.Vector3): boolean {
    if (edge.kind === 'rail') return true;
    const away = approach.clone().setY(0);
    if (away.lengthSq() < 1e-6) return false;
    away.normalize().multiplyScalar(-0.2).add(point);
    return Math.abs(this.world.groundAt(away.x, away.z, point.y + 0.1).height - point.y) < 0.08;
  }

  private startGrind(edge: GrindEdge, s: number, from: THREE.Vector3, part: BoardPart, trucksEven: boolean, lean: number, jammed: -1 | 0 | 1 = 0): void {
    const dh = new THREE.Vector3(edge.dir.x, 0, edge.dir.z).normalize();
    const alongEdge = this.vel.dot(edge.dir);
    const travel: 1 | -1 = alongEdge >= 0 ? 1 : -1;
    const travelDir = dh.clone().multiplyScalar(travel);
    const fh = new THREE.Vector3(this.forward.x, 0, this.forward.z).normalize();
    const angle = Math.acos(Math.min(1, Math.abs(fh.dot(dh))));
    const point = pointOnEdge(edge, s);
    // Only across the edge: along it, a board turned across touches down a little ahead of or
    // behind you, which says nothing about which side you're on (and turned which end over).
    const approach = from.clone().sub(point).setY(0);
    approach.addScaledVector(dh, -approach.dot(dh));
    // Which end reaches across the edge: as it really is at contact. With the board's middle
    // clearly to one side of the edge, the end pointing across toward it (on your side that's a
    // tail or noseslide; gone right over, both trucks past, it's the blunt, the end reaching back);
    // straddling it, the end you're pressing, or the side you took off from; right on its line,
    // the end that landed.
    const body = this.pos.clone().sub(point).setY(0);
    body.addScaledVector(dh, -body.dot(dh));
    const sided = approach.lengthSq() > ON_LINE * ON_LINE;
    let bodySide: THREE.Vector3;
    let overBy: string;
    if (body.lengthSq() > BODY_SIDE * BODY_SIDE) {
      bodySide = body;
      overBy = 'board at contact';
    } else if (Math.abs(lean) > 0.5 && angle >= (BLUNT_ACROSS * Math.PI) / 180) {
      // Turned across, the end you press is the one over the edge. (Angled, it's the truck you're
      // on instead, and you're on the side you came from: see grindFromContact.)
      bodySide = fh.clone().multiplyScalar(lean > 0 ? -1 : 1);
      overBy = 'end pressed';
    } else if (sided) {
      bodySide = approach;
      overBy = 'side came from';
    } else {
      bodySide = fh.clone().multiplyScalar(part === 'nose' || part === 'front' ? -1 : 1);
      overBy = 'part that landed';
    }
    // Going for a blunt (an end jammed in as the board turned, see bluntAim) and that end trailing
    // back toward where you took off: you're carried right over, and it hooks the lip from the far
    // side. The board eases over onto it as it settles in.
    const goingOver = !this.snowboard && this.bluntAim !== 0 && sided && angle >= (BLUNT_ACROSS * Math.PI) / 180 && fh.dot(approach) * this.bluntAim > 0;
    if (goingOver) {
      bodySide = approach.clone().negate();
      overBy = 'going for a blunt';
    }
    const noseCrossed = fh.dot(bodySide) < 0;
    const over = this.overSide(edge, point, travelDir, bodySide);
    const noseOver = over !== null && fh.dot(over) > 0;
    // Where the edge crosses the board, from its middle toward the nose, and whether the board's
    // middle has gone right over to the far side from where you came: together they decide a
    // tail or noseslide from a blunt (see grindFromContact).
    const acrossEdge = new THREE.Vector3(-dh.z, 0, dh.x);
    const crossAt = goingOver ? this.bluntAim * BLUNT_HOOK : -body.dot(acrossEdge) / fh.dot(acrossEdge);
    const crossed = goingOver || (sided && body.lengthSq() > BODY_SIDE * BODY_SIDE && body.dot(approach) < 0);
    // A blunt needs something to sit on under the board, gone over: a ledge's top (or a rail).
    const canBlunt = this.bluntFits(edge, point, crossed ? bodySide.clone().negate() : bodySide);
    // An end jammed all the way in on the way down is the blunt, on a rail as on a ledge; partway
    // it's the tail or noseslide, unless that end's truck lands on the edge.
    // Boned (held long enough to count, or still tweaked right out) on the way down.
    const boned = this.boned || Math.abs(this.tweak) > 0.7;
    // A snowboard has its own, shorter menu of grinds (see snowGrinds.ts).
    let name = this.snowboard
      ? snowGrindFromContact(part, angle, noseCrossed, lean, canBlunt, jammed, boned)
      : grindFromContact(part, angle, noseCrossed, lean, trucksEven, canBlunt, noseOver, { crossAt, crossed });
    // On a ledge a feeble's nose would dip into the top: onto the back truck with the nose
    // over it, it's a 5-0 instead. (A feeble is a rail trick.)
    // SKATE.'s stick held up picks the front truck outright: turned back off the edge, an overcrook.
    if (this.flickItAt && lean > 0.5 && name === 'Smith Grind') name = 'Overcrook';
    // Upside down across it: a darkslide.
    const darkFlip = this.darkEntry;
    this.darkEntry = 0;
    // An angled grind landed with the board tweaked nose up (the front-foot stick pulled down in the
    // air) falls straight into its lifted variant: a suski, salad or willy (see angledVariant).
    // A nose or tailslide done from up on a ledge's top, the end over its edge out over the drop:
    // the board stands up on that end with the rest of it back on top, a noseblunt or bluntslide.
    if (!this.snowboard && edge.kind !== 'rail' && (name === 'Noseslide' || name === 'Tailslide')) {
      const right = new THREE.Vector3(-travelDir.z, 0, travelDir.x);
      const top = this.ledgeTop(point, right);
      if (top !== 0 && bodySide.dot(right) * top > 0) name = name === 'Noseslide' ? 'Nosebluntslide' : 'Bluntslide';
    }
    let lockedAs = name;
    // Coming down with the nose lifted (the front stick pulled down in the air) you fall straight into the lifted one.
    if (!this.snowboard) name = angledVariant(name, (this.tweak < -0.4 && this.footSticks.back.y > -0.5) || this.footSticks.front.y < -0.5 || (!this.flickItAt && tailCornered(this.footSticks.back)) ? 1 : 0, 0);
    // (On a ledge or coping a salad's or feeble's nose would lie on, or dip into, its top: a 5-0.
    // They're rail tricks.)
    if ((name === 'Feeble Grind' || name === 'Salad') && edge.kind !== 'rail') name = lockedAs = '5-0';
    // The stance it's done in, from the pop that got you here: rolling forward, off the tail
    // regular and off the nose nollie; rolling backwards, off the tail (now in front) fakie and
    // off the nose switch. Rolled or dropped on with no pop, by the way you were rolling.
    const family = this.trick?.family ?? 'ollie';
    const fakie = this.trick?.fakie ?? this.takeoffFakie;
    const stance = family === 'nollie' ? (fakie ? 'Switch' : 'Nollie') : fakie ? 'Fakie' : '';
    // A spin (or a snowboard flip) into the grind counts, as it would landing: "360 + 50-50".
    // Across the edge (a board, nose or tailslide, a blunt) it's a quarter off a half turn, so
    // to the nearest 90 (a 270 boardslide); along it, the nearest 180.
    const across = SLIDES.has(name);
    const quarters = Math.round(Math.abs(this.spinTotal) / (Math.PI / 2));
    const spun = across ? quarters * 90 : Math.round(quarters / 2) * 180;
    if (spun >= 180) this.addSpin(spun);
    this.spinTotal = 0;
    this.scoreBodyFlips();
    grindLog.sink?.({
      name,
      edge: edge.kind,
      part,
      acrossDeg: Math.round((angle * 180) / Math.PI),
      overBy,
      boardOff: +body.length().toFixed(2),
      over: noseCrossed ? 'nose' : 'tail',
      noseOver,
      lean,
      jammed,
      boned,
      canBlunt,
      stance: this.goofy ? 'goofy' : 'regular',
      rolling: this.takeoffFakie ? 'fakie' : 'forward',
      sticks: { left: this.sticks.front, right: this.sticks.back },
      speed: +this.speed.toFixed(1),
    });

    // Board yaw relative to travel for the grind's stance, keeping the rider's side. Measured
    // the same way placeOnEdge turns the board (about world up), so the angle isn't mirrored.
    const current = Math.atan2(travelDir.z * fh.x - travelDir.x * fh.z, travelDir.dot(fh));
    const side = Math.sign(current || 1);
    const speed = Math.max(2.2, Math.abs(alongEdge) * 0.95 + Math.hypot(this.vel.x, this.vel.z) * 0.05);
    // A half-turn shove into the grind leaves the board round the other way, as a landing does.
    if (this.trick && Math.round(this.trick.yaw.angle / Math.PI) % 2 !== 0) this.boardReversed = !this.boardReversed;
    this.trick = null;
    this.grab = null;
    this.grabEntry = null;
    this.grabBase = null;
    this.airShift = 0;
    // The bone carries into the grind (a boned crooked stays boned).
    this.mode = 'grind';
    this.spinVel = 0;
    this.pendingGrindPop = null;
    this.grindHeld = { front: 0, back: 0 };
    this.grindSincePress = { front: Infinity, back: Infinity };
    const before = this.pos.clone();
    this.grind = {
      edge,
      s,
      travel,
      speed,
      name,
      base: lockedAs,
      boardAngle: 0,
      pitch: 0,
      side,
      over,
      frontside: this.cameToeSide(travelDir, sided ? approach : crossed ? bodySide.clone().negate() : bodySide),
      // A blunt is where the board went, not how hard you press: a slide never stands up into
      // one, and a blunt never drops back to a slide (on a skateboard; see snowGrinds.ts).
      bluntable: this.snowboard && canBlunt && (angle * 180) / Math.PI >= BLUNT_ACROSS ? (noseCrossed ? 1 : -1) : 0,
      jamArmed: edge.kind !== 'rail',
      turnHold: 0,
      turnLock: 0,
      shifted: false,
      shiftArmed: false,
      crossLock: false,
      hang: 0,
      pressure: 0,
      settle: new THREE.Vector3(),
      sinceChange: 0,
      stalled: 0,
      stall: -1,
      stallEntry: null,
      balance: (this.random() - 0.5) * 0.3,
      drift: (this.random() - 0.5) * 0.6,
      leanHeld: 0,
      stance,
      dark: darkFlip !== 0,
      darkFlip,
      brakeArmed: !this.brakeDown,
      entry:
        name === '50-50' && this.poleJam(edge, travel)
          ? this.score.add('Pole Jam', 300)
          : this.score.add(this.grindLabel(name, point.clone().add(bodySide), point), (BLUNTS.has(name) ? 350 : SLIDES.has(name) ? 250 : 200) + (darkFlip !== 0 ? DARK_POINTS : 0)),
    };
    this.grind.boardAngle = this.boardAngleFor(name, current, edge.kind === 'rail');
    this.grind.pitch = grindPitch(name, this.grind.boardAngle, edge.kind === 'rail').rest;
    // A blunt slams in: it lands partway up and the pitch easing stands it up the rest of the way.
    if (BLUNTS.has(name)) this.grind.pitch *= 0.4;
    // A board or lipslide lands wherever the edge came down between the trucks, and stays there
    // (like Skater XL's deck on the rail): no snapping to the middle.
    if (!this.snowboard && (name === 'Boardslide' || name === 'Lipslide')) {
      const along = point.clone().sub(before).setY(0).dot(fh);
      this.grind.hang = THREE.MathUtils.clamp(along / HANG_REACH, -1, 1);
    }
    this.placeOnEdge();
    this.grind.entry.label = this.slideLabel(name, this.grind.entry.label);
    // Ease in from where the board actually was.
    this.grind.settle.copy(before).sub(this.pos);
  }

  /**
   * Board yaw relative to travel for each grind: straight, angled, or across. The board
   * keeps the heading you came in with (nose or tail leading, turned the same way), so
   * locking in never flips your stance. Angled grinds keep the angle you came in at,
   * just held within what still reads as a crooked, smith or feeble.
   */
  private boardAngleFor(name: GrindName, current: number, rail = false): number {
    const noseLeads = Math.abs(current) < Math.PI / 2;
    const side = Math.sign(current || 1);
    const offTravel = noseLeads ? Math.abs(current) : Math.PI - Math.abs(current);
    // Lock in no deeper than a shallow angle; pinching in takes it further (see pinch).
    const tilt = THREE.MathUtils.clamp(offTravel, ANGLED_GRIND_MIN, ANGLED_GRIND_START);
    switch (name) {
      case '50-50':
      case '5-0':
      case 'Nosegrind':
        return noseLeads ? 0 : Math.PI;
      case 'Crooked Grind':
      case 'Overcrook':
      case 'Willy':
      case 'Smith Grind':
      case 'Feeble Grind':
      case 'Suski':
      case 'Salad':
        return side * (noseLeads ? tilt : Math.PI - tilt);
      // The end hanging back off the edge drags a little behind: the tail in a noseblunt, the nose
      // in a blunt. On a rail the truck hooks it square, both wheels snug against it.
      case 'Nosebluntslide':
        return side * (Math.PI / 2 - (rail ? 0 : BLUNT_TRAIL));
      case 'Bluntslide':
        return side * (Math.PI / 2 + (rail ? 0 : BLUNT_TRAIL));
      default:
        return side * (Math.PI / 2);
    }
  }

  private grindLabel(name: GrindName, _from: THREE.Vector3, _point: THREE.Vector3): string {
    if (this.grind?.edge.kind === 'coping' && name === '50-50') return 'Coping 50-50';
    return name;
  }

  /**
   * Whether you came at the edge with it on your toe side: `fromSide` points from the edge back
   * to the side you came from, `travel` is along it. Your toes are to the right of travel riding
   * regular, the left goofy, and the other way round rolling fakie (from how you took off).
   */
  private cameToeSide(travel: THREE.Vector3, fromSide: THREE.Vector3): boolean {
    const toes = new THREE.Vector3(-travel.z, 0, travel.x).multiplyScalar((this.goofy ? -1 : 1) * (this.takeoffFakie ? -1 : 1));
    return fromSide.dot(toes) < 0;
  }

  /**
   * Every grind is named by the stance it was done in (fakie, nollie, switch) and the side you came
   * at the edge from: frontside with it on your toe side, backside with it behind your heels (goofy
   * the mirror, fakie by the same toe and heel), as "Nollie BS Crooked Grind". So a frontside
   * tailslide and a frontside bluntslide both come at a ledge in front of your toes, whichever way
   * the board turns. (A coping 50-50 and a pole jam keep their own names after the stance.)
   */
  private slideLabel(name: GrindName, otherwise: string = name): string {
    const gr = this.grind;
    if (!gr) return otherwise;
    const stance = gr.stance ? `${gr.stance} ` : '';
    if (otherwise === 'Pole Jam') return `${stance}${otherwise}`;
    const dark = gr.dark ? 'Dark ' : '';
    const cross = gr.crossLock && name === '50-50' ? 'Cross Lock ' : '';
    return `${stance}${gr.frontside ? 'FS' : 'BS'} ${dark}${cross}${otherwise === 'Coping 50-50' ? otherwise : name}`;
  }

  /** Puts the grinding part of the board on the edge: a 5-0 hangs the board forward, a noseslide sits on the nose. */
  private placeOnEdge(): void {
    const gr = this.grind!;
    const along = this.railDir(gr);
    const dir = new THREE.Vector3(along.x, 0, along.z).normalize().multiplyScalar(gr.travel);
    // The board sits on the rail's slope: up is square to the rail, so grinding along a down
    // rail pitches it down the rail, and sliding across one rolls it with the slope.
    this.up.copy(WORLD_UP).addScaledVector(along, -along.y).normalize();
    this.forward.copy(dir).applyAxisAngle(WORLD_UP, gr.boardAngle);
    this.forward.addScaledVector(this.up, -this.forward.dot(this.up)).normalize();
    pointOnEdge(gr.edge, gr.s, this.pos);
    this.pos.addScaledVector(this.forward, -this.edgeAlongBoard());
    this.pos.add(gr.settle);
  }

  /**
   * The rail's direction (a to b) where the board is, blended across a joint with the next or
   * previous piece: a curved rail is short straight pieces, and this turns the board smoothly
   * round it instead of snapping at every joint. Each joint blends over the same stretch either
   * side of it (JOINT_BLEND, or half the shorter piece there, so a tight curve cut fine never has
   * two blends overlapping): halfway between the two pieces right at the joint, from either piece.
   */
  private railDir(gr: GrindState): THREE.Vector3 {
    const e = gr.edge;
    const dir = e.dir.clone();
    const s = THREE.MathUtils.clamp(gr.s, 0, e.length);
    const toEnd = e.length - s;
    const ahead = e.next ? Math.min(JOINT_BLEND, e.length / 2, e.next.length / 2) : 0;
    const behind = e.prev ? Math.min(JOINT_BLEND, e.length / 2, e.prev.length / 2) : 0;
    if (e.next && toEnd < ahead) dir.lerp(e.next.dir, 0.5 * (1 - toEnd / ahead));
    else if (e.prev && s < behind) dir.lerp(e.prev.dir, 0.5 * (1 - s / behind));
    return dir.normalize();
  }

  /**
   * After switching grind mid-grind (a noseslide pressed into a tailslide), glide over to the
   * new seat on the edge rather than jumping there, just as locking in eases in.
   */
  private glideToGrind(): void {
    const gr = this.grind!;
    const before = this.pos.clone();
    gr.settle.set(0, 0, 0);
    this.placeOnEdge();
    gr.settle.copy(before).sub(this.pos);
    this.pos.copy(before);
  }

  /**
   * Where the edge sits along the board from its centre: under the grinding part, or a blunt's
   * seat. A snowboard has no trucks: it presses its tail or nose onto the edge out near the tip
   * (see SNOW_PRESS), so pitching it pivots there instead of dipping the end into the rail.
   */
  edgeAlongBoard(): number {
    const gr = this.grind!;
    if (gr.name === 'Boardslide' || gr.name === 'Lipslide') return gr.hang * HANG_REACH;
    if (this.snowboard && SNOW_PRESS[gr.name] !== undefined) return SNOW_PRESS[gr.name]!;
    if (gr.name === 'Noseslide' || gr.name === 'Tailslide') return Math.sign(BOARD_PARTS[GRIND_PART[gr.name]]) * SLIDE_SEAT;
    if (!BLUNTS.has(gr.name)) return BOARD_PARTS[GRIND_PART[gr.name]];
    return bluntSeat(gr.name === 'Bluntslide' ? -1 : 1, gr.pitch, gr.edge.kind === 'rail').edgeX;
  }

  private stepGrind(input: InputFrame, dt: number): void {
    const gr = this.grind!;
    this.armKeys(input);
    const tricks = this.readTricks(input, dt);
    // A hand down to the board mid-grind: whatever end's free of the edge (see grindGrab). Holding
    // it, the board's in your hand: the sticks working the grind never flick it into a flip or a
    // shove-it, and a pop out of it is a plain one.
    this.updateGrab(input, dt, true);
    if (this.grab) {
      tricks.flips = [];
      tricks.shoves = [];
    }
    this.crouch += (0.35 - this.crouch) * Math.min(1, dt * 10);
    const travelDir = new THREE.Vector3().copy(gr.edge.dir).multiplyScalar(gr.travel);
    const side = new THREE.Vector3(-travelDir.z, 0, travelDir.x).normalize();

    // The lean through the grind (triggers and left stick), and the part of it held long enough
    // to be the grind's own rather than an aim (see LEAN_SETTLE).
    const leanNow = Math.max(-1, Math.min(1, input.lx + input.feet.front.x));
    gr.leanHeld += (leanNow - gr.leanHeld) * Math.min(1, dt * LEAN_SETTLE);
    let popOut = this.grindPop(tricks.pop, input, dt);
    if (popOut && this.grab) popOut = { ...popOut, flip: 0, shoveSide: 0, shoveCount: 0 };
    if (popOut) {
      // Aimed like Skater XL: lean (left stick or triggers) as you pop and you come off that side
      // of the rail, straight if you're centred. You keep your speed, just turned a little off
      // the line with the board turning too, plus a small nudge to clear the rail.
      const snow = this.snowboard;
      // A nollie's flick is on the front stick, and a snowboarder's stick held while loading is
      // pre-leaning a flip: neither is an aim, only the triggers are then.
      const stickAims = popOut.family !== 'nollie' && !(snow && this.flipPreload.lengthSq() > 0);
      let aim = Math.max(-1, Math.min(1, input.lx + (stickAims ? input.feet.front.x : 0)));
      // Where the lean steers the grind (a pinched crook), only leaning on past what you held aims.
      if (!snow && LEAN_STEERED.has(gr.name)) aim = Math.sign(aim) * Math.max(0, Math.abs(aim) - Math.max(0, Math.sign(aim) * gr.leanHeld));
      const dead = snow ? SNOW_POP_OUT_DEAD : POP_OUT_DEAD;
      let amount = Math.sign(aim) * THREE.MathUtils.clamp((Math.abs(aim) - dead) / (1 - dead), 0, 1);
      // Stalled on a coping, popping out with no aim goes back in over the ramp (its deck's the other side).
      const deck = gr.stall >= 0 && gr.edge.kind === 'coping' ? this.ledgeTop(pointOnEdge(gr.edge, gr.s), side) : 0;
      if (deck !== 0 && amount === 0) amount = -deck;
      let turn = amount * (snow ? TUNING.snowPopOutAngle : TUNING.popOutAngle);
      // Aimed into a bowl off its coping (away from the deck it's on): drop in, down the wall.
      if (gr.edge.kind === 'coping' && amount !== 0 && this.ledgeTop(pointOnEdge(gr.edge, gr.s), side) === -Math.sign(amount)) {
        turn = Math.sign(amount) * Math.max(Math.abs(turn), DROP_IN_TURN);
      }
      this.leaveGrind(true);
      this.lastEdgeAside = amount !== 0;
      const along = gr.speed * Math.cos(turn);
      const across = gr.speed * Math.sin(turn) + amount * (snow ? TUNING.snowPopOutNudge : TUNING.popOutNudge);
      this.vel.copy(travelDir).multiplyScalar(along);
      this.vel.addScaledVector(side, across);
      this.forward.applyAxisAngle(WORLD_UP, -Math.atan2(across, along));
      // As high as you loaded it, like an ollie: a quick flick pops out soft, held longer pops hard.
      const slopeScale = THREE.MathUtils.clamp(1 + GRIND_POP_SLOPE * travelDir.y, GRIND_POP_RANGE[0], GRIND_POP_RANGE[1]);
      this.pop(popOut, WORLD_UP, TUNING.grindPop * slopeScale, Math.min(1, popOut.preload / 0.4));
      // Out of a dark grind the board flips on round the rest of the way, back onto its wheels.
      if (gr.dark && this.trick) {
        const r = this.trick.roll;
        const way = gr.darkFlip || -1;
        r.angle = way * Math.PI;
        r.from = r.angle;
        r.target = way * Math.PI * 2;
        r.dir = way;
        r.elapsed = 0;
        r.duration = DARK_FLIP_OUT;
        this.trick.named.flips = way;
      }
      // Out of a coping stall into the ramp: back down into it, as off vert.
      if (deck !== 0 && Math.sign(amount) === -deck) this.offVert(true, Math.PI / 2, false);
      this.applyFlicks(tricks);
      return;
    }
    // Any grind flicked like a kickflip or heelflip (the front-foot stick; X on the keyboard)
    // half-flips the board onto its grip: done dark, a darkslide. Flick again and it's back.
    // (Not a flick that's popping out of it, nor holding a grab.)
    const tapped = input.tweak !== 0 && !this.tweakWas;
    this.tweakWas = input.tweak !== 0;
    // (A real snap of the stick, not leaning on it for balance: see flickPace.)
    const flick = tricks.flips.find((f) => f.pace < 0.8);
    if (!this.snowboard && !this.grab && !this.pendingGrindPop && gr.stall < 0 && (flick || tapped) && gr.sinceChange > 0.15) {
      gr.dark = !gr.dark;
      if (gr.dark) gr.darkFlip = flick ? (this.feetSwapped ? -flick.dir : flick.dir) : -1;
      gr.sinceChange = 0;
      gr.entry = this.score.add(this.slideLabel(gr.name), gr.dark ? 150 + DARK_POINTS : 150);
    }
    if (input.bumpOut !== 0) {
      // Hop off to that side of the direction of travel.
      this.leaveGrind();
      this.vel.copy(travelDir).multiplyScalar(gr.speed);
      this.vel.addScaledVector(side, input.bumpOut * TUNING.bumpOut);
      this.vel.y = 2.2;
      return;
    }

    // Keep boning it in the grind: front foot up (or the tweak key) presses the nose down.
    const boneInput = this.snowboard ? 0 : Math.max(-1, Math.min(1, input.tweak + input.feet.front.y));
    this.tweak += (boneInput - this.tweak) * Math.min(1, dt * 8);
    // Work the pitch with the feet, like Skater XL: the front foot pressed (the stick pushed
    // up or pulled down, the same as picks a nose grind: see leanInput), the bone key or E
    // presses the nose down; back foot down (or Q) presses the tail down. The further, the
    // harder: each stick is the foot you weight.
    // In an angled grind the front stick goes by direction, as in the air: pushed up (or E, or X)
    // dips the nose deeper; pulled down (or W) lifts it, into a suski, salad or willy.
    const angled = ANGLED.has(gr.base);
    const nosePress = Math.max(0, input.feet.front.y) + input.tweak + Math.max(0, input.ly);
    // Or the back stick in a bottom corner: the weight on the tail, turning: a suski or salad.
    const tailCorner = !this.flickItAt && tailCornered(input.feet.back);
    const noseLift = angled ? Math.max(0, -input.feet.front.y) + (input.push ? 1 : 0) : 0;
    // On the foot sticks an angled grind is the pose it's in: the feet only pitch the board, from the
    // deepest dip to the tail right down, and the name follows (see grindFromPitch). (SKATE.'s stick
    // and the keyboard pick them outright.)
    const posed = angled && !this.snowboard && !this.flickItAt && input.source !== 'keyboard';
    // The back stick that held you into it (a 5-0 leaned round into a smith, a smith landed on) isn't
    // pressing the tail till it's been eased off, or sent right into a corner.
    if (!posed) this.tailArmed = false;
    else if (input.feet.back.y > -TUNING.leanStick || tailCorner) this.tailArmed = true;
    // (Held to pick the grind, SKATE.'s stick and the keyboard's tail key stay out of a smith's or feeble's dip.)
    const backTruck = gr.name === 'Smith Grind' || gr.name === 'Feeble Grind';
    const tailPress = ((backTruck && this.flickItAt) || (posed && !this.tailArmed) ? 0 : Math.max(0, -input.feet.back.y)) + (backTruck ? 0 : Math.max(0, -input.ly));
    let press = Math.max(-1, Math.min(1, tailPress - nosePress + (posed ? noseLift : 0)));
    // In a blunt, either foot pressing just jams it in harder, standing the board up further.
    if (gr.name === 'Bluntslide') press = Math.abs(press);
    else if (gr.name === 'Nosebluntslide') press = -Math.abs(press);
    // A board or lipslide on a rail rocks on it like a teeter-totter (see BOARDSLIDE_TILT).
    const boardslide = (gr.name === 'Boardslide' || gr.name === 'Lipslide') && gr.edge.kind === 'rail';
    const range = boardslide ? { rest: 0, min: -BOARDSLIDE_TILT, max: BOARDSLIDE_TILT } : posed ? posedPitch(gr.base, gr.boardAngle) : grindPitch(gr.name, gr.boardAngle, gr.edge.kind === 'rail');
    // A blunt stands up with the press: pressed just past the lean line it sits at rest (70° on a
    // ledge, flat on a rail), most of the way in only a little steeper, and all the way in it digs
    // in to its steepest (see bluntStand), settling in over its first moments.
    const stand = bluntStand((Math.abs(press) - TUNING.leanStick) / (1 - TUNING.leanStick)) * Math.min(1, gr.sinceChange / BLUNT_SETTLE);
    // A tail or noseslide settles in at rest and digs in as you press past the lean line, over its
    // first moments (see SLIDE_SETTLE), so it never locks on already dug in steep.
    const slide = gr.name === 'Tailslide' || gr.name === 'Noseslide';
    const dig = slide
      ? Math.sign(press) * THREE.MathUtils.clamp((Math.abs(press) - TUNING.leanStick) / (1 - TUNING.leanStick), 0, 1) * Math.min(1, gr.sinceChange / SLIDE_SETTLE)
      : 0;
    // On the sticks, pressing toward the tail-down form brings the board up level by POSED_LEVEL of the
    // way, so a willy, suski or salad is half a stick away even from a crook or smith pinched in deep.
    const level = Math.max(range.rest, 0);
    const pitchTarget = posed
      ? press > 0
        ? press < POSED_LEVEL
          ? THREE.MathUtils.lerp(range.rest, level, press / POSED_LEVEL)
          : THREE.MathUtils.lerp(level, range.max, (press - POSED_LEVEL) / (1 - POSED_LEVEL))
        : range.rest + press * (range.rest - range.min)
      : BLUNTS.has(gr.name)
      ? range.rest + Math.sign(press) * stand * (gr.name === 'Bluntslide' ? range.max - range.rest : range.rest - range.min)
      : slide
        ? THREE.MathUtils.clamp(range.rest + dig * (dig > 0 ? range.max - range.rest : range.rest - range.min), range.min, range.max)
        : THREE.MathUtils.clamp(range.rest + press * (boardslide ? BOARDSLIDE_TILT : GRIND_PITCH_CONTROL), range.min, range.max);
    gr.pitch += (pitchTarget - gr.pitch) * Math.min(1, dt * (BLUNTS.has(gr.name) ? BLUNT_FOLLOW : 10));
    // How far past resting the grinding end is pressed in, for the rider to lean into it.
    const limit = gr.pitch < range.rest ? range.min : range.max;
    gr.pressure = limit === range.rest ? 0 : THREE.MathUtils.clamp((gr.pitch - range.rest) / (limit - range.rest), 0, 1);

    // Press an end down to rock between the trucks (5-0, nosegrind); let go to come back. A slide
    // stays on its part of the board: the trucks stop the edge crossing (see grindWithLean).
    gr.sinceChange += dt;
    let wanted = this.snowboard ? snowGrindWithLean(gr.base, this.leanInput(input)) : grindWithLean(gr.base, this.leanInput(input));
    // In a crook, the tail pushed down is a willy; in a smith or feeble, the nose held up a suski or a
    // salad (the tail foot holds you on the back truck, so it's the front foot that works these).
    // Held down on the back truck (the tail pressed, or the nose: the front stick up, E, the tweak key):
    // a smith or feeble; let go, a suski or salad. On SKATE. held down unless R's up.
    if (posed) wanted = grindFromPitch(gr.base, gr.name, gr.pitch);
    else if (!this.snowboard) wanted = angledVariant(wanted, noseLift, ANGLED.has(gr.base) && FRONT_ANGLED.has(gr.base) ? Math.max(0, -input.feet.back.y) + Math.max(0, -input.ly) : 0);
    // A skateboard's board or lipslide has the whole deck between the trucks to ride on, like
    // Skater XL: a light press just weights it (pitch), a firmer one (past HANG_DEADZONE) makes the
    // board creep across the edge that way, faster the harder, and it stays wherever you leave it.
    // Walked all the way over, that truck catches on the edge and hangs up there, dragging hard:
    // it can't get past into a tail or noseslide, or a blunt.
    if (!this.snowboard && (gr.name === 'Boardslide' || gr.name === 'Lipslide')) {
      const toward = THREE.MathUtils.clamp(Math.max(0, -input.feet.back.y, -input.ly) - Math.max(0, Math.abs(input.feet.front.y), input.ly), -1, 1);
      const creep = Math.sign(toward) * Math.max(0, (Math.abs(toward) - HANG_DEADZONE) / (1 - HANG_DEADZONE));
      gr.hang = THREE.MathUtils.clamp(gr.hang - creep * HANG_CREEP * dt, -1, 1);
      const caught = THREE.MathUtils.smoothstep(Math.abs(gr.hang), 0.9, 1);
      pressDrag(gr, HANG_DRAG * caught * dt);
    } else gr.hang = 0;
    // Skater XL: jam the end all the way in and a tail or noseslide stands up into a blunt; ease
    // off (below bluntHold, so it doesn't flicker at the line) and it drops back to the slide.
    // On a rail the jam has to come in again after easing off: held jammed, it's just deeper.
    if (!gr.jamArmed && this.jammed(input, bluntHold()) === 0) gr.jamArmed = true;
    // Once in a blunt (the truck landed on the edge, a bone, or jammed in), keep pressing at all,
    // either stick, and it holds; let go of both and it drops back to the tail or noseslide.
    const blunt = gr.name === 'Bluntslide' ? -1 : gr.name === 'Nosebluntslide' ? 1 : 0;
    const jam = blunt !== 0 ? (this.jammed(input, TUNING.leanStick) !== 0 ? blunt : 0) : gr.jamArmed ? this.jammed(input, bluntPress()) : 0;
    if (gr.bluntable < 0 && (wanted === 'Tailslide' || wanted === 'Bluntslide')) wanted = jam < 0 ? 'Bluntslide' : 'Tailslide';
    if (gr.bluntable > 0 && (wanted === 'Noseslide' || wanted === 'Nosebluntslide')) wanted = jam > 0 ? 'Nosebluntslide' : 'Noseslide';
    // On a rail, the front stick up and the back stick down together lock a straight grind into a
    // cross lock: a 50-50 with the front truck pinched on one side of the rail and the back truck on
    // the other, the board crossed a little over it (see the model). On a ledge (no rail to pinch
    // across) the same sticks just hold it a plain 50-50.
    const upDown = !this.snowboard && !this.flickItAt && input.source !== 'keyboard' && STRAIGHT.has(gr.base) && input.feet.front.y > TUNING.leanStick && input.feet.back.y < -TUNING.leanStick;
    const crossLock = upDown && gr.edge.kind === 'rail';
    if (upDown) wanted = '50-50';
    if ((wanted !== gr.name || crossLock !== gr.crossLock) && gr.sinceChange > 0.12) {
      gr.name = wanted;
      gr.crossLock = crossLock;
      gr.sinceChange = 0;
      gr.entry = this.score.add(gr.stall >= 0 ? STALL_NAMES[wanted] : this.slideLabel(wanted), 150);
      if (gr.stall >= 0) gr.stallEntry = gr.entry;
      this.glideToGrind();
    }

    // Speed along the edge: gravity down slopes, friction always. Stalling on an uphill
    // grind slides you back down it rather than dropping you off.
    const friction = SLIDES.has(gr.name) ? TUNING.slideFriction : gr.edge.kind === 'rail' ? TUNING.railFriction : TUNING.grindFriction;
    gr.speed -= TUNING.gravity * travelDir.y * dt;
    gr.speed -= friction * dt;
    // The brake held: slowed to a stop, for a stall (on a level edge: see below).
    // A brake held coming in (B catches a darkslide in the air) only counts once it's let go and pressed again.
    if (!input.brake) gr.brakeArmed = true;
    const braking = input.brake && gr.brakeArmed;
    if (braking && !this.snowboard && gr.speed > 0) gr.speed = Math.max(0, gr.speed - STALL_BRAKE * dt);
    // Heavy on the nose (or tail) brakes it; light and balanced on the truck runs.
    // Pinched crooks and smiths measure from their fully pinched depth, so boning one in
    // never stalls it; only leaning on the nose past a full pinch drags.
    const heavyFrom = Math.abs(ANGLED_PRESS[gr.name]?.deep ?? range.rest);
    // (A board or lipslide rocked over on a rail isn't dug in: it slides on the deck's middle just the same.)
    if (!BLUNTS.has(gr.name) && !boardslide) pressDrag(gr, PRESS_DRAG * Math.max(0, Math.abs(gr.pitch) - heavyFrom) * dt);
    if (gr.speed < 0 && Math.abs(travelDir.y) > 0.03) {
      gr.travel = gr.travel > 0 ? -1 : 1;
      gr.speed = -gr.speed;
      gr.boardAngle = gr.boardAngle === 0 ? Math.PI : gr.boardAngle === Math.PI ? 0 : -gr.boardAngle;
    }
    gr.stalled = gr.speed < 0.4 ? gr.stalled + dt : 0;

    // No balance meter (like Skater XL): the rider just sways with a little drift and your steering.
    gr.drift += (this.random() - 0.5) * dt * 2;
    gr.drift = Math.max(-0.3, Math.min(0.3, gr.drift));
    // On the default sticks each foot shifts its own truck across the edge, like Skater XL: the front
    // stick the front truck (the board swinging round on the back one), the back stick the back truck
    // (swinging on the front one). Either way it's the nose that turns: the tail pushed one way turns
    // it the other. (The back stick held sideways into the grind only counts once it's eased off.)
    const xlFeet = !this.snowboard && !this.flickItAt && input.source !== 'keyboard';
    if (!xlFeet || Math.abs(input.feet.back.x) < SHIFT_DEAD) gr.shiftArmed = true;
    const backShift = xlFeet && gr.shiftArmed ? Math.sign(input.feet.back.x) * Math.max(0, (Math.abs(input.feet.back.x) - SHIFT_DEAD) / (1 - SHIFT_DEAD)) : 0;
    const steer = Math.max(-1, Math.min(1, input.lx + input.feet.front.x - backShift));
    // In a 50-50, the truck you shift comes off the edge: you're on the other one, swinging round on it.
    if (xlFeet && gr.name === '50-50' && gr.stall < 0) {
      const front = Math.abs(input.feet.front.x);
      const back = Math.abs(backShift);
      if (Math.max(front, back) >= TURN_IN_STEER) {
        this.turnGrind(gr, back >= front ? 'Nosegrind' : '5-0');
        gr.shifted = true;
      }
    }
    // In a 5-0, the back stick in a bottom corner (or both sticks down) swings it straight round into a
    // suski or salad: off the drop on a ledge, on a rail the way the corner (or your lean) says.
    const lifting = !this.snowboard && !this.flickItAt && gr.name === '5-0' && (tailCorner || ((input.feet.back.y < -0.5 || input.ly < 0) && (input.feet.front.y < -0.5 || input.push)));
    const swing = lifting ? 3 * (-this.ledgeTop(pointOnEdge(gr.edge, gr.s), side) || (tailCorner ? Math.sign(input.feet.back.x) : Math.abs(steer) >= TURN_IN_STEER ? Math.sign(steer) : Math.sign(gr.balance) || 1)) : steer;
    // No trucks to swing round on: a snowboard never turns into a crooked, smith or feeble.
    if (!this.snowboard) this.pinch(gr, swing, side, dt, Math.abs(backShift) > Math.abs(input.lx + input.feet.front.x));
    gr.balance += (gr.drift + steer * 0.5 - gr.balance) * Math.min(1, dt * 4);
    // (Stalled, it scores as the stall instead: see below.)
    if (gr.stall < 0) this.score.accrue(gr.entry, (SLIDES.has(gr.name) ? 160 : 130) * dt);

    // Stopped on a level edge (a ledge, a rail, a coping): a stall, held where it is.
    if (gr.stall < 0 && gr.stalled > STALL_SETTLE && Math.abs(travelDir.y) < STALL_LEVEL) {
      gr.stall = 0;
      gr.stallEntry = this.score.add(STALL_NAMES[gr.name], STALL_POINTS);
    }
    if (gr.stall >= 0) {
      gr.speed = 0;
      gr.stall += dt;
      if (gr.stallEntry) this.score.accrue(gr.stallEntry, 120 * dt);
      const lean = gr.stall > STALL_MIN && Math.abs(steer) > STALL_EXIT ? Math.sign(steer) : 0;
      if (lean !== 0 || (gr.stall > STALL_MAX && !braking)) {
        this.offStall(gr, side, lean);
        return;
      }
    } else if (gr.stalled > 0.35) {
      // Stopped dead on a sloping ledge: step off the side you're leaning to.
      this.leaveGrind();
      this.vel.copy(side).multiplyScalar(Math.sign(gr.balance || 1) * 1.2).setY(0.5);
      return;
    }

    gr.s += gr.travel * Math.max(0, gr.speed) * dt;
    if (gr.s < 0 || gr.s > gr.edge.length) {
      const next = gr.travel > 0 ? gr.edge.next : gr.edge.prev;
      const overflow = gr.travel > 0 ? gr.s - gr.edge.length : -gr.s;
      const carryOn = next && next.dir.dot(gr.edge.dir) > 0.5 ? null : this.continuationOf(gr.edge, travelDir, overflow);
      if (next && next.dir.dot(gr.edge.dir) > 0.5 && liftsOff(travelDir, next.dir.clone().multiplyScalar(gr.travel), (gr.edge.length + next.length) / 2, gr.speed)) {
        // Hauling into a kink that drops away (a rail bending down, a ledge into a hubba): you
        // carry straight on off it, like Skater XL, and come back down on the rail further on.
        this.leaveGrind();
        this.lastEdgeKink = true;
        this.vel.copy(travelDir).multiplyScalar(gr.speed);
        return;
      } else if (next && next.dir.dot(gr.edge.dir) > 0.5) {
        gr.edge = next;
        gr.s = gr.travel > 0 ? overflow : next.length - overflow;
      } else if (carryOn) {
        // A neighbouring box lined up end to end: grind straight on across onto it.
        gr.edge = carryOn.edge;
        gr.travel = carryOn.travel;
        gr.s = carryOn.s;
      } else {
        // Ran off the end, keeping your speed and the way you were going (down a handrail, still
        // heading down), with a little lift as the wheels clear the end.
        this.leaveGrind();
        this.vel.copy(travelDir).multiplyScalar(gr.speed);
        this.vel.y += 0.6;
        return;
      }
    }
    gr.settle.multiplyScalar(Math.exp(-dt / 0.06));
    this.placeOnEdge();
    // The way you're going, turned smoothly round a curve with the board (not the piece's own, which
    // snaps at every joint: the camera and your head follow it).
    this.vel.copy(this.railDir(gr)).multiplyScalar(gr.travel * gr.speed);
  }

  /**
   * Like Skater XL, a stick held down in a grind presses that end (5-0, nosegrind, tail
   * or noseslide) rather than setting up a pop, so letting it go just settles back. To pop
   * out, flick it on through centre: back stick up for an ollie out, front stick down for a
   * nollie out, or out to the side for a shove-it. Keyboard pops go straight through.
   */
  private grindPop(pop: PopGesture | null, input: InputFrame, dt: number): PopGesture | null {
    if (input.keyGesture) return input.keyGesture;
    // The SKATE. scheme pops out by flick-it alone (see flickIt.ts).
    if (input.flickIt) return null;
    // A quick press and let go pops out that end: back foot an ollie, front a nollie.
    for (const which of ['back', 'front'] as const) {
      const stick = input.feet[which];
      const pressed = which === 'back' ? stick.y < -GRIND_PRESS : stick.y > GRIND_PRESS;
      if (pressed) {
        this.grindHeld[which] += dt;
        this.grindSincePress[which] = 0;
        continue;
      }
      this.grindSincePress[which] += dt;
      const held = this.grindHeld[which];
      if (held > 0 && held <= GRIND_TAP && Math.hypot(stick.x, stick.y) < 0.2 && this.grindSincePress[which] <= GRIND_SNAP) {
        this.grindHeld[which] = 0;
        this.pendingGrindPop = null;
        // Held through the tap window is a full pop, a flick a soft one (preload 0.4 is fully loaded).
        return { type: 'pop', family: which === 'back' ? 'ollie' : 'nollie', flip: 0, shoveSide: 0, shoveCount: 0, preload: (0.4 * held) / GRIND_TAP };
      }
      if (this.grindSincePress[which] > GRIND_SNAP) this.grindHeld[which] = 0;
    }
    if (pop) this.pendingGrindPop = { gesture: pop, age: 0 };
    const pending = this.pendingGrindPop;
    if (!pending) return null;
    pending.age += dt;
    const nollie = pending.gesture.family === 'nollie';
    const stick = nollie ? input.feet.front : input.feet.back;
    const through = nollie ? stick.y < -GRIND_FLICK_THROUGH : stick.y > GRIND_FLICK_THROUGH;
    if (through || Math.abs(stick.x) > 0.55) {
      this.pendingGrindPop = null;
      return pending.gesture;
    }
    if (pending.age > GRIND_FLICK_WINDOW) this.pendingGrindPop = null;
    return null;
  }

  /**
   * The next edge on from this one when it isn't linked: another box's edge lined up end to
   * end (either way round), starting within a small gap and at about the same height.
   */
  private continuationOf(edge: GrindEdge, travelDir: THREE.Vector3, overflow: number): { edge: GrindEdge; travel: 1 | -1; s: number } | null {
    const end = travelDir.dot(edge.dir) > 0 ? edge.b : edge.a;
    const flat = new THREE.Vector3(travelDir.x, 0, travelDir.z).normalize();
    let best: { edge: GrindEdge; travel: 1 | -1; s: number; gap: number } | null = null;
    for (const hit of this.world.grinds.within(end, CONTINUE_GAP + 0.2)) {
      const e = hit.edge;
      if (e === edge) continue;
      const along = new THREE.Vector3(e.dir.x, 0, e.dir.z).normalize().dot(flat);
      if (Math.abs(along) < 0.95 || Math.abs(hit.above) > 0.12) continue;
      // Lined up: the end we came off sits on its line, not off to the side of it.
      const eDir = new THREE.Vector3(e.dir.x, 0, e.dir.z).normalize();
      const off = end.clone().sub(e.a);
      if (Math.abs(off.x * eDir.z - off.z * eDir.x) > 0.12) continue;
      const travel: 1 | -1 = along > 0 ? 1 : -1;
      // It has to carry on ahead: its near end is right where we came off, not back behind us (a
      // tight curve's own earlier piece lines up nearly as well, and must never pull you back onto it).
      const start = travel > 0 ? 0 : e.length;
      const near = travel > 0 ? e.a : e.b;
      const gap = Math.hypot(near.x - end.x, near.z - end.z);
      if (gap > CONTINUE_GAP || e === edge.prev || e === edge.next) continue;
      const s = THREE.MathUtils.clamp(start + travel * overflow, 0, e.length);
      if (!best || gap < best.gap) best = { edge: e, travel, s, gap };
    }
    return best;
  }

  /**
   * After coming off a grind you can't lock back onto the same edge, or one running right
   * alongside it (the far side of the box, the box next door), until you land: that's what
   * made you snap edge to edge. A real transfer, popping across to a parallel ledge further
   * over, still locks on, and so does popping out and coming back down on the same edge.
   */
  private edgeBlocked(edge: GrindEdge): boolean {
    const last = this.lastEdge;
    if (!last) return false;
    // Popped out and coming back down past the top of the hop: the same edge again is a combo.
    // (Not after popping off to one side of it: that's leaving it.)
    // Flown off a kink: the rail on past it is where you come back down.
    if (this.lastEdgeKink && edge !== last && this.lastLine.has(edge)) return false;
    // The rest of a line counts as the same edge: round a bowl's coping, the next piece along is
    // right there under you as you drop in.
    if (edge === last || this.lastLine.has(edge)) return this.lastEdgeAside || !(this.lastEdgeHop && this.vel.y < 0 && this.airTime > REGRIND_AIR);
    const lastDir = new THREE.Vector3(last.dir.x, 0, last.dir.z).normalize();
    const dir = new THREE.Vector3(edge.dir.x, 0, edge.dir.z).normalize();
    if (Math.abs(dir.dot(lastDir)) < 0.9) return false;
    // Sideways distance from the last edge's line to this one's middle.
    const mid = edge.a.clone().add(edge.b).multiplyScalar(0.5).sub(last.a);
    const beside = Math.abs(mid.x * lastDir.z - mid.z * lastDir.x);
    // Lined up end to end is carrying on, not beside it.
    if (beside < 0.05) return false;
    return beside < (this.lastEdgeHop ? SIBLING_HOP : SIBLING_DROP);
  }

  /**
   * Leaning in an angled grind. Toward the ledge pinches: the angle opens up to the
   * maximum and holds. Away from it the board straightens, and once it's nearly straight it
   * slips into the straight grind on that truck.
   */
  private pinch(gr: GrindState, steer: number, right: THREE.Vector3, dt: number, byTail = false): void {
    if (gr.name === 'Nosegrind' || gr.name === '5-0') {
      this.turnIn(gr, steer, right, dt, byTail);
      return;
    }
    const angled = ANGLED.has(gr.name);
    const unturn = TURNED_BACK[gr.name];
    if ((!angled && !unturn) || Math.abs(steer) < 0.15) {
      gr.turnHold = 0;
      gr.turnLock = 0;
      return;
    }
    // Leaning the way the nose points (the way you turned it in) pinches; the other way
    // straightens. For a crook or feeble that's toward the ledge top, for a smith away from it.
    const nose = Math.sign(this.forward.dot(right)) || 1;
    const pinching = steer * nose;
    // Just turned round into this grind and still leaning the way that did it: it holds here till you let go.
    if (gr.turnLock !== 0 && Math.sign(pinching) === gr.turnLock) return;
    // (A slide, turned either side of square, measures from the end leading the way you're rolling, so it turns smoothly through square.)
    const noseLeads = unturn ? gr.stance !== 'Fakie' && gr.stance !== 'Switch' : Math.abs(gr.boardAngle) < Math.PI / 2;
    const side = Math.sign(gr.boardAngle) || 1;
    let off = noseLeads ? Math.abs(gr.boardAngle) : Math.PI - Math.abs(gr.boardAngle);
    if (unturn) {
      // A nose or tailslide turned off square (held, not just balancing), either way, comes round
      // into the crook or smith on that truck: the nose leading or trailing, it's still the one end
      // across the edge, on the truck by it.
      if (Math.abs(pinching) < TURN_IN_STEER) return;
      off = THREE.MathUtils.clamp(off + pinching * PINCH_RATE * dt, 0, Math.PI);
      gr.boardAngle = side * (noseLeads ? off : Math.PI - off);
      if (Math.abs(off - Math.PI / 2) > Math.PI / 2 - SLIDE_TURN_BACK) {
        this.turnGrind(gr, unturn);
        gr.turnLock = Math.sign(pinching);
      }
      return;
    }
    // Held pinched all the way in (a firm lean, for TURN_ON_HOLD), it keeps turning, like Skater XL's
    // triggers: a crook (or willy) round into a noseslide, a smith (or suski) into a tailslide.
    const turnOn = TURNED_ON[gr.name];
    gr.turnHold = turnOn && pinching >= TURN_ON_STEER && off >= ANGLED_GRIND_MAX - 0.01 ? gr.turnHold + dt : 0;
    const cap = turnOn && gr.turnHold >= TURN_ON_HOLD ? Math.PI / 2 : ANGLED_GRIND_MAX;
    off = Math.min(Math.max(cap, off), off + pinching * PINCH_RATE * dt);
    if (turnOn && off >= SLIDE_TURN_ON) {
      gr.boardAngle = side * (noseLeads ? off : Math.PI - off);
      this.turnGrind(gr, turnOn);
      gr.turnLock = Math.sign(pinching);
      return;
    }
    if (off < PINCH_SLIP) {
      // Straightened out: it's a straight grind on the truck you were on now.
      const straight: GrindName = FRONT_ANGLED.has(gr.name) ? 'Nosegrind' : '5-0';
      gr.name = straight;
      gr.base = straight;
      gr.boardAngle = noseLeads ? 0 : Math.PI;
      gr.sinceChange = 0;
      gr.entry = this.score.add(this.slideLabel(straight), 150);
      return;
    }
    gr.boardAngle = side * (noseLeads ? off : Math.PI - off);
  }

  /** Turned round on the edge into another grind (see pinch): it's that one now, gliding onto its part of the board. */
  private turnGrind(gr: GrindState, name: GrindName): void {
    gr.name = name;
    gr.base = name;
    gr.turnHold = 0;
    gr.sinceChange = 0;
    gr.entry = this.score.add(this.slideLabel(name), 150);
    this.glideToGrind();
  }

  /**
   * On one truck, leaning (left stick sideways or the triggers) swings the board round on it,
   * like Skater XL: a nosegrind turns into a crooked grind (on a ledge, only with the nose
   * going over the top), a 5-0 into a smith (the nose turning down off the ledge; on a rail,
   * turned the other way, a feeble). Short of
   * that it swings back straight when you let go; once it's angled, pinch (above) takes over.
   * `right` is to the right of travel, and steering right turns the grinding end right. `byTail`:
   * it's the back stick shifting the back truck across, so a nosegrind on a ledge can go either way,
   * the tail over the top an overcrook. Shifted off a 50-50 (GrindState.shifted) and let go
   * straight, it settles back onto both trucks.
   */
  private turnIn(gr: GrindState, steer: number, right: THREE.Vector3, dt: number, byTail = false): void {
    const noseLeads = Math.abs(gr.boardAngle) < Math.PI / 2;
    let off = noseLeads ? Math.abs(gr.boardAngle) : Math.PI - Math.abs(gr.boardAngle);
    // The end the board's already turned toward (right +1, left -1), if it's turned at all.
    const turned = off > 0.01 ? -Math.sign(Math.sin(gr.boardAngle)) : 0;
    const toward = Math.sign(steer);
    // Which side the ledge top is; nothing either side of a rail.
    const top = this.ledgeTop(pointOnEdge(gr.edge, gr.s), right);
    const crook = gr.name === 'Nosegrind';
    // On a ledge the dipped end has to go off the side, never down into the top: a crook turns
    // its nose over the top (the front truck's on the lip, the nose rides over it), a 5-0 turns
    // it off the ledge into a smith. On a rail either way goes: a 5-0 into a smith or a feeble.
    // (On a ledge a nosegrind only turns into a crook over its top: off the drop side, the nose would
    // dip down past it. A rail turns either way: a crook, or turned back, an overcrook.)
    const allowed = top === 0 || (crook && byTail) || toward === (crook ? top : -top);
    if (Math.abs(steer) < TURN_IN_STEER || !allowed || (turned !== 0 && turned !== toward)) {
      // Not leaning into it: swing back straight.
      off = Math.max(0, off - TURN_BACK_RATE * dt);
      const side = turned || 1;
      gr.boardAngle = off === 0 ? (noseLeads ? 0 : Math.PI) : -side * (noseLeads ? off : Math.PI - off);
      if (off === 0 && gr.shifted && Math.abs(steer) < TURN_IN_STEER) {
        gr.shifted = false;
        this.turnGrind(gr, '50-50');
      }
      return;
    }
    off += Math.abs(steer) * PINCH_RATE * dt;
    gr.boardAngle = -toward * (noseLeads ? off : Math.PI - off);
    if (off >= ANGLED_GRIND_MIN) {
      const over = gr.over ? Math.sign(gr.over.dot(right)) : 0;
      // On the nose truck: turned over the edge (the ledge's top, or a rail's far side) a crook, the
      // other way (the tail over) an overcrook.
      const far = top !== 0 ? top : over;
      const angled: GrindName = crook ? (far === 0 || toward === far ? 'Crooked Grind' : 'Overcrook') : over !== 0 && toward === over ? 'Feeble Grind' : 'Smith Grind';
      gr.shifted = false;
      gr.name = angled;
      gr.base = angled;
      gr.sinceChange = 0;
      gr.entry = this.score.add(this.slideLabel(angled), 150);
    }
  }

  /**
   * Off a stall, `lean` (along `side`: -1 or 1, 0 when it tipped off by itself) the way you come
   * off. Off a coping into the ramp (leant that way, or tipped) you drop back in, the board swinging
   * round to ride back down the wall; anywhere else you step off that side.
   */
  private offStall(gr: GrindState, side: THREE.Vector3, lean: number): void {
    const deck = gr.edge.kind === 'coping' ? this.ledgeTop(pointOnEdge(gr.edge, gr.s), side) : 0;
    const way = lean !== 0 ? lean : deck !== 0 ? -deck : Math.sign(gr.balance || 1);
    this.leaveGrind();
    if (deck !== 0 && way === -deck) {
      this.vel.copy(side).multiplyScalar(way * DROP_IN_SPEED).setY(-0.5);
      this.offVert(true, Math.PI / 2, false);
      return;
    }
    this.vel.copy(side).multiplyScalar(way * 1.2).setY(0.5);
  }

  private leaveGrind(hop = false): void {
    // No grinding the same edge (or one right beside it) again until you've landed.
    this.lastEdgeHop = hop;
    this.lastEdgeAside = false;
    this.lastEdgeKink = false;
    if (this.grind) {
      this.lastEdge = this.grind.edge;
      this.lastLine = lineOf(this.grind.edge);
    }
    this.grind = null;
    this.edgeCooldown = 0.15;
    this.pos.y += 0.03;
    this.enterAir();
  }

  // ---------------------------------------------------------------- bail

  bail(reason: string): void {
    if (this.mode === 'bail') return;
    this.score.bail(reason);
    this.mode = 'bail';
    this.bailTime = 0;
    this.trick = null;
    this.grind = null;
    this.wall = null;
    this.grab = null;
    this.grabBase = null;
    this.feet.reset();
    this.bailSpin.set(this.random() * 6 - 3, this.random() * 4 - 2, this.random() * 6 - 3);
  }

  private stepBail(dt: number): void {
    this.bailTime += dt;
    this.vel.y -= TUNING.gravity * dt;
    const from = this.pos.clone();
    const to = from.clone().addScaledVector(this.vel, dt);
    const wall = this.world.collide(from, to, RADIUS);
    if (wall) this.vel.addScaledVector(wall.normal, Math.max(0, -this.vel.dot(wall.normal)) * 1.3);
    const g = this.world.groundAt(to.x, to.z, from.y, this.ground);
    if (to.y <= g.height) {
      to.y = g.height;
      this.vel.addScaledVector(g.normal, -Math.min(0, this.vel.dot(g.normal)));
      const s = this.vel.length();
      if (s > 0) this.vel.multiplyScalar(Math.max(0, s - 6 * dt) / s);
    }
    this.pos.copy(to);
    if (this.bailTime > 1.6) {
      const surface = this.world.surfaceAt(this.pos.x, this.pos.z);
      if (surface === 'water' || surface === 'fall' || this.pos.y < this.world.terrain.height(this.pos.x, this.pos.z) - 30) this.respawnSafe();
      else this.respawnAt(this.pos, this.forward.lengthSq() > 0 ? this.forward : this.world.spawnHeading);
    }
  }

  private keepInBounds(): void {
    const b = this.world.bounds;
    const x = Math.max(b.minX, Math.min(b.maxX, this.pos.x));
    const z = Math.max(b.minZ, Math.min(b.maxZ, this.pos.z));
    if (x !== this.pos.x) this.vel.x = 0;
    if (z !== this.pos.z) this.vel.z = 0;
    this.pos.x = x;
    this.pos.z = z;
  }
}

