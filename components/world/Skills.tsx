import { useFrame, useThree } from "@react-three/fiber";
import { useEffect } from "react";
import { AdditiveBlending, BufferAttribute, BufferGeometry, type PerspectiveCamera, Points, ShaderMaterial } from "three";
import { DISPLAY_FAMILY, fontReady } from "../../lib/fonts";
import { OUT } from "../../lib/glsl";
import { domePoint, domeSpan } from "../../lib/dome";
import { skills } from "../../lib/portfolio";
import { useQuality } from "../../lib/quality";

/**
 * Every tool in the kit, up on the sky's dome (lib/dome.ts) as a little cluster of stars: its logo
 * drawn in fine dots in its own colours, and its name in crisp white dots under it. They sit in
 * rings round the sky, above the horizon and clear of the portrait, go wherever you go as the
 * stars do, and always face you.
 *
 * All of them are one set of points (one draw call): every dot carries its skill's middle and
 * where it sits on it, and the vertex shader turns it to face you.
 */

/** How wide a logo looks, and how tall its name (degrees of sky), as scene units on the dome. */
const LOGO = domeSpan(5.2);
const NAME = domeSpan(1.5);
/** The logo's crop is drawn this many px across, and the name in a font this many px tall. */
const L = 160;
const FONT = 44;
/** Pixels between dots, on the logo and in the name. */
const STEP = { high: { logo: 1.7, name: 1.25 }, low: { logo: 3.2, name: 2.3 } };

/** A seeded spread, so everyone sees the same sky. */
const rng = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};

/**
 * The rings they sit in round the dome (degrees above the horizon), and how many each holds; the
 * lower two leave a gap round the portrait, straight ahead as you arrive (lib/dome.ts).
 */
const RINGS = [
  { elevation: 16, count: 8, gap: 24 },
  { elevation: 37, count: 8, gap: 22 },
  { elevation: 60, count: Infinity, gap: 0 },
];

/** Where each one hangs on the dome: bearing and elevation (degrees). */
const place = (): [number, number][] => {
  const out: [number, number][] = [];
  let left = skills.length;
  RINGS.forEach((ring, r) => {
    const n = Math.min(ring.count, left);
    left -= n;
    const span = 360 - ring.gap * 2;
    // staggered ring to ring, so they don't stack in columns
    for (let i = 0; i < n; i++) out.push([ring.gap + ((i + (r % 2 ? 0.5 : 0.25)) / n) * span, ring.elevation]);
  });
  return out;
};

const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });

/** One skill's dots, flat (scene units, x right and y up from its middle): x, y, z, r, g, b, size each. */
const sampleSkill = async (src: string, label: string, step: { logo: number; name: number }): Promise<number[]> => {
  const img = await loadImage(src);
  const rand = rng(label.length * 7919 + label.charCodeAt(0));
  const out: number[] = [];

  // the logo: the texture shows it twice on a flat ground; cut out the left one
  const c = document.createElement("canvas");
  c.width = c.height = L;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  const w = img.naturalWidth,
    h = img.naturalHeight;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, w * 0.1, h * 0.2, w * 0.3, h * 0.6, 0, 0, L, L);
  const px = ctx.getImageData(0, 0, L, L).data;
  const bg = [px[0], px[1], px[2]];
  const k = LOGO / L;
  const logoDot = k * step.logo * 1.25;
  for (let y = 0; y < L; y += step.logo)
    for (let x = 0; x < L; x += step.logo) {
      const sx = Math.min(L - 1, Math.round(x)),
        sy = Math.min(L - 1, Math.round(y));
      const o = (sy * L + sx) * 4;
      const diff = Math.abs(px[o] - bg[0]) + Math.abs(px[o + 1] - bg[1]) + Math.abs(px[o + 2] - bg[2]);
      if (diff < 48) continue;
      let r = px[o] / 255,
        g = px[o + 1] / 255,
        b = px[o + 2] / 255;
      // a dark logo (Next.js, Express…) would vanish against the night: draw those in starlight
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      if (lum < 0.22) r = g = b = 0.86;
      out.push((sx - L / 2) * k, (L / 2 - sy) * k + NAME * 0.55, (rand() - 0.5) * 0.5, r, g, b, logoDot);
    }

  // the name, in Syne, under it
  await fontReady(700, DISPLAY_FAMILY);
  const t = document.createElement("canvas");
  const tc = t.getContext("2d", { willReadFrequently: true })!;
  const font = `700 ${FONT}px ${DISPLAY_FAMILY}`;
  tc.font = font;
  t.width = Math.ceil(tc.measureText(label).width) + 8;
  t.height = Math.ceil(FONT * 1.3);
  tc.font = font;
  tc.fillStyle = "#fff";
  tc.textBaseline = "middle";
  tc.fillText(label, 4, t.height / 2);
  const td = tc.getImageData(0, 0, t.width, t.height).data;
  const tk = NAME / FONT;
  const nameDot = tk * step.name * 1.3;
  for (let y = 0; y < t.height; y += step.name)
    for (let x = 0; x < t.width; x += step.name) {
      const sx = Math.min(t.width - 1, Math.round(x)),
        sy = Math.min(t.height - 1, Math.round(y));
      if (td[(sy * t.width + sx) * 4 + 3] < 110) continue;
      out.push((sx - t.width / 2) * tk, (t.height / 2 - sy) * tk - LOGO / 2 - NAME * 0.35, 0, 0.9, 0.92, 0.98, nameDot);
    }
  return out;
};

