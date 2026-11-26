import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  CubeCamera,
  DynamicDrawUsage,
  LinearFilter,
  LineSegments,
  Mesh,
  Points,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  WebGLCubeRenderTarget,
} from "three";
import { NOISE3, OUT, ROUND_POINT } from "../../lib/glsl";
import { useQuality } from "../../lib/quality";

/**
 * The void: the 2-D site's graphite clouds, done as fbm over view direction so they hold still as you
 * turn and wheel past as you fly.
 *
 * The fbm is far too heavy to run per pixel per frame on a phone (dozens of noise lookups a pixel),
 * and the clouds barely move anyway, so it is rendered ONCE into a small cubemap on the first frame.
 * After that the sky costs one texture lookup a pixel. Stars are separate points, because a
 * pin-prick wouldn't survive the cubemap's resolution.
 */

/** The galaxy band's pole: the band runs round the sky square to this (normalised). */
const GALAXY = [0.28, 0.86, 0.43].map((v, _, a) => (v / Math.hypot(...a)).toFixed(4));

const bakeMaterial = (octaves: number) =>
  new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    depthTest: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    // Writes display values straight into an 8-bit target (no colour-space chunk): the dark end of
    // the palette would band badly if it were stored linear.
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec3 vDir;
      const vec3 GALAXY = vec3(${GALAXY.join(", ")});
      ${NOISE3}
      float fbm(vec3 p) {
        float v = 0.0, a = 0.5;
        for (int i = 0; i < ${octaves}; i++) { v += a * noise3(p); p = p * 2.03 + vec3(1.7, 9.2, 4.1); a *= 0.5; }
        return v;
      }
      void main() {
        vec3 d = normalize(vDir);
        vec3 q = vec3(fbm(d * 1.6), fbm(d * 1.6 + 3.1), fbm(d * 1.6 + vec3(5.2, 0.0, 1.3)));
        float n = fbm(d * 2.4 + q * 1.7);
        vec3 col = vec3(0.027, 0.027, 0.031);
        col += vec3(0.55, 0.6, 0.7) * pow(n, 3.0) * 0.30;      // graphite clouds
        col += vec3(0.20, 0.34, 0.62) * pow(q.y, 4.0) * 0.10;  // a hint of the site's blue
        col += vec3(0.07, 0.07, 0.08) * pow(q.x, 3.0) * 0.25;  // neutral undertone
        // far-off nebulae, painted in once (the near ones are live: see Nebula.tsx)
        col += vec3(0.30, 0.42, 1.00) * pow(q.z, 5.0) * 0.20;
        col += vec3(0.55, 0.36, 0.85) * pow(1.0 - q.x, 6.0) * 0.12;
        col += vec3(0.25, 0.75, 0.80) * pow(q.y * n, 4.0) * 0.16;
        // a faint galaxy band across the sky, with dark lanes of dust through it
        float b = dot(d, GALAXY);
        float band = exp(-b * b / 0.018);
        float lanes = smoothstep(0.45, 0.75, fbm(d * 6.0 + q));
        col += vec3(0.62, 0.6, 0.78) * band * (0.35 + 0.65 * n) * 0.16 * (1.0 - lanes * 0.7);
        col += vec3(0.9, 0.8, 0.7) * exp(-b * b / 0.003) * pow(n, 2.0) * 0.08;
        col *= 0.82 + 0.28 * (1.0 - abs(d.y));                 // a touch lighter level with you
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

const displayMaterial = (rt: WebGLCubeRenderTarget) =>
  new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    depthTest: false,
    uniforms: { uSky: { value: rt.texture } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform samplerCube uSky;
      varying vec3 vDir;
      void main() {
        gl_FragColor = vec4(textureCube(uSky, normalize(vDir)).rgb, 1.0);
        ${OUT}
      }
    `,
  });

const makeSky = (octaves: number, size: number) => {
  const rt = new WebGLCubeRenderTarget(size, { generateMipmaps: false, minFilter: LinearFilter, magFilter: LinearFilter });
  const cubeCam = new CubeCamera(0.1, 100, rt);
  const bakeScene = new Scene();
  const bakeGeo = new SphereGeometry(10, 32, 16);
  bakeScene.add(new Mesh(bakeGeo, bakeMaterial(octaves)));
  return { rt, cubeCam, bakeScene, bakeGeo, display: displayMaterial(rt) };
};

/**
 * Now and then a shooting star: a bright streak drawn across the sky, a few at most at once. Each
 * is a short line on the sky's sphere, its head bright and its tail fading, moved on the CPU (two
 * points each a frame, which is nothing).
 */
const STREAKS = 3;
const streakMaterial = () =>
  new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute float aA;
      varying float vA;
      void main() {
        vA = aA;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vA;
      void main() {
        gl_FragColor = vec4(vec3(0.85, 0.9, 1.0) * 1.6, vA);
        ${OUT}
      }
    `,
  });
const makeStreaks = () => {
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(STREAKS * 6), 3).setUsage(DynamicDrawUsage));
  g.setAttribute("aA", new BufferAttribute(new Float32Array(STREAKS * 2), 1).setUsage(DynamicDrawUsage));
  return g;
};
/** Each streak: where it starts and which way it runs (on a unit sphere), when, and how long it takes. */
const streaks = Array.from({ length: STREAKS }, () => ({ from: new Vector3(), dir: new Vector3(), at: -100, life: 1 }));
let nextStreak = 4;
const head = new Vector3();
const tail = new Vector3();

