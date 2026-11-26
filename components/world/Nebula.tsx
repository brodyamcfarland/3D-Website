import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, type PerspectiveCamera, Points, ShaderMaterial, Vector3 } from "three";
import { OUT } from "../../lib/glsl";
import { SCALE, SQUARE, toScene } from "../../lib/layout";
import { AREAS } from "../../lib/sidewalk";
import { perf } from "../../lib/perf";
import { useQuality } from "../../lib/quality";

/**
 * Nebulae all round the square: soft clouds of coloured haze, above it, out past its edges and far
 * below, each with a sprinkle of fine bright motes through it. The colours are the site's blues and
 * violets, leaning toward a project's own colours near its pad. They drift and breathe very
 * slowly, and thin out as you fly into them, so they never fill the screen.
 */

/** How many clouds, and in each, how many puffs of haze and how many motes. */
const COUNT = {
  high: { clouds: 44, haze: 46, motes: 230, maxPx: 240 },
  low: { clouds: 24, haze: 22, motes: 110, maxPx: 130 },
};

/** The site's own (display values): blue, indigo, cyan, lilac, teal, then the rare warm ones. */
const PALETTE = ["#5b9cff", "#7c83f5", "#3df1ff", "#a08cb8", "#93e2cf", "#5b9cff", "#7c83f5", "#fb724c", "#f5c451"];

const rng = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};

/** A normal-ish spread (-1..1 mostly), for the falloff of a cloud. */
const gauss = (rand: () => number) => (rand() + rand() + rand() - 1.5) / 1.5;

