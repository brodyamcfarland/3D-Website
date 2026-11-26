import { useFrame, useThree } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import { AdditiveBlending, BufferAttribute, BufferGeometry, type PerspectiveCamera, Points, ShaderMaterial } from "three";
import { NOISE3, OUT } from "../../lib/glsl";
import { QUARTER, SCALE, SQUARE, toScene } from "../../lib/layout";
import { perf } from "../../lib/perf";
import { useQuality } from "../../lib/quality";

/**
 * Nebula plasma: flames of dust welling up out of the void behind the quarter pipes all the way round
 * the square. Two kinds of particle: big soft puffs that billow and give the flames their glowing
 * body, and fine bright filaments that streak up through them. A 3-D noise field scrolling upward
 * curls everything as it climbs, and a second gathers the light into tongues: patches that lick up
 * the dark, break apart and come again, rather than an even curtain. White-hot where it comes up,
 * through the nebula's cyan and blue to violet and magenta at the tips.
 *
 * All on the GPU: each particle has where it comes up, how fast and how high it goes and where in
 * its climb it started; the shader works out where it is now, so it loops forever for free.
 */

const COUNT = { high: { fine: 15000, puff: 3200 }, low: { fine: 3800, puff: 900 } };
/** How far behind the decks' back they come up (metres), and how high they climb (metres). */
const BEHIND = { from: 0.4, to: 5 };
const CLIMB = { min: 7, max: 24 };

const makeGeometry = (fine: number, puff: number) => {
  const n = fine + puff;
  const pos = new Float32Array(n * 3);
  const seed = new Float32Array(n * 4);
  const dir = new Float32Array(n * 4);
  const kind = new Float32Array(n);
  const edge = SQUARE.half + QUARTER.deck;
  const every = Math.round(n / puff);
  const p = toScene(0, 0, 0);
  for (let i = 0; i < n; i++) {
    // puffs and filaments interleaved, so thinning (lib/perf.ts) thins both alike
    const isPuff = i % every === 0;
    kind[i] = isPuff ? 1 : 0;
    // which side, and where along it (metres)
    const side = i % 4;
    const along = (Math.random() * 2 - 1) * (edge + 3);
    const back = edge + BEHIND.from + Math.pow(Math.random(), 1.4) * (BEHIND.to - BEHIND.from);
    const [x, z, ox, oz] = side === 0 ? [back, along, 1, 0] : side === 1 ? [-back, along, -1, 0] : side === 2 ? [along, back, 0, 1] : [along, -back, 0, -1];
    // coming up from under the deck's top
    toScene(x, QUARTER.height - 2, z, p);
    pos.set([p.x, p.y, p.z], i * 3);
    // metres → scene: a direction (x, z) shows as (z, -x). Out from the square, and along the edge
    dir.set([oz, -ox, ox !== 0 ? 1 : 0, ox !== 0 ? 0 : -1], i * 4);
    const climb = (CLIMB.min + Math.pow(Math.random(), 0.8) * (CLIMB.max - CLIMB.min)) * SCALE * (isPuff ? 0.8 : 1);
    // seed, rise speed, how high, where in its climb it starts (scene units)
    seed.set([Math.random(), (isPuff ? 1.6 + Math.random() * 1.4 : 2.4 + Math.random() * 3.2) * SCALE, climb, Math.random()], i * 4);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(pos, 3));
  g.setAttribute("aSeed", new BufferAttribute(seed, 4));
  g.setAttribute("aDir", new BufferAttribute(dir, 4));
  g.setAttribute("aKind", new BufferAttribute(kind, 1));
  return g;
};

