import type { GrabName } from './tricks';
import type { Stick } from './feet';
import type { PopGesture } from './gesture';
import { inputHeld, keyCodes, padButton, type KeyAction, type PadAction } from './bindings';
import { KeyboardTricks } from './keyboardTricks';
import { FlickIt, flickItGrab } from './flickIt';
import { StickLock } from './stickLock';
import type { PadScheme } from './settings';
import { getStance, type Stance } from './stance';
import type { TouchControls, TouchFrame } from './touch';

export type { Stance };

/** One frame of player input, from a gamepad and/or the keyboard. Stick Y is up-positive. */
export interface InputFrame {
  /** Turn on the ground, spin in the air, balance on grinds: -1 left, 1 right. */
  lx: number;
  /** Leaning on an end in a grind (Q/E): -1 tail, 1 nose. */
  ly: number;
  /**
   * Controller sticks as feet, named for regular stance: `front` is the left stick, `back` the
   * right. A goofy skater swaps them (see Skater.ownFeet), so each stick stays its own foot.
   */
  feet: { front: Stick; back: Stick };
  push: boolean;
  pushPressed: boolean;
  brake: boolean;
  grab: GrabName | null;
  /**
   * Snowboarding on the snow, keyboard: butter, pressing onto the tail (-1, K) or the nose (1, I).
   * (On a controller: a light press of the front-foot stick up for the nose, the back-foot stick down for the tail; see Skater.) The same keys grab in the air.
   */
  butter?: -1 | 0 | 1;
  resetPressed: boolean;
  newMapPressed: boolean;
  helpPressed: boolean;
  pixelUpPressed: boolean;
  pixelDownPressed: boolean;
  /** A pop from the keyboard trick keys this frame, used instead of right-stick flicks. */
  keyGesture: PopGesture | null;
  /** Space held: crouching for a keyboard pop. */
  crouch: boolean;
  /** Flip key down: -1 kickflip (Q), 1 heelflip (E). A press in the air flips the board once. */
  flipHold: -1 | 0 | 1;
  /** Shove key down: -1 backside (S), 1 frontside (W). A press in the air shoves a half turn. */
  shoveHold: -1 | 0 | 1;
  /** The impossible key (T) pressed this frame: in the air, the board wraps round the popping foot. */
  wrapPressed?: boolean;
  /** Menu navigation, edge-triggered. */
  menuUp: boolean;
  menuDown: boolean;
  menuConfirm: boolean;
  levelsPressed: boolean;
  /** P: the tuning sliders. */
  tuningPressed: boolean;
  /** The controller's Back button: the settings (where the stance and the controller's scheme are picked). */
  settingsPressed?: boolean;
  /**
   * The controller is on the SKATE. scheme (see flickIt.ts): its pops come in `keyGesture`, the
   * crouch while it's wound up in `crouch`, and `feet.back` is the right stick as it is, for the
   * skater to read as SKATE. does (manuals, grinds: see Skater.flickItFeet), not as feet.
   */
  flickIt?: boolean;
  /** SKATE. scheme: the left stick pulled down to one side, a powerslide (or revert) kicking the nose that way. */
  slide?: -1 | 0 | 1;
  /** Grinding: hop off to the left (-1) or right (1). Stick click on the controller, Z/C on the keyboard. */
  bumpOut: -1 | 0 | 1;
  /** Keyboard, in the air after the flip: shift the board 90° (-1 Z, 1 C) and tweak/bone it (X). */
  shift: number;
  tweak: number;
  /** SKATE. scheme, holding a grab: the left stick up or down, a frontflip (+) or a backflip (-). */
  airFlip?: number;
  /**
   * Going for a no comply as you pop: S held on the keyboard, the left stick pulled straight down on
   * SKATE. (SKATER XL reads it off the front-foot stick itself: see Skater.plantFor.)
   */
  noComply?: boolean;
  /**
   * Held mid-kickflip or heelflip, the board's caught upside down for a darkslide: B on a controller
   * (the brake), Shift on the keyboard (S is a shove-it in the air).
   */
  catchDark?: boolean;
  /** Both hands going for the board (both bumpers, both triggers, J and L, both thumbs): mid-grind, a Double Grab. */
  grabBoth?: boolean;
  /** SKATE. scheme, holding a grab: the other trigger squeezed tweaks it, toward the toes (+) or, with R toward the heels, the heels (-). */
  grabTweak?: number;
  source: 'gamepad' | 'keyboard';
  /**
   * The feet are thumbs on a phone this frame (see touch.ts): the snowboard goes easy on them
   * (no butters or flip pre-leans from a resting thumb drifting). Never set by a keyboard or pad.
   */
  touch?: boolean;
  /**
   * On foot: which way to go (left stick, or WASD/arrows), up-positive, not mirrored for
   * stance; sprinting, the default (hold Shift to walk; the stick's tilt sets the pace); getting off or back on the
   * board (F, or Y on the controller). Absent in frames made up by tests.
   */
  move?: Stick;
  /** In no clip mode, -1 sinks .. 1 rises: the triggers or right stick, Space and Shift, the right thumb. */
  rise?: number;
  /** In no clip mode, -1 turns left .. 1 right: the right stick sideways, the right thumb. */
  look?: number;
  run?: boolean;
  boardPressed?: boolean;
  /**
   * The session marker (X on the controller, B on the keyboard): a tap goes back to it, rolling
   * the way you were, and a hold sets it where you are (see main.ts). `marker` is the same button
   * held. `resetPressed` (Y, R) is REWIND, to a second before the last trick.
   */
  markerPressed?: boolean;
  marker?: boolean;
  /** Esc, or Start on the controller: the pause menu (or closes whatever is open). */
  pausePressed?: boolean;
  /**
   * Wearing the wizard hat: casts a spell (1 on the keyboard, D-pad up on the controller); held,
   * it opens the spellbook (see wizard/caster.ts).
   */
  castPressed?: boolean;
  cast?: boolean;
  /** Wearing the JETPACK: boost held, in the air (2 on the keyboard, L3 on the controller: see jetpack.ts). */
  jet?: boolean;
  /** Menus: left and right (arrows, A/D, the D-pad) and back (B on the controller). */
  menuLeft?: boolean;
  menuRight?: boolean;
  menuBack?: boolean;
}

