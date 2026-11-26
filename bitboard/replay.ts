import * as THREE from 'three';
import type { InputFrame } from './input';
import { keyTip, padTip } from './keyTip';

/**
 * Instant replay (pause menu, REPLAY): the last SECONDS of riding, played back with a free
 * camera. It records the rider as drawn, every part's place each frame (see `record`), rather
 * than the physics, so it plays back exactly, cloth, smoke and all, and costs next to nothing:
 * a few hundred parts, sixty times a second, and a few numbers besides (see ReplayChannel).
 * Playing back, it eases between the frames recorded, so slow motion stays smooth. What's
 * shaped fresh each frame rather than moved (the ghost sheet, the cape) is laid again over the
 * pose played (see onPose). Bails, and the trail's cubes, are noted as they happen and burst or
 * thrown again on the way past.
 *
 * Controls: play or pause (A, Enter, Space), scrub (left stick, triggers, A/D; the arrows
 * step), speed (D-pad or arrows up and down), orbit the camera (right stick, or drag), zoom
 * (hold LB/RB or J/L, the mouse wheel, or pinch), the pixel size (D-pad left and right, or [ ],
 * as while riding), and back to riding (B, Start, Esc). Everything's on the bar too, for a mouse
 * or a thumb.
 *
 * PHOTO (X, or P) saves the frame showing as a picture; SAVE CLIP (Y, or C) plays the trimmed
 * stretch again at normal speed, recording it, and saves the video at the end (see capture.ts).
 * The camera can still be swung round while it records. The trim: IN and OUT (L3 and R3, or I
 * and O) at the playhead, or the ends of the bright part of the bar dragged; VIEW (or Backspace)
 * clears it. The bar says what a clip will be (from, to, how long, what kind of file), and the
 * line under it the controls for what's in use, keys or a controller.
 */
/** A clip's shortest trim (s). */
const MIN_CLIP = 0.5;
/** A time on the replay's clock as the bar shows it: 0:04.2. */
function clockOf(seconds: number): string {
  const s = Math.max(0, seconds);
  return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
}

const RATE = 60;
const SECONDS = 20;
const CAPACITY = RATE * SECONDS;
/** Position, rotation, scale and visibility for each part. */
const STRIDE = 11;
/** The trail cubes kept (a throw's numbers each: see Trails.onThrow), and how long before the playhead one's still worth throwing (s). */
const THROWS = 4096;
const THROW = 11;
const THROW_RECENT = 0.5;

/** A number recorded with the parts each frame and eased between frames played back: how bent the snowboard is. */
export interface ReplayChannel {
  read(): number;
  write(value: number): void;
}
const SPEEDS = [0.1, 0.25, 0.5, 1, 2];
/** How close and how far the camera can be from the rider (m): never inside them, never so far they're a speck. */
const ZOOM = { min: 1.5, max: 8 };
/** Holding a zoom button: how much further in or out a second. */
const ZOOM_RATE = 1.8;

export class Replay {
  active = false;
  /** A bail bursting again on the way past (see Shatter.burst), and rewinding past one (clear it away). */
  onBail: (vel: THREE.Vector3) => void = () => {};
  onRewind: () => void = () => {};
  /** A trail cube thrown again on the way past (its numbers, as noted), and every one cleared away (rewinding past them, opening and leaving). */
  onThrow: (data: Float32Array) => void = () => {};
  onUnthrow: () => void = () => {};
  /**
   * The rider's just been posed (`time`, the replay's clock; none, back to the live pose): for
   * what's shaped fresh each frame rather than moved, the ghost sheet and the cape (see
   * SkaterModel.drapeAgain).
   */
  onPose: (time?: number) => void = () => {};
  /** PHOTO: take the next frame drawn. */
  onPhoto: () => void = () => {};
  /** CLIP: start recording (false if this browser can't), and stop it (saving it, `keep`). */
  onClipStart: () => boolean = () => false;
  onClipEnd: (keep: boolean) => void = () => {};
  /** Recording a clip. */
  private clipping = false;
  /** The clip's trim on the replay's clock (null: the replay's own start, or end). */
  private inAt: number | null = null;
  private outAt: number | null = null;
  /** What a saved clip is ('MP4', 'WEBM'), or null where clips can't be made here (see capture.ts). */
  clipFormat: string | null = null;
  /** What's in use, for the controls the hint line shows (see main.ts, as the HUD tells it). */
  device: 'keys' | 'pad' | 'touch' = 'keys';
  private tagEl: HTMLElement;
  /** A word on the tag for a moment ("PHOTO SAVED"), and till when (performance.now, ms). */
  private flashText = '';
  private flashUntil = 0;

