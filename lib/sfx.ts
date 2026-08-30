import { Howl } from "howler";

/** Tiny sound-effects helper. Recordings are trimmed CC0 mp3s (see public/sfx/CREDITS.md);
 *  the only WAV left is click.wav from scripts/generate-sfx.mjs. */

const DEFAULT_VOLUME: Record<string, number> = {
  step1: 0.55,
  step2: 0.55,
  purr: 0.6,
  throw: 0.4,
  fart: 0.22, // quiet, as requested
  drink: 0.55,
  desk: 0.12,
  slide: 0.45,
  fridge: 0.5,
  marker: 0.3,
  chain: 0.5,
  trapdoor: 0.55,
  bounce: 0.5,
  easy: 0.8,
  cheer: 0.5,
  click: 0.5,
  quest: 0.22,
  shot: 0.34, // fired several times a second at the range, so it sits well under the rest
  plink: 0.42,
};

// bounces come from physics collisions, which can fire in bursts — throttle them
let lastBounce = 0;
/** impact: roughly the collision speed; scales volume and is ignored when tiny.
 *  `gain` scales the whole thing (e.g. the tiny skill balls at a whisper). */
export const playBounce = (impact: number, rate = 1, gain = 1) => {
  const now = performance.now();
  if (impact < 8 || now - lastBounce < 90) return;
  lastBounce = now;
  playSfx("bounce", { volume: Math.min(0.55, 0.1 + impact * 0.006) * gain, rate: rate * (0.95 + Math.random() * 0.1) });
};

// ---------- looping sounds (e.g. the marker while drawing) ----------
const loops = new Map<string, { h: Howl; id: number }>();
export const startLoop = (name: string, volume?: number) => {
  if (typeof window === "undefined" || loops.has(name)) return;
  try {
    const h = new Howl({ src: [`/sfx/${name}.${MP3.has(name) ? "mp3" : "wav"}`], loop: true, volume: volume ?? DEFAULT_VOLUME[name] ?? 0.4 });
    loops.set(name, { h, id: h.play() });
  } catch {
    /* audio not unlocked yet */
  }
};
export const stopLoop = (name: string) => {
  const l = loops.get(name);
  if (!l) return;
  loops.delete(name);
  try {
    l.h.stop(l.id);
  } catch {
    /* already gone */
  }
};

/** Names served from downloaded CC0 recordings (public/sfx/*.mp3, see CREDITS.md).
 *  Everything else (e.g. the seamless marker loop) uses the generated WAVs. */
const MP3 = new Set(["step1", "step2", "purr", "throw", "fart", "drink", "desk", "slide", "fridge", "chain", "trapdoor", "bounce", "easy", "marker", "cheer"]);

/** Recordings are often longer than the action — cut with a quick fade after this many ms. */
const CUT_MS: Record<string, number> = {
  step1: 450,
  step2: 450,
  purr: 1600,
  throw: 900,
  fart: 1400,
  drink: 1900,
  desk: 1800,
  slide: 1400,
  fridge: 1600,
  chain: 1000,
  trapdoor: 1500,
  bounce: 450,
  cheer: 2800,
};

const cache = new Map<string, Howl>();
const get = (name: string) => {
  let h = cache.get(name);
  if (!h) {
    h = new Howl({ src: [`/sfx/${name}.${MP3.has(name) ? "mp3" : "wav"}`] });
    cache.set(name, h);
  }
  return h;
};

/** Stop every playing instance of a sound (e.g. to restart a clip from the top). */
export const stopSfx = (name: string) => {
  const h = cache.get(name);
  if (h) h.stop();
};

export const playSfx = (name: string, opts?: { volume?: number; rate?: number }) => {
  if (typeof window === "undefined") return;
  try {
    const h = get(name);
    const id = h.play();
    h.volume(opts?.volume ?? DEFAULT_VOLUME[name] ?? 0.5, id);
    if (opts?.rate) h.rate(opts.rate, id);
    const cut = CUT_MS[name];
    if (cut) {
      setTimeout(() => {
        try {
          h.fade(h.volume(id) as number, 0, 160, id);
          setTimeout(() => h.stop(id), 180);
        } catch {
          /* instance already ended */
        }
      }, cut);
    }
  } catch {
    /* audio not unlocked yet — skip silently */
  }
};

// ---------- chat "voice" ----------
// Synthesised rather than sampled: one short pitched blip per letter is exactly how Animal Crossing does
// it, and it costs no asset, no download and no cache entry.
let ac: AudioContext | null = null;
const audioCtx = () => {
  if (typeof window === "undefined") return null;
  if (!ac) {
    const C = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!C) return null;
    ac = new C();
  }
  if (ac.state === "suspended") void ac.resume();
  return ac;
};

const CHATTER_MAX = 12; // long messages would otherwise drone on well past the bubble

/** Animalese: gibberish speech for a chat bubble. `voice` gives each speaker a consistent pitch. */
export const playChatter = (text: string, voice = 0) => {
  const ctx = audioCtx();
  if (!ctx) return;
  const letters = text.replace(/[^a-zA-Z]/g, "").slice(0, CHATTER_MAX);
  if (!letters) return;
  const base = 205 + (Math.abs(voice) % 7) * 27;
  let t = ctx.currentTime;
  for (const ch of letters) {
    const n = ch.toLowerCase().charCodeAt(0) - 97; // 0..25, drives both pitch and "vowel"
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 900 + n * 62;
    filter.Q.value = 3;
    osc.type = "square";
    osc.frequency.setValueAtTime(base + n * 13, t);
    osc.frequency.exponentialRampToValueAtTime(base + n * 8 + 40, t + 0.07);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.075, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.085);
    osc.connect(filter).connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.1);
    t += 0.072;
  }
};

let stepFlip = false;
/** Alternating footsteps with a little natural variation. */
export const playFootstep = (sprint: boolean) => {
  stepFlip = !stepFlip;
  playSfx(stepFlip ? "step1" : "step2", { rate: (sprint ? 1.12 : 1) * (0.92 + Math.random() * 0.16) });
};