const NO_FEET = { front: { x: 0, y: 0 }, back: { x: 0, y: 0 } };

const DEADZONE = 0.18;

function deadzone(x: number, y: number): [number, number] {
  const m = Math.hypot(x, y);
  if (m < DEADZONE) return [0, 0];
  const scale = Math.min(1, (m - DEADZONE) / (1 - DEADZONE)) / m;
  return [x * scale, y * scale];
}

const bigger = (a: Stick, b: Stick): Stick => (Math.hypot(a.x, a.y) >= Math.hypot(b.x, b.y) ? a : b);

/**
 * Turning and spinning with thumbs, which have no triggers: the left thumb steered sideways
 * while the right one holds the ollie loaded winds the shoulders up (the pop then spins that
 * way), and both thumbs pushed the same way turns, or spins in the air. One thumb on its own
 * still carves on the ground and shifts the board in the air, like a stick.
 */
export function touchTurn(feet: { front: Stick; back: Stick }): { lx: number; both: boolean } {
  const { front, back } = feet;
  if (Math.abs(front.x) > 0.3 && Math.abs(back.x) > 0.3 && Math.sign(front.x) === Math.sign(back.x)) {
    return { lx: Math.max(-1, Math.min(1, (front.x + back.x) / 1.4)), both: true };
  }
  if (back.y < -0.5 && Math.abs(back.x) < 0.5 && Math.abs(front.x) > 0.2) return { lx: front.x, both: false };
  return { lx: 0, both: false };
}

/**
 * Adds the phone's touch controls to a frame from the other devices: the thumbs are the
 * controller's foot sticks, so touch reads as a controller (the skater then takes its tricks
 * from the sticks). A stick on a real controller still works alongside.
 */
