import type { PopGesture } from './gesture';

export interface OllieKeys {
  /** Space. */
  crouch: boolean;
  /** E: popping while it's held is a nollie. */
  nose: boolean;
  /** Q: pressed while crouched, the pop is a kickflip. */
  tail: boolean;
}

/** E counts if it was held this recently, since quick taps often let go of it first. */
const NOSE_GRACE = 0.15;
/** Q pressed this soon before Space still counts as pressed with it. */
const TAIL_LEAD = 0.15;

/**
 * Keyboard ollie: hold Space to crouch, let go to pop. The longer it's held
 * (up to the charge limit), the higher the pop. Tap Q while crouched to kickflip
 * off the pop; otherwise flips and shove-its are tapped in the air.
 */
export class KeyboardTricks {
  private wasCrouching = false;
  private crouchStart: number | null = null;
  private noseAt = -Infinity;
  private wasTail = false;
  private tailPressedAt = -Infinity;

  get crouching(): boolean {
    return this.crouchStart !== null;
  }

  update(keys: OllieKeys, now: number): PopGesture | null {
    if (keys.nose) this.noseAt = now;
    if (keys.tail && !this.wasTail) this.tailPressedAt = now;
    this.wasTail = keys.tail;
    const pressed = keys.crouch && !this.wasCrouching;
    const released = !keys.crouch && this.wasCrouching;
    this.wasCrouching = keys.crouch;
    if (pressed) this.crouchStart = now;
    if (!released || this.crouchStart === null) return null;
    const preload = now - this.crouchStart;
    const kickflip = this.tailPressedAt >= this.crouchStart - TAIL_LEAD;
    this.crouchStart = null;
    const nollie = now - this.noseAt <= NOSE_GRACE;
    return { type: 'pop', family: nollie ? 'nollie' : 'ollie', flip: kickflip ? -1 : 0, shoveSide: 0, shoveCount: 0, preload };
  }
}
