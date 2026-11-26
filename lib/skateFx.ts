import { Color, Vector3 } from "three";
import type { Skater } from "../bitboard/skater/skater";
import { toDisplay } from "./astral";
import { SCALE, toScene, type Theme } from "./layout";
import { themeAt } from "./sidewalk";
import type { Sparks } from "./sparks";
import { blast } from "./wake";

/**
 * What the skating does to the dust, watched from outside like Bitboard's sound (bitboard/sound.ts):
 * the physics never knows. A pop kicks a ring of dust out from the board; a landing kicks a bigger
 * one and sends a shockwave through the dust round you (lib/wake.ts), harder the further you fell;
 * a bail blows it all away. The wheels leave a trail of dots behind them in the colour of the
 * ground they roll over, fading after a couple of seconds.
 */

/** Dots per metre in the trail (each wheel), and how long it lasts (s). */
const TRAIL = { per: 7, life: 1.7 };
const at = new Vector3();
const last = new Vector3();
const silver = new Color(0.78, 0.84, 1.0);
const tint = new Color();
const shown = new Map<Theme, { edge: Color; ground: Color }>();
/** A place's colours as display values, worked out once each. */
const colours = (theme: Theme) => {
  let c = shown.get(theme);
  if (!c) shown.set(theme, (c = { edge: toDisplay(new Color(theme.edge), 0.1), ground: toDisplay(new Color(theme.metal), 0.2) }));
  return c;
};

export class SkateFx {
  private mode = "";
  private velY = 0;
  private airTime = 0;
  /** where the trail was last laid (metres), or null to start afresh */
  private trailFrom: Vector3 | null = null;

  constructor(private sparks: Sparks) {}

  /** A ring of dust thrown out flat from `at` (scene units), `n` of it, `speed` fast. */
  private ring(n: number, speed: number, now: number, c: Color, rise = 2) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.2;
      const s = speed * (0.7 + Math.random() * 0.5);
      this.sparks.emit(at, Math.cos(a) * s, rise * (0.4 + Math.random()), Math.sin(a) * s, now, 0.8 + Math.random() * 0.5, 0.06 * SCALE, 5, c.r, c.g, c.b);
    }
  }

  /** Once a frame, after the physics. `active`: on the board, playing (not flying, not in a replay). */
  update(s: Skater, dt: number, now: number, active: boolean) {
    if (!active) {
      this.mode = "";
      this.trailFrom = null;
      return;
    }
    const p = s.pos;
    toScene(p.x, p.y + 0.03, p.z, at);
    const theme = colours(themeAt(p.x, p.z));
    const was = this.mode;
    const mode = s.mode;

    if (was && mode !== was) {
      if (mode === "air" && (was === "ground" || was === "grind")) {
        // the pop: a small ring kicked out from the tail
        this.ring(26, 7, now, silver, 1.5);
        blast(at, now, 0.16);
      }
      if ((mode === "ground" || mode === "grind") && was === "air") {
        // the landing: the harder and longer the fall, the bigger
        const k = Math.min(1, Math.max(0, -this.velY) / 7 + this.airTime * 0.35);
        this.ring(Math.round(30 + 60 * k), 8 + 10 * k, now, theme.edge, 1 + 2 * k);
        blast(at, now, 0.2 + 0.45 * k);
      }
      if (mode === "bail") {
        this.ring(110, 16, now, theme.edge, 4);
        blast(at, now, 0.8);
      }
    }
    this.airTime = mode === "air" ? this.airTime + dt : 0;

    // the trail: a line of dots off each side of the board, in the colour of the ground under it
    if (mode === "bail") this.trailFrom = null;
    else {
      if (!this.trailFrom) this.trailFrom = p.clone();
      const step = 1 / TRAIL.per;
      const d = this.trailFrom.distanceTo(p);
      if (d > 3) this.trailFrom.copy(p);
      else if (d >= step) {
        // across the board, each side
        const fx = s.forward.x,
          fz = s.forward.z;
        const len = Math.hypot(fx, fz) || 1;
        const sx = -fz / len,
          sz = fx / len;
        const air = mode === "air";
        // faint: a whisper of the ground colour behind you, not a stripe
        const bright = (air ? 0.42 : 0.26) * Math.min(1, 0.35 + s.speed / 8);
        tint.copy(theme.edge).multiplyScalar(bright);
        last.copy(this.trailFrom);
        const n = Math.floor(d / step);
        for (let i = 1; i <= n; i++) {
          const u = (i * step) / d;
          const x = last.x + (p.x - last.x) * u,
            y = last.y + (p.y - last.y) * u,
            z = last.z + (p.z - last.z) * u;
          for (const w of [-0.13, 0.13]) {
            toScene(x + sx * w, y + 0.02, z + sz * w, at);
            this.sparks.emit(at, 0, air ? 0.4 : 0.15, 0, now, TRAIL.life * (0.8 + Math.random() * 0.4), 0.022 * SCALE, 0, tint.r, tint.g, tint.b);
          }
        }
        this.trailFrom.set(last.x + (p.x - last.x) * ((n * step) / d), last.y + (p.y - last.y) * ((n * step) / d), last.z + (p.z - last.z) * ((n * step) / d));
      }
    }

    this.mode = mode;
    this.velY = s.vel.y;
  }
}
