/**
 * Which foot is forward. Regular: left foot forward. Goofy: right foot forward.
 * Picked in Settings → RIDE only (the controller's Back button opens the settings), and
 * remembered with your preferences, so a signed-in account carries it (see net/cloud.ts PREFS).
 */
export type Stance = 'regular' | 'goofy';

/**
 * A fresh key since goofy came back as a setting: the old one ('sunset-sk8-stance') could hold a
 * goofy picked by a stray Back press before it was switched off, so everyone starts regular.
 */
export const STANCE_KEY = 'bitboard.stance';

function load(): Stance {
  try {
    return localStorage.getItem(STANCE_KEY) === 'goofy' ? 'goofy' : 'regular';
  } catch {
    return 'regular';
  }
}

let current: Stance = typeof localStorage === 'undefined' ? 'regular' : load();

export function getStance(): Stance {
  return current;
}

export function setStance(stance: Stance): void {
  current = stance;
  try {
    localStorage.setItem(STANCE_KEY, stance);
  } catch {
    // Storage unavailable: the stance still applies for this session.
  }
}
