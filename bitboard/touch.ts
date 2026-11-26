import type { GrabName } from './tricks';
import type { Stick } from './feet';
import { icon } from './icons';

/**
 * Phone controls: the controller, on glass. Each half of the screen is a floating stick, a foot
 * like the controller's sticks (left the front foot, right the back foot): wherever a thumb
 * lands is that stick's centre, and dragging from there tilts it. So an ollie is the back thumb
 * pulled down and let go (or flicked up), a kickflip the front thumb flicked left, a manual the
 * back thumb held partway down, and rolling with a thumb held sideways carves. Thumbs turn and
 * spin too (see touchTurn in input.ts), and so do the round spin buttons in the bottom corners
 * (the controller's triggers): held, they turn on the ground, wind up a loaded ollie and spin
 * you in the air.
 *
 * Kept to a few small, faint buttons out at the edges: pause and full screen in the top
 * corners, FLY under full screen (no clip mode; LAND to get back on the board), the session
 * marker's flag (tapped, back to it; held, it sets one) and REWIND under FLY, round PUSH above
 * spin left, and round STOP and GRAB beside spin right. Flying, the left thumb flies you about,
 * the right one rises, sinks and turns, and the riding buttons go.
 * A quick tap on the right half pushes too; a double tap on either half hops out of a grind to
 * that side (the stick clicks).
 */

/** How far a thumb drags from where it landed to tilt the stick all the way (CSS px). */
const RADIUS = 56;
/** Moved less than this and let go quickly: a tap, not a stick (px, s). */
const TAP_MOVE = 12;
const TAP_TIME = 0.25;
/** Two taps this close together on one half: a double tap (s). */
const DOUBLE_TAP = 0.3;
/** Tilt under this reads as centred, like a controller's deadzone. */
const DEADZONE = 0.12;
/**
 * A thumb moving this fast is flicking (px/ms), not steering: the stick goes straight to full
 * tilt that way, as a controller stick would snap, since a swipe on glass takes a little longer
 * to cover the ring than a stick takes to hit its rim. It stays snapped until the thumb comes
 * back towards the centre or lifts.
 */
const SNAP_SPEED = 0.8;
/** ...once it's this far out, so a fast jiggle near the centre doesn't count (px). */
const SNAP_FROM = 16;

export interface TouchFrame {
  feet: { front: Stick; back: Stick };
  /** Held spin buttons: -1 left, 1 right. */
  lx: number;
  push: boolean;
  pushPressed: boolean;
  brake: boolean;
  grab: GrabName | null;
  grabBoth?: boolean;
  bumpOut: -1 | 0 | 1;
  resetPressed: boolean;
  /** The marker button: tapped, and held (moving a marker already set takes a hold). */
  markerPressed: boolean;
  marker: boolean;
  boardPressed: boolean;
  /** The JETPACK's boost, held. */
  jet?: boolean;
  pausePressed: boolean;
}

type Side = 'front' | 'back';

interface Thumb {
  side: Side;
  /** Where the stick's centre is, and where the thumb is now. */
  cx: number;
  cy: number;
  x: number;
  y: number;
  /** Furthest it's moved from where it landed, and when it landed, for telling taps. */
  moved: number;
  downAt: number;
  /** When the last move came, and whether the thumb has flicked (see SNAP_SPEED). */
  movedAt: number;
  snapped: boolean;
  ring: HTMLElement;
  nub: HTMLElement;
}

const BUTTONS: { id: string; label: string; place: string }[] = [
  // The menu (settings, replay, the trick list) behind the classic gear.
  { id: 'pause', label: icon('gear'), place: 'tl' },
  { id: 'full', label: '[ ]', place: 'tr' },
  // Into no clip mode and back on the board (see toggleBoard in main.ts).
  { id: 'board', label: 'FLY', place: 'fly' },
  // The session marker (tap to go back to it, hold to set it), and REWIND to before the last trick.
  { id: 'marker', label: icon('flag'), place: 'marker' },
  { id: 'reset', label: icon('rewind'), place: 'reset' },
  { id: 'push', label: 'PUSH', place: 'push' },
  { id: 'spinL', label: icon('spin', true), place: 'spinl' },
  { id: 'spinR', label: icon('spin'), place: 'spinr' },
  { id: 'grabR', label: 'GRAB', place: 'grab' },
  // The JETPACK's boost, held in the air (only while it's worn: see set jetpack).
  { id: 'jet', label: 'JET', place: 'jet' },
  { id: 'brake', label: icon('foot'), place: 'stop' },
];

/** True on phones and tablets: the main pointer is a finger. */
export function isTouchDevice(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
}

