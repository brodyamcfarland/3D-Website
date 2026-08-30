// Synthesizes the game's sound effects as small mono WAVs in public/sfx/.
//   node scripts/generate-sfx.mjs
// All foley is generated (no external assets): footsteps, purr, throw whoosh,
// a quiet fart, drink gulps and the standing-desk motor. Tweak + re-run freely.
import { mkdirSync, writeFileSync } from "node:fs";

const SR = 22050;

const wav = (samples) => {
  const n = samples.length;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(samples[i] * 32767))), 44 + i * 2);
  return buf;
};

mkdirSync("public/sfx", { recursive: true });

// These are now served from trimmed CC0 recordings (public/sfx/*.mp3, see CREDITS.md), so their
// synth versions are kept here as reference but no longer written — the WAVs were dead weight.
// Delete a name from this set to go back to the generated version.
const SERVED_AS_MP3 = new Set(["step1", "step2", "purr", "throw", "fart", "drink", "slide", "chain", "trapdoor", "bounce", "marker", "fridge", "desk"]);

const save = (name, samples) => {
  if (SERVED_AS_MP3.has(name)) {
    console.log(`${name}: skipped (served as mp3)`);
    return;
  }
  writeFileSync(`public/sfx/${name}.wav`, wav(samples));
  console.log(`public/sfx/${name}.wav (${(samples.length / SR).toFixed(2)}s)`);
};

const seconds = (s) => Math.round(s * SR);
/** one-pole lowpass factory */
const lowpass = (fc) => {
  let y = 0;
  return (x, f = fc) => {
    const k = 1 - Math.exp((-2 * Math.PI * f) / SR);
    y += k * (x - y);
    return y;
  };
};

// ---------- footsteps: soft thump + brushed noise, two variants ----------
for (const [name, thump] of [["step1", 72], ["step2", 56]]) {
  const N = seconds(0.15);
  const lp = lowpass(900);
  const out = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const t = i / SR;
    const amp = Math.exp(-t * 38);
    out[i] = (Math.sin(2 * Math.PI * thump * t) * Math.exp(-t * 46) * 0.8 + lp((Math.random() * 2 - 1)) * 0.5) * amp;
  }
  save(name, out);
}

// ---------- purr: low rumble trilled at ~24 Hz, smooth in/out (matches the 1.2s pet) ----------
{
  const N = seconds(1.35);
  const lp = lowpass(400);
  const out = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const t = i / SR;
    const fade = Math.min(1, t / 0.15, (N / SR - t) / 0.2);
    const trill = 0.55 + 0.45 * Math.sin(2 * Math.PI * 24 * t);
    const rumble = Math.sin(2 * Math.PI * (88 + Math.sin(2 * Math.PI * 1.7 * t) * 6) * t) * 0.5;
    out[i] = (rumble + lp(Math.random() * 2 - 1) * 0.35) * trill * fade * 0.8;
  }
  save("purr", out);
}

// ---------- throw: airy whoosh (noise through a sweeping lowpass) ----------
{
  const N = seconds(0.34);
  const lp = lowpass(300);
  const out = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const t = i / SR;
    const p = t / (N / SR);
    const amp = Math.sin(Math.PI * p) ** 1.5;
    const fc = 300 + 2400 * Math.sin(Math.PI * p);
    out[i] = lp(Math.random() * 2 - 1, fc) * amp * 0.9;
  }
  save("throw", out);
}

// ---------- fart: low flappy buzz sliding down (played quietly) ----------
{
  const N = seconds(0.42);
  const out = new Float32Array(N);
  let ph = 0;
  for (let i = 0; i < N; i++) {
    const t = i / SR;
    const p = t / (N / SR);
    const f = 74 - 26 * p + Math.sin(2 * Math.PI * 9 * t) * 5;
    ph += f / SR;
    const buzz = Math.tanh(Math.sin(2 * Math.PI * ph) * 3);
    const flutter = 0.5 + 0.5 * Math.sin(2 * Math.PI * (27 + 8 * p) * t);
    out[i] = buzz * flutter * Math.exp(-t * 5.5) * 0.85;
  }
  save("fart", out);
}

