import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DataTexture,
  DynamicDrawUsage,
  FloatType,
  type Material,
  NearestFilter,
  type Mesh,
  type Object3D,
  Points,
  RGBAFormat,
  ShaderMaterial,
  Vector3,
  Vector4,
} from "three";
import { OUT } from "./glsl";

/**
 * Astral dust: anything drawn as thousands of soft twinkling points scattered over its surfaces,
 * tinted by what they landed on. The rider (Bitboard's own model, posed by Bitboard's own code) and
 * the whole square are drawn this way.
 */

/** Faint blue-white: what every point leans toward, so it all reads as one starry stuff. */
const STAR = new Color("#dbe6ff").convertLinearToSRGB();

/**
 * A ring of light running out through the dust from where you rolled onto a place (scene units;
 * `at` on the same clock as uTime). Set it and every astral material picks it up (see frameAstral).
 */
export const ripple = { pos: new Vector3(0, -1e5, 0), at: -100, color: new Color(1, 1, 1) };

/**
 * GLSL for things that materialise as you come near (the square's features; see Sidewalk.tsx):
 * `formReveal(metres, world)` is how formed a point is, 0 (scattered, far off) to 1 (all there).
 * Only what's above the ground inside the box `uForm.x` metres across from the middle does it (the
 * ground and the quarters round the edge are always there); it's all there inside `uForm.y` scene
 * units of the rider (`uNear`, across the ground), gone past `uForm.z`. `uForm.w` 0 turns it off.
 */
export const FORM_GLSL = /* glsl */ `
  float formReveal(vec3 m, vec3 w) {
    if (uForm.w < 0.5) return 1.0;
    if (max(abs(m.x), abs(m.z)) > uForm.x || m.y < 0.03) return 1.0;
    return 1.0 - smoothstep(uForm.y, uForm.z, distance(w.xz, uNear.xz));
  }
`;

/** Points sized in scene units (`size`), so they shrink into the distance like real motes. */
export const astralMaterial = (size: number, glow = 1.3) =>
  new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    vertexColors: true,
    uniforms: {
      uTime: { value: 0 },
      /** drawing-buffer pixels per scene unit at a distance of one: height / (2 tan(fov / 2)) */
      uProj: { value: 600 },
      uSize: { value: size },
      uGlow: { value: glow },
      /** the rider (scene units): points near them light up as they pass */
      uNear: { value: new Vector3(0, -1e5, 0) },
      uRipple: { value: new Vector4(0, -1e5, 0, -100) },
      uRippleCol: { value: new Color() },
      /** materialising as you come near (see FORM_GLSL): off unless set */
      uForm: { value: new Vector4(0, 0, 1, 0) },
    },
    vertexShader: /* glsl */ `
      uniform float uTime, uProj, uSize;
      uniform vec3 uNear;
      uniform vec4 uRipple;
      uniform vec3 uRippleCol;
      uniform vec4 uForm;
      attribute float aSeed;
      attribute float aVis;
      varying vec3 vCol;
      varying float vA;
      ${FORM_GLSL}
      vec3 dirOf(float s) {
        float a = s * 43.7;
        float b = fract(s * 7.13) * 2.0 - 1.0;
        float r = sqrt(1.0 - b * b);
        return vec3(cos(a) * r, b, sin(a) * r);
      }
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        // far off, a feature's dust hangs scattered and faint; coming near, it gathers into shape,
        // each point a little behind or ahead of the next so it pours in, glowing as it forms
        float formed = 1.0;
        float forming = 0.0;
        float rev = formReveal(position, world.xyz);
        if (rev < 1.0) {
          formed = clamp(rev * 1.5 - aSeed * 0.5, 0.0, 1.0);
          formed = formed * formed * (3.0 - 2.0 * formed);
          vec3 drift = vec3(sin(uTime * 0.5 + aSeed * 31.0), sin(uTime * 0.4 + aSeed * 17.0) * 0.6 + 0.8, sin(uTime * 0.45 + aSeed * 23.0));
          world.xyz += (dirOf(aSeed) * (6.0 + aSeed * 10.0) + drift * 2.5) * (1.0 - formed);
          forming = 4.0 * formed * (1.0 - formed);
        }
        vec4 mv = viewMatrix * world;
        gl_Position = projectionMatrix * mv;
        float px = uSize * (0.55 + aSeed * 0.9) * uProj / max(-mv.z, 0.05);
        gl_PointSize = clamp(px, 1.0, 9.0) * aVis;
        float tw = 0.62 + 0.38 * sin(uTime * (1.3 + aSeed * 3.1) + aSeed * 71.0);
        float near = 1.0 - smoothstep(2.0, 16.0, distance(world.xyz, uNear));
        vCol = color * (1.0 + near * 0.9) + vec3(0.36, 0.61, 1.0) * forming * 1.2;
        // the arrival ring, racing out and fading
        float ra = uTime - uRipple.w;
        if (ra > 0.0 && ra < 4.0) {
          float rd = distance(world.xyz, uRipple.xyz) - ra * 55.0;
          vCol += uRippleCol * exp(-rd * rd / 30.0) * (1.0 - ra / 4.0) * 2.2;
        }
        // a point smaller than a pixel fades rather than shrinking, so far things don't fizz
        vA = tw * min(px, 1.0) * aVis * mix(0.16, 1.0, formed) * (1.0 + forming * 0.6);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uGlow;
      varying vec3 vCol;
      varying float vA;
      void main() {
        if (vA < 0.004) discard;
        float r = length(gl_PointCoord - 0.5);
        if (r > 0.5) discard;
        float soft = smoothstep(0.5, 0.0, r);
        gl_FragColor = vec4(vCol * uGlow, vA * soft * soft);
        ${OUT}
      }
    `,
  });