export class TouchControls {
  private el: HTMLElement;
  private thumbs = new Map<number, Thumb>();
  /** Buttons held, by id, and which pointer holds each. */
  private held = new Map<number, string>();
  private presses = new Set<string>();
  private pushTaps = 0;
  private lastTap: Record<Side, number> = { front: -Infinity, back: -Infinity };
  private bump: -1 | 0 | 1 = 0;
  private shown = false;
  /** Whether a finger has ever touched the game, so it only reads touches once there are some. */
  used = false;
  /** The FULL button on a phone that can't go full screen (iPhone): explain what to do instead. */
  onNoFullscreen: () => void = () => {};

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'touch';
    this.el.hidden = true;
    for (const b of BUTTONS) {
      const button = document.createElement('div');
      button.className = `touch-button touch-${b.place}`;
      button.dataset.touch = b.id;
      // Our own labels and icons only.
      button.innerHTML = b.label;
      this.el.append(button);
    }
    parent.append(this.el);
    this.el.addEventListener('pointerdown', (e) => this.down(e));
    this.el.addEventListener('pointermove', (e) => this.move(e));
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) this.el.addEventListener(type, (e) => this.up(e));
    // No long-press menu, text selection or scroll bounce while riding.
    this.el.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('touchstart', () => (this.used = true), { passive: true, once: true });
  }

  /** Flying in no clip mode: the board button says LAND, and the riding buttons hide. */
  set flying(on: boolean) {
    if (this.el.classList.contains('flying') === on) return;
    this.el.classList.toggle('flying', on);
    const button = this.el.querySelector<HTMLElement>('[data-touch="board"]');
    if (button) button.textContent = on ? 'LAND' : 'FLY';
  }

  /** Wearing the JETPACK: its JET button shows. */
  set jetpack(on: boolean) {
    this.el.classList.toggle('jet', on);
  }

  /** Snowboarding: PUSH goes (there's no pushing on snow). */
  set snowboard(on: boolean) {
    this.el.classList.toggle('snow', on);
  }

  /** Shows the controls while riding (hidden in menus, which are tapped instead). */
  set visible(on: boolean) {
    if (on === this.shown) return;
    this.shown = on;
    this.el.hidden = !on;
    // Lets the HUD make room for the buttons.
    document.body.classList.toggle('touch-riding', on);
    if (!on) this.release();
  }

  private now(): number {
    return performance.now() / 1000;
  }

  private down(e: PointerEvent): void {
    e.preventDefault();
    this.used = true;
    this.el.setPointerCapture?.(e.pointerId);
    const id = (e.target as HTMLElement).closest<HTMLElement>('[data-touch]')?.dataset.touch;
    if (id) {
      this.held.set(e.pointerId, id);
      this.presses.add(id);
      this.el.querySelector(`[data-touch="${id}"]`)?.classList.add('held');
      return;
    }
    const side: Side = e.clientX < window.innerWidth / 2 ? 'front' : 'back';
    // One thumb per foot: a second finger on the same half takes over from the first.
    for (const [pid, t] of this.thumbs) if (t.side === side) this.drop(pid);
    const ring = document.createElement('div');
    ring.className = 'touch-ring';
    const nub = document.createElement('div');
    nub.className = 'touch-nub';
    ring.append(nub);
    this.el.append(ring);
    const thumb: Thumb = { side, cx: e.clientX, cy: e.clientY, x: e.clientX, y: e.clientY, moved: 0, downAt: this.now(), movedAt: e.timeStamp, snapped: false, ring, nub };
    this.thumbs.set(e.pointerId, thumb);
    this.draw(thumb);
  }

  private move(e: PointerEvent): void {
    const t = this.thumbs.get(e.pointerId);
    if (!t) return;
    const step = Math.hypot(e.clientX - t.x, e.clientY - t.y);
    const speed = step / Math.max(1, e.timeStamp - t.movedAt);
    t.movedAt = e.timeStamp;
    t.x = e.clientX;
    t.y = e.clientY;
    const dx = t.x - t.cx;
    const dy = t.y - t.cy;
    const d = Math.hypot(dx, dy);
    if (d > SNAP_FROM && speed > SNAP_SPEED) t.snapped = true;
    else if (d < RADIUS * 0.35) t.snapped = false;
    t.moved = Math.max(t.moved, d);
    // Dragged past the edge, the centre follows the thumb, so turning back the other way
    // responds at once instead of first having to come all the way back.
    if (d > RADIUS) {
      t.cx = t.x - (dx / d) * RADIUS;
      t.cy = t.y - (dy / d) * RADIUS;
    }
    this.draw(t);
  }

  private up(e: PointerEvent): void {
    const button = this.held.get(e.pointerId);
    if (button) {
      this.held.delete(e.pointerId);
      // Full screen has to be asked for in the tap itself (on letting go), not a frame later.
      if (button === 'full' && e.type === 'pointerup') {
        if (fullscreenSupported()) void toggleFullscreen();
        else this.onNoFullscreen();
      }
      if (![...this.held.values()].includes(button)) this.el.querySelector(`[data-touch="${button}"]`)?.classList.remove('held');
      return;
    }
    const t = this.thumbs.get(e.pointerId);
    if (!t) return;
    const now = this.now();
    if (t.moved < TAP_MOVE && now - t.downAt < TAP_TIME) {
      if (now - this.lastTap[t.side] < DOUBLE_TAP) {
        this.bump = t.side === 'front' ? -1 : 1;
        this.lastTap[t.side] = -Infinity;
      } else {
        this.lastTap[t.side] = now;
        if (t.side === 'back') this.pushTaps++;
      }
    }
    this.drop(e.pointerId);
  }

  private drop(pointerId: number): void {
    this.thumbs.get(pointerId)?.ring.remove();
    this.thumbs.delete(pointerId);
  }

  private release(): void {
    for (const pid of [...this.thumbs.keys()]) this.drop(pid);
    this.held.clear();
    for (const b of this.el.querySelectorAll('.held')) b.classList.remove('held');
  }

  private draw(t: Thumb): void {
    t.ring.style.transform = `translate(${t.cx - RADIUS}px, ${t.cy - RADIUS}px)`;
    t.nub.style.transform = `translate(${t.x - t.cx}px, ${t.y - t.cy}px)`;
  }

  private stick(side: Side): Stick {
    for (const t of this.thumbs.values()) {
      if (t.side !== side) continue;
      const x = (t.x - t.cx) / RADIUS;
      // Screen y is down; stick y is up-positive.
      const y = -(t.y - t.cy) / RADIUS;
      const m = Math.hypot(x, y);
      if (t.snapped) return { x: x / m, y: y / m };
      if (m < DEADZONE) return { x: 0, y: 0 };
      const scale = Math.min(1, (m - DEADZONE) / (1 - DEADZONE)) / m;
      return { x: x * scale, y: y * scale };
    }
    return { x: 0, y: 0 };
  }

  /** This frame's touch input; one-shot presses are cleared by reading them. */
  read(): TouchFrame {
    const holding = new Set(this.held.values());
    const pressed = (id: string) => this.presses.has(id);
    const on = (id: string) => holding.has(id) || pressed(id);
    const frame: TouchFrame = {
      feet: { front: this.stick('front'), back: this.stick('back') },
      lx: (on('spinR') ? 1 : 0) - (on('spinL') ? 1 : 0),
      push: this.pushTaps > 0 || on('push'),
      pushPressed: this.pushTaps > 0 || pressed('push'),
      brake: on('brake'),
      grab: on('grabR') ? 'Indy' : on('grabL') ? 'Melon' : null,
      grabBoth: on('grabR') && on('grabL'),
      bumpOut: this.bump,
      resetPressed: pressed('reset'),
      markerPressed: pressed('marker'),
      marker: on('marker'),
      boardPressed: pressed('board'),
      jet: on('jet'),
      pausePressed: pressed('pause'),
    };
    this.presses.clear();
    this.pushTaps = 0;
    this.bump = 0;
    return frame;
  }
}