const material = () =>
  new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    vertexColors: true,
    uniforms: { uTime: { value: 0 }, uProj: { value: 600 } },
    vertexShader: /* glsl */ `
      uniform float uTime, uProj;
      attribute vec3 aCenter;
      attribute vec3 aOff;
      /** x: the dot's size (scene units), y: its skill's phase */
      attribute vec2 aDot;
      varying vec3 vCol;
      varying float vA;
      void main() {
        // on the dome round the camera, bobbing a touch
        vec3 c = cameraPosition + aCenter + vec3(0.0, sin(uTime * 0.25 + aDot.y) * 2.5, 0.0);
        // facing you: the camera's right and up, from the view matrix
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec3 back = vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
        vec3 p = c + right * aOff.x + up * aOff.y + back * aOff.z;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float px = aDot.x * uProj / max(-mv.z, 0.05);
        gl_PointSize = clamp(px, 1.0, 8.0);
        // a faint twinkle, the whole skill together, so the letters stay steady
        float tw = 0.9 + 0.1 * sin(uTime * 0.8 + aDot.y * 7.0);
        vCol = color;
        // dots smaller than a pixel fade rather than flicker
        vA = tw * clamp(px, 0.35, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vCol;
      varying float vA;
      void main() {
        // crisp dots: solid, with only a thin soft rim
        float r = length(gl_PointCoord - 0.5);
        if (r > 0.5) discard;
        float edge = smoothstep(0.5, 0.36, r);
        gl_FragColor = vec4(vCol, vA * edge * 0.8);
        ${OUT}
      }
    `,
  });

/** Every skill, placed, as one geometry. */
const assemble = (shapes: number[][]) => {
  const centre: number[] = [],
    off: number[] = [],
    col: number[] = [],
    dot: number[] = [];
  const spots = place();
  const rand = rng(31);
  shapes.forEach((list, i) => {
    const at = domePoint(spots[i][0], spots[i][1]);
    const phase = rand() * Math.PI * 2;
    for (let j = 0; j < list.length; j += 7) {
      centre.push(at.x, at.y, at.z);
      off.push(list[j], list[j + 1], list[j + 2]);
      col.push(list[j + 3], list[j + 4], list[j + 5]);
      dot.push(list[j + 6], phase);
    }
  });
  const g = new BufferGeometry();
  // (the vertex shader places everything round the camera; position is only for the bounds)
  g.setAttribute("position", new BufferAttribute(new Float32Array(centre), 3));
  g.setAttribute("aCenter", new BufferAttribute(new Float32Array(centre), 3));
  g.setAttribute("aOff", new BufferAttribute(new Float32Array(off), 3));
  g.setAttribute("color", new BufferAttribute(new Float32Array(col), 3));
  g.setAttribute("aDot", new BufferAttribute(new Float32Array(dot), 2));
  return g;
};

const store = { material: null as ShaderMaterial | null };

const Skills = () => {
  const { tier } = useQuality();
  const scene = useThree((s) => s.scene);
  const gl = useThree((s) => s.gl);

  useEffect(() => {
    let cancelled = false;
    const mat = material();
    let made: Points | null = null;
    Promise.all(skills.map((s) => sampleSkill(s.texture, s.label, STEP[tier])))
      .then((shapes) => {
        if (cancelled) return;
        made = new Points(assemble(shapes), mat);
        made.frustumCulled = false;
        made.raycast = () => {};
        made.renderOrder = 4;
        scene.add(made);
        store.material = mat;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (made) {
        scene.remove(made);
        made.geometry.dispose();
      }
      mat.dispose();
      store.material = null;
    };
  }, [tier, scene]);

  useFrame(({ clock, camera }) => {
    const m = store.material;
    if (!m) return;
    m.uniforms.uTime.value = clock.elapsedTime;
    m.uniforms.uProj.value = gl.domElement.height / (2 * Math.tan((((camera as PerspectiveCamera).fov ?? 60) * Math.PI) / 360));
  });

  return null;
};

export default Skills;
