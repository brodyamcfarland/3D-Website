/**
 * Which key or controller button does what, changeable in Settings → CONTROLS (see
 * controlsMenu.ts) and kept for next time. Input reads every key and button through here.
 *
 * Fixed, so the menus can always be worked: Esc (and Start) pause, the arrows and Enter move
 * round menus, and on a controller the D-pad, A and B do too. The sticks are always the feet.
 */

export type KeyAction =
  | 'push'
  | 'brake'
  | 'left'
  | 'right'
  | 'ollie'
  | 'kickflip'
  | 'heelflip'
  | 'shiftLeft'
  | 'shiftRight'
  | 'tweak'
  | 'impossible'
  | 'press'
  | 'grabIndy'
  | 'grabMelon'
  | 'grabNose'
  | 'grabTail'
  | 'grabMethod'
  | 'grabStalefish'
  | 'grabMute'
  | 'reset'
  | 'marker'
  | 'board'
  | 'cast'
  | 'jet'
  | 'levels'
  | 'newMap'
  | 'tuning'
  | 'pixelUp'
  | 'pixelDown';

export type PadAction =
  | 'push'
  | 'brake'
  | 'turnLeft'
  | 'turnRight'
  | 'grabMelon'
  | 'grabIndy'
  | 'hopLeft'
  | 'hopRight'
  | 'marker'
  | 'reset'
  | 'board'
  | 'cast'
  | 'settings'
  | 'pixelDown'
  | 'pixelUp';

export interface KeyBinding {
  id: KeyAction;
  section: string;
  label: string;
  keys: string[];
}

export interface PadBinding {
  id: PadAction;
  section: string;
  label: string;
  button: number;
}

export const KEY_ACTIONS: readonly KeyBinding[] = [
  { id: 'push', section: 'RIDE', label: 'PUSH · SHOVE FRONTSIDE', keys: ['KeyW', 'ArrowUp'] },
  { id: 'brake', section: 'RIDE', label: 'BRAKE · SHOVE BACKSIDE', keys: ['KeyS', 'ArrowDown'] },
  { id: 'left', section: 'RIDE', label: 'TURN / SPIN LEFT', keys: ['KeyA', 'ArrowLeft'] },
  { id: 'right', section: 'RIDE', label: 'TURN / SPIN RIGHT', keys: ['KeyD', 'ArrowRight'] },
  { id: 'ollie', section: 'RIDE', label: 'CROUCH · OLLIE', keys: ['Space'] },
  { id: 'press', section: 'RIDE', label: 'PRESS HARD (BLUNTS) · WALK', keys: ['ShiftLeft', 'ShiftRight'] },
  { id: 'kickflip', section: 'TRICKS', label: 'KICKFLIP · TAIL', keys: ['KeyQ'] },
  { id: 'heelflip', section: 'TRICKS', label: 'HEELFLIP · NOSE', keys: ['KeyE'] },
  { id: 'shiftLeft', section: 'TRICKS', label: 'SHIFT LEFT · HOP OUT LEFT', keys: ['KeyZ'] },
  { id: 'shiftRight', section: 'TRICKS', label: 'SHIFT RIGHT · HOP OUT RIGHT', keys: ['KeyC'] },
  { id: 'tweak', section: 'TRICKS', label: 'TWEAK · BONE', keys: ['KeyX'] },
  { id: 'impossible', section: 'TRICKS', label: 'IMPOSSIBLE (IN THE AIR)', keys: ['KeyT'] },
  { id: 'grabIndy', section: 'GRABS', label: 'INDY', keys: ['KeyJ'] },
  { id: 'grabMelon', section: 'GRABS', label: 'MELON', keys: ['KeyL'] },
  { id: 'grabNose', section: 'GRABS', label: 'NOSE GRAB · BUTTER NOSE', keys: ['KeyI'] },
  { id: 'grabTail', section: 'GRABS', label: 'TAIL GRAB · BUTTER TAIL', keys: ['KeyK'] },
  { id: 'grabMethod', section: 'GRABS', label: 'METHOD', keys: ['KeyY'] },
  { id: 'grabStalefish', section: 'GRABS', label: 'STALEFISH', keys: ['KeyO'] },
  { id: 'grabMute', section: 'GRABS', label: 'MUTE', keys: ['KeyG'] },
  { id: 'marker', section: 'SESSION', label: 'TAP: TO MARKER · HOLD: SET IT · BLAST (PVE)', keys: ['KeyB'] },
  { id: 'reset', section: 'SESSION', label: 'REWIND BEFORE LAST TRICK · BLINK (PVE)', keys: ['KeyR'] },
  { id: 'board', section: 'SESSION', label: 'OFF / ON THE BOARD', keys: ['KeyF'] },
  { id: 'cast', section: 'SESSION', label: 'CAST SPELL (WIZARD HAT)', keys: ['Digit1', 'Numpad1'] },
  { id: 'jet', section: 'SESSION', label: 'JETPACK BOOST (IN THE AIR)', keys: ['Digit2', 'Numpad2'] },
  { id: 'levels', section: 'GAME', label: 'LEVELS', keys: ['KeyM'] },
  { id: 'newMap', section: 'GAME', label: 'NEW MAP', keys: ['KeyN'] },
  { id: 'tuning', section: 'GAME', label: 'TUNING', keys: ['KeyP'] },
  { id: 'pixelDown', section: 'GAME', label: 'PIXELS SMALLER', keys: ['BracketLeft'] },
  { id: 'pixelUp', section: 'GAME', label: 'PIXELS BIGGER', keys: ['BracketRight'] },
];