  private parts: THREE.Object3D[] = [];
  private channels: ReplayChannel[] = [];
  /** Numbers in a frame: the parts', then the channels'. */
  private size = 0;
  private frames = new Float32Array(0);
  private times = new Float64Array(CAPACITY);
  private count = 0;
  private head = 0;
  private clock = 0;
  private sinceSample = Infinity;
  private bails: { time: number; vel: THREE.Vector3 }[] = [];
  private throwTimes = new Float64Array(THROWS);
  private throwData = new Float32Array(THROWS * THROW);
  private throwHead = 0;
  private throwCount = 0;
  private thrown = new Float32Array(THROW);
  /** The live pose from before the replay, put back after. */
  private live = new Float32Array(0);

  private t = 0;
  private playing = true;
  private speed = 3;
  private wasCrouch = false;
  private yaw = 0;
  private pitch = 0.3;
  private distance = 3.4;
  /** Where the zoom is heading; the camera eases there. */
  private zoomTo = 3.4;
  /** Changes the pixel size by a step (D-pad left and right, [ ], or the bar), returning the new size. */
  onPixel: (step: -1 | 1) => number = () => 0;
  private focus = new THREE.Vector3();
  private riderPos = new THREE.Vector3();

  private el: HTMLElement;
  private keepEl: HTMLElement;
  private headEl: HTMLElement;
  private inEl: HTMLElement;
  private outEl: HTMLElement;
  private nowEl: HTMLElement;
  private totalEl: HTMLElement;
  private speedEl: HTMLElement;
  private playEl: HTMLElement;
  private clipEl: HTMLElement;
  private untrimEl: HTMLElement;
  private exportEl: HTMLElement;
  private hintEl: HTMLElement;
  private drag: { x: number; y: number; id: number } | null = null;
  private pinch: { id: number; x: number; y: number }[] = [];
  private pinchFrom = 0;