export function withTouch(f: InputFrame, t: TouchFrame): InputFrame {
  const touching = t.feet.front.x || t.feet.front.y || t.feet.back.x || t.feet.back.y || t.lx || t.push || t.brake || t.grab;
  const turn = touchTurn(t.feet);
  // Both thumbs pushed the same way is a turn (a spin in the air), not the feet shifting the board.
  const tf = turn.both ? { front: { x: 0, y: t.feet.front.y }, back: { x: 0, y: t.feet.back.y } } : t.feet;
  const feet = { front: bigger(tf.front, f.feet.front), back: bigger(tf.back, f.feet.back) };
  return {
    ...f,
    lx: [t.lx, turn.lx, f.lx].reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0),
    feet,
    push: f.push || t.push,
    pushPressed: f.pushPressed || t.pushPressed,
    brake: f.brake || t.brake,
    grab: t.grab ?? f.grab,
    grabBoth: t.grabBoth || f.grabBoth,
    catchDark: f.catchDark,
    bumpOut: t.bumpOut || f.bumpOut,
    resetPressed: f.resetPressed || t.resetPressed,
    markerPressed: t.markerPressed || f.markerPressed,
    marker: t.marker || f.marker,
    boardPressed: f.boardPressed || t.boardPressed,
    jet: f.jet || t.jet,
    pausePressed: f.pausePressed || t.pausePressed,
    source: touching ? 'gamepad' : f.source,
    touch: !!touching,
    // On foot, the front-foot thumb walks; in no clip mode the other rises and sinks.
    move: bigger(t.feet.front, f.move ?? { x: 0, y: 0 }),
    rise: Math.abs(t.feet.back.y) > Math.abs(f.rise ?? 0) ? t.feet.back.y : f.rise,
    look: Math.abs(t.feet.back.x) > Math.abs(f.look ?? 0) ? t.feet.back.x : f.look,
    run: touching ? true : f.run,
  };
}

/** -1..1. */
const clampUnit = (v: number) => Math.max(-1, Math.min(1, v));

/** Nothing pressed, nothing held. */
export function idleFrame(): InputFrame {
  return {
    lx: 0,
    ly: 0,
    feet: NO_FEET,
    push: false,
    pushPressed: false,
    brake: false,
    grab: null,
    butter: 0,
    resetPressed: false,
    newMapPressed: false,
    helpPressed: false,
    pixelUpPressed: false,
    pixelDownPressed: false,
    keyGesture: null,
    crouch: false,
    flipHold: 0,
    shoveHold: 0,
    menuUp: false,
    menuDown: false,
    menuConfirm: false,
    levelsPressed: false,
    tuningPressed: false,
    bumpOut: 0,
    shift: 0,
    tweak: 0,
    source: 'keyboard',
    move: { x: 0, y: 0 },
    rise: 0,
    look: 0,
    run: true,
  };
}

export class Input {
  private keys = new Set<string>();
  /** Keys pressed since the last read, so a tap shorter than a frame still registers. */
  private tapped = new Set<string>();
  private padPrevious: boolean[] = [];
  /** The left stick in menus: which way it was last pushed, and when it next repeats (ms). */
  private stickMenu: 'U' | 'D' | 'L' | 'R' | null = null;
  private stickMenuNext = 0;
  private keyboardTricks = new KeyboardTricks();
  gamepadName: string | null = null;
  /** The on-screen phone controls, once a finger has touched the game (see touch.ts). */
  touch: TouchControls | null = null;
  /** Which foot is forward; decides which stick pops and which flicks. Picked in the settings. */
  get stance(): Stance {
    return getStance();
  }
  /**
   * How the controller skates this frame (see Settings.padScheme), set by the game each frame: on
   * a snowboard, off the board, or with a phone's thumbs in use it's always SKATER XL's.
   */
  padScheme: PadScheme = 'xl';
  private flickIt = new FlickIt();
  /** SKATE.'s left stick while grabbing: it spins or flips, one or the other a push (see StickLock). */
  private grabLeft = new StickLock();
  /** When the controller was last read (s), for the flick-it reader's timing. */
  private padAt: number | null = null;