/** Keep every astral material's camera scale current (call once a frame). */
export const frameAstral = (m: ShaderMaterial, time: number, bufferHeight: number, fovDeg: number, near?: Vector3) => {
  m.uniforms.uTime.value = time;
  m.uniforms.uProj.value = bufferHeight / (2 * Math.tan((fovDeg * Math.PI) / 360));
  if (near) m.uniforms.uNear.value.copy(near);
  if (m.uniforms.uRipple) {
    m.uniforms.uRipple.value.set(ripple.pos.x, ripple.pos.y, ripple.pos.z, ripple.at);
    m.uniforms.uRippleCol.value.copy(ripple.color);
  }
};

/** The colour a mesh is painted (linear), from its material. */
const colorOf = (m: Material | Material[], out: Color) => {
  const mat = (Array.isArray(m) ? m[0] : m) as Material & { color?: Color };
  return mat?.color ? out.copy(mat.color) : out.setRGB(0.8, 0.8, 0.8);
};

/** A linear colour as the display value the shaders want, leaning toward starlight. */
export const toDisplay = (c: Color, star = 0.35) => c.convertLinearToSRGB().lerp(STAR, star);

/** The triangles of a geometry and where to pick on them by area. */
const triangles = (g: BufferGeometry) => {
  const pos = g.getAttribute("position");
  const index = g.index;
  const count = index ? index.count / 3 : pos.count / 3;
  const cdf = new Float32Array(count);
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3();
  let total = 0;
  for (let t = 0; t < count; t++) {
    const i0 = index ? index.getX(t * 3) : t * 3;
    const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;
    a.fromBufferAttribute(pos, i0);
    b.fromBufferAttribute(pos, i1).sub(a);
    c.fromBufferAttribute(pos, i2).sub(a);
    total += b.cross(c).length() * 0.5;
    cdf[t] = total;
  }
  return { cdf, total, count };
};

const pick = (cdf: Float32Array, r: number) => {
  let lo = 0,
    hi = cdf.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cdf[mid] < r) lo = mid + 1;
    else hi = mid;
  }
  return lo;
};

/** Corner indices of triangle `t`. */
const corners = (g: BufferGeometry, t: number): [number, number, number] => {
  const index = g.index;
  return index ? [index.getX(t * 3), index.getX(t * 3 + 1), index.getX(t * 3 + 2)] : [t * 3, t * 3 + 1, t * 3 + 2];
};

/** Whether a geometry has triangles to put points on (a cloth mesh starts empty). */
const hasSurface = (g: BufferGeometry) => (g.getAttribute("position")?.count ?? 0) >= 3;

/** Surface area of a geometry (its own units). */
export const surfaceArea = (g: BufferGeometry) => triangles(g).total;