  constructor(
    parent: HTMLElement,
    canvas: HTMLElement,
    /** Menu noises. */
    private noise: (kind: 'move' | 'select' | 'back' | 'open') => void = () => {},
    /** The pixel size now, shown on the bar. */
    private pixelSize: () => number = () => 0,
  ) {
    this.el = document.createElement('div');
    this.el.className = 'replay';
    this.el.innerHTML = `
      <div class="replay-tag">REPLAY</div>
      <div class="replay-panel">
        <div class="replay-timeline">
          <span class="replay-now"></span>
          <div class="replay-track">
            <div class="replay-keep"></div>
            <div class="replay-head"></div>
            <div class="replay-mark replay-in" data-mark="in" aria-label="Clip start"></div>
            <div class="replay-mark replay-out" data-mark="out" aria-label="Clip end"></div>
          </div>
          <span class="replay-total"></span>
        </div>
        <div class="replay-row">
          <div class="replay-group">
            <button class="replay-button" data-do="toIn" aria-label="To the clip's start">&#9646;&#9664;</button>
            <button class="replay-button" data-do="back" aria-label="Back 2 seconds">&#9664;&#9664;</button>
            <button class="replay-button replay-play" data-do="play" aria-label="Play or pause"></button>
            <button class="replay-button" data-do="ahead" aria-label="Ahead 2 seconds">&#9654;&#9654;</button>
            <button class="replay-button replay-speed" data-do="speed" aria-label="Speed"></button>
          </div>
          <div class="replay-group">
            <span class="replay-label">TRIM</span>
            <button class="replay-button" data-do="in" aria-label="Clip starts here">IN</button>
            <button class="replay-button" data-do="out" aria-label="Clip ends here">OUT</button>
            <button class="replay-button replay-untrim" data-do="untrim" aria-label="Clear the trim">&#10005;</button>
          </div>
          <div class="replay-group">
            <button class="replay-button" data-do="photo">PHOTO</button>
            <button class="replay-button replay-clip" data-do="clip">SAVE CLIP</button>
            <button class="replay-button" data-do="exit">EXIT</button>
          </div>
        </div>
        <p class="replay-export"></p>
      </div>
      <p class="replay-hint"></p>`;
    parent.appendChild(this.el);
    const $ = (sel: string) => this.el.querySelector<HTMLElement>(sel)!;
    this.keepEl = $('.replay-keep');
    this.headEl = $('.replay-head');
    this.inEl = $('.replay-in');
    this.outEl = $('.replay-out');
    this.nowEl = $('.replay-now');
    this.totalEl = $('.replay-total');
    this.speedEl = $('.replay-speed');
    this.playEl = $('.replay-play');
    this.clipEl = $('.replay-clip');
    this.untrimEl = $('.replay-untrim');
    this.exportEl = $('.replay-export');
    this.hintEl = $('.replay-hint');
    this.tagEl = $('.replay-tag');
    for (const button of this.el.querySelectorAll<HTMLButtonElement>('[data-do]')) {
      button.addEventListener('click', () => this.act(button.dataset.do!));
    }
    // The bar: press anywhere to go there; grab an end of the bright part to trim it.
    const track = $('.replay-track');
    let dragging: 'in' | 'out' | null = null;
    const timeAt = (e: PointerEvent) => {
      const r = track.getBoundingClientRect();
      return this.first + THREE.MathUtils.clamp((e.clientX - r.left) / r.width, 0, 1) * (this.last - this.first);
    };
    track.addEventListener('pointerdown', (e) => {
      if (this.clipping) return;
      track.setPointerCapture(e.pointerId);
      dragging = ((e.target as HTMLElement).closest<HTMLElement>('[data-mark]')?.dataset.mark as 'in' | 'out' | undefined) ?? null;
      if (dragging) this.trimTo(dragging, timeAt(e));
      else this.seek(timeAt(e));
    });
    track.addEventListener('pointermove', (e) => {
      if (!track.hasPointerCapture(e.pointerId) || this.clipping) return;
      if (dragging) this.trimTo(dragging, timeAt(e));
      else this.seek(timeAt(e));
    });
    track.addEventListener('pointerup', () => (dragging = null));
    // The keys that are the replay's own: trim, photo, clip (the rest come in with the riding controls).
    const KEYS: Record<string, string> = { KeyI: 'in', KeyO: 'out', KeyP: 'photo', KeyC: 'clip', Backspace: 'untrim', Home: 'toIn' };
    window.addEventListener('keydown', (e) => {
      const what = this.active && !e.repeat ? KEYS[e.code] : undefined;
      if (!what) return;
      e.preventDefault();
      this.act(what);
    });
    // Drag the view round (one finger or the mouse), pinch or wheel to zoom.
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.active) return;
      this.pinch.push({ id: e.pointerId, x: e.clientX, y: e.clientY });
      if (this.pinch.length === 2) this.pinchFrom = this.pinchSpread();
      this.drag = this.pinch.length === 1 ? { x: e.clientX, y: e.clientY, id: e.pointerId } : null;
    });
    window.addEventListener('pointermove', (e) => {
      if (!this.active) return;
      const p = this.pinch.find((q) => q.id === e.pointerId);
      if (p) {
        p.x = e.clientX;
        p.y = e.clientY;
      }
      if (this.pinch.length === 2) {
        const spread = this.pinchSpread();
        if (this.pinchFrom > 0) this.zoom(this.pinchFrom / spread);
        this.pinchFrom = spread;
        return;
      }
      if (!this.drag || this.drag.id !== e.pointerId) return;
      this.yaw -= (e.clientX - this.drag.x) * 0.008;
      this.pitch = THREE.MathUtils.clamp(this.pitch + (e.clientY - this.drag.y) * 0.006, -0.1, 1.3);
      this.drag.x = e.clientX;
      this.drag.y = e.clientY;
    });
    const up = (e: PointerEvent) => {
      this.pinch = this.pinch.filter((q) => q.id !== e.pointerId);
      if (this.drag?.id === e.pointerId) this.drag = null;
    };
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    canvas.addEventListener(
      'wheel',
      (e) => {
        if (!this.active) return;
        e.preventDefault();
        this.zoom(Math.exp(e.deltaY * 0.001));
      },
      { passive: false },
    );
  }

  /** The parts to record: every object under these roots, and `channels`. Starts the recording over. */
  track(roots: THREE.Object3D[], channels: ReplayChannel[] = []): void {
    this.parts = [];
    for (const root of roots) root.traverse((o) => this.parts.push(o));
    this.channels = channels;
    this.size = this.parts.length * STRIDE + channels.length;
    this.frames = new Float32Array(CAPACITY * this.size);
    this.live = new Float32Array(this.size);
    this.clear();
  }

  /** Forgets what's recorded (a new map, a reset). */
  clear(): void {
    this.count = 0;
    this.head = 0;
    this.bails = [];
    this.throwCount = 0;
  }

  /** A trail cube thrown riding (its numbers: see Trails.onThrow), to throw again on the way past. */
  noteThrow(data: ArrayLike<number>): void {
    if (this.active || this.parts.length === 0) return;
    const i = this.throwHead;
    this.throwTimes[i] = this.clock;
    for (let k = 0; k < THROW; k++) this.throwData[i * THROW + k] = data[k];
    this.throwHead = (i + 1) % THROWS;
    this.throwCount = Math.min(this.throwCount + 1, THROWS);
  }

  /** Something to replay: a couple of seconds at least. */
  get ready(): boolean {
    return this.count > RATE;
  }

  /**
   * Records the rider as drawn this frame (call after the model's updated), and a bail as it
   * starts (`bailVel`, the rider's velocity then).
   */
  record(dt: number, bailVel?: THREE.Vector3): void {
    if (this.active || this.parts.length === 0) return;
    this.clock += dt;
    if (bailVel) this.bails.push({ time: this.clock, vel: bailVel.clone() });
    this.sinceSample += dt;
    if (this.sinceSample < 1 / RATE) return;
    this.sinceSample = 0;
    this.times[this.head] = this.clock;
    this.write(this.frames, this.head * this.size);
    this.head = (this.head + 1) % CAPACITY;
    this.count = Math.min(this.count + 1, CAPACITY);
    while (this.bails.length > 0 && this.bails[0].time < this.first) this.bails.shift();
  }

  start(): boolean {
    if (!this.ready) return false;
    this.active = true;
    this.write(this.live, 0);
    this.t = this.first;
    this.playing = true;
    this.speed = 3;
    this.inAt = null;
    this.outAt = null;
    this.onRewind();
    this.onUnthrow();
    this.apply(this.t);
    this.focus.copy(this.riderPos).add(new THREE.Vector3(0, 0.8, 0));
    this.el.classList.add('visible');
    document.body.classList.add('replaying');
    this.noise('open');
    this.refresh();
    return true;
  }

  stop(): void {
    if (!this.active) return;
    // Leaving partway through a clip keeps what's recorded.
    this.endClip(true);
    this.active = false;
    this.read(this.live, 0);
    this.onPose();
    this.onRewind();
    this.onUnthrow();
    this.el.classList.remove('visible');
    document.body.classList.remove('replaying');
    this.noise('back');
  }

  /** Plays a frame: reads the controls, moves the playhead, poses the rider, aims the camera. Returns false once it's been left. */
  update(input: InputFrame, dt: number, camera: THREE.PerspectiveCamera): boolean {
    if (input.pausePressed || input.menuBack) {
      this.stop();
      return false;
    }
    const crouch = input.crouch;
    if (input.menuConfirm || (crouch && !this.wasCrouch)) this.act('play');
    this.wasCrouch = crouch;
    // X photo, Y save clip, L3 and R3 trim, VIEW clears it (the keys' own are in the constructor).
    if (input.markerPressed) this.act('photo');
    if (input.resetPressed) this.act('clip');
    if (input.bumpOut < 0) this.act('in');
    if (input.bumpOut > 0) this.act('out');
    if (input.settingsPressed) this.act('untrim');
    if (input.menuUp) this.act('faster');
    if (input.menuDown) this.act('slower');
    // D-pad (or arrows) left and right: a frame at a time. [ ] on the keys still change the pixel size.
    const pad = this.device === 'pad';
    if (input.menuLeft || (pad && input.pixelDownPressed)) this.step(-1);
    else if (input.pixelDownPressed) this.act('pixelDown');
    if (input.menuRight || (pad && input.pixelUpPressed)) this.step(1);
    else if (input.pixelUpPressed) this.act('pixelUp');
    // Hold RB (or J) to zoom in, LB (or L) to zoom out.
    if (input.grab) this.zoom(Math.exp((input.grab === 'Indy' ? -1 : 1) * ZOOM_RATE * dt));

    const from = this.t;
    // (Recording a clip, it plays straight through: no scrubbing.)
    const scrub = this.clipping ? 0 : THREE.MathUtils.clamp(input.lx + input.feet.front.x, -1, 1);
    if (Math.abs(scrub) > 0.15) {
      // Scrubbing holds the playback and runs through at up to three times real time.
      this.t += scrub * Math.abs(scrub) * 3 * dt;
    } else if (this.playing) {
      // Played from inside the trim, it stops at its end; from past it, at the replay's.
      const end = this.t <= this.clipTo + 1e-6 ? this.clipTo : this.last;
      this.t = Math.min(end, this.t + dt * SPEEDS[this.speed]);
      if (this.t >= end) this.playing = false;
    }
    this.t = THREE.MathUtils.clamp(this.t, this.first, this.last);
    this.passBails(from, this.t);
    this.passThrows(from, this.t);
    this.apply(this.t);
    // A clip ends where its trim does.
    if (this.clipping && this.t >= this.clipTo - 1e-6) this.endClip(true);

    // The camera: right stick orbits, and it trails the rider smoothly.
    const look = input.feet.back;
    this.yaw -= look.x * 2.2 * dt;
    this.pitch = THREE.MathUtils.clamp(this.pitch - look.y * 1.4 * dt, -0.1, 1.3);
    this.focus.lerp(tmp.copy(this.riderPos).setY(this.riderPos.y + 0.8), 1 - Math.exp(-dt * 7));
    this.distance += (this.zoomTo - this.distance) * (1 - Math.exp(-dt * 10));
    const c = Math.cos(this.pitch);
    camera.position.set(
      this.focus.x + Math.sin(this.yaw) * c * this.distance,
      this.focus.y + Math.sin(this.pitch) * this.distance,
      this.focus.z + Math.cos(this.yaw) * c * this.distance,
    );
    camera.lookAt(this.focus);
    this.refresh();
    return true;
  }

  /** How fast the replay is running right now (0 paused), for the bail cubes to keep pace. */
  get rate(): number {
    return this.playing ? SPEEDS[this.speed] : 0;
  }

  /** Where the rider is in the replay, for the shadows (and what the map has built). */
  get focusPoint(): THREE.Vector3 {
    return this.riderPos;
  }

  /** Aims the camera from where it is now, so the replay opens on the view you had. */
  lookFrom(camera: THREE.Camera): void {
    const d = tmp.copy(camera.position).sub(this.focus);
    this.distance = this.zoomTo = THREE.MathUtils.clamp(d.length(), ZOOM.min, ZOOM.max);
    this.yaw = Math.atan2(d.x, d.z);
    this.pitch = THREE.MathUtils.clamp(Math.asin(d.y / Math.max(1e-6, d.length())), -0.1, 1.3);
  }

  private act(what: string): void {
    // Recording a clip, only the camera, stopping it (SAVE CLIP again) and leaving work.
    if (this.clipping && what !== 'clip' && what !== 'exit' && what !== 'zoomIn' && what !== 'zoomOut') return;
    this.noise('move');
    if (what === 'exit') this.stop();
    else if (what === 'play') {
      if (!this.playing && this.t >= this.clipTo - 1e-3) this.seek(this.clipFrom);
      this.playing = !this.playing;
    } else if (what === 'toIn') this.seek(this.clipFrom);
    else if (what === 'in') this.trimTo('in', this.t);
    else if (what === 'out') this.trimTo('out', this.t);
    else if (what === 'untrim') {
      this.inAt = null;
      this.outAt = null;
    } else if (what === 'back') this.seek(this.t - 2);
    else if (what === 'ahead') this.seek(this.t + 2);
    else if (what === 'faster') this.speed = Math.min(SPEEDS.length - 1, this.speed + 1);
    else if (what === 'slower') this.speed = Math.max(0, this.speed - 1);
    else if (what === 'speed') this.speed = (this.speed + 1) % SPEEDS.length;
    else if (what === 'zoomIn') this.zoom(0.8);
    else if (what === 'zoomOut') this.zoom(1.25);
    else if (what === 'pixelUp') this.onPixel(1);
    else if (what === 'pixelDown') this.onPixel(-1);
    else if (what === 'photo') this.onPhoto();
    else if (what === 'clip') {
      if (this.clipping) this.endClip(true);
      else if (this.onClipStart()) {
        // The trimmed stretch, from its start, at normal speed.
        this.clipping = true;
        this.seek(this.clipFrom);
        this.speed = SPEEDS.indexOf(1);
        this.playing = true;
        this.el.classList.add('clipping');
      }
    }
    this.refresh();
  }

  /** Says something on the replay's tag for a couple of seconds (the HUD's toasts are hidden under the replay). */
  flash(text: string): void {
    this.flashText = text;
    this.flashUntil = performance.now() + 2000;
    this.refresh();
  }

  private endClip(keep: boolean): void {
    if (!this.clipping) return;
    this.clipping = false;
    this.el.classList.remove('clipping');
    this.onClipEnd(keep);
    this.refresh();
  }

  /** Where the clip starts and ends: the trim, inside the replay. */
  private get clipFrom(): number {
    return THREE.MathUtils.clamp(this.inAt ?? this.first, this.first, this.last);
  }

  private get clipTo(): number {
    return THREE.MathUtils.clamp(this.outAt ?? this.last, this.clipFrom, this.last);
  }

  /**
   * Moves one end of the trim to `t`. An IN past the OUT (or an OUT before the IN) lets the other
   * go back to the replay's end (or start), so it always takes; never under MIN_CLIP long.
   */
  private trimTo(which: 'in' | 'out', t: number): void {
    const span = this.last - this.first;
    if (span < MIN_CLIP) return;
    if (which === 'in') {
      if (this.outAt !== null && t > this.outAt - MIN_CLIP) this.outAt = null;
      this.inAt = THREE.MathUtils.clamp(t, this.first, this.last - MIN_CLIP);
      if (this.inAt <= this.first + 1e-3) this.inAt = null;
    } else {
      if (this.inAt !== null && t < this.inAt + MIN_CLIP) this.inAt = null;
      this.outAt = THREE.MathUtils.clamp(t, this.first + MIN_CLIP, this.last);
      if (this.outAt >= this.last - 1e-3) this.outAt = null;
    }
    this.refresh();
  }

  /** A frame at a time, paused. */
  private step(dir: number): void {
    if (this.clipping) return;
    this.playing = false;
    this.seek(this.t + dir / RATE);
  }

  private seek(t: number): void {
    const to = THREE.MathUtils.clamp(t, this.first, this.last);
    this.passBails(this.t, to);
    this.passThrows(this.t, to);
    this.t = to;
    this.apply(this.t);
    this.refresh();
  }

  /** Bursts a bail played past going forward; going back past one clears the cubes away. */
  private passBails(from: number, to: number): void {
    if (to < from) {
      if (this.bails.some((b) => b.time > to && b.time <= from)) this.onRewind();
      return;
    }
    for (const b of this.bails) {
      if (b.time > from && b.time <= to) {
        // Posed a moment before, while the rider was still in one piece.
        this.apply(b.time - 1.5 / RATE);
        this.onBail(b.vel);
      }
    }
  }

  /**
   * Throws again the trail cubes thrown between `from` and `to` going forward (only the last
   * moment's, jumping ahead: older ones would be gone by now); going back past any clears them.
   */
  private passThrows(from: number, to: number): void {
    const first = this.first;
    // Newest first, back to where it's played from (the times only go up round the ring).
    for (let n = 1; n <= this.throwCount; n++) {
      const i = (this.throwHead - n + THROWS) % THROWS;
      const time = this.throwTimes[i];
      if (time < first) return;
      if (to < from) {
        if (time <= to) return;
        if (time <= from) {
          this.onUnthrow();
          return;
        }
        continue;
      }
      if (time <= from || time <= to - THROW_RECENT) return;
      if (time > to) continue;
      for (let k = 0; k < THROW; k++) this.thrown[k] = this.throwData[i * THROW + k];
      this.onThrow(this.thrown);
    }
  }

  private get first(): number {
    return this.count === 0 ? 0 : this.times[(this.head - this.count + CAPACITY) % CAPACITY];
  }

  private get last(): number {
    return this.count === 0 ? 0 : this.times[(this.head - 1 + CAPACITY) % CAPACITY];
  }

  /** Poses every part as it was at time `t`, easing between the frames either side. */
  private apply(t: number): void {
    if (this.count === 0) return;
    // Binary search for the frame at or before t.
    let lo = 0;
    let hi = this.count - 1;
    const at = (k: number) => (this.head - this.count + k + CAPACITY) % CAPACITY;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.times[at(mid)] <= t) lo = mid;
      else hi = mid - 1;
    }
    const a = at(lo);
    const b = at(Math.min(lo + 1, this.count - 1));
    const span = this.times[b] - this.times[a];
    const u = span > 0 ? THREE.MathUtils.clamp((t - this.times[a]) / span, 0, 1) : 0;
    const n = this.size;
    const fa = this.frames.subarray(a * n, a * n + n);
    const fb = this.frames.subarray(b * n, b * n + n);
    this.parts.forEach((o, i) => {
      const k = i * STRIDE;
      o.position.set(lerp(fa[k], fb[k], u), lerp(fa[k + 1], fb[k + 1], u), lerp(fa[k + 2], fb[k + 2], u));
      qa.set(fa[k + 3], fa[k + 4], fa[k + 5], fa[k + 6]);
      qb.set(fb[k + 3], fb[k + 4], fb[k + 5], fb[k + 6]);
      o.quaternion.slerpQuaternions(qa, qb, u);
      o.scale.set(lerp(fa[k + 7], fb[k + 7], u), lerp(fa[k + 8], fb[k + 8], u), lerp(fa[k + 9], fb[k + 9], u));
      o.visible = (u < 0.5 ? fa[k + 10] : fb[k + 10]) > 0.5;
    });
    const c0 = this.parts.length * STRIDE;
    for (let j = 0; j < this.channels.length; j++) this.channels[j].write(lerp(fa[c0 + j], fb[c0 + j], u));
    this.riderPos.copy(this.parts[0].position);
    this.onPose(t);
  }

  private write(into: Float32Array, offset: number): void {
    this.parts.forEach((o, i) => {
      const k = offset + i * STRIDE;
      into[k] = o.position.x;
      into[k + 1] = o.position.y;
      into[k + 2] = o.position.z;
      into[k + 3] = o.quaternion.x;
      into[k + 4] = o.quaternion.y;
      into[k + 5] = o.quaternion.z;
      into[k + 6] = o.quaternion.w;
      into[k + 7] = o.scale.x;
      into[k + 8] = o.scale.y;
      into[k + 9] = o.scale.z;
      into[k + 10] = o.visible ? 1 : 0;
    });
    const c0 = offset + this.parts.length * STRIDE;
    for (let j = 0; j < this.channels.length; j++) into[c0 + j] = this.channels[j].read();
  }

  private read(from: Float32Array, offset: number): void {
    this.parts.forEach((o, i) => {
      const k = offset + i * STRIDE;
      o.position.set(from[k], from[k + 1], from[k + 2]);
      o.quaternion.set(from[k + 3], from[k + 4], from[k + 5], from[k + 6]);
      o.scale.set(from[k + 7], from[k + 8], from[k + 9]);
      o.visible = from[k + 10] > 0.5;
    });
    const c0 = offset + this.parts.length * STRIDE;
    for (let j = 0; j < this.channels.length; j++) this.channels[j].write(from[c0 + j]);
  }

  private zoom(factor: number): void {
    this.zoomTo = THREE.MathUtils.clamp(this.zoomTo * factor, ZOOM.min, ZOOM.max);
  }

  private pinchSpread(): number {
    const [a, b] = this.pinch;
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  /** Each control's text (and the bar's width) as last written: only what's changed is written again. */
  private shown = new Map<HTMLElement, Map<string, string>>();

  private put(el: HTMLElement, value: string, as: 'text' | 'html' | 'width' | 'left' | 'shown'): void {
    // (Keyed by what's set too: the clip's bar has its left and its width set.)
    const key = `${as}:${value}`;
    const shown = this.shown.get(el) ?? (this.shown.set(el, new Map()), this.shown.get(el)!);
    if (shown.get(as) === key) return;
    shown.set(as, key);
    if (as === 'width') el.style.width = value;
    else if (as === 'left') el.style.left = value;
    else if (as === 'shown') el.style.visibility = value === '1' ? '' : 'hidden';
    else if (as === 'html') el.innerHTML = value;
    else el.textContent = value;
  }

  private refresh(): void {
    const first = this.first;
    const span = Math.max(1e-6, this.last - first);
    const at = (time: number) => `${(((time - first) / span) * 100).toFixed(2)}%`;
    const from = this.clipFrom;
    const to = this.clipTo;
    const length = to - from;
    const trimmed = this.inAt !== null || this.outAt !== null;
    // The bar: the whole replay dim, the clip bright between its two ends, the playhead.
    this.put(this.keepEl, at(from), 'left');
    this.put(this.keepEl, `${((length / span) * 100).toFixed(2)}%`, 'width');
    this.put(this.inEl, at(from), 'left');
    this.put(this.outEl, at(to), 'left');
    this.put(this.headEl, at(this.t), 'left');
    this.put(this.nowEl, clockOf(this.t - first), 'text');
    this.put(this.totalEl, clockOf(span), 'text');
    this.put(this.speedEl, `${SPEEDS[this.speed]}×`, 'text');
    this.put(this.playEl, this.playing ? '&#10074;&#10074;' : '&#9654;', 'html');
    this.put(this.untrimEl, trimmed && !this.clipping ? '1' : '0', 'shown');
    this.put(this.clipEl, this.clipping ? 'STOP' : 'SAVE CLIP', 'text');
    // What saving makes: the clip, from where to where, how long, what file; or the photo.
    const exported = this.clipping
      ? `RECORDING ${clockOf(this.t - from)} OF ${clockOf(length)}…`
      : this.clipFormat
        ? `SAVE CLIP: ${clockOf(from - first)} TO ${clockOf(to - first)} &middot; ${length.toFixed(1)} S ${this.clipFormat}${trimmed ? '' : ' (ALL OF IT: TRIM WITH IN AND OUT)'} &nbsp;&middot;&nbsp; PHOTO: THIS FRAME, PNG`
        : 'PHOTO: THIS FRAME, PNG &nbsp;&middot;&nbsp; CLIPS DON&rsquo;T WORK IN THIS BROWSER';
    this.put(this.exportEl, exported, 'html');
    this.put(this.hintEl, this.hint(), 'html');
    this.put(this.tagEl, performance.now() < this.flashUntil ? this.flashText : this.clipping ? 'REC' : 'REPLAY', 'text');
  }

  /** The controls for what's in use: the keys, a controller, or (a touch screen) the bar. */
  private hint(): string {
    const item = (tip: string, what: string) => `<span class="replay-hint-item">${tip} ${what}</span>`;
    if (this.device === 'pad')
      return [
        item(padTip('A'), 'PLAY'),
        item(padTip('L STICK'), 'SCRUB'),
        item(padTip('D-PAD &larr;&rarr;'), 'FRAME'),
        item(padTip('D-PAD &uarr;&darr;'), 'SPEED'),
        item(padTip('R STICK'), 'CAMERA'),
        item(padTip('LB RB'), 'ZOOM'),
        item(`${padTip('L3')}${padTip('R3')}`, 'TRIM IN / OUT'),
        item(padTip('X'), 'PHOTO'),
        item(padTip('Y'), 'SAVE CLIP'),
        item(padTip('B'), 'EXIT'),
      ].join('');
    if (this.device === 'touch') return [item('', 'DRAG TO TURN THE CAMERA'), item('', 'PINCH TO ZOOM'), item('', 'DRAG THE ENDS OF THE BRIGHT BAR TO TRIM')].join('');
    return [
      item(keyTip('SPACE'), 'PLAY'),
      item(keyTip('A D'), 'SCRUB'),
      item(keyTip('&larr; &rarr;'), 'FRAME'),
      item(keyTip('&uarr; &darr;'), 'SPEED'),
      item('DRAG', 'CAMERA'),
      item(`WHEEL ${keyTip('J L')}`, 'ZOOM'),
      item(keyTip('I O'), 'TRIM IN / OUT'),
      item(keyTip('P'), 'PHOTO'),
      item(keyTip('C'), 'SAVE CLIP'),
      item(keyTip('[ ]'), `PIXELS ${this.pixelSize()}`),
      item(keyTip('ESC'), 'EXIT'),
    ].join('');
  }
}

const lerp = THREE.MathUtils.lerp;
const tmp = new THREE.Vector3();
const qa = new THREE.Quaternion();
const qb = new THREE.Quaternion();
