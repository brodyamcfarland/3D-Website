import type { Skater } from './skater/skater';
import type { Surface } from './world/world';
import { loadSounds } from './soundFiles';

/**
 * Placeholder skate sounds, all synthesized with Web Audio (no sample files): wheels rolling,
 * pops, landings, grinds and slides, pushes, the board spinning, slams. It only watches the
 * skater from outside, so the physics doesn't know it exists.
 *
 * Any sound can be replaced by dropping a file named after it into src/assets/sounds/ (see the
 * README there); a few (flip, shove, catch, grab, powerslide, butter) only play from a file.
 * Files are for skating, but for grinds: the snowboard keeps the built-in sounds, except on a
 * rail or jib: on a rail it grinds just like a skateboard, on a jib with the truck recording
 * (SNOW_FILES). Numbered files
 * ("pop-1", "pop-2") are variations picked at random, each played a touch higher or lower.
 * Grinds, slides and powerslides play the file's hit, then loop its steady middle for as long
 * as you hold them.
 */

const MUTE_KEY = 'sk8bit.muted';
/** The recordings a snowboard plays too: its grinds (see lock), only ever played on a rail or a jib. */
const SNOW_FILES = new Set(['grind-rail', 'grind-truck', 'grind-ledge', 'grind-lock', 'grind', 'slide', 'slide-lock', 'thunder', 'keys', 'bell']);
/** How far off (m) a local skating can be heard. */
const LOCAL_RANGE = 26;
/** Overall loudness: kept low, these are placeholders. */
const VOLUME = 0.12;

function loadMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

/** A looping noise source through a filter into its own gain, faded in and out by `set`. */
interface Loop {
  filter: BiquadFilterNode;
  gain: GainNode;
}

/** Grinds on metal ring; slides (board, lip, nose, tail, blunt) scrape. */
function isSlide(name: string): boolean {
  return /slide/i.test(name);
}

export class SkateSound {
  muted = loadMuted();
  /**
   * Riding the HOVERBOARD (the locker's SHAPE): no wheels and no trucks, so none of their sounds,
   * no landing, rolling, cracks or planks; every grind, slide and powerslide is the deck sliding.
   * The pop, the flick, the catch and the rest of the board stay. Only your own rider: the locals'
   * sounds (see locals) don't go by it.
   */
  hover = false;
  /** The effects volume setting, 0..1 (see Settings). */
  volume = 1;
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private roll!: Loop;
  private rumble!: Loop;
  private scrape!: Loop;
  private grind!: Loop;
  private ring!: GainNode;
  private whoosh!: Loop;
  /**
   * The HOVERBOARD's sound (see hover): a dark whisper of air under the deck, a shade brighter with
   * speed. No tone (a pitch held under everything drones). Barely there: about 5% of a roll.
   */
  private hum!: { air: Loop };
  /** Dropped-in sound files, by name, and the looping ones playing. */
  private samples = new Map<string, AudioBuffer>();
  private sampleLoops = new Map<string, { src: AudioBufferSourceNode; gain: GainNode; tone: BiquadFilterNode; twin?: AudioBufferSourceNode }>();
  /** Rolling recordings levelled out into a steady, seamless bed, made once each. */
  private beds = new Map<AudioBuffer, AudioBuffer>();
  /** Every file for a sound, variations included ("pop" → pop-1, pop-2). */
  private variants = new Map<string, AudioBuffer[]>();
  /** Seamless loops cut from the steady middle of a file, made once each. */
  private loops = new Map<AudioBuffer, AudioBuffer>();
  /** Sounds held going (a grind, a powerslide): their loop, level and pitch. */
  private held = new Map<string, { src: AudioBufferSourceNode; gain: GainNode; buffer: AudioBuffer }>();
  /** The grind in progress: which loop it holds and its pitch (varied a little each grind). */
  private grindSound: { loop: string; rate: number } | null = null;
  /** Skating (the files play) rather than snowboarding (the built-in sounds). */
  private skating = true;
  /** Menu noises go out on their own, so they play in menus where the board's sound is off. */
  private uiOut!: GainNode;
  /** Where the one-shots go: the master, or for a local's (see locals) its own panned, distance-quietened gain. */
  private out!: AudioNode;
  /** The nearest local's wheels rolling, panned to where they are. */
  private localRoll: { filter: BiquadFilterNode; gain: GainNode; pan: StereoPannerNode } | null = null;
  /** What each local near you was doing last frame. */
  private localWas = new WeakMap<Skater, { mode: string; vy: number; push: number }>();
  /** Softens everything on a snowboard: a low-pass that muffles the board's sounds into a pillowy hush. */
  private softness!: BiquadFilterNode;

  // What the skater was doing last frame.
  private skater: Skater | null = null;
  private mode = '';
  private tricking = false;
  private pushPhase = 0;
  private velY = 0;
  private caught = true;
  private grabbing = false;
  private flipMotion = 0;
  private shoveMotion = 0;
  private sliding = false;
  private buttering = false;
  private roll0 = 0;
  private yaw0 = 0;
  /** Metres rolled since the last crack or plank gap. */
  private gapDistance = 0;

