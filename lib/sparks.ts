import { AdditiveBlending, BufferAttribute, BufferGeometry, DynamicDrawUsage, Points, ShaderMaterial, type Vector3 } from "three";
import { OUT } from "./glsl";

/**
 * Short-lived dots thrown off as you skate: grind sparks, the rings of dust kicked up by a pop and
 * a landing, and the trail your wheels leave. One ring buffer of particles, each given where it
 * starts, which way it flies, when it was born and how long it lives, and then left entirely to the
 * GPU (it works out where each one is now from those): the CPU only writes the new ones, and only
 * their few numbers go up each frame.
 *
 * Positions and velocities are in scene units; colours display values (see lib/glsl.ts OUT).
 */

const material = () =>
  new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    vertexColors: true,
    uniforms: {
      uTime: { value: 0 },
      uProj: { value: 600 },
      uGround: { value: -34 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime, uProj, uGround;
      attribute vec3 aVel;
      /** x: born, y: life (s), z: size (scene units), w: gravity (units/s², down) */
      attribute vec4 aLife;
      varying vec3 vCol;
      varying float vA;
      void main() {
        float age = uTime - aLife.x;
        float k = age / aLife.y;
        if (age < 0.0 || k > 1.0) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = 0.0;
          vA = 0.0;
          return;
        }
        // flung out, slowing in the air, falling
        float drag = (1.0 - exp(-age * 2.2)) / 2.2;
        vec3 p = position + aVel * drag;
        p.y -= 0.5 * aLife.w * age * age;
        p.y = max(p.y, uGround + 0.03);
        vec4 mv = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float px = aLife.z * uProj / max(-mv.z, 0.05);
        gl_PointSize = clamp(px, 1.0, 10.0);
        float fade = 1.0 - k;
        vA = fade * fade * min(px, 1.0);
        vCol = color * (1.0 + 1.5 * (1.0 - smoothstep(0.0, 0.25, k)));
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vCol;
      varying float vA;
      void main() {
        if (vA < 0.004) discard;
        float r = length(gl_PointCoord - 0.5);
        if (r > 0.5) discard;
        float soft = smoothstep(0.5, 0.0, r);
        gl_FragColor = vec4(vCol, vA * soft);
        ${OUT}
      }
    `,
  });

export class Sparks {
  readonly points: Points;
  readonly material: ShaderMaterial;
  private geometry = new BufferGeometry();
  private head = 0;
  /** what's been written since the last flush: [from, to) runs in the ring */
  private dirty: [number, number][] = [];

  constructor(private capacity: number) {
    const g = this.geometry;
    g.setAttribute("position", new BufferAttribute(new Float32Array(capacity * 3), 3).setUsage(DynamicDrawUsage));
    g.setAttribute("aVel", new BufferAttribute(new Float32Array(capacity * 3), 3).setUsage(DynamicDrawUsage));
    g.setAttribute("color", new BufferAttribute(new Float32Array(capacity * 3), 3).setUsage(DynamicDrawUsage));
    // (all born long ago and long dead)
    const life = new Float32Array(capacity * 4);
    for (let i = 0; i < capacity; i++) life[i * 4] = -1e4;
    g.setAttribute("aLife", new BufferAttribute(life, 4).setUsage(DynamicDrawUsage));
    this.material = material();
    this.points = new Points(g, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 8;
    this.points.raycast = () => {};
  }

  /** One particle: from `at`, flying `vel`, born `now`, living `life` s, `size` across, falling with `gravity`, in colour r g b. */
  emit(at: Vector3, vx: number, vy: number, vz: number, now: number, life: number, size: number, gravity: number, r: number, g: number, b: number) {
    const i = this.head;
    const geo = this.geometry;
    (geo.getAttribute("position").array as Float32Array).set([at.x, at.y, at.z], i * 3);
    (geo.getAttribute("aVel").array as Float32Array).set([vx, vy, vz], i * 3);
    (geo.getAttribute("color").array as Float32Array).set([r, g, b], i * 3);
    (geo.getAttribute("aLife").array as Float32Array).set([now, life, size, gravity], i * 4);
    const last = this.dirty[this.dirty.length - 1];
    if (last && last[1] === i) last[1] = i + 1;
    else this.dirty.push([i, i + 1]);
    this.head = (i + 1) % this.capacity;
  }

  /** Send what's new up to the GPU, and keep the clock and camera scale current. Once a frame. */
  frame(now: number, bufferHeight: number, fovDeg: number) {
    const u = this.material.uniforms;
    u.uTime.value = now;
    u.uProj.value = bufferHeight / (2 * Math.tan((fovDeg * Math.PI) / 360));
    if (!this.dirty.length) return;
    for (const [name, size] of [
      ["position", 3],
      ["aVel", 3],
      ["color", 3],
      ["aLife", 4],
    ] as const) {
      const a = this.geometry.getAttribute(name) as BufferAttribute;
      for (const [from, to] of this.dirty) a.addUpdateRange(from * size, (to - from) * size);
      a.needsUpdate = true;
    }
    this.dirty = [];
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}