// ---------- drink: three descending gulps ----------
{
  const N = seconds(1.05);
  const out = new Float32Array(N);
  for (const start of [0.05, 0.4, 0.75]) {
    const gulpN = seconds(0.2);
    for (let i = 0; i < gulpN; i++) {
      const t = i / SR;
      const p = t / 0.2;
      const f = 340 - 190 * p;
      const idx = seconds(start) + i;
      if (idx < N) out[idx] += Math.sin(2 * Math.PI * f * t) * Math.sin(Math.PI * p) * 0.55 + (Math.random() * 2 - 1) * 0.05 * Math.exp(-t * 60);
    }
  }
  save("drink", out);
}

// ---------- slide: closet door rolling on its track, ending in a soft thunk ----------
{
  const N = seconds(0.8);
  const lp = lowpass(300);
  const out = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const t = i / SR;
    const p = t / (N / SR);
    const amp = Math.sin(Math.PI * Math.min(1, p * 1.15)) ** 0.8;
    const fc = 220 + 700 * Math.sin(Math.PI * p);
    const roll = lp(Math.random() * 2 - 1, fc) * 0.75;
    const rumble = Math.sin(2 * Math.PI * 42 * t) * 0.18;
    out[i] = (roll + rumble) * amp;
    if (t > 0.66) out[i] += Math.sin(2 * Math.PI * 70 * (t - 0.66)) * Math.exp(-(t - 0.66) * 45) * 0.5; // thunk
  }
  save("slide", out);
}

// ---------- chain: pull-chain click-clack with a little link jingle ----------
{
  const N = seconds(0.32);
  const out = new Float32Array(N);
  for (const [start, f] of [[0.0, 2600], [0.09, 2000], [0.16, 2300]]) {
    for (let i = 0; i < seconds(0.08); i++) {
      const t = i / SR;
      const idx = seconds(start) + i;
      if (idx < N) out[idx] += Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 90) * 0.5 + (Math.random() * 2 - 1) * Math.exp(-t * 120) * 0.25;
    }
  }
  save("chain", out);
}

// ---------- trapdoor: wooden creak swinging open, ending in a slam ----------
{
  const N = seconds(0.85);
  const lp = lowpass(700);
  const out = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const t = i / SR;
    const p = t / (N / SR);
    const creakF = 290 - 120 * p + Math.sin(2 * Math.PI * 11 * t) * 25;
    const creak = Math.sin(2 * Math.PI * creakF * t) * 0.28 * Math.sin(Math.PI * Math.min(1, p * 1.6)) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 6 * t));
    out[i] = creak + lp(Math.random() * 2 - 1) * 0.1 * (1 - p);
    if (t > 0.6) out[i] += Math.sin(2 * Math.PI * 62 * (t - 0.6)) * Math.exp(-(t - 0.6) * 28) * 0.8; // slam
  }
  save("trapdoor", out);
}

// ---------- bounce: hollow basketball thump with a quick pitch drop ----------
{
  const N = seconds(0.22);
  const out = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const t = i / SR;
    const f = 100 - 220 * t;
    out[i] = Math.sin(2 * Math.PI * Math.max(55, f) * t) * Math.exp(-t * 26) * 0.9 + (Math.random() * 2 - 1) * Math.exp(-t * 200) * 0.3;
  }
  save("bounce", out);
}

// ---------- marker: felt tip dragging on the whiteboard (seamless 1s loop) ----------
// all modulators are whole-Hz so the loop point is click-free
{
  const N = seconds(1.0);
  const lp = lowpass(1200);
  const out = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const t = i / SR;
    const drag = lp(Math.random() * 2 - 1) * 0.4; // felt hiss
    const squeakGate = Math.max(0, Math.sin(2 * Math.PI * 3 * t) * Math.sin(2 * Math.PI * 7 * t)) ** 2;
    const squeak = Math.sin(2 * Math.PI * (850 + 150 * Math.sin(2 * Math.PI * 5 * t)) * t) * squeakGate * 0.22;
    out[i] = drag + squeak;
  }
  save("marker", out);
}

// ---------- fridge: door seal pop + a faint rattle of bottles ----------
{
  const N = seconds(0.5);
  const lp = lowpass(1200);
  const out = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const t = i / SR;
    // suction pop at the start
    out[i] = Math.sin(2 * Math.PI * 95 * t) * Math.exp(-t * 60) * 0.9 + lp(Math.random() * 2 - 1) * Math.exp(-t * 30) * 0.5;
    // faint glass rattle after the pop
    if (t > 0.12) out[i] += Math.sin(2 * Math.PI * (900 + Math.sin(2 * Math.PI * 13 * t) * 200) * t) * Math.exp(-(t - 0.12) * 14) * 0.06;
  }
  save("fridge", out);
}