  constructor() {
    // Browsers keep audio off until the page is interacted with.
    const unlock = () => {
      this.ensure();
      if (this.ctx?.state === 'suspended') void this.ctx.resume();
    };
    window.addEventListener('keydown', unlock);
    window.addEventListener('pointerdown', unlock);
    // iPhone Safari only lets audio start from the end of a tap.
    window.addEventListener('touchend', unlock);
  }

  /** The browser hasn't let audio start yet: that takes a key or click (controller buttons don't count). */
  get blocked(): boolean {
    return this.ctx?.state !== 'running';
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    try {
      localStorage.setItem(MUTE_KEY, this.muted ? '1' : '0');
    } catch {
      // Private window: the setting just won't stick.
    }
    return this.muted;
  }

  private ensure(): void {
    if (this.ctx) return;
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    const comp = ctx.createDynamicsCompressor();
    this.softness = ctx.createBiquadFilter();
    this.softness.type = 'lowpass';
    this.softness.frequency.value = 20000;
    this.softness.Q.value = 0.3;
    this.master.connect(this.softness).connect(comp).connect(ctx.destination);
    this.out = this.master;
    this.uiOut = ctx.createGain();
    const uiTone = ctx.createBiquadFilter();
    uiTone.type = 'lowpass';
    uiTone.frequency.value = 3200;
    this.uiOut.connect(uiTone).connect(ctx.destination);
    void loadSounds(ctx, (name) => !name.startsWith('music/') && name !== 'rain').then((s) => {
      this.samples = s;
      for (const [name, buffer] of s) {
        const base = name.replace(/-\d+$/, '');
        this.variants.set(base, [...(this.variants.get(base) ?? []), buffer]);
      }
    });

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    this.roll = this.loop('bandpass', 900, 0.7);
    this.rumble = this.loop('lowpass', 180, 0.8);
    this.scrape = this.loop('bandpass', 1400, 1.2);
    this.grind = this.loop('bandpass', 2600, 2.5);
    this.whoosh = this.loop('bandpass', 700, 1.5);

    // The hoverboard's whisper of air, silent till it's ridden.
    this.hum = { air: this.loop('lowpass', 400, 0.5) };

    // A couple of detuned partials under the grind noise for the metal ring.
    this.ring = ctx.createGain();
    this.ring.gain.value = 0;
    this.ring.connect(this.master);
    for (const [f, type] of [[1480, 'triangle'], [2230, 'sine'], [3310, 'sine']] as const) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = f;
      const g = ctx.createGain();
      g.gain.value = 0.3;
      osc.connect(g).connect(this.ring);
      osc.start();
    }
  }

  private loop(type: BiquadFilterType, freq: number, q: number): Loop {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(filter).connect(gain).connect(this.master);
    // Start each loop somewhere different so they don't phase against each other.
    src.start(0, Math.random() * 2);
    return { filter, gain };
  }

  /**
   * Plays a dropped-in sound file if there is one (a random variation, pitched a touch up or
   * down by `jitter`); returns whether it did. Skating only.
   */
  private sample(name: string, gain = 1, rate = 1, jitter = 0.05): boolean {
    const choices = this.variants.get(name);
    if (!choices || !this.ctx || (!this.skating && !SNOW_FILES.has(name))) return false;
    const buffer = choices[Math.floor(Math.random() * choices.length)];
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate * (1 + (Math.random() * 2 - 1) * jitter);
    const g = this.ctx.createGain();
    g.gain.value = gain;
    src.connect(g).connect(this.out);
    src.start();
    return true;
  }

  /**
   * Sets a dropped-in looping sound's level (and speed); returns false when there's no file
   * for it, so the built-in loop plays instead.
   */
  private sampleLoop(name: string, gain: number, rate = 1, cutoff = 20000): boolean {
    const buffer = this.samples.get(name);
    if (!buffer || !this.ctx || !this.skating) return false;
    let loop = this.sampleLoops.get(name);
    if (!loop) {
      const src = this.ctx.createBufferSource();
      // Rolling recordings play as a levelled, seamless bed (see bedOf).
      src.buffer = name.startsWith('roll') ? this.bedOf(buffer) : buffer;
      src.loop = true;
      const tone = this.ctx.createBiquadFilter();
      tone.type = 'lowpass';
      tone.frequency.value = cutoff;
      tone.Q.value = 0.5;
      const g = this.ctx.createGain();
      g.gain.value = 0;
      src.connect(tone).connect(g).connect(this.master);
      src.start(0, Math.random() * src.buffer.duration);
      loop = { src, gain: g, tone };
      if (name.startsWith('roll')) {
        // A second copy underneath, half a loop apart and a touch slower, so the two drift
        // against each other and a short recording never repeats the same way twice.
        const twin = this.ctx.createBufferSource();
        twin.buffer = src.buffer;
        twin.loop = true;
        const tg = this.ctx.createGain();
        tg.gain.value = 0.45;
        twin.connect(tg).connect(tone);
        twin.start(0, (Math.random() * 0.2 + 0.4) * twin.buffer.duration);
        loop.twin = twin;
      }
      this.sampleLoops.set(name, loop);
    }
    const t = this.ctx.currentTime;
    loop.gain.gain.setTargetAtTime(gain, t, 0.08);
    loop.src.playbackRate.setTargetAtTime(rate, t, 0.15);
    loop.twin?.playbackRate.setTargetAtTime(rate * 0.93, t, 0.15);
    loop.tone.frequency.setTargetAtTime(cutoff, t, 0.15);
    return true;
  }

  /**
   * A rolling recording made into a steady bed that loops forever: its louder and quieter
   * patches evened out (so the level never swells or dips), brought up to a set level, and its
   * end crossfaded over a second and a half into its start, so there's no loop to hear.
   */
  private bedOf(buffer: AudioBuffer): AudioBuffer {
    const cached = this.beds.get(buffer);
    if (cached) return cached;
    const rate = buffer.sampleRate;
    const channels = [...Array(buffer.numberOfChannels)].map((_, c) => buffer.getChannelData(c));
    const n = buffer.length;
    // Loudness through the recording, every 50 ms, smoothed over half a second.
    const hop = Math.floor(rate * 0.05);
    const frames = Math.ceil(n / hop);
    const raw = new Float32Array(frames);
    for (let f = 0; f < frames; f++) {
      let sum = 0;
      let count = 0;
      for (let i = f * hop; i < Math.min(n, (f + 1) * hop); i += 2) {
        for (const ch of channels) sum += ch[i] * ch[i];
        count += channels.length;
      }
      raw[f] = Math.sqrt(sum / Math.max(1, count));
    }
    const smooth = new Float32Array(frames);
    for (let f = 0; f < frames; f++) {
      let sum = 0;
      let count = 0;
      for (let k = f - 5; k <= f + 5; k++) {
        if (k < 0 || k >= frames) continue;
        sum += raw[k];
        count++;
      }
      smooth[f] = sum / count;
    }
    const target = 0.12;
    const gainAt = (i: number) => {
      const f = Math.min(frames - 1, i / hop);
      const a = Math.floor(f);
      const b = Math.min(frames - 1, a + 1);
      const level = smooth[a] + (smooth[b] - smooth[a]) * (f - a);
      return Math.min(6, Math.max(0.5, target / Math.max(level, 1e-4)));
    };
    const fade = Math.min(Math.floor(rate * 1.5), Math.floor(n / 4));
    const length = n - fade;
    const out = this.ctx!.createBuffer(channels.length, length, rate);
    channels.forEach((src, c) => {
      const dst = out.getChannelData(c);
      for (let i = 0; i < length; i++) {
        const here = src[i] * gainAt(i);
        if (i < fade) {
          // The end laid over the start with an equal-power crossfade.
          const k = i / fade;
          const tail = src[length + i] * gainAt(length + i);
          dst[i] = here * Math.sin((k * Math.PI) / 2) + tail * Math.cos((k * Math.PI) / 2);
        } else dst[i] = here;
      }
    });
    this.beds.set(buffer, out);
    return out;
  }

  /** The first of `names` that has a file, or null. */
  private firstSample(...names: string[]): string | null {
    return names.find((n) => this.variants.has(n)) ?? null;
  }

  /**
   * A seamless loop from the steady middle of a recording: past the hit at the start, short of
   * where it dies away, its end crossfaded into its start so it never clicks.
   */
  private loopOf(buffer: AudioBuffer): AudioBuffer {
    const cached = this.loops.get(buffer);
    if (cached) return cached;
    const rate = buffer.sampleRate;
    const data = [...Array(buffer.numberOfChannels)].map((_, c) => buffer.getChannelData(c));
    // Loudness every 10 ms, to find where the sound is.
    const hop = Math.floor(rate * 0.01);
    const env: number[] = [];
    for (let i = 0; i + hop <= buffer.length; i += hop) {
      let sum = 0;
      for (let j = i; j < i + hop; j += 2) sum += data[0][j] * data[0][j];
      env.push(Math.sqrt(sum / (hop / 2)));
    }
    const peak = Math.max(...env, 1e-6);
    const on = Math.max(0, env.findIndex((v) => v > peak * 0.12));
    const off = env.length - 1 - [...env].reverse().findIndex((v) => v > peak * 0.12);
    const span = Math.max(1, off - on);
    let from = on + Math.max(4, Math.round(span * 0.15));
    let to = off - Math.round(span * 0.1);
    if (to - from < 12) [from, to] = [on, off];
    const start = from * hop;
    const length = Math.max(hop * 8, (to - from) * hop);
    const fade = Math.min(Math.floor(rate * 0.06), Math.floor(length / 4));
    const out = this.ctx!.createBuffer(buffer.numberOfChannels, length - fade, rate);
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const src = data[c];
      const dst = out.getChannelData(c);
      for (let i = 0; i < dst.length; i++) {
        const head = src[start + i] ?? 0;
        if (i < fade) {
          // The tail laid over the head, equal-power, so the wrap is seamless.
          const k = i / fade;
          dst[i] = head * Math.sqrt(k) + (src[start + dst.length + i] ?? 0) * Math.sqrt(1 - k);
        } else dst[i] = head;
      }
    }
    this.loops.set(buffer, out);
    return out;
  }

  /**
   * Holds a looping file going in `slot` (a grind, a powerslide) at this level and pitch,
   * starting it (fading in) if it isn't already; returns false with no file to loop.
   */
  private hold(slot: string, name: string, gain: number, rate: number): boolean {
    const choices = this.variants.get(name);
    if (!choices || !this.ctx || (!this.skating && !SNOW_FILES.has(name))) return false;
    const t = this.ctx.currentTime;
    let voice = this.held.get(slot);
    if (!voice || !choices.includes(voice.buffer)) {
      this.release(slot);
      const buffer = choices[Math.floor(Math.random() * choices.length)];
      const src = this.ctx.createBufferSource();
      src.buffer = this.loopOf(buffer);
      src.loop = true;
      const g = this.ctx.createGain();
      g.gain.value = 0;
      src.connect(g).connect(this.master);
      src.start(t, Math.random() * src.buffer.duration);
      voice = { src, gain: g, buffer };
      this.held.set(slot, voice);
    }
    voice.gain.gain.setTargetAtTime(gain, t, 0.08);
    voice.src.playbackRate.setTargetAtTime(rate, t, 0.06);
    return true;
  }

  /** Lets a held sound go, fading it out quickly. */
  private release(slot: string): void {
    const voice = this.held.get(slot);
    if (!voice || !this.ctx) return;
    const t = this.ctx.currentTime;
    voice.gain.gain.setTargetAtTime(0, t, 0.05);
    voice.src.stop(t + 0.4);
    this.held.delete(slot);
  }

  private set(loop: Loop, gain: number, freq?: number): void {
    const t = this.ctx!.currentTime;
    loop.gain.gain.setTargetAtTime(gain, t, 0.04);
    if (freq !== undefined) loop.filter.frequency.setTargetAtTime(freq, t, 0.05);
  }

  // ---------------------------------------------------------------- one-shots

  /** A burst of filtered noise with a sharp attack and exponential tail. */
  private burst(type: BiquadFilterType, freq: number, q: number, gain: number, decay: number, delay = 0): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    src.connect(filter).connect(g).connect(this.out);
    src.start(t, Math.random() * 1.5);
    src.stop(t + decay + 0.05);
  }

  /**
   * Thunder after a lightning flash, `delay` seconds on (further off, later and softer): a
   * dropped-in "thunder" file if there is one, otherwise a long low rumble rolling away.
   */
  thunder(delay: number): void {
    if (!this.ctx || this.muted) return;
    const far = Math.min(1, delay / 3);
    if (this.variants.has('thunder')) {
      window.setTimeout(() => this.sample('thunder', 1 - 0.5 * far, 1, 0.08), delay * 1000);
      return;
    }
    const loud = 1 - 0.55 * far;
    // Near, a crack first.
    if (far < 0.4) this.burst('bandpass', 420, 0.8, 0.5 * loud, 0.35, delay);
    this.burst('lowpass', 150, 0.7, 0.9 * loud, 2.6, delay + 0.05);
    this.burst('lowpass', 95, 0.7, 0.75 * loud, 3.6, delay + 0.3);
    this.burst('lowpass', 220, 0.9, 0.35 * loud, 1.4, delay + 0.9);
  }

  /** A pitched body thump sweeping down, like a deck hitting the ground. */
  private thump(from: number, to: number, gain: number, decay: number, delay = 0, type: OscillatorType = 'sine'): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + decay);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    osc.connect(g).connect(this.out);
    osc.start(t);
    osc.stop(t + decay + 0.05);
  }

  /** Tail snapping the ground. */
  private pop(): void {
    if (this.sample('pop', 1, 1, 0.07)) return;
    if (!this.skating) {
      // A snowboard springs off the snow with a soft whump, not a tail snap.
      this.thump(150, 60, 0.45, 0.14);
      this.burst('lowpass', 500, 0.5, 0.35, 0.12);
      return;
    }
    this.burst('highpass', 1800, 0.7, 0.9, 0.06);
    this.burst('bandpass', 3200, 4, 0.5, 0.04);
    this.thump(220, 70, 0.7, 0.09);
  }

  /** All four wheels coming down; `impact` is the speed into the ground in m/s. */
  private land(impact: number, surface: Surface): void {
    const k = Math.min(1, 0.25 + impact / 10);
    const file = this.firstSample(`land-${surface}`, 'land');
    // Wood lands lower and hollower, sand and snow softer.
    const pitch = surface === 'wood' ? 0.88 : surface === 'sand' || surface === 'snow' ? 0.8 : 1;
    if (file && this.sample(file, 0.5 + 0.7 * k, pitch, 0.06)) return;
    const hollow = surface === 'wood';
    const soft = surface === 'sand' || surface === 'snow';
    this.thump(hollow ? 160 : 120, 45, (soft ? 0.5 : 0.9) * k, hollow ? 0.22 : 0.16);
    this.burst('lowpass', soft ? 500 : 1100, 0.8, 0.8 * k, soft ? 0.25 : 0.14);
    if (!soft) {
      // Trucks and wheels clack a hair after the deck.
      this.burst('bandpass', 2400, 3, 0.5 * k, 0.05, 0.008);
      this.burst('bandpass', 1900, 3, 0.35 * k, 0.05, 0.022);
    }
  }

  /**
   * Trucks or deck locking on. With files: the hit of the right recording (a truck on a rail,
   * on a ledge, or the deck sliding), then its loop held for the grind (see update), each
   * grind pitched a little differently.
   */
  private lock(slide: boolean, rail: boolean): void {
    this.grindSound = null;
    const vary = 1 + (Math.random() * 2 - 1) * 0.06;
    if (!this.skating && !rail) {
      // A snowboard on a jib (a box, a ledge) grinds with the truck recording, slides and all.
      // On a rail it sounds just like a skateboard (below).
      const name = this.firstSample('grind-truck', 'grind-rail');
      if (name && this.sample(name, 1, vary, 0)) {
        this.grindSound = { loop: name, rate: vary };
        return;
      }
    }
    const hit = slide ? this.firstSample('slide-lock', 'slide') : this.firstSample(rail ? 'grind-rail' : 'grind-ledge', 'grind-lock', 'grind');
    if (hit && this.sample(hit, 1, slide ? 0.9 * vary : vary, 0)) {
      // Rails ring higher off the truck recording; slides scrape lower.
      const loop = slide ? this.firstSample('slide') : rail ? this.firstSample('grind-truck', 'grind-rail', 'grind') : this.firstSample('grind-ledge', 'grind-truck', 'grind');
      if (loop) this.grindSound = { loop, rate: (slide ? (rail ? 1 : 0.88) : rail ? 1.15 : 1) * vary };
      return;
    }
    if (slide) {
      this.thump(180, 80, 0.6, 0.12);
      this.burst('bandpass', 1200, 1.5, 0.7, 0.12);
      return;
    }
    this.burst('highpass', 2000, 0.7, 0.8, 0.05);
    for (const [f, g] of [[820, 0.25], [1370, 0.2], [2210, 0.15], [3140, 0.08]]) this.thump(f, f * 0.98, g, 0.35, 0, 'triangle');
  }

  /** Foot scuffing the ground on a push. */
  private push(): void {
    if (this.sample('push', 0.5)) return;
    // A dull, soft scuff of the shoe on the ground: low and muffled, no bright hiss.
    this.burst('lowpass', 320, 0.7, 0.22, 0.22, 0.05);
  }

  /** Body hitting the ground and the board clattering off. */
  private slam(): void {
    if (this.sample('bail')) return;
    this.thump(110, 35, 1, 0.35);
    this.burst('lowpass', 700, 0.7, 1, 0.3);
    let t = 0.08;
    for (let i = 0; i < 5; i++) {
      t += 0.06 + Math.random() * 0.12;
      const g = 0.5 * (1 - i / 6);
      this.burst('bandpass', 1600 + Math.random() * 1400, 3, g, 0.06, t);
      this.thump(200 + Math.random() * 100, 70, g * 0.6, 0.08, t);
    }
  }

  /**
   * The locals skating near you (see Bots.skatersNear): their wheels rolling (the nearest one's),
   * their pops, landings, pushes and slams, quieter the further off they are and panned to where
   * they are. `ear` is where you hear from (the camera) and `right` its right, level.
   */
  locals(skaters: readonly Skater[], ear: { x: number; y: number; z: number }, right: { x: number; z: number }, active: boolean): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    if (!this.localRoll) {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 800;
      filter.Q.value = 0.8;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const pan = ctx.createStereoPanner();
      src.connect(filter).connect(gain).connect(pan).connect(this.master);
      src.start(0, Math.random() * 2);
      this.localRoll = { filter, gain, pan };
    }
    const fire = active && !this.muted;
    let nearest: Skater | null = null;
    let nearestD = Infinity;
    for (const s of skaters) {
      const dx = s.pos.x - ear.x;
      const dy = s.pos.y - ear.y;
      const dz = s.pos.z - ear.z;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const was = this.localWas.get(s);
      if (!was) {
        this.localWas.set(s, { mode: s.mode, vy: s.vel.y, push: s.pushPhase });
        continue;
      }
      if (fire && d < LOCAL_RANGE) {
        // Quieter with distance (and quieter than yours to begin with), off to the side they're on.
        const far = 1 - d / LOCAL_RANGE;
        const g = far * far * 0.55;
        const pan = Math.max(-1, Math.min(1, ((dx * right.x + dz * right.z) / Math.max(1, d)) * 0.9));
        const event = (play: () => void, loud = 1): void => {
          const eg = ctx.createGain();
          eg.gain.value = g * loud;
          const ep = ctx.createStereoPanner();
          ep.pan.value = pan;
          eg.connect(ep).connect(this.master);
          this.out = eg;
          play();
          this.out = this.master;
          window.setTimeout(() => {
            eg.disconnect();
            ep.disconnect();
          }, 2500);
        };
        if (s.mode === 'air' && was.mode === 'ground' && s.vel.y > 1) event(() => this.pop(), 0.8);
        if (s.mode === 'ground' && (was.mode === 'air' || was.mode === 'grind')) event(() => this.land(Math.max(0, -was.vy), s.surface));
        if (s.mode === 'bail' && was.mode !== 'bail') event(() => this.slam(), 0.5);
        if (s.mode === 'ground' && s.pushPhase > was.push + 0.5) event(() => this.push(), 0.8);
      }
      was.mode = s.mode;
      was.vy = s.vel.y;
      was.push = s.pushPhase;
      if (s.mode === 'ground' && d < nearestD) {
        nearest = s;
        nearestD = d;
      }
    }
    // The nearest one's wheels, rolling.
    const roll = this.localRoll;
    if (fire && nearest && nearestD < LOCAL_RANGE) {
      const speed = Math.hypot(nearest.vel.x, nearest.vel.z);
      const far = 1 - nearestD / LOCAL_RANGE;
      roll.gain.gain.setTargetAtTime(Math.min(1, speed / 7) * far * far * 0.12, t, 0.15);
      roll.filter.frequency.setTargetAtTime(600 + speed * 60, t, 0.2);
      const dx = nearest.pos.x - ear.x;
      const dz = nearest.pos.z - ear.z;
      roll.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, ((dx * right.x + dz * right.z) / Math.max(1, nearestD)) * 0.9)), t, 0.15);
    } else roll.gain.gain.setTargetAtTime(0, t, 0.2);
  }

  /**
   * Menu noises: a soft tick moving through a menu, a little rising chirp picking something, a
   * falling one going back, and a quick three-note arpeggio opening a menu. A dropped-in
   * ui-move, ui-select, ui-back or ui-open file plays instead.
   */
  /**
   * A one-shot that's only ever a dropped-in file (spells, PVE: see the README in assets/sounds),
   * skating or snowboarding; with no file for it, nothing plays.
   */
  effect(name: string, gain = 0.8): void {
    const choices = this.variants.get(name);
    if (!choices || !this.ctx || this.muted) return;
    const src = this.ctx.createBufferSource();
    src.buffer = choices[Math.floor(Math.random() * choices.length)];
    src.playbackRate.value = 1 + (Math.random() * 2 - 1) * 0.05;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    src.connect(g).connect(this.master);
    src.start();
  }

  ui(kind: 'move' | 'select' | 'back' | 'open'): void {
    if (!this.ctx || this.muted) return;
    this.uiOut.gain.value = this.volume;
    const file = this.samples.get(`ui-${kind}`);
    if (file) {
      const src = this.ctx.createBufferSource();
      src.buffer = file;
      src.connect(this.uiOut);
      src.start();
      return;
    }
    const blip = (from: number, to: number, length: number, delay: number, gain: number) => {
      const t = this.ctx!.currentTime + delay;
      const osc = this.ctx!.createOscillator();
      osc.type = 'square';
      osc.frequency.setValueAtTime(from, t);
      osc.frequency.exponentialRampToValueAtTime(to, t + length);
      const g = this.ctx!.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(gain, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + length);
      osc.connect(g).connect(this.uiOut);
      osc.start(t);
      osc.stop(t + length + 0.02);
    };
    if (kind === 'move') blip(740, 720, 0.035, 0, 0.022);
    else if (kind === 'select') {
      blip(660, 660, 0.05, 0, 0.026);
      blip(990, 990, 0.08, 0.045, 0.024);
    } else if (kind === 'back') {
      blip(740, 740, 0.05, 0, 0.024);
      blip(494, 494, 0.08, 0.045, 0.022);
    } else {
      blip(523, 523, 0.05, 0, 0.022);
      blip(659, 659, 0.05, 0.045, 0.022);
      blip(784, 784, 0.09, 0.09, 0.022);
    }
  }

  /** Clinks owed to the keys' jingle, and the gap left before the next can sound. */
  private keyClinks = 0;
  private keyGap = 0;

  /**
   * The keys on the carabiner jingling (the locker's KEYS): `level` is how hard they're knocking
   * about this frame, 0..1 (see SkaterModel.keysJingle). The harder, the more and louder the
   * clinks. A dropped-in `keys` file (or keys-1, keys-2...) plays for each clink instead.
   */
  keys(level: number, dt: number, active: boolean): void {
    if (!this.ctx || this.muted || !active || level <= 0.02) {
      this.keyClinks = 0;
      return;
    }
    this.keyGap -= dt;
    this.keyClinks += level * 14 * dt;
    if (this.keyClinks < 1 || this.keyGap > 0) return;
    this.keyClinks = 0;
    this.keyGap = 0.06;
    // Very faint: a little tinkle in the background, under the board.
    const gain = 0.005 + 0.016 * level;
    if (this.sample('keys', gain * 4, 1, 0.12)) return;
    // Keys knocking on keys: one or two bright, short metal ticks a hair apart.
    const ticks = level > 0.5 ? 2 : 1;
    for (let i = 0; i < ticks; i++) {
      const f = 3000 + Math.random() * 4200;
      this.thump(f, f * 0.97, gain * (1 - i * 0.3), 0.04 + Math.random() * 0.06, i * 0.011 + Math.random() * 0.008, 'triangle');
    }
  }

  /**
   * LUH BELL rung by you (the locker's BIG TRICK: see skater/bell.ts), skating or snowboarding: a
   * dropped-in "bell" file, else a struck bell's ring, its overtones dying away; `rate` the note
   * (how fast it's played: 1 the file's own pitch).
   */
  bell(rate = 1): void {
    if (!this.ctx || this.muted) return;
    if (this.sample('bell', 1, rate, 0)) return;
    // (A bell's partials aren't whole multiples: that's what makes it a bell and not a tone.)
    for (const [k, gain, decay] of [
      [1, 0.32, 1.6],
      [2.0, 0.16, 1.1],
      [2.76, 0.12, 0.8],
      [5.4, 0.06, 0.45],
    ] as const) {
      this.thump(1046 * rate * k, 1046 * rate * k * 0.998, gain, decay);
    }
  }

  /** Picking the board up or putting it down. */
  boardClack(): void {
    if (!this.ctx || this.muted) return;
    if (this.sample('board')) return;
    this.burst('bandpass', 1800, 2.5, 0.5, 0.06);
    this.thump(260, 110, 0.4, 0.07);
  }

  // ---------------------------------------------------------------- per frame

  /**
   * Reads the skater after this frame's physics. `active` is false in menus, paused or on
   * foot, which silences the board.
   */
  update(s: Skater, dt: number, active: boolean): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    // On a snowboard everything's quieter and muffled, like riding on pillows.
    const soft = s.snowboard;
    this.master.gain.setTargetAtTime(this.muted || !active ? 0 : VOLUME * this.volume * (soft ? 0.55 : 1), t, 0.05);
    // (Not on a rail or jib: metal rings the same on either board.)
    this.softness.frequency.setTargetAtTime(soft && s.mode !== 'grind' ? 900 : 20000, t, 0.1);

    // A new map means a new skater: nothing carries over from the old one.
    if (s !== this.skater) {
      this.skater = s;
      this.mode = s.mode;
      this.tricking = !!s.trick;
      this.pushPhase = s.pushPhase;
      this.velY = s.vel.y;
    }

    const speed = Math.hypot(s.vel.x, s.vel.z);
    const tricking = !!s.trick;
    const fire = active && !this.muted;
    this.skating = !s.snowboard;
    // Off the skateboard, any skate recordings still looping fade away.
    if (!this.skating) for (const loop of this.sampleLoops.values()) loop.gain.gain.setTargetAtTime(0, t, 0.1);

    // (On a snowboard the hoverboard's long gone: see hover.)
    const hover = this.hover && this.skating;
    if (fire) {
      if (s.mode === 'air' && tricking && !(this.mode === 'air' && this.tricking)) this.pop();
      if (s.mode === 'ground' && this.mode === 'air' && !hover) this.land(Math.max(0, -this.velY), s.surface);
      if (s.mode === 'grind' && this.mode !== 'grind' && s.grind) {
        if (this.mode === 'air' && !hover) this.land(Math.max(0, -this.velY) * 0.5, 'concrete');
        this.lock(hover || isSlide(s.grind.name), s.grind.edge.kind === 'rail');
      }
      if (s.mode === 'bail' && this.mode !== 'bail') this.slam();
      if (s.mode === 'ground' && s.pushPhase > this.pushPhase + 0.5) this.push();
      // A flip or shove starting (or another added), catching it, grabbing, kicking a
      // powerslide, pressing a butter: these only play from dropped-in files.
      const m = s.mode === 'air' ? s.trickMotion : null;
      // The flick (kickflip, heelflip) and the scoop (shove-it, 360 shove), each as it starts.
      if (m && m.flip !== 0 && m.flip !== this.flipMotion) this.sample('flip', 0.02, 2, 0.06);
      if (m && m.shove !== 0 && m.shove !== this.shoveMotion && !this.sample('shove', 0.3, 2, 0.06)) this.sample('flip', 0.3, 1.8);
      if (s.mode === 'air' && s.boardCaught && !this.caught && this.tricking) this.sample('catch');
      if (s.grab && !this.grabbing) this.sample('grab');
      if (s.powersliding && !this.sliding) this.sample(hover ? 'slide' : 'powerslide', 0.9, 1, 0.05);
      const buttering = s.snowboard && Math.abs(s.butter) > 0.5;
      if (buttering && !this.buttering) this.sample('butter');
    }

    // Rolling: wheels hiss brighter with speed, plus a low rumble; wood booms, sand hushes.
    const rolling = s.mode === 'ground' && !hover ? Math.min(1, speed / 9) : 0;
    const surface = s.surface;
    // A snowboard on snow is a soft hush, far quieter than wheels.
    const [bright, low] = s.snowboard ? [0.3, 0.3] : surface === 'wood' ? [0.5, 1.4] : surface === 'sand' ? [0.12, 0.5] : [1, 1];
    const rollFile = this.firstSample(`roll-${surface}`, 'roll');
    for (const name of ['roll', 'roll-wood', 'roll-snow', 'roll-sand', 'roll-concrete']) if (name !== rollFile) this.sampleLoop(name, 0);
    // The rolling file: louder, a little higher and brighter the faster you go; deeper and
    // hollower on wood, hushed on sand. A little of the built-in rumble stays under it for body.
    const pace = Math.min(1, speed / 11);
    const onWood = surface === 'wood' && rollFile === 'roll';
    const onSand = surface === 'sand' && rollFile === 'roll';
    const rollLevel = rolling > 0 ? (0.25 + 0.75 * pace) * (onSand ? 0.3 : 1) : 0;
    // A slow waver in pitch, so even a short recording never sits still.
    const drift = 1 + Math.sin(t * 0.7) * 0.015 + Math.sin(t * 1.9) * 0.008;
    const rollRate = (0.82 + 0.36 * pace) * (onWood ? 0.85 : 1) * drift;
    const rollTone = (onWood ? 1800 : 2600) + pace * (onWood ? 2600 : 5400);
    if (rollFile && this.sampleLoop(rollFile, rollLevel * 0.85, rollRate, rollTone)) {
      this.set(this.roll, 0);
      this.set(this.rumble, rolling * 0.22 * low, 110 + speed * 10);
    } else {
      this.set(this.roll, rolling * 0.18 * bright, (surface === 'wood' ? 500 : 700) + speed * 70);
      this.set(this.rumble, rolling * 0.55 * low, 120 + speed * 12);
    }
    // The hoverboard instead (see hover): a dark whisper of air, a shade louder and brighter the
    // faster it goes. Silent off it.
    const on = fire && hover && s.mode !== 'bail';
    this.set(this.hum.air, on ? 0.002 + 0.005 * pace : 0, 350 + pace * 450);

    // Cracks in the pavement, gaps between boardwalk planks.
    if (fire && s.mode === 'ground' && surface !== 'sand' && speed > 1 && !hover) {
      this.gapDistance += speed * dt;
      const spacing = surface === 'wood' ? 0.9 : 2.2;
      if (this.gapDistance > spacing) {
        this.gapDistance = 0;
        const g = Math.min(1, speed / 10) * (surface === 'wood' ? 0.4 : 0.28);
        if (!this.sample(surface === 'wood' ? 'plank' : 'crack', g * 2.5)) {
          this.thump(surface === 'wood' ? 150 : 110, 60, g, 0.06);
          this.burst('bandpass', 1500, 2, g * 0.5, 0.03, 0.012);
        }
      }
    }

    // Powerslides and sliding a landing round scrape the wheels.
    // (A snowboard's carves and skids scrape much more softly than wheels.)
    const scrape = s.mode === 'ground' ? Math.min(1, s.powerslide * speed / 6) * (s.snowboard ? 0.35 : 1) : 0;
    // A held powerslide keeps scraping from the file's loop, lower as it slows.
    const heldSlide = fire && s.powersliding && s.mode === 'ground' && this.hold('scrape', hover ? 'slide' : 'powerslide', 0.2 + 0.5 * scrape, 0.8 + Math.min(1, speed / 10) * 0.3);
    if (!heldSlide) this.release('scrape');
    // (No wheels to scrape on the hoverboard: its powerslide's the deck sliding, held above.)
    if (heldSlide || hover || this.sampleLoop('scrape', scrape)) this.set(this.scrape, 0);
    else this.set(this.scrape, scrape * 0.35);

    // Grinding: metal grinds hiss and ring, slides scrape lower.
    const grinding = s.mode === 'grind' && s.grind ? s.grind : null;
    const g = grinding ? Math.min(1, grinding.speed / 7) : 0;
    const slide = grinding ? isSlide(grinding.name) : false;
    // With files, the grind holds its loop: louder and higher the faster you're going, with a
    // slow waver so the repeat doesn't show.
    const sound = this.grindSound;
    const waver = 1 + Math.sin(t * 5.3) * 0.012 + Math.sin(t * 1.7) * 0.02;
    const heldGrind = fire && grinding && sound ? this.hold('grind', sound.loop, 0.3 + 0.5 * g, sound.rate * (0.85 + 0.3 * g) * waver) : false;
    if (!heldGrind) this.release('grind');
    if (!grinding) this.grindSound = null;
    if (grinding && !heldGrind) {
      this.set(this.grind, (slide ? 0.35 : 0.3) * (0.4 + 0.6 * g), slide ? 900 + g * 500 : 2400 + g * 900);
      this.grind.filter.Q.setTargetAtTime(slide ? 1.2 : 3, t, 0.05);
      this.ring.gain.setTargetAtTime(slide ? 0 : 0.025 * (0.5 + g), t, 0.04);
    } else {
      this.set(this.grind, 0);
      this.ring.gain.setTargetAtTime(0, t, 0.03);
    }

    // The board whistling round in a flip or shove, plus wind on big airs.
    let spin = 0;
    if (s.trick && dt > 0) {
      const dRoll = Math.abs(s.trick.roll.angle - this.roll0);
      const dYaw = Math.abs(s.trick.yaw.angle - this.yaw0);
      if (this.tricking) spin = Math.min(1, (dRoll + dYaw) / dt / 25);
      this.roll0 = s.trick.roll.angle;
      this.yaw0 = s.trick.yaw.angle;
    }
    const wind = s.mode === 'air' ? Math.min(1, s.vel.length() / 14) * 0.08 : 0;
    this.set(this.whoosh, spin * 0.1 + (this.sampleLoop('wind', wind * 8) ? 0 : wind), 500 + spin * 1200);

    this.mode = s.mode;
    this.tricking = tricking;
    this.caught = s.boardCaught;
    this.grabbing = !!s.grab;
    const tm = s.mode === 'air' ? s.trickMotion : null;
    this.flipMotion = tm?.flip ?? 0;
    this.shoveMotion = tm?.shove ?? 0;
    this.sliding = s.powersliding;
    this.buttering = s.snowboard && Math.abs(s.butter) > 0.5;
    this.pushPhase = s.pushPhase;
    this.velY = s.vel.y;
  }
}