/** Whether this browser lets the page go full screen (not iPhones, where Safari won't). */
export function fullscreenSupported(): boolean {
  return !!document.documentElement.requestFullscreen && document.fullscreenEnabled;
}

/** Full screen on or off (either way up). Must be called from a tap. */
export async function toggleFullscreen(): Promise<void> {
  if (document.fullscreenElement) return void (await document.exitFullscreen().catch(() => {}));
  await document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
}

/**
 * iPhones can't go full screen from a web page; added to the home screen, the game opens
 * without the browser bars. A popup over everything that says how (tap anywhere to close).
 */
export function showFullscreenHelp(): void {
  if (document.querySelector('.fs-help')) return;
  const help = document.createElement('div');
  help.className = 'fs-help';
  help.innerHTML = `<div class="panel">
    <h2>PLAY FULL SCREEN</h2>
    <p>iPhone browsers can't go full screen, but the home screen can:</p>
    <ol>
      <li>Tap <b>Share</b> (the square with the arrow) in Safari's toolbar</li>
      <li>Tap <b>Add to Home Screen</b></li>
      <li>Open <b>BITBOARD</b> from your home screen</li>
    </ol>
    <button class="option selected">GOT IT</button>
  </div>`;
  help.addEventListener('click', () => help.remove());
  document.body.append(help);
}
