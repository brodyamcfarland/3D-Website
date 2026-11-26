import { Vector3, Vector4 } from "three";

/**
 * How you knock the particles about — the 3-D version of the 2-D site's cursor swirl, but it lasts.
 *
 * The particle buffers never change (they're animated on the GPU), so instead of simulating every
 * mote, the pilot leaves a trail of recent positions behind it: a wake. Every particle shader reads
 * that trail and shoves itself out of the tube it describes, flings itself forward along it and spins
 * around it, by an amount that fades as each stretch of the wake ages. So you carve a tunnel through
 * the dust that swirls and slowly heals behind you. A punch adds a shockwave that blows everything
 * near it outward and lets it drift back.
 *
 * All of it is a handful of shared uniforms, updated once a frame; every particle material holds the
 * same objects, so one write moves them all.
 */

export const WAKE_N = 24;
/** Seconds between wake samples; WAKE_N of them is how long a tunnel takes to heal. */
const WAKE_EVERY = 0.1;

const blank = () => Array.from({ length: WAKE_N }, () => new Vector4(0, -1e5, 0, -100));

export const wakeUniforms = {
  /** xyz position, w the time it was laid down (newest first; [0] is live, glued to the pilot) */
  uWakeP: { value: blank() },
  /** xyz velocity there, w the tube's radius */
  uWakeV: { value: Array.from({ length: WAKE_N }, () => new Vector4()) },
  /** xyz where the last shockwave started, w when */
  uBlast: { value: new Vector4(0, -1e5, 0, -100) },
  /** how big it was (1: the full blast; a landing is a fraction) */
  uBlastPow: { value: 1 },
  uNow: { value: 0 },
};

let lastAt = -1;

/** Called by the pilot every frame. */
export const feedWake = (pos: Vector3, vel: Vector3, now: number, boost: number) => {
  const P = wakeUniforms.uWakeP.value;
  const V = wakeUniforms.uWakeV.value;
  wakeUniforms.uNow.value = now;
  const speed = vel.length();
  const radius = 3.2 + Math.min(speed, 140) * 0.07 + boost * 4;
  if (lastAt < 0 || now - lastAt >= WAKE_EVERY) {
    // shift: the old live head becomes the newest fixed sample
    for (let i = WAKE_N - 1; i > 0; i--) {
      P[i].copy(P[i - 1]);
      V[i].copy(V[i - 1]);
    }
    lastAt = now;
  }
  P[0].set(pos.x, pos.y, pos.z, now);
  V[0].set(vel.x, vel.y, vel.z, radius);
};

/** Throw a shockwave out from here, `power` big (1 the full blast; a landing's a fraction of that). */
export const blast = (at: Vector3, now: number, power = 1) => {
  wakeUniforms.uBlast.value.set(at.x, at.y, at.z, now);
  wakeUniforms.uBlastPow.value = power;
};

/**
 * GLSL: `vec3 wake(vec3 p, out float hot)` returns how far the wake and the last blast push the
 * world-space point p, and how hard it was hit (0..1, for lighting it up).
 */
export const WAKE_GLSL = /* glsl */ `
  uniform vec4 uWakeP[${WAKE_N}];
  uniform vec4 uWakeV[${WAKE_N}];
  uniform vec4 uBlast;
  uniform float uBlastPow;
  uniform float uNow;

  vec3 wake(vec3 p, out float hot) {
    vec3 off = vec3(0.0);
    hot = 0.0;
    for (int i = 0; i < ${WAKE_N - 1}; i++) {
      vec4 a = uWakeP[i];
      vec4 b = uWakeP[i + 1];
      float age = uNow - a.w;
      if (age > 2.6 || uNow - b.w > 3.0) break;
      // closest point on this stretch of the wake
      vec3 ab = b.xyz - a.xyz;
      float h = clamp(dot(p - a.xyz, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0);
      vec3 c = a.xyz + ab * h;
      vec3 d = p - c;
      float r = length(d) + 1e-3;
      vec4 v = uWakeV[i];
      // the tube widens a little as it heals, and the shove fades out with age
      float reach = v.w * (1.0 + age * 0.35);
      float k = 1.0 - smoothstep(reach * 0.15, reach, r);
      if (k <= 0.0) continue;
      float life = exp(-age * 1.25);
      float spd = length(v.xyz);
      vec3 along = spd > 0.5 ? v.xyz / spd : vec3(0.0, 1.0, 0.0);
      vec3 radial = d - along * dot(d, along);
      float rl = length(radial) + 1e-3;
      vec3 out_ = radial / rl;
      off += (out_ * reach * 1.1                                  // smacked out of the way
            + along * min(spd, 140.0) * 0.05                       // flung forward with you
            + cross(along, out_) * reach * (0.6 + age * 1.2))      // and left spinning round the hole
            * k * life;
      hot = max(hot, k * life);
    }
    // the punch: a shock front racing out, everything inside it blown outward, drifting back after
    float bt = uNow - uBlast.w;
    if (bt < 3.0) {
      vec3 d = p - uBlast.xyz;
      float r = length(d) + 1e-3;
      float reach = 60.0 * uBlastPow;
      float front = bt * 85.0 * sqrt(uBlastPow);
      float inside = (1.0 - smoothstep(front - 4.0, front + 4.0, r)) * (1.0 - smoothstep(reach * 0.17, reach, r));
      off += d / r * inside * 26.0 * uBlastPow * exp(-bt * 0.9);
      hot = max(hot, (1.0 - smoothstep(0.0, 5.0, abs(r - front))) * exp(-bt * 1.5) * (1.0 - smoothstep(reach * 0.33, reach, r)));
    }
    return off;
  }
`;
