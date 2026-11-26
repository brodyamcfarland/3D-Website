import { useFrame, useThree } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import { AdditiveBlending, BufferAttribute, BufferGeometry, Points, ShaderMaterial, Vector3 } from "three";
import { OUT, ROUND_POINT } from "../../lib/glsl";
import { ORIGIN, SCALE } from "../../lib/layout";
import { perf } from "../../lib/perf";
import { useQuality } from "../../lib/quality";
import { WAKE_GLSL, wakeUniforms } from "../../lib/wake";
import { pilot } from "../../lib/world";

/**
 * Dust hanging low over the ground all round you, close enough to ride through: thick near the
 * concrete and thinning out by head height. It's carried along with you (wrapped round where you
 * are, so it never runs out) and shoved aside by the wake you leave (lib/wake.ts): you carve a
 * path through it as you skate, it swirls in behind you, and it lights up blue where it's hit.
 */

/** The patch round you: this far across, and this high off the ground (scene units). */
const BOX = 70;
const HIGH = 2.6 * SCALE;
const COUNT = { high: 14000, low: 5000 };

const makeGeometry = (n: number) => {
  const g = new BufferGeometry();
  const pos = new Float32Array(n * 3);
  const seed = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    pos[i * 3] = Math.random();
    pos[i * 3 + 1] = Math.random();
    pos[i * 3 + 2] = Math.random();
    seed[i] = Math.random();
  }
  g.setAttribute("position", new BufferAttribute(pos, 3));
  g.setAttribute("aSeed", new BufferAttribute(seed, 1));
  return g;
};

const makeMaterial = () =>
  new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uBox: { value: BOX },
      uHigh: { value: HIGH },
      uGround: { value: ORIGIN.y },
      uPx: { value: 1 },
      uCenter: { value: new Vector3() },
      ...wakeUniforms,
    },
    vertexShader: /* glsl */ `
      uniform float uTime, uBox, uHigh, uGround, uPx;
      uniform vec3 uCenter;
      ${WAKE_GLSL}
      attribute float aSeed;
      varying float vAlpha;
      varying float vHot;
      void main() {
        // most of it down by the ground, thinning out upward
        vec3 p = vec3(position.x * uBox, uGround + 0.15 + pow(position.y, 2.2) * uHigh, position.z * uBox);
        p.xz += vec2(0.7, 0.3) * uTime;                                      // a slow drift over the ground
        p += vec3(sin(uTime * 0.31 + aSeed * 19.0), sin(uTime * 0.23 + aSeed * 7.0) * 0.25, cos(uTime * 0.27 + aSeed * 13.0)) * 0.9;
        // wrapped round you
        p.xz = uCenter.xz + mod(p.xz - uCenter.xz + uBox * 0.5, uBox) - uBox * 0.5;

        float hot;
        p += wake(p, hot);
        p.y = max(p.y, uGround + 0.05);                                     // never shoved under the ground
        vHot = hot;

        vec4 mv = viewMatrix * vec4(p, 1.0);
        float dist = -mv.z;
        gl_Position = projectionMatrix * mv;

        float edge = 1.0 - smoothstep(uBox * 0.3, uBox * 0.5, length(p.xz - uCenter.xz));
        float near = smoothstep(0.25, 1.2, dist);
        float tw = 0.6 + 0.4 * sin(uTime * (0.7 + aSeed * 2.1) + aSeed * 50.0);
        float size = (0.5 + aSeed * 1.0) * 9.0 / max(dist, 0.3);
        gl_PointSize = max(clamp(size, 1.0, 6.0) * uPx, 1.0);
        vAlpha = edge * near * tw * min(size, 1.0) * (0.5 + hot * 0.7);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      varying float vHot;
      void main() {
        ${ROUND_POINT}
        vec3 col = mix(vec3(0.74, 0.77, 0.84), vec3(0.36, 0.61, 1.0), vHot);
        gl_FragColor = vec4(col * (1.0 + vHot * 1.6), vAlpha * soft);
        ${OUT}
      }
    `,
  });

const ahead = new Vector3();

const Motes = () => {
  const { tier } = useQuality();
  const gl = useThree((s) => s.gl);
  const geo = useMemo(() => makeGeometry(COUNT[tier]), [tier]);
  const mat = useMemo(() => makeMaterial(), []);
  const ref = useRef<Points>(null);

  useFrame(({ clock }) => {
    const u = (ref.current?.material as ShaderMaterial | undefined)?.uniforms;
    if (!u) return;
    u.uTime.value = clock.elapsedTime;
    u.uPx.value = gl.getPixelRatio();
    // centred a little ahead of you, so there's always some to ride into
    u.uCenter.value.copy(ahead.copy(pilot.vel).multiplyScalar(0.5).add(pilot.pos));
    // thinned when the frame rate sags (see lib/perf.ts)
    ref.current?.geometry.setDrawRange(0, Math.ceil(COUNT[tier] * perf.level));
  });

  return <points ref={ref} geometry={geo} material={mat} frustumCulled={false} renderOrder={6} />;
};

export default Motes;