const makeStars = (n: number) => {
  const g = new BufferGeometry();
  const pos = new Float32Array(n * 3);
  const seed = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const y = Math.random() * 2 - 1;
    const a = Math.random() * Math.PI * 2;
    const q = Math.sqrt(1 - y * y);
    let x = Math.cos(a) * q,
      yy = y,
      z = Math.sin(a) * q;
    // over a third of them crowd into the galaxy band
    if (i % 3 === 0) {
      const g = GALAXY.map(Number);
      const k = (x * g[0] + yy * g[1] + z * g[2]) * (0.9 + Math.random() * 0.1);
      x -= g[0] * k;
      yy -= g[1] * k;
      z -= g[2] * k;
      const l = Math.hypot(x, yy, z) || 1;
      x /= l;
      yy /= l;
      z /= l;
    }
    pos.set([x * 650, yy * 650, z * 650], i * 3);
    seed[i] = Math.random();
  }
  g.setAttribute("position", new BufferAttribute(pos, 3));
  g.setAttribute("aSeed", new BufferAttribute(seed, 1));
  return g;
};

const starMaterial = () =>
  new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uPx: { value: 1 } },
    vertexShader: /* glsl */ `
      uniform float uTime, uPx;
      attribute float aSeed;
      varying float vAlpha;
      void main() {
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = max((1.0 + aSeed * aSeed * 1.8) * uPx, 1.0);
        vAlpha = (0.35 + 0.5 * aSeed) * (0.6 + 0.4 * sin(uTime * (0.5 + aSeed * 3.0) + aSeed * 90.0));
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      void main() {
        ${ROUND_POINT}
        gl_FragColor = vec4(vec3(0.75, 0.8, 0.9), vAlpha * soft);
        ${OUT}
      }
    `,
  });

const Sky = () => {
  const { skyOctaves, tier } = useQuality();
  const gl = useThree((s) => s.gl);
  const mesh = useRef<Mesh>(null);
  const stars = useRef<Points>(null);
  const sky = useMemo(() => makeSky(skyOctaves, tier === "high" ? 384 : 256), [skyOctaves, tier]);
  const starGeo = useMemo(() => makeStars(tier === "high" ? 1600 : 900), [tier]);
  const starMat = useMemo(() => starMaterial(), []);
  const streakGeo = useMemo(() => makeStreaks(), []);
  const streakMat = useMemo(() => streakMaterial(), []);
  const streakRef = useRef<LineSegments>(null);

  useEffect(
    () => () => {
      sky.rt.dispose();
      sky.bakeGeo.dispose();
      sky.display.dispose();
    },
    [sky],
  );

  useFrame(({ camera, clock }) => {
    const m = mesh.current;
    const s = stars.current;
    if (!m || !s) return;
    const baked = (m.userData.baked ??= { done: false }) as { done: boolean };
    if (!baked.done) {
      sky.cubeCam.update(gl, sky.bakeScene);
      baked.done = true;
    }
    m.position.copy(camera.position);
    s.position.copy(camera.position);
    const u = (s.material as ShaderMaterial).uniforms;
    u.uTime.value = clock.elapsedTime;
    u.uPx.value = gl.getPixelRatio();

    // shooting stars
    const l = streakRef.current;
    if (!l) return;
    const t = clock.elapsedTime;
    l.position.copy(camera.position);
    if (t > nextStreak) {
      const free = streaks.find((k) => t - k.at > k.life);
      if (free) {
        // somewhere up in the sky, heading off across it and a little down
        free.from.set(Math.random() * 2 - 1, 0.25 + Math.random() * 0.7, Math.random() * 2 - 1).normalize();
        free.dir.set(Math.random() * 2 - 1, -0.25 - Math.random() * 0.3, Math.random() * 2 - 1);
        free.dir.addScaledVector(free.from, -free.dir.dot(free.from)).normalize();
        free.at = t;
        free.life = 0.6 + Math.random() * 0.7;
      }
      nextStreak = t + 2.5 + Math.random() * 7;
    }
    const pos = l.geometry.getAttribute("position") as BufferAttribute;
    const a = l.geometry.getAttribute("aA") as BufferAttribute;
    streaks.forEach((k, i) => {
      const age = (t - k.at) / k.life;
      if (age < 0 || age > 1) {
        a.setX(i * 2, 0);
        a.setX(i * 2 + 1, 0);
        return;
      }
      // the head runs on; the tail trails it, catching up as it burns out
      const run = 0.45 * age;
      head.copy(k.from).addScaledVector(k.dir, run).normalize().multiplyScalar(600);
      tail
        .copy(k.from)
        .addScaledVector(k.dir, Math.max(0, run - 0.12 * (1 - age)))
        .normalize()
        .multiplyScalar(600);
      pos.setXYZ(i * 2, head.x, head.y, head.z);
      pos.setXYZ(i * 2 + 1, tail.x, tail.y, tail.z);
      const fade = Math.sin(age * Math.PI);
      a.setX(i * 2, fade);
      a.setX(i * 2 + 1, 0);
    });
    pos.needsUpdate = true;
    a.needsUpdate = true;
  });

  return (
    <>
      <mesh ref={mesh} material={sky.display} renderOrder={-1000} frustumCulled={false}>
        <sphereGeometry args={[700, 24, 12]} />
      </mesh>
      <points ref={stars} geometry={starGeo} material={starMat} renderOrder={-999} frustumCulled={false} />
      <lineSegments ref={streakRef} geometry={streakGeo} material={streakMat} renderOrder={-998} frustumCulled={false} />
    </>
  );
};

export default Sky;
