import { BLUNT_ACROSS, type BoardPart, type GrindName } from './tricks';

/**
 * Snowboard grinds, kept apart from the skateboard's (see grindFromContact): a snowboard has
 * no trucks to hang a smith, crooked or feeble on, and rides rails and boxes as snowboarders
 * do. Its whole menu is the noseblunt, blunt, 5-0 (tail press), nosegrind (nose press),
 * tailslide, noseslide and the front and backside boardslide.
 */
export const SNOW_GRINDS: ReadonlySet<GrindName> = new Set(['Nosebluntslide', 'Bluntslide', '5-0', 'Nosegrind', 'Tailslide', 'Noseslide', 'Boardslide']);

/** Below this far across the edge (degrees) the board rides along it; at or past it, across it. */
const SNOW_ACROSS = 45;

/**
 * The grind a snowboard locks into, from how it meets the edge.
 * @param part  Part of the board touching the edge.
 * @param angle Unsigned angle between the board and the edge, 0..π/2.
 * @param noseCrossed The nose went over the edge (rather than the tail).
 * @param lean  An end pressed: -1 the tail, 1 the nose.
 * @param canBlunt There's somewhere for a blunt to sit (a rail, or a ledge top past the edge).
 * @param jammed An end pressed all the way in (-1 the tail, 1 the nose).
 * @param boned Coming down boned: the end over the edge jams into a blunt.
 */
export function snowGrindFromContact(part: BoardPart, angle: number, noseCrossed: boolean, lean: number, canBlunt: boolean, jammed: -1 | 0 | 1, boned: boolean): GrindName {
  const deg = (angle * 180) / Math.PI;
  const nose = part === 'nose' || part === 'front';
  if (deg >= SNOW_ACROSS) {
    if (canBlunt && deg >= BLUNT_ACROSS) {
      if (boned) return noseCrossed ? 'Nosebluntslide' : 'Bluntslide';
      if (!noseCrossed && jammed < 0) return 'Bluntslide';
      if (noseCrossed && jammed > 0) return 'Nosebluntslide';
    }
    if (Math.abs(lean) > 0.5) return noseCrossed ? 'Noseslide' : 'Tailslide';
    if (part === 'nose' && noseCrossed) return 'Noseslide';
    if (part === 'tail' && !noseCrossed) return 'Tailslide';
    // Either end over, it's a boardslide (frontside or backside: see Skater's grindLabel).
    return 'Boardslide';
  }
  // Along the edge: pressing the tail or the nose, whichever you lean on, else whichever end landed.
  if (lean < -0.5) return '5-0';
  if (lean > 0.5) return 'Nosegrind';
  return nose ? 'Nosegrind' : '5-0';
}

/**
 * Changing grind mid-grind on a snowboard by pressing an end: rocking between the 5-0 and the
 * nosegrind along the edge, and across it, with no trucks in the way, a boardslide shifts onto
 * the tail or nose and back. (Jamming a tail or noseslide into a blunt is in Skater.)
 */
export function snowGrindWithLean(base: GrindName, lean: number): GrindName {
  if (base === '5-0' || base === 'Nosegrind') return lean < -0.5 ? '5-0' : lean > 0.5 ? 'Nosegrind' : base;
  if (base === 'Boardslide' || base === 'Noseslide' || base === 'Tailslide') return lean < -0.5 ? 'Tailslide' : lean > 0.5 ? 'Noseslide' : base;
  return base;
}
