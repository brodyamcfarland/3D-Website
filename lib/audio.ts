import { useSyncExternalStore } from "react";

/**
 * All sound is synthesised — no files to download. A low two-voice drone for the void, a band of
 * filtered noise that becomes wind as you pick up speed, and short sine blips for the UI.
 *
 * The AudioContext can only start inside a user gesture, so nothing exists until unlock() is called
 * from the intro's Enter button.
 */

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let windGain: GainNode | null = null;
let windFilter: BiquadFilterNode | null = null;
/** The drone's voices and the pitches they start at, for shifting key (see arrive). */
const drone: { osc: OscillatorNode; base: number }[] = [];

const MKEY = "muted";
let muted = (() => {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(MKEY) === "1";
  } catch {
    return false;
  }
})();
const VOLUME = 0.32;

const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
export const useMuted = () =>
  useSyncExternalStore(
    subscribe,
    () => muted,
    () => false,
  );

export const setMuted = (m: boolean) => {
  muted = m;
  try {
    localStorage.setItem(MKEY, m ? "1" : "0");
  } catch {
    /* private mode */
  }
  if (ctx && master) master.gain.setTargetAtTime(m ? 0 : VOLUME, ctx.currentTime, 0.15);
  listeners.forEach((l) => l());
};

const noiseBuffer = (c: AudioContext) => {
  const len = c.sampleRate * 2;
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  // pinkish: a running average takes the hiss off white noise
  let last = 0;
  for (let i = 0; i < len; i++) {
    last = last * 0.97 + (Math.random() * 2 - 1) * 0.03;
    d[i] = last * 6;
  }
  return buf;
};

export const unlockAudio = () => {
  if (ctx || typeof window === "undefined") return;
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return;
  const c = new AC();
  ctx = c;
  master = c.createGain();
  master.gain.value = 0;
  master.connect(c.destination);
  master.gain.setTargetAtTime(muted ? 0 : VOLUME, c.currentTime, 1.2);

  // drone: two detuned voices a fifth apart, through a slowly breathing low-pass
  const droneFilter = c.createBiquadFilter();
  droneFilter.type = "lowpass";
  droneFilter.frequency.value = 420;
  droneFilter.Q.value = 0.7;
  const droneGain = c.createGain();
  droneGain.gain.value = 0.22;
  droneFilter.connect(droneGain).connect(master);
  for (const [f, type, g] of [
    [55, "sine", 0.6],
    [55.4, "triangle", 0.25],
    [82.4, "sine", 0.35],
    [110.2, "sine", 0.12],
  ] as const) {
    const o = c.createOscillator();
    o.type = type;
    o.frequency.value = f;
    const og = c.createGain();
    og.gain.value = g;
    o.connect(og).connect(droneFilter);
    o.start();
    drone.push({ osc: o, base: f });
  }
  const lfo = c.createOscillator();
  lfo.frequency.value = 0.05;
  const lfoAmt = c.createGain();
  lfoAmt.gain.value = 180;
  lfo.connect(lfoAmt).connect(droneFilter.frequency);
  lfo.start();

  // wind: looping noise through a band-pass whose level and centre follow your speed
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c);
  src.loop = true;
  windFilter = c.createBiquadFilter();
  windFilter.type = "bandpass";
  windFilter.frequency.value = 300;
  windFilter.Q.value = 0.9;
  windGain = c.createGain();
  windGain.gain.value = 0;
  src.connect(windFilter).connect(windGain).connect(master);
  src.start();

  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => {
      if (!ctx) return;
      if (document.hidden) void ctx.suspend();
      else void ctx.resume();
    });
  }
};

/** Whether sound is muted (for Bitboard's skate sounds, which run on their own). */
export const isMuted = () => muted;

/**
 * Rolling onto a place: the drone glides into its key (`semitones` from home, or 0 back home) and,
 * arriving, a soft chord swells and fades.
 */
export const arrive = (semitones: number, swell: boolean) => {
  if (!ctx || !master) return;
  const now = ctx.currentTime;
  const ratio = Math.pow(2, semitones / 12);
  for (const v of drone) v.osc.frequency.setTargetAtTime(v.base * ratio, now, 1.2);
  if (!swell) return;
  const root = 220 * ratio;
  for (const [mult, g] of [
    [1, 0.05],
    [1.5, 0.035],
    [2.52, 0.025],
  ] as const) {
    const o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.value = root * mult;
    const og = ctx.createGain();
    og.gain.setValueAtTime(0, now);
    og.gain.linearRampToValueAtTime(g, now + 0.6);
    og.gain.exponentialRampToValueAtTime(0.0001, now + 3.2);
    o.connect(og).connect(master);
    o.start(now);
    o.stop(now + 3.3);
  }
};