export const PAD_ACTIONS: readonly PadBinding[] = [
  { id: 'push', section: 'RIDE', label: 'PUSH', button: 0 },
  { id: 'brake', section: 'RIDE', label: 'BRAKE', button: 1 },
  { id: 'turnLeft', section: 'RIDE', label: 'TURN / SPIN LEFT', button: 6 },
  { id: 'turnRight', section: 'RIDE', label: 'TURN / SPIN RIGHT', button: 7 },
  { id: 'grabMelon', section: 'TRICKS', label: 'GRAB (FRONT HAND)', button: 4 },
  { id: 'grabIndy', section: 'TRICKS', label: 'GRAB (BACK HAND)', button: 5 },
  { id: 'hopLeft', section: 'TRICKS', label: 'HOP OUT LEFT · JETPACK (AIR)', button: 10 },
  { id: 'hopRight', section: 'TRICKS', label: 'HOP OUT RIGHT', button: 11 },
  { id: 'marker', section: 'SESSION', label: 'TAP: TO MARKER · HOLD: SET IT · BLAST (PVE)', button: 2 },
  { id: 'reset', section: 'SESSION', label: 'REWIND BEFORE LAST TRICK · BLINK (PVE)', button: 3 },
  { id: 'board', section: 'SESSION', label: 'OFF / ON THE BOARD', button: 13 },
  { id: 'cast', section: 'SESSION', label: 'CAST SPELL (WIZARD HAT)', button: 12 },
  { id: 'settings', section: 'GAME', label: 'SETTINGS', button: 8 },
  { id: 'pixelDown', section: 'GAME', label: 'PIXELS SMALLER', button: 14 },
  { id: 'pixelUp', section: 'GAME', label: 'PIXELS BIGGER', button: 15 },
];

/** Standard-layout button names (Xbox letters, as the rest of the game shows them). */
export const PAD_NAMES = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'BACK', 'START', 'L3', 'R3', 'D-PAD ↑', 'D-PAD ↓', 'D-PAD LEFT', 'D-PAD RIGHT', 'HOME'];

/** Can't be bound: Esc pauses and cancels a rebind. */
export const RESERVED_KEYS = new Set(['Escape']);
/** Can't be bound: Start pauses, Home belongs to the system. */
export const RESERVED_BUTTONS = new Set([9, 16]);

const STORE = 'sk8bit.bindings';

interface Saved {
  keys?: Partial<Record<KeyAction, string[]>>;
  pad?: Partial<Record<PadAction, number>>;
}

const keyDefaults = new Map(KEY_ACTIONS.map((a) => [a.id, a.keys]));
const padDefaults = new Map(PAD_ACTIONS.map((a) => [a.id, a.button]));
const keys = new Map<KeyAction, string[]>();
const pad = new Map<PadAction, number>();

function load(): void {
  keys.clear();
  pad.clear();
  let saved: Saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(STORE) ?? '{}') as Saved;
  } catch {
    // Storage unavailable or junk: the defaults.
  }
  for (const a of KEY_ACTIONS) {
    const s = saved.keys?.[a.id];
    keys.set(a.id, Array.isArray(s) && s.length && s.every((c) => typeof c === 'string' && !RESERVED_KEYS.has(c)) ? [...s] : [...a.keys]);
  }
  for (const a of PAD_ACTIONS) {
    const s = saved.pad?.[a.id];
    pad.set(a.id, typeof s === 'number' && Number.isInteger(s) && s >= 0 && s < 32 && !RESERVED_BUTTONS.has(s) ? s : a.button);
  }
}
load();

