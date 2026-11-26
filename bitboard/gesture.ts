/** Shared shapes for a pop and the trick it asks for, from any input device. */

export type Family = 'ollie' | 'nollie';
export type Side = -1 | 0 | 1;

export interface PopGesture {
  type: 'pop';
  family: Family;
  /** -1 kickflip side, +1 heelflip side, 0 no flip. */
  flip: Side;
  /** Shove-it direction: -1 backside, +1 frontside, 0 none. */
  shoveSide: Side;
  /** 0, 1 (180 shove) or 2 (360 shove). */
  shoveCount: 0 | 1 | 2;
  /** Seconds the pop was held down, for pop height. */
  preload: number;
  /** How long the flip it throws takes (see flickPace), when the gesture says how hard it was flicked; unset, a key tap's. */
  pace?: number;
}