const makeMaterial = () =>
  new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uProj: { value: 900 }, uPx: { value: 1 } },
    vertexShader: /* glsl */ `
      uniform float uTime, uProj, uPx;
      ${NOISE3}
      /** x: seed, y: rise speed, z: how high it climbs, w: where in its climb it started (all scene units) */
      attribute vec4 aSeed;
      /** xy: out from the square, zw: along the edge (scene xz) */
      attribute vec4 aDir;
      /** 0 a fine filament, 1 a big soft puff */
      attribute float aKind;
      varying vec3 vCol;
      varying float vA;
      varying float vPuff;

      // the plasma's colours, bottom to top
      vec3 plasma(float t) {
        vec3 c = mix(vec3(1.0, 0.96, 1.0), vec3(0.24, 0.95, 1.0), smoothstep(0.0, 0.14, t));
        c = mix(c, vec3(0.36, 0.55, 1.0), smoothstep(0.12, 0.38, t));
        c = mix(c, vec3(0.55, 0.36, 0.96), smoothstep(0.35, 0.65, t));
        return mix(c, vec3(0.85, 0.27, 0.94), smoothstep(0.6, 0.95, t));
      }

      void main() {
        float seed = aSeed.x;
        float k = fract(uTime * aSeed.y / aSeed.z + aSeed.w);
        float h = k * aSeed.z;
        vec3 p = position;
        p.y += h;
        // curled about by turbulence scrolling up, more the higher it gets
        vec3 q = p * 0.045 + vec3(0.0, -uTime * 0.55, seed * 3.0);
        vec3 swirl = vec3(noise3(q), noise3(q + 17.3), noise3(q + 41.9)) - 0.5;
        float amp = (1.5 + k * 16.0) * (1.0 + aKind * 0.6);
        p.xz += aDir.zw * swirl.x * amp;
        p.xz += aDir.xy * (swirl.z * amp * 0.5 + k * k * 10.0);
        p.y += swirl.y * amp * 0.5;

        // tongues: the light gathers in patches that lick up and break apart
        float along = dot(position.xz, aDir.zw);
        float tongue = noise3(vec3(along * 0.035, h * 0.022 - uTime * 0.45, 3.7)) * 0.65
                     + noise3(vec3(along * 0.09, h * 0.05 - uTime * 0.9, 9.1)) * 0.35;
        float lick = smoothstep(0.38, 0.72, tongue);

        vec4 mv = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        // filaments: small and bright; puffs: big, soft, swelling as they climb
        float size = aKind > 0.5 ? (2.2 + k * 6.5) * (0.7 + seed * 0.6) : (0.35 + k * 0.9) * (0.6 + seed * 0.8);
        float px = size * uProj / max(-mv.z, 0.1);
        gl_PointSize = clamp(px, 1.0, (aKind > 0.5 ? 90.0 : 20.0) * uPx);
        float fade = smoothstep(0.0, 0.06, k) * pow(1.0 - k, 1.3);
        float flicker = 0.75 + 0.25 * sin(uTime * (7.0 + seed * 9.0) + seed * 60.0);
        vA = fade * min(px, 1.0) * mix(0.15, 1.0, lick) * (aKind > 0.5 ? 0.11 : 0.95 * flicker);
        // up the plasma's colours as it climbs, the tongues hotter than between them
        float t = clamp(k * 1.1 - lick * 0.25 + (seed - 0.5) * 0.15, 0.0, 1.0);
        vCol = plasma(t) * (aKind > 0.5 ? 1.4 : 1.9 + lick * 0.8);
        vPuff = aKind;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vCol;
      varying float vA;
      varying float vPuff;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        if (r > 1.0) discard;
        // puffs: a wide soft glow; filaments: a tight bright point
        float a = vPuff > 0.5 ? exp(-r * r * 3.2) : pow(1.0 - r, 2.2);
        gl_FragColor = vec4(vCol, vA * a);
        ${OUT}
      }
    `,
  });

const Flames = () => {
  const { tier } = useQuality();
  const gl = useThree((s) => s.gl);
  const { fine, puff } = COUNT[tier];
  const geo = useMemo(() => makeGeometry(fine, puff), [fine, puff]);
  const mat = useMemo(() => makeMaterial(), []);
  const ref = useRef<Points>(null);

  useFrame(({ clock, camera }) => {
    const u = (ref.current?.material as ShaderMaterial | undefined)?.uniforms;
    if (!u) return;
    u.uTime.value = clock.elapsedTime;
    u.uPx.value = gl.getPixelRatio();
    u.uProj.value = gl.domElement.height / (2 * Math.tan((((camera as PerspectiveCamera).fov ?? 60) * Math.PI) / 360));
    // thinned when the frame rate sags (see lib/perf.ts)
    ref.current?.geometry.setDrawRange(0, Math.ceil((fine + puff) * perf.level));
  });

  return <points ref={ref} geometry={geo} material={mat} frustumCulled={false} renderOrder={5} />;
};

export default Flames;