  constructor(target: Window) {
    target.addEventListener('keydown', (e) => {
      // Typing in a text box (pasting a tuning setup) isn't riding; Esc still closes it.
      if ((e.target as HTMLElement | null)?.closest?.('textarea, input[type="text"]') && e.code !== 'Escape') return;
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
      if (!e.repeat) this.tapped.add(e.code);
      this.keys.add(e.code);
    });
    target.addEventListener('keyup', (e) => this.keys.delete(e.code));
    target.addEventListener('blur', () => {
      this.keys.clear();
      this.tapped.clear();
    });
  }

  private key(code: string): boolean {
    return this.keys.has(code) || this.tapped.has(code);
  }

  private pressed(code: string): boolean {
    return this.tapped.has(code);
  }

  read(): InputFrame {
    const pad = this.activePad();
    // The controls screen is open (it reads keys and buttons itself): nothing reaches the game,
    // and the pad's edges stay current so closing it doesn't fire a press.
    if (inputHeld()) {
      if (pad) this.readPad(pad, 'xl');
      this.tapped.clear();
      this.keys.clear();
      return idleFrame();
    }
    const keys = this.readKeyboard();
    const typing = this.keys.size > 0 || this.tapped.size > 0;
    this.tapped.clear();
    const touch = this.touch?.used ? this.touch.read() : null;
    // A phone's thumbs are feet sticks: a controller alongside them keeps to its foot sticks too.
    if (touch) return withTouch(pad ? this.merge(this.readPad(pad, 'xl'), keys, typing) : keys, touch);
    if (!pad) return keys;
    return this.merge(this.readPad(pad, this.padScheme), keys, typing);
  }

  private merge(p: InputFrame, keys: InputFrame, typing: boolean): InputFrame {
    // Both work at once: whichever device is being used wins per axis, buttons combine.
    const pick = (a: number, b: number) => (Math.abs(a) >= Math.abs(b) ? a : b);
    return {
      lx: pick(p.lx, keys.lx),
      ly: pick(p.ly, keys.ly),
      feet: p.feet,
      push: p.push || keys.push,
      pushPressed: p.pushPressed || keys.pushPressed,
      brake: p.brake || keys.brake,
      grab: p.grab ?? keys.grab,
      grabBoth: p.grabBoth || keys.grabBoth,
      catchDark: p.catchDark || keys.catchDark || p.brake,
      butter: p.butter || keys.butter,
      resetPressed: p.resetPressed || keys.resetPressed,
      newMapPressed: p.newMapPressed || keys.newMapPressed,
      helpPressed: p.helpPressed || keys.helpPressed,
      pixelUpPressed: p.pixelUpPressed || keys.pixelUpPressed,
      pixelDownPressed: p.pixelDownPressed || keys.pixelDownPressed,
      keyGesture: keys.keyGesture ?? p.keyGesture,
      crouch: keys.crouch || p.crouch,
      flipHold: keys.flipHold,
      shoveHold: keys.shoveHold,
      menuUp: p.menuUp || keys.menuUp,
      menuDown: p.menuDown || keys.menuDown,
      menuConfirm: p.menuConfirm || keys.menuConfirm,
      menuLeft: p.menuLeft || keys.menuLeft,
      menuRight: p.menuRight || keys.menuRight,
      menuBack: p.menuBack || keys.menuBack,
      levelsPressed: keys.levelsPressed,
      tuningPressed: keys.tuningPressed,
      settingsPressed: p.settingsPressed,
      flickIt: p.flickIt,
      slide: p.slide,
      bumpOut: p.bumpOut || keys.bumpOut,
      shift: keys.shift,
      tweak: keys.tweak,
      source: typing ? 'keyboard' : 'gamepad',
      move: Math.hypot(p.move!.x, p.move!.y) >= Math.hypot(keys.move!.x, keys.move!.y) ? p.move : keys.move,
      rise: Math.abs(p.rise ?? 0) >= Math.abs(keys.rise ?? 0) ? p.rise : keys.rise,
      look: p.look,
      // Whichever device is in use decides the pace (the pad always sprints; Shift walks).
      run: typing ? keys.run : p.run,
      boardPressed: p.boardPressed || keys.boardPressed,
      markerPressed: p.markerPressed || keys.markerPressed,
      marker: p.marker || keys.marker,
      pausePressed: p.pausePressed || keys.pausePressed,
      castPressed: p.castPressed || keys.castPressed,
      cast: p.cast || keys.cast,
      jet: p.jet || keys.jet,
    };
  }