// ---------------------------------------------------------------- the rider

interface Tracked {
  mesh: Mesh;
  /** its row in the matrix texture */
  slot: number;
  geometry: BufferGeometry;
  version: number;
  /** this mesh's points: [start, start + count) in the shared buffers */
  start: number;
  count: number;
  /** triangle and barycentric pick for each point */
  tri: Uint32Array;
  bu: Float32Array;
  bv: Float32Array;
  material: Material | Material[];
  /** cloth: its vertices move every frame, so its points are re-laid each frame */
  cloth: boolean;
}

const tmpA = new Vector3();
const tmpB = new Vector3();
const tmpC = new Vector3();
const tmpCol = new Color();

/** Rows in the matrix texture: one per mesh of the rig. */
const SLOTS = 512;

/** Seconds the rider takes to gather out of the dust (see AstralRig.assemble). */
export const ASSEMBLE_SECONDS = 3.2;

/**
 * The rider's dots, posed on the GPU: every point keeps where it sits on its own mesh, and each
 * frame only the meshes' matrices go up (a small texture, a row each); the vertex shader carries
 * every point to where its mesh is now. While the rider's gathering (uAssemble under 1), each
 * point flies in from a scattered spot round them, swirling, the last few strays in last.
 */
const rigMaterial = (size: number, matrices: DataTexture) =>
  new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    vertexColors: true,
    uniforms: {
      uTime: { value: 0 },
      uProj: { value: 600 },
      uSize: { value: size },
      uGlow: { value: 1.25 },
      uNear: { value: new Vector3(0, -1e5, 0) },
      uMats: { value: matrices },
      uAssemble: { value: 1 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime, uProj, uSize, uAssemble;
      uniform sampler2D uMats;
      attribute float aSeed;
      attribute float aSlot;
      attribute vec3 aScatter;
      varying vec3 vCol;
      varying float vA;
      mat4 meshMatrix(float i) {
        float v = (i + 0.5) / ${SLOTS}.0;
        return mat4(texture2D(uMats, vec2(0.125, v)), texture2D(uMats, vec2(0.375, v)),
                    texture2D(uMats, vec2(0.625, v)), texture2D(uMats, vec2(0.875, v)));
      }
      void main() {
        mat4 m = meshMatrix(aSlot);
        // (a hidden mesh's row says so in its last corner)
        float vis = m[3][3];
        m[3][3] = 1.0;
        vec3 p = (m * vec4(position, 1.0)).xyz;

        // gathering out of the dust: each point late by its seed, swirling in from far round
        float k = clamp(uAssemble * 1.8 - aSeed * 0.8, 0.0, 1.0);
        float e = k * k * (3.0 - 2.0 * k);
        float a = (1.0 - e) * (3.5 + aSeed * 3.0);
        vec3 off = vec3(aScatter.x * cos(a) - aScatter.z * sin(a), aScatter.y, aScatter.x * sin(a) + aScatter.z * cos(a));
        p += off * (1.0 - e);

        vec4 mv = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float px = uSize * (0.55 + aSeed * 0.9) * uProj / max(-mv.z, 0.05);
        gl_PointSize = clamp(px, 1.0, 9.0) * vis;
        float tw = 0.62 + 0.38 * sin(uTime * (1.3 + aSeed * 3.1) + aSeed * 71.0);
        // brighter while in flight, settling as it lands in place
        vCol = color * (1.0 + (1.0 - e) * 1.4);
        vA = tw * min(px, 1.0) * vis * (0.35 + 0.65 * smoothstep(0.0, 0.25, uAssemble + aSeed * 0.1));
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uGlow;
      varying vec3 vCol;
      varying float vA;
      void main() {
        if (vA < 0.004) discard;
        float r = length(gl_PointCoord - 0.5);
        if (r > 0.5) discard;
        float soft = smoothstep(0.5, 0.0, r);
        gl_FragColor = vec4(vCol * uGlow, vA * soft * soft);
        ${OUT}
      }
    `,
  });

/**
 * Draws a posed hierarchy of meshes (Bitboard's rider, every box of the rig) as one cloud of
 * points. The meshes stay in the scene, posed by their own code, with their materials switched
 * off; each frame their matrices go up to the GPU, which carries every point along (see
 * rigMaterial). Cloth (the trouser legs, the hoodie's hem, the cape), whose vertices move, has its
 * points re-laid on the CPU each frame. One draw call, whatever the rig's made of.
 */
export class AstralRig {
  readonly points!: Points;
  readonly material: ShaderMaterial;
  private tracked: Tracked[] = [];
  private known = new WeakSet<Mesh>();
  private geometry = new BufferGeometry();
  private used = 0;
  private sinceScan = 0;
  private density = 0;
  private matrices: DataTexture;
  private slots = 0;
  /** Seconds since the rider started gathering out of the dust, or -1 for already whole. */
  private gathering = -1;

  constructor(
    private root: Object3D,
    /** points for the whole rig */
    private budget: number,
    size: number,
    private capacity = Math.ceil(budget * 1.6),
  ) {
    this.matrices = new DataTexture(new Float32Array(SLOTS * 4 * 4), 4, SLOTS, RGBAFormat, FloatType);
    this.matrices.magFilter = this.matrices.minFilter = NearestFilter;
    this.matrices.needsUpdate = true;
    this.material = rigMaterial(size, this.matrices);
    this.allocate(capacity);
    this.points = new Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 9;
    this.points.raycast = () => {};
    this.scan(true);
  }

  /** Hold the rider scattered as dust (till assemble). */
  scatter() {
    this.gathering = -1;
    this.material.uniforms.uAssemble.value = 0;
  }

  /** Gather the rider up out of the dust over ASSEMBLE_SECONDS. */
  assemble() {
    this.gathering = 0;
    this.material.uniforms.uAssemble.value = 0;
  }

  /** (Re)makes the point buffers with room for `capacity`, keeping what's in them so far. */
  private allocate(capacity: number) {
    const g = this.geometry;
    const old = (name: string) => g.getAttribute(name)?.array as Float32Array | undefined;
    const grow = (name: string, size: number, fill?: (a: Float32Array, from: number) => void) => {
      const a = new Float32Array(capacity * size);
      const was = old(name);
      if (was) a.set(was.subarray(0, Math.min(was.length, a.length)));
      fill?.(a, was ? was.length : 0);
      return a;
    };
    const local = grow("position", 3);
    const col = grow("color", 3);
    const slot = grow("aSlot", 1);
    const seed = grow("aSeed", 1, (a, from) => {
      for (let i = from; i < a.length; i++) a[i] = Math.random();
    });
    // where each point starts when the rider gathers: a shell a few metres out, mostly round and above
    const scatter = grow("aScatter", 3, (a, from) => {
      for (let i = from; i < a.length; i += 3) {
        tmpA.randomDirection();
        const r = (5 + Math.random() * 16) * 2.2;
        a[i] = tmpA.x * r;
        a[i + 1] = Math.abs(tmpA.y) * r * 0.8 + 2;
        a[i + 2] = tmpA.z * r;
      }
    });
    // (new buffers: let go of the old ones on the GPU)
    if (old("position")) g.dispose();
    g.setAttribute("position", new BufferAttribute(local, 3).setUsage(DynamicDrawUsage));
    g.setAttribute("color", new BufferAttribute(col, 3));
    g.setAttribute("aSlot", new BufferAttribute(slot, 1));
    g.setAttribute("aSeed", new BufferAttribute(seed, 1));
    g.setAttribute("aScatter", new BufferAttribute(scatter, 3));
    g.setDrawRange(0, this.used);
    this.capacity = capacity;
  }

  /**
   * Finds meshes not drawn as points yet. The first time, the budget is shared out over what's
   * showing by area; everything after gets the same density. A mesh only gets its points once it's
   * showing and has a real surface: cloth starts as a buffer of zeros and only takes shape once
   * it's first draped, and a hat in the cupboard needs none yet. Until then it's just kept off.
   */
  private scan(first = false) {
    const fresh: Mesh[] = [];
    const areas: number[] = [];
    this.root.traverse((o) => {
      const m = o as Mesh;
      // (instanced meshes, the bail's shattered cubes, draw as they are)
      if (!m.isMesh || (m as unknown as { isInstancedMesh?: boolean }).isInstancedMesh || this.known.has(m)) return;
      this.hide(m);
      if (!hasSurface(m.geometry) || !this.showing(m)) return;
      const area = surfaceArea(m.geometry) * Math.max(1e-6, Math.abs(m.scale.x * m.scale.y));
      if (area < 1e-5) return;
      fresh.push(m);
      areas.push(area);
    });
    if (!fresh.length) return;
    if (first) this.density = this.budget / (areas.reduce((a, b) => a + b, 0) || 1);
    const counts = areas.map((a) => Math.max(8, Math.round(a * this.density)));
    const need = this.used + counts.reduce((a, b) => a + b, 0);
    if (need > this.capacity) this.allocate(Math.ceil(need * 1.25));
    fresh.forEach((m, i) => {
      if (this.slots >= SLOTS) return;
      this.known.add(m);
      this.track(m, counts[i]);
    });
    this.geometry.setDrawRange(0, this.used);
  }

  /** Whether a mesh and everything above it in the rig is showing. */
  private showing(m: Object3D) {
    for (let o: Object3D | null = m; o && o !== this.root; o = o.parent) if (!o.visible) return false;
    return true;
  }

  private track(mesh: Mesh, n: number) {
    const t: Tracked = {
      mesh,
      slot: this.slots++,
      geometry: mesh.geometry,
      version: -1,
      start: this.used,
      count: n,
      tri: new Uint32Array(n),
      bu: new Float32Array(n),
      bv: new Float32Array(n),
      material: mesh.material,
      cloth: false,
    };
    this.used += n;
    this.tracked.push(t);
    const slot = this.geometry.getAttribute("aSlot") as BufferAttribute;
    for (let i = 0; i < n; i++) slot.setX(t.start + i, t.slot);
    slot.needsUpdate = true;
    this.resample(t);
    this.recolor(t);
    this.hide(mesh);
  }

  private hide(mesh: Mesh) {
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) m.visible = false;
  }

  /** New picks over the mesh's surface (when its geometry is swapped for another). */
  private resample(t: Tracked) {
    const g = t.mesh.geometry;
    t.geometry = g;
    const { cdf, total, count } = triangles(g);
    for (let i = 0; i < t.count; i++) {
      t.tri[i] = count ? pick(cdf, Math.random() * total) : 0;
      let u = Math.random(),
        v = Math.random();
      if (u + v > 1) {
        u = 1 - u;
        v = 1 - v;
      }
      t.bu[i] = u;
      t.bv[i] = v;
    }
    t.version = -1;
  }

  private recolor(t: Tracked) {
    const col = this.geometry.getAttribute("color") as BufferAttribute;
    const vc = t.mesh.geometry.getAttribute("color");
    colorOf(t.mesh.material, tmpCol);
    toDisplay(tmpCol);
    const c = new Color();
    for (let i = 0; i < t.count; i++) {
      if (vc) {
        toDisplay(c.fromBufferAttribute(vc, corners(t.mesh.geometry, t.tri[i])[0]));
        col.setXYZ(t.start + i, c.r, c.g, c.b);
      } else col.setXYZ(t.start + i, tmpCol.r, tmpCol.g, tmpCol.b);
    }
    col.addUpdateRange(t.start * 3, t.count * 3);
    col.needsUpdate = true;
    t.material = t.mesh.material;
  }

  /** Where each point sits on its mesh now (its local space): once, or every frame for cloth. */
  private relocate(t: Tracked) {
    const g = t.mesh.geometry;
    const pos = g.getAttribute("position");
    const out = this.geometry.getAttribute("position") as BufferAttribute;
    const p = out.array as Float32Array;
    const tris = g.index ? g.index.count / 3 : pos.count / 3;
    for (let i = 0; i < t.count; i++) {
      const o = (t.start + i) * 3;
      if (t.tri[i] >= tris) {
        p[o] = p[o + 1] = p[o + 2] = 0;
        continue;
      }
      const [i0, i1, i2] = corners(g, t.tri[i]);
      tmpA.fromBufferAttribute(pos, i0);
      tmpB.fromBufferAttribute(pos, i1).sub(tmpA);
      tmpC.fromBufferAttribute(pos, i2).sub(tmpA);
      tmpA.addScaledVector(tmpB, t.bu[i]).addScaledVector(tmpC, t.bv[i]);
      p[o] = tmpA.x;
      p[o + 1] = tmpA.y;
      p[o + 2] = tmpA.z;
    }
    out.addUpdateRange(t.start * 3, t.count * 3);
    out.needsUpdate = true;
    // a second change after the first lay: it's cloth
    if (t.version >= 0) t.cloth = true;
    t.version = (pos as BufferAttribute).version;
  }

  /** Send where every mesh is now up to the GPU. Call after the rig is posed, once a frame. */
  update(dt = 1 / 60) {
    if (++this.sinceScan > 8) {
      this.sinceScan = 0;
      this.scan();
    }
    if (this.gathering >= 0) {
      this.gathering += dt;
      const k = Math.min(1, this.gathering / ASSEMBLE_SECONDS);
      this.material.uniforms.uAssemble.value = k;
      if (k >= 1) this.gathering = -1;
    }
    this.root.updateWorldMatrix(true, true);
    const mats = this.matrices.image.data as Float32Array;
    for (const t of this.tracked) {
      const m = t.mesh;
      // shown only if it and everything above it is (the snowboard, the gloves till worn), and
      // it's still part of the rig (not a piece taken off and thrown away)
      let shown = false;
      for (let o: Object3D | null = m; o; o = o.parent) {
        if (!o.visible) break;
        if (o === this.root) {
          shown = true;
          break;
        }
      }
      const row = t.slot * 16;
      if (shown && hasSurface(m.geometry)) {
        if (m.geometry !== t.geometry) this.resample(t);
        if (m.material !== t.material) {
          this.recolor(t);
          this.hide(m);
        }
        const posAttr = m.geometry.getAttribute("position") as BufferAttribute;
        if (posAttr.version !== t.version) this.relocate(t);
        mats.set(m.matrixWorld.elements, row);
      } else mats[row + 15] = 0;
    }
    this.matrices.needsUpdate = true;
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
    this.matrices.dispose();
  }
}

// ---------------------------------------------------------------- the world

/**
 * Bake a static mesh's surfaces into points: `density` per square unit (its own units), coloured
 * by `paint` from where each lands and the colour it lands on (linear in, display out).
 */
export const bakePoints = (mesh: Mesh, density: number, paint: (p: Vector3, c: Color) => void, max = 400000) => {
  const g = mesh.geometry;
  const { cdf, total, count } = triangles(g);
  const n = Math.min(max, Math.round(total * density));
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  const seed = new Float32Array(n);
  const vis = new Float32Array(n).fill(1);
  const vc = g.getAttribute("color");
  const pa = g.getAttribute("position");
  const c = new Color();
  colorOf(mesh.material, c);
  const base = c.clone();
  for (let i = 0; i < n; i++) {
    const t = count ? pick(cdf, Math.random() * total) : 0;
    const [i0, i1, i2] = corners(g, t);
    let u = Math.random(),
      v = Math.random();
    if (u + v > 1) {
      u = 1 - u;
      v = 1 - v;
    }
    tmpA.fromBufferAttribute(pa, i0);
    tmpB.fromBufferAttribute(pa, i1).sub(tmpA);
    tmpC.fromBufferAttribute(pa, i2).sub(tmpA);
    tmpA.addScaledVector(tmpB, u).addScaledVector(tmpC, v);
    pos.set([tmpA.x, tmpA.y, tmpA.z], i * 3);
    if (vc) c.fromBufferAttribute(vc, i0);
    else c.copy(base);
    paint(tmpA, c);
    col.set([c.r, c.g, c.b], i * 3);
    seed[i] = Math.random();
  }
  return pointsGeometry(pos, col, seed, vis);
};

export const pointsGeometry = (pos: Float32Array, col: Float32Array, seed?: Float32Array, vis?: Float32Array) => {
  const n = pos.length / 3;
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(pos, 3));
  g.setAttribute("color", new BufferAttribute(col, 3));
  if (!seed) {
    seed = new Float32Array(n);
    for (let i = 0; i < n; i++) seed[i] = Math.random();
  }
  g.setAttribute("aSeed", new BufferAttribute(seed, 1));
  g.setAttribute("aVis", new BufferAttribute(vis ?? new Float32Array(n).fill(1), 1));
  g.computeBoundingSphere();
  return g;
};
