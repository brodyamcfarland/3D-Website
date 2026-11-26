/**
 * Bluntslides and nosebluntslides, as in real skating and Skater XL: the board goes right over
 * the edge, both trucks past it, and the end left behind hooks back over it, a tail or noseslide
 * from the far side. The board stands up steeply over the far side, the other end high.
 *
 * On a ledge or coping that end's wheels sit on the top just past the lip, the underside of its
 * kick hooked over the lip and the tip hanging down the face you came up; pressing in stands it
 * up further still.
 *
 * On a rail the kick hooks over it: the rail sits snug in the notch between the kick's
 * underside and the outside of that end's wheels, and the board pivots about it.
 */

/** The deck and trucks, in the board's own frame: x toward the nose, y up from the bottom of the wheels. */
export const BOARD = {
  length: 0.95,
  /** Where the nose and tail start to kick up, from the centre, and how steeply. */
  kickStart: 0.33,
  kickSlope: 0.55,
  truckX: 0.27,
  wheelY: 0.04,
  wheelRadius: 0.04,
  /** Underside of the deck, and the top of the grip, at the flat middle. */
  underside: 0.08,
  gripTop: 0.114,
  /** Height the board pitches and flips about. */
  pivot: 0.1,
};

/** A rail's radius (see RAIL_RADIUS in world/builder.ts): the grind line runs down its middle. */
export const RAIL_RADIUS = 0.04;

/** Height of the deck's underside at x along the board (the kicks included). */
export function undersideAt(x: number): number {
  return BOARD.underside + Math.max(0, Math.abs(x) - BOARD.kickStart) * BOARD.kickSlope;
}

/** How far a point in the board's frame (x toward the end, y up) is below the deck's underside there, kick included. */
function belowDeck(x: number, y: number): number {
  const kick = Math.hypot(1, BOARD.kickSlope);
  // Square to the kick, or up to the flat middle (or its corner with the kick), whichever is nearer.
  const alongKick = (x - BOARD.kickStart + (y - BOARD.underside) * BOARD.kickSlope) / kick;
  if (alongKick > 0) return ((x - BOARD.kickStart) * BOARD.kickSlope - (y - BOARD.underside)) / kick;
  if (x <= BOARD.kickStart) return BOARD.underside - y;
  return Math.hypot(x - BOARD.kickStart, y - BOARD.underside);
}

/**
 * Where a rail's middle sits in the board's frame in a rail blunt (x toward that end): hooked
 * under the kick, touching its underside and the outside of that end's wheels.
 */
const RAIL_HOOK = (() => {
  const reach = BOARD.wheelRadius + RAIL_RADIUS;
  const at = (y: number) => ({ x: BOARD.truckX + Math.sqrt(reach * reach - (y - BOARD.wheelY) ** 2), y });
  // Round the outside of the wheel, up from level with its axle until the rail meets the kick.
  let lo = BOARD.wheelY;
  let hi = BOARD.wheelY + reach * 0.99;
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    const p = at(mid);
    if (belowDeck(p.x, p.y) > RAIL_RADIUS) lo = mid;
    else hi = mid;
  }
  return at((lo + hi) / 2);
})();

/** A point in the board's frame, pitched about the pivot (positive lifts the nose). */
export function pitched(x: number, y: number, pitch: number): { x: number; y: number } {
  const c = Math.cos(pitch);
  const s = Math.sin(pitch);
  const dy = y - BOARD.pivot;
  return { x: x * c - dy * s, y: BOARD.pivot + x * s + dy * c };
}

/**
 * How steep a blunt sits (radians up from level), from a light press to a full one (see
 * Skater.stepGrind): on a ledge never flatter than 70°, stood right up with the truck on the
 * top just past its lip, up to 85°, the board all but stood on end; on a rail anything from flat (the truck just
 * hooked over it) up to 85°.
 */
export const BLUNT_ANGLES = { rest: (70 * Math.PI) / 180, max: (85 * Math.PI) / 180 };
export const RAIL_BLUNT_ANGLES = { rest: 0, max: (85 * Math.PI) / 180 };
/** A nosebluntslide pressed all the way stands up this much of a bluntslide's steepest (85° to about 81°), never flatter than it rests. */
export const NOSEBLUNT_DEPTH = 0.95;

export interface BluntSeat {
  /** Where the edge (a ledge's lip, a rail's centre) sits along the board from its centre, horizontally. */
  edgeX: number;
  /** Height to lift the board's frame so it sits on the edge, which is at height 0. */
  boardY: number;
}

/**
 * Where the board sits on the edge in a blunt.
 * @param end   +1 the nose over the edge (nosebluntslide), -1 the tail (bluntslide).
 * @param pitch Board pitch, positive lifting the nose: positive for a bluntslide.
 * @param rail  On a rail, hooked round it by the truck rather than resting on a ledge top.
 */
export function bluntSeat(end: 1 | -1, pitch: number, rail = false): BluntSeat {
  if (rail) {
    const hook = pitched(end * RAIL_HOOK.x, RAIL_HOOK.y, pitch);
    return { edgeX: hook.x, boardY: -hook.y };
  }
  // Gone right over, the board stands up over the ledge's top (the other end high) with this end's
  // wheels on the top and its kick hooked back over the lip, the tip hanging down the face you
  // came up. The lip is where the kick's underside comes down to the top.
  const wheel = pitched(end * BOARD.truckX, BOARD.wheelY, pitch);
  const boardY = -(wheel.y - BOARD.wheelRadius);
  for (let x = BOARD.truckX; x <= BOARD.length / 2; x += 0.005) {
    const under = pitched(end * x, undersideAt(x), pitch);
    if (under.y + boardY <= 0) return { edgeX: under.x, boardY };
  }
  // Barely stood up yet (slamming in), the kick's still clear of the top: the lip's at its tip.
  return { edgeX: pitched(end * (BOARD.length / 2), undersideAt(BOARD.length / 2), pitch).x, boardY };
}