const material = (soft: boolean) =>
  new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uProj: { value: 600 },
      uMax: { value: 200 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime, uProj, uMax;
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aSeed;
      attribute float aAlpha;
      varying vec3 vCol;
      varying float vA;
      void main() {
        vec3 p = position;
        // a slow sway, each puff its own way
        p += vec3(sin(uTime * 0.05 + aSeed * 17.0), sin(uTime * 0.04 + aSeed * 23.0) * 0.6, cos(uTime * 0.045 + aSeed * 11.0)) * aSize * 0.18;
        vec4 mv = viewMatrix * modelMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float dist = max(-mv.z, 0.1);
        float px = aSize * uProj / dist;
        gl_PointSize = clamp(px, 1.0, uMax);
        float breathe = ${soft ? "0.8 + 0.2 * sin(uTime * 0.12 + aSeed * 40.0)" : "0.55 + 0.45 * sin(uTime * (0.8 + aSeed * 2.0) + aSeed * 60.0)"};
        // thin out when you're inside it, and when it's past the biggest a puff can draw
        float inside = smoothstep(aSize * 0.5, aSize * 2.2, dist);
        float shrunk = min(1.0, uMax / px);
        vA = aAlpha * breathe * inside * mix(1.0, shrunk * shrunk, ${soft ? "1.0" : "0.0"}) * min(px, 1.0);
        // the colours wander slowly round the wheel, each cloud its own way
        float h = sin(uTime * 0.013 + aSeed * 2.0) * 0.55;
        const vec3 K = vec3(0.57735);
        vCol = aColor * cos(h) + cross(K, aColor) * sin(h) + K * dot(K, aColor) * (1.0 - cos(h));
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vCol;
      varying float vA;
      void main() {
        if (vA < 0.002) discard;
        vec2 d = gl_PointCoord - 0.5;
        float r2 = dot(d, d) * 4.0;
        if (r2 > 1.0) discard;
        float a = ${soft ? "exp(-r2 * 3.2) * (1.0 - r2)" : "smoothstep(1.0, 0.0, r2) * smoothstep(1.0, 0.0, r2)"};
        gl_FragColor = vec4(vCol, vA * a);
        ${OUT}
      }
    `,
  });

const at = new Vector3();
const tint = new Color();
/** Faint blue-white starlight (a display value, as the shaders want). */
const STAR = new Color("#dbe6ff").convertLinearToSRGB();

const build = (tier: "high" | "low") => {
  const n = COUNT[tier];
  const rand = rng(4242);
  const haze = { pos: [] as number[], col: [] as number[], size: [] as number[], seed: [] as number[], alpha: [] as number[] };
  const motes = { pos: [] as number[], col: [] as number[], size: [] as number[], seed: [] as number[], alpha: [] as number[] };

  for (let c = 0; c < n.clouds; c++) {
    // where (metres): all round the square, out past its edges, above and well below
    // (the far-off nebulae are painted into the sky itself, see Sky.tsx: only the near ones are live)
    const span = SQUARE.half + 110;
    const x = (rand() * 2 - 1) * span;
    let y = -90 + rand() * 190;
    const z = (rand() * 2 - 1) * span;
    // nothing sat down on the square at riding height
    if (Math.max(Math.abs(x), Math.abs(z)) < SQUARE.half + 30 && y < 34) y = y < -10 ? y - 20 : 34 + rand() * 50;
    const R = 14 + rand() * 34;
    // a long wisp, each its own way
    const sx = 0.6 + rand() * 1.4,
      sy = 0.35 + rand() * 0.6,
      sz = 0.6 + rand() * 1.4;
    const near = AREAS.find((p) => Math.hypot(p.x - x, p.z - z) < 70);
    const pick = () => (near && rand() < 0.55 ? (rand() < 0.5 ? near.theme.edge : near.theme.metal) : PALETTE[Math.floor(rand() * PALETTE.length)]);
    const a = pick(),
      b = pick();
    for (let i = 0; i < n.haze + n.motes; i++) {
      const isHaze = i < n.haze;
      const spread = isHaze ? 0.75 : 1;
      toScene(x + gauss(rand) * R * sx * spread, y + gauss(rand) * R * sy * spread, z + gauss(rand) * R * sz * spread, at);
      const out = isHaze ? haze : motes;
      out.pos.push(at.x, at.y, at.z);
      tint
        .set(rand() < 0.5 ? a : b)
        .convertLinearToSRGB()
        .lerp(STAR, isHaze ? 0.1 : 0.45);
      out.col.push(tint.r, tint.g, tint.b);
      out.size.push(isHaze ? (0.35 + rand() * 0.75) * R * SCALE * 0.55 : (0.12 + rand() * 0.3) * SCALE);
      out.seed.push(rand());
      out.alpha.push(isHaze ? 0.035 + rand() * 0.05 : 0.5 + rand() * 0.5);
    }
  }
  const geometry = (o: typeof haze) => {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(o.pos), 3));
    g.setAttribute("aColor", new BufferAttribute(new Float32Array(o.col), 3));
    g.setAttribute("aSize", new BufferAttribute(new Float32Array(o.size), 1));
    g.setAttribute("aSeed", new BufferAttribute(new Float32Array(o.seed), 1));
    g.setAttribute("aAlpha", new BufferAttribute(new Float32Array(o.alpha), 1));
    g.computeBoundingSphere();
    return g;
  };
  return { haze: geometry(haze), motes: geometry(motes) };
};

/** Keep a nebula material's clock and camera scale current. */
const frame = (m: ShaderMaterial, time: number, height: number, fov: number, maxPx: number) => {
  m.uniforms.uTime.value = time;
  m.uniforms.uProj.value = height / (2 * Math.tan((fov * Math.PI) / 360));
  m.uniforms.uMax.value = maxPx;
};

const Nebula = () => {
  const { tier } = useQuality();
  const scene = useThree((s) => s.scene);
  const gl = useThree((s) => s.gl);
  const mats = useRef<ShaderMaterial[]>([]);
  const layers = useRef<Points[]>([]);

  useEffect(() => {
    const { haze, motes } = build(tier);
    const soft = material(true);
    const fine = material(false);
    const clouds = new Points(haze, soft);
    const dust = new Points(motes, fine);
    for (const p of [clouds, dust]) {
      p.raycast = () => {};
      p.frustumCulled = false;
    }
    // haze first, so the square's dust reads over it
    clouds.renderOrder = -2;
    dust.renderOrder = -1;
    scene.add(clouds, dust);
    mats.current = [soft, fine];
    layers.current = [clouds, dust];
    return () => {
      layers.current = [];
      scene.remove(clouds, dust);
      haze.dispose();
      motes.dispose();
      soft.dispose();
      fine.dispose();
      mats.current = [];
    };
  }, [tier, scene]);

  useFrame(({ clock, camera }) => {
    const h = gl.domElement.height;
    const fov = (camera as PerspectiveCamera).fov;
    const [soft, fine] = mats.current;
    if (soft) frame(soft, clock.elapsedTime, h, fov, COUNT[tier].maxPx * gl.getPixelRatio());
    if (fine) frame(fine, clock.elapsedTime, h, fov, 6 * gl.getPixelRatio());
    // thinned when the frame rate sags (see lib/perf.ts)
    for (const p of layers.current) {
      const n = (p.geometry.getAttribute("position") as BufferAttribute).count;
      p.geometry.setDrawRange(0, Math.ceil(n * perf.level));
    }
  });

  return null;
};

export default Nebula;