// ---------- desk: electric motor whirr with an end clunk (matches the lift travel) ----------
{
  const N = seconds(1.7);
  const lp = lowpass(500);
  const out = new Float32Array(N);
  let ph = 0;
  for (let i = 0; i < N; i++) {
    const t = i / SR;
    const dur = N / SR;
    const fade = Math.min(1, t / 0.12, (dur - t) / 0.18);
    const f = 82 + 14 * Math.min(1, t / 0.4);
    ph += f / SR;
    const saw = (2 * (ph % 1) - 1) * 0.3;
    const hum = Math.sin(2 * Math.PI * 2 * f * t) * 0.14;
    out[i] = (saw + hum + lp(Math.random() * 2 - 1) * 0.12) * fade * 0.8;
    if (t > 1.5) out[i] += Math.sin(2 * Math.PI * 60 * (t - 1.5)) * Math.exp(-(t - 1.5) * 40) * 0.5; // clunk
  }
  save("desk", out);
}

// ---------- quest: 8-bit "objective complete" arpeggio, to match the pixel compass ----------
{
  const notes = [
    [0.0, 523.25, 0.09], // C5
    [0.075, 659.25, 0.09], // E5
    [0.15, 783.99, 0.09], // G5
    [0.225, 1046.5, 0.36], // C6, rings out
  ];
  const N = seconds(0.64);
  const out = new Float32Array(N);
  for (const [start, f, dur] of notes) {
    const nN = seconds(dur);
    for (let i = 0; i < nN; i++) {
      const t = i / SR;
      const idx = seconds(start) + i;
      if (idx >= N) break;
      const attack = Math.min(1, t / 0.004);
      const env = attack * Math.exp(-t * (dur > 0.2 ? 6.5 : 15));
      // square waves (with an octave above) are what make it read as chiptune
      const sq = Math.sign(Math.sin(2 * Math.PI * f * t)) * 0.3;
      const oct = Math.sign(Math.sin(2 * Math.PI * f * 2 * t)) * 0.08;
      out[idx] += (sq + oct) * env;
    }
  }
  save("quest", out);
}

// ---------- click: a short plastic switch clack (light switch / easy button) ----------
{
  const N = seconds(0.09);
  const lp = lowpass(2600);
  const out = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const t = i / SR;
    // two tiny impacts: the contact and the rebound, mostly filtered noise with a hint of body
    const a = Math.exp(-t * 180) + (t > 0.03 ? 0.45 * Math.exp(-(t - 0.03) * 220) : 0);
    out[i] = (lp(Math.random() * 2 - 1) * 0.9 + Math.sin(2 * Math.PI * 1800 * t) * 0.25 * Math.exp(-t * 300)) * a;
  }
  save("click", out);
}

// ---------- shot: a pistol crack — broadband snap, muzzle thump, concrete room tail ----------
// The gun range is indoors, so the report is only half the sound: the rest is the crack coming back
// off the walls a few milliseconds later. Without that tail it reads as a toy.
{
  const N = seconds(0.34);
  const lp = lowpass(5200);
  const room = lowpass(1500);
  const out = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const t = i / SR;
    const n = Math.random() * 2 - 1;
    const crack = lp(n) * Math.exp(-t * 150); // gone in ~25ms; this is the whole "snap"
    const f = 170 * Math.exp(-t * 22) + 55; // the pressure wave sliding down as it leaves the muzzle
    const thump = Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 30) * 0.8;
    out[i] = Math.tanh((crack + thump + room(n) * Math.exp(-t * 11) * 0.22) * 1.4) * 0.85;
  }
  save("shot", out);
}

// ---------- plink: a steel plate taking a hit and ringing off its hanger ----------
{
  const N = seconds(0.5);
  const out = new Float32Array(N);
  // Deliberately inharmonic: a struck plate is not a note, and evenly spaced partials sound like one.
  const partials = [[1180, 1], [1790, 0.6], [2630, 0.35], [3910, 0.18]];
  for (let i = 0; i < N; i++) {
    const t = i / SR;
    let s = (Math.random() * 2 - 1) * Math.exp(-t * 400) * 0.7; // the strike itself, under the ring
    for (const [f, a] of partials) s += Math.sin(2 * Math.PI * f * t) * a * Math.exp(-t * (5 + f / 900));
    out[i] = Math.tanh(s * 0.8) * 0.6;
  }
  save("plink", out);
}