  private activePad(): Gamepad | null {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const pad of pads) {
      if (pad && pad.connected && pad.mapping === 'standard') {
        this.gamepadName = pad.id;
        return pad;
      }
    }
    for (const pad of pads) {
      if (pad && pad.connected) {
        this.gamepadName = pad.id;
        return pad;
      }
    }
    this.gamepadName = null;
    return null;
  }

  /**
   * Controller, Skater XL style: each stick is a foot. Regular stance: right stick
   * is the back foot (hold down, release to ollie; scoop for shove-its), left stick
   * the front foot (flick left kickflip, right heelflip). Triggers and the sticks turn,
   * a stick pulled partway down in a grind leans on that end, A pushes, B brakes, bumpers grab. Like
   * Skate 3, X sets a session marker and Y takes you back to it (or resets, with none set);
   * D-pad down gets off or back on the board (rarely wanted, so off the face buttons).
   * Back opens the settings. Like Skater XL each stick is a foot, so goofy (right foot forward)
   * pops with the left stick and flicks the right, a kickflip toward the heels (right on
   * screen). The skater does the swap (Skater.ownFeet); the frame keeps the sticks as they are.
   */
  /**
   * A menu step from the left stick: pushed firmly one way it steps that way once, then (held)
   * again after a moment and then steadily, like holding a D-pad direction; back near the
   * middle it resets.
   */
  private stickMenuStep(x: number, y: number): 'U' | 'D' | 'L' | 'R' | null {
    const m = Math.hypot(x, y);
    if (m < 0.5) {
      this.stickMenu = null;
      return null;
    }
    if (m < 0.75 && this.stickMenu === null) return null;
    const dir = Math.abs(x) > Math.abs(y) ? (x > 0 ? 'R' : 'L') : y > 0 ? 'U' : 'D';
    const now = performance.now();
    if (dir !== this.stickMenu) {
      this.stickMenu = dir;
      this.stickMenuNext = now + 400;
      return dir;
    }
    if (now < this.stickMenuNext) return null;
    this.stickMenuNext = now + 140;
    return dir;
  }

  private readPad(pad: Gamepad, scheme: PadScheme): InputFrame {
    const b = (i: number) => {
      const button = pad.buttons[i];
      return !!button && (button.pressed || button.value > 0.5);
    };
    const value = (i: number) => pad.buttons[i]?.value ?? 0;
    const edge = (i: number) => b(i) && !this.padPrevious[i];
    // The game's buttons as the player has them bound (see bindings.ts); the menus keep the
    // D-pad, A and B whatever's bound, so they can always be worked.
    const held = (a: PadAction) => b(padButton(a));
    const hit = (a: PadAction) => edge(padButton(a));
    // A trigger squeezes partway; anything else bound to turning is all or nothing.
    const squeeze = (a: PadAction) => Math.max(0, Math.max(value(padButton(a)), held(a) ? 1 : 0));
    const [lsx, lsy] = deadzone(pad.axes[0] ?? 0, -(pad.axes[1] ?? 0));
    const [rsx, rsy] = deadzone(pad.axes[2] ?? 0, -(pad.axes[3] ?? 0));
    const now = performance.now() / 1000;
    const dt = this.padAt === null ? 0 : Math.min(0.1, now - this.padAt);
    this.padAt = now;
    const feet = { front: { x: lsx, y: lsy }, back: { x: rsx, y: rsy } };
    // The left stick moves round menus like the D-pad: a push is a step, held it repeats.
    const step = this.stickMenuStep(lsx, lsy);
    const turn = squeeze('turnRight') - squeeze('turnLeft');
    const frame: InputFrame = {
      lx: Math.abs(turn) > 0.05 ? turn : 0,
      // Nose and tail grinds come from the foot sticks (see Skater), not buttons.
      ly: 0,
      feet,
      push: held('push'),
      pushPressed: hit('push'),
      brake: held('brake'),
      grab: held('grabIndy') ? 'Indy' : held('grabMelon') ? 'Melon' : null,
      grabBoth: held('grabIndy') && held('grabMelon'),
      resetPressed: hit('reset'),
      markerPressed: hit('marker'),
      marker: held('marker'),
      newMapPressed: false,
      // Start pauses; the trick list is in the pause menu.
      helpPressed: false,
      pixelUpPressed: hit('pixelUp'),
      pixelDownPressed: hit('pixelDown'),
      keyGesture: null,
      crouch: false,
      flipHold: 0,
      shoveHold: 0,
      menuUp: edge(12) || step === 'U',
      menuDown: edge(13) || step === 'D',
      menuConfirm: edge(0),
      menuLeft: edge(14) || step === 'L',
      menuRight: edge(15) || step === 'R',
      menuBack: edge(1),
      levelsPressed: false,
      tuningPressed: false,
      settingsPressed: hit('settings'),
      bumpOut: hit('hopLeft') ? -1 : hit('hopRight') ? 1 : 0,
      // The controller shifts and tweaks with the foot sticks; the skater reads them directly.
      shift: 0,
      tweak: 0,
      source: 'gamepad',
      move: { x: lsx, y: lsy },
      rise: clampUnit(turn + rsy),
      // Sideways turns; a little sideways while pushing up or down to rise doesn't.
      look: Math.abs(rsx) > 0.15 ? rsx : 0,
      // Sprint by default: how far the stick is pushed sets the pace.
      run: true,
      boardPressed: hit('board'),
      pausePressed: edge(9),
      castPressed: hit('cast'),
      cast: held('cast'),
      // L3 is HOP OUT LEFT in a grind; in the air it fires the jetpack.
      jet: held('hopLeft'),
    };
    this.padPrevious = pad.buttons.map((button) => button.pressed || button.value > 0.5);
    if (scheme !== 'skate') {
      this.flickIt.reset();
      return frame;
    }
    return this.skateLayout(frame, value(6), value(7), dt);
  }

  /**
   * The SKATE. scheme, EA skate.'s layout: the left stick steers (spins in the air, leans in a
   * grind), pulled down to one side it powerslides; the right stick does every trick by flick-it
   * (see flickIt.ts) and, held, manuals and picks the grind; the triggers grab, the right stick
   * picking where. Everything else (A push, B brake, the markers, D-pad, stick clicks) is as bound.
   */
  private skateLayout(frame: InputFrame, lt: number, rt: number, dt: number): InputFrame {
    const goofy = getStance() === 'goofy';
    const { front: left, back: right } = frame.feet;
    const grab = flickItGrab(lt, rt, right, goofy);
    // Holding a grab, the stick is picking it: no flicks.
    if (grab) this.flickIt.reset();
    // The other trigger squeezed too tweaks the grab: toward the toes, or the heels with R pushed
    // toward them. L up or down throws a frontflip or backflip.
    const across = goofy ? -right.x : right.x;
    const grabTweak = grab && Math.min(lt, rt) > 0.5 ? (across < -0.5 ? -1 : 1) : 0;
    const pop = grab ? null : this.flickIt.update(right, dt, goofy);
    const winding = this.flickIt.winding;
    if (!grab) this.grabLeft.reset();
    const air = grab ? this.grabLeft.read(left.x, left.y) : left;
    return {
      ...frame,
      lx: air.x,
      // Wound up off the nose: the nose end set up to pop (see Skater.updateSetup).
      ly: winding === 'nollie' ? 1 : 0,
      feet: { front: { x: 0, y: 0 }, back: right },
      grab,
      airFlip: grab ? air.y : 0,
      noComply: left.y < -0.6 && Math.abs(left.x) <= 0.45,
      grabBoth: Math.min(lt, rt) > 0.5,
      grabTweak,
      keyGesture: pop,
      crouch: winding !== null,
      flickIt: true,
      slide: left.y < -0.6 && Math.abs(left.x) > 0.45 ? (Math.sign(left.x) as -1 | 1) : 0,
    };
  }

  /**
   * Keyboard scheme, as bound in Settings → CONTROLS (the defaults here). Ground: W push, S
   * brake, A/D turn, Space ollie (hold to pop higher), (tap Q while crouched to kickflip off the
   * pop), Q/E lean on the tail or nose in a grind. Air: A/D spin, tap Q/E to kickflip/heelflip
   * and W/S to shove-it. J/L/I/K grab. The arrows, Enter and Backspace always work the menus.
   */
  private readKeyboard(): InputFrame {
    const axis = (neg: boolean, pos: boolean) => (pos ? 1 : 0) - (neg ? 1 : 0);
    const held = (a: KeyAction) => keyCodes(a).some((c) => this.key(c));
    const hit = (a: KeyAction) => keyCodes(a).some((c) => this.pressed(c));
    let grab: InputFrame['grab'] = null;
    // A hand and the end it reaches for: the back hand (J) up to the nose (I) a Crail, the front
    // hand (L) back to the tail (K) a Seatbelt; both hands, the back one between the legs, a Roast Beef.
    if (held('grabIndy') && held('grabNose')) grab = 'Crail';
    else if (held('grabMelon') && held('grabTail')) grab = 'Seatbelt';
    else if (held('grabIndy') && held('grabMelon')) grab = 'Roast Beef';
    else if (held('grabIndy')) grab = 'Indy';
    else if (held('grabMelon')) grab = 'Melon';
    else if (held('grabNose')) grab = 'Nose Grab';
    else if (held('grabTail')) grab = 'Tail Grab';
    else if (held('grabMethod')) grab = 'Method';
    else if (held('grabStalefish')) grab = 'Stalefish';
    else if (held('grabMute')) grab = 'Mute';
    const tail = held('kickflip');
    const nose = held('heelflip');
    const forward = held('push');
    const back = held('brake');
    const left = held('left');
    const right = held('right');
    const pressing = held('press');
    const crouch = held('ollie');
    const keyGesture = this.keyboardTricks.update({ crouch, nose, tail }, performance.now() / 1000);
    return {
      lx: axis(left, right),
      // Shift presses the end all the way in: a tail or noseslide stands up into a blunt.
      ly: axis(tail, nose) * (pressing ? 1 : 0.7),
      feet: NO_FEET,
      push: forward,
      pushPressed: hit('push'),
      brake: back,
      grab,
      grabBoth: held('grabIndy') && held('grabMelon'),
      noComply: held('brake'),
      catchDark: pressing,
      butter: held('grabNose') ? 1 : held('grabTail') ? -1 : 0,
      resetPressed: hit('reset'),
      newMapPressed: hit('newMap'),
      // The trick list is in Settings and the pause menu (Esc), not on a key.
      helpPressed: false,
      pixelUpPressed: hit('pixelUp'),
      pixelDownPressed: hit('pixelDown'),
      keyGesture,
      crouch: this.keyboardTricks.crouching,
      flipHold: tail === nose ? 0 : tail ? -1 : 1,
      shoveHold: forward === back ? 0 : back ? -1 : 1,
      wrapPressed: hit('impossible'),
      menuUp: this.pressed('ArrowUp') || hit('push'),
      menuDown: this.pressed('ArrowDown') || hit('brake'),
      menuConfirm: this.pressed('Enter') || this.pressed('NumpadEnter'),
      menuLeft: this.pressed('ArrowLeft') || hit('left'),
      menuRight: this.pressed('ArrowRight') || hit('right'),
      menuBack: this.pressed('Backspace'),
      levelsPressed: hit('levels'),
      tuningPressed: hit('tuning'),
      bumpOut: hit('shiftLeft') ? -1 : hit('shiftRight') ? 1 : 0,
      shift: (held('shiftRight') ? 1 : 0) - (held('shiftLeft') ? 1 : 0),
      tweak: held('tweak') ? 1 : 0,
      source: 'keyboard',
      move: { x: axis(left, right), y: axis(back, forward) },
      rise: axis(pressing || tail, crouch || nose),
      // Sprint by default; hold Shift to walk.
      run: !pressing,
      boardPressed: hit('board'),
      markerPressed: hit('marker'),
      marker: held('marker'),
      pausePressed: this.pressed('Escape'),
      castPressed: hit('cast'),
      cast: held('cast'),
      jet: held('jet'),
    };
  }
}