function save(): void {
  const out: Saved = { keys: {}, pad: {} };
  for (const [id, codes] of keys) if (codes.join() !== keyDefaults.get(id)!.join()) out.keys![id] = codes;
  for (const [id, button] of pad) if (button !== padDefaults.get(id)) out.pad![id] = button;
  try {
    localStorage.setItem(STORE, JSON.stringify(out));
  } catch {
    // It applies for this session.
  }
}

/** The key codes (KeyboardEvent.code) that do this. */
export function keyCodes(action: KeyAction): readonly string[] {
  return keys.get(action)!;
}

/** The controller button (standard layout index) that does this. */
export function padButton(action: PadAction): number {
  return pad.get(action)!;
}

/**
 * Binds a key. Whatever else had that key gets this action's old key instead (a swap), so
 * nothing is left with no key and no key does two things.
 */
export function setKey(action: KeyAction, code: string): void {
  if (RESERVED_KEYS.has(code)) return;
  const old = keys.get(action)!;
  for (const [other, codes] of keys) {
    if (other === action || !codes.includes(code)) continue;
    const left = codes.filter((c) => c !== code);
    keys.set(other, left.length ? left : [old.find((c) => c !== code) ?? old[0]]);
  }
  keys.set(action, [code]);
  save();
}

/** Binds a button; whatever had it gets this action's old button (a swap). */
export function setPadButton(action: PadAction, button: number): void {
  if (RESERVED_BUTTONS.has(button)) return;
  const old = pad.get(action)!;
  for (const [other, b] of pad) if (other !== action && b === button) pad.set(other, old);
  pad.set(action, button);
  save();
}

export function resetKeys(): void {
  for (const a of KEY_ACTIONS) keys.set(a.id, [...a.keys]);
  save();
}

export function resetPad(): void {
  for (const a of PAD_ACTIONS) pad.set(a.id, a.button);
  save();
}

/** Back to what's saved (for tests, after poking localStorage). */
export function reloadBindings(): void {
  load();
}

const KEY_NAMES: Record<string, string> = {
  Space: 'SPACE',
  ArrowUp: '↑',
  ArrowDown: '↓',
  // The pixel font has up and down arrows but no left and right ones.
  ArrowLeft: 'LEFT',
  ArrowRight: 'RIGHT',
  ShiftLeft: 'SHIFT',
  ShiftRight: 'R SHIFT',
  ControlLeft: 'CTRL',
  ControlRight: 'R CTRL',
  AltLeft: 'ALT',
  AltRight: 'R ALT',
  MetaLeft: 'META',
  MetaRight: 'R META',
  Enter: 'ENTER',
  NumpadEnter: 'NUM ENTER',
  Backspace: 'BKSP',
  Tab: 'TAB',
  CapsLock: 'CAPS',
  BracketLeft: '[',
  BracketRight: ']',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backslash: '\\',
  Minus: '-',
  Equal: '=',
  Backquote: '`',
};

/** A key code as shown on a key cap: "KeyQ" → "Q", "Digit1" → "1", "Space" → "SPACE". */
export function keyName(code: string): string {
  if (KEY_NAMES[code]) return KEY_NAMES[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return `NUM ${code.slice(6).toUpperCase()}`;
  return code.toUpperCase();
}

export function padName(button: number): string {
  return PAD_NAMES[button] ?? `BUTTON ${button}`;
}

/** The first key bound to an action, as shown on a key cap. */
export function keyLabel(action: KeyAction): string {
  return keyName(keyCodes(action)[0]);
}

export function padLabel(action: PadAction): string {
  return padName(padButton(action));
}

/**
 * A key cap from the built-in layout ("Q", "SPACE", "B"), as it's bound now: so the trick list
 * and hints written for the defaults show the player's own keys. Anything else is left as it is.
 */
export function rebindKeyLabel(label: string): string {
  for (const a of KEY_ACTIONS) if (keyName(a.keys[0]) === label) return keyLabel(a.id);
  return label;
}

/** The same for a controller button name written for the defaults ("X", "LB"). */
export function rebindPadLabel(label: string): string {
  for (const a of PAD_ACTIONS) if (padName(a.button) === label) return padLabel(a.id);
  return label;
}

/** While the controls screen is open, the game ignores every key and button (see Input.read). */
let holding = false;
export function holdInput(on: boolean): void {
  holding = on;
}
export function inputHeld(): boolean {
  return holding;
}