/** Called every frame with the pilot's speed (units/s) and boost (0..1). */
export const setFlightAudio = (speed: number, boost: number) => {
  if (!ctx || !windGain || !windFilter) return;
  const k = Math.min(1, speed / 70);
  windGain.gain.setTargetAtTime(0.02 + k * k * 0.5 + boost * 0.08, ctx.currentTime, 0.12);
  windFilter.frequency.setTargetAtTime(240 + k * 900 + boost * 400, ctx.currentTime, 0.12);
};

/** A short pitched blip. `kind` picks the interval so open / close / hover read differently. */
export const blip = (kind: "hover" | "open" | "close" | "enter" = "hover") => {
  if (!ctx || !master || muted) return;
  const t = ctx.currentTime;
  const notes = { hover: [880], open: [660, 990], close: [740, 495], enter: [330, 495, 740] }[kind];
  notes.forEach((f, i) => {
    const o = ctx!.createOscillator();
    o.type = "sine";
    o.frequency.value = f;
    const g = ctx!.createGain();
    const at = t + i * 0.07;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(kind === "hover" ? 0.05 : 0.09, at + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, at + (kind === "enter" ? 0.9 : 0.28));
    o.connect(g).connect(master!);
    o.start(at);
    o.stop(at + 1);
  });
};

/** One plucked note, `semi` semitones above C5. The building block of the game sounds. */
const pluck = (semi: number, at: number, len = 0.5, vol = 0.08, type: OscillatorType = "triangle") => {
  if (!ctx || !master) return;
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = 523.25 * Math.pow(2, semi / 12);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(vol, at + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, at + len);
  o.connect(g).connect(master);
  o.start(at);
  o.stop(at + len + 0.05);
};

const PENTA = [0, 2, 4, 7, 9];

/** A gate: a rising pentatonic step (so a clean run plays a scale) over a short rush of air. */
export const gateSound = (step: number, kind: "start" | "next" | "finish" | "loose") => {
  if (!ctx || !master || muted) return;
  const t = ctx.currentTime;
  if (kind === "finish") {
    [0, 4, 7, 12, 16, 19, 24].forEach((s, i) => pluck(s, t + i * 0.07, 1.1, 0.07));
  } else if (kind === "loose") {
    pluck(-5, t, 0.3, 0.05, "sine");
  } else {
    const n = kind === "start" ? 0 : step;
    const semi = PENTA[n % 5] + 12 * Math.min(2, Math.floor(n / 5) % 3);
    pluck(semi, t, 0.6, 0.08);
    pluck(semi + 12, t + 0.05, 0.35, 0.03, "sine");
  }
  // whoosh: a burst of the wind band, swept up
  if (windGain && windFilter) {
    windGain.gain.cancelScheduledValues(t);
    windGain.gain.setValueAtTime(0.7, t);
    windFilter.frequency.setValueAtTime(1800, t);
  }
};

/** Picking up a shard: a bright little two-note sparkle. */
export const shardSound = (count: number) => {
  if (!ctx || !master || muted) return;
  const t = ctx.currentTime;
  const base = 19 + (count % 3) * 2;
  pluck(base, t, 0.25, 0.045, "sine");
  pluck(base + 7, t + 0.045, 0.3, 0.035, "sine");
};

/** A soft thud when you scrape an island. Rate-limited by the caller. */
export const bumpSound = () => {
  if (!ctx || !master || muted) return;
  pluck(-24, ctx.currentTime, 0.25, 0.12, "sine");
};

/** A punch: a low thump with a crack of air on top. */
export const punchSound = () => {
  if (!ctx || !master || muted) return;
  const t = ctx.currentTime;
  const o = ctx.createOscillator();
  o.type = "sine";
  o.frequency.setValueAtTime(150, t);
  o.frequency.exponentialRampToValueAtTime(42, t + 0.22);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.32, t + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + 0.35);
  if (windGain && windFilter) {
    windGain.gain.cancelScheduledValues(t);
    windGain.gain.setValueAtTime(0.9, t);
    windFilter.frequency.setValueAtTime(2400, t);
  }
};
