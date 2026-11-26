import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import { AdditiveBlending, BufferAttribute, BufferGeometry, Points, ShaderMaterial } from "three";
import { OUT, ROUND_POINT } from "../../lib/glsl";
import type { Sampled } from "../../lib/sample";
import { WAKE_GLSL, wakeUniforms } from "../../lib/wake";

/** Shared clock for every formation's assembly, so the portrait and the title gather together. */
const assembly = { start: -1 };

const makeGeometry = (data: Sampled) => {
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(data.pos, 3));
  g.setAttribute("aBright", new BufferAttribute(data.bright, 1));
  // the dust's grey, unless it brought its own colours
  let color = data.color;
  if (!color) {
    color = new Float32Array(data.count * 3);
    for (let i = 0; i < data.count; i++) color.set([0.78, 0.79, 0.83], i * 3);
  }
  g.setAttribute("aColor", new BufferAttribute(color, 3));
  const seed = new Float32Array(data.count);
  for (let i = 0; i < data.count; i++) seed[i] = Math.random();
  g.setAttribute("aSeed", new BufferAttribute(seed, 1));
  g.computeBoundingSphere();
  return g;
};

const makeMaterial = (size: number, reach: number, gain: { value: number }) =>
  new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uForm: { value: 0 },
      uPx: { value: 1 },
      uProj: { value: 900 },
      uSize: { value: size },
      uReach: { value: reach },
      uGain: gain,
      ...wakeUniforms,
    },
    vertexShader: /* glsl */ `
      uniform float uTime, uForm, uPx, uProj, uSize, uReach, uGain;
      ${WAKE_GLSL}
      attribute float aSeed;
      attribute float aBright;
      attribute vec3 aColor;
      varying float vAlpha;
      varying float vHot;
      varying vec3 vCol;
      vec3 dirOf(float s) {
        float a = s * 43.7;
        float b = fract(s * 7.13) * 2.0 - 1.0;
        float r = sqrt(1.0 - b * b);
        return vec3(cos(a) * r, b, sin(a) * r);
      }
      void main() {
        float delay = aSeed * 0.5;
        float f = clamp((uForm - delay) / 0.5, 0.0, 1.0);
        f = f * f * (3.0 - 2.0 * f);
        vec3 scattered = position + dirOf(aSeed) * (30.0 + aSeed * 90.0);
        vec3 p = mix(scattered, position, f);
        p += vec3(sin(uTime * 0.7 + aSeed * 30.0), sin(uTime * 0.6 + aSeed * 17.0), sin(uTime * 0.5 + aSeed * 23.0)) * 0.1;

        vec4 wp = modelMatrix * vec4(p, 1.0);
        // flying through scatters it (lib/wake.ts); it heals on its own as the wake ages
        float hot;
        wp.xyz += wake(wp.xyz, hot) * (uReach / 8.0);
        vHot = hot;

        vec4 mv = viewMatrix * wp;
        float dist = -mv.z;
        gl_Position = projectionMatrix * mv;
        // a real size in the world (uSize ~ the gap between points, scene units), so it reads from across the square
        float size = uSize * (0.75 + aBright * 0.6) * uProj / max(dist, 0.5);
        gl_PointSize = clamp(size, 1.0, 10.0 * uPx);
        vAlpha = aBright * (0.25 + 0.75 * f) * min(size, 1.0) * 0.9 * uGain;
        vCol = aColor;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      varying float vHot;
      varying vec3 vCol;
      void main() {
        ${ROUND_POINT}
        vec3 col = mix(vCol, vec3(0.36, 0.61, 1.0), vHot);
        gl_FragColor = vec4(col * (1.0 + vHot * 1.6), vAlpha * soft);
        ${OUT}
      }
    `,
  });

interface Props {
  /** produces the points; called once */
  sample: () => Promise<Sampled>;
  /** how big each point is, in scene units (about the gap between them) */
  size?: number;
  /** how far the pilot's wake reaches into this formation, world units */
  reach?: number;
  position?: [number, number, number];
  /** a brightness the owner can turn up and down (a shared uniform object, kept for the component's life) */
  gain?: { value: number };
}

/**
 * Something flat (an image, a line of text) rebuilt as a hovering cloud of dust.
 *
 * Points start scattered and gather into shape just after the world first draws — staggered by a
 * per-point seed so it pours in rather than snapping, and it plays out behind the intro card. Flying
 * through scatters them, lighting them blue, and they ease back when you leave: the shape is computed
 * in the shader from its rest position, so the "healing" costs nothing.
 */
const Formation = ({ sample, size = 1, reach = 9, position, gain }: Props) => {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const [data, setData] = useState<Sampled | null>(null);
  const ref = useRef<Points>(null);

  useEffect(() => {
    let live = true;
    sample().then(
      (d) => live && setData(d),
      () => {},
    );
    return () => {
      live = false;
    };
    // sample is expected to be stable for the component's life
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const geo = useMemo(() => (data ? makeGeometry(data) : null), [data]);
  const [ownGain] = useState(() => ({ value: 1 }));
  const shared = gain ?? ownGain;
  const mat = useMemo(() => makeMaterial(size, reach, shared), [size, reach, shared]);

  useFrame(({ clock }) => {
    const u = (ref.current?.material as ShaderMaterial | undefined)?.uniforms;
    if (!u) return;
    u.uTime.value = clock.elapsedTime;
    u.uPx.value = gl.getPixelRatio();
    const fov = (camera as { fov?: number }).fov ?? 60;
    u.uProj.value = gl.domElement.height / (2 * Math.tan((fov * Math.PI) / 360));
    // gather over ~4 s from just after the first frame, and hold
    if (assembly.start < 0) assembly.start = clock.elapsedTime + 0.5;
    u.uForm.value = Math.min(1, Math.max(0, (clock.elapsedTime - assembly.start) / 4));
  });

  if (!geo) return null;
  return <points ref={ref} geometry={geo} material={mat} position={position} renderOrder={6} />;
};

export default Formation;
