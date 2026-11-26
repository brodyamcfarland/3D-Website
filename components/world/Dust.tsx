import { useFrame, useThree } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import { AdditiveBlending, BufferAttribute, BufferGeometry, Points, ShaderMaterial, Vector3 } from "three";
import { OUT, ROUND_POINT } from "../../lib/glsl";
import { useQuality } from "../../lib/quality";
import { WAKE_GLSL, wakeUniforms } from "../../lib/wake";

/** Edge of the cube of dust that travels with the camera. */
const BOX = 150;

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
      uPx: { value: 1 },
      uCam: { value: new Vector3() },
      ...wakeUniforms,
    },
    vertexShader: /* glsl */ `
      uniform float uTime, uBox, uPx;
      uniform vec3 uCam;
      ${WAKE_GLSL}
      attribute float aSeed;
      varying float vAlpha;
      varying float vHot;
      void main() {
        vec3 p = position * uBox;
        p += vec3(0.9, 0.22, 0.35) * uTime;                    // the whole field drifts, like the site's
        p += vec3(sin(p.y * 0.045 + uTime * 0.21 + aSeed * 6.0),
                  sin(p.z * 0.05  + uTime * 0.17 + aSeed * 4.0),
                  sin(p.x * 0.04  + uTime * 0.19 + aSeed * 5.0)) * 5.0;
        // wrap into a cube centred on the camera: the field never runs out
        p = uCam + mod(p - uCam + uBox * 0.5, uBox) - uBox * 0.5;

        // smacked about by the pilot's wake and punches (lib/wake.ts)
        float hot;
        p += wake(p, hot);
        vHot = hot;

        vec4 mv = viewMatrix * vec4(p, 1.0);
        float dist = -mv.z;
        gl_Position = projectionMatrix * mv;

        float edge = 1.0 - smoothstep(uBox * 0.3, uBox * 0.5, length(p - uCam)); // hide the wrap seam
        float near = smoothstep(0.4, 2.0, dist);
        float tw = 0.55 + 0.45 * sin(uTime * (0.4 + aSeed * 1.3) + aSeed * 40.0);
        float size = (0.7 + aSeed * 1.1) * 22.0 / max(dist, 0.5);
        gl_PointSize = max(clamp(size, 1.0, 6.0) * uPx, 1.0);
        vAlpha = edge * near * tw * min(size, 1.0) * (0.38 + vHot * 0.6);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      varying float vHot;
      void main() {
        ${ROUND_POINT}
        vec3 col = mix(vec3(0.70, 0.71, 0.74), vec3(0.36, 0.61, 1.0), vHot);
        gl_FragColor = vec4(col * (1.0 + vHot * 1.4), vAlpha * soft);
        ${OUT}
      }
    `,
  });

/**
 * Silver dust filling the whole space — the 2-D site's particle field, given depth.
 *
 * Every point lives in a cube that is wrapped around the camera in the vertex shader (mod), so the
 * field is infinite while the buffer never changes: the CPU uploads it once and then only touches a
 * handful of uniforms per frame. Points drift on a slow flow, twinkle, and are shoved aside and
 * swirled by the pilot — the 3-D version of the site's cursor swirl — lighting up blue as they go.
 */
const Dust = () => {
  const { dust } = useQuality();
  const gl = useThree((s) => s.gl);
  const geo = useMemo(() => makeGeometry(dust), [dust]);
  const mat = useMemo(() => makeMaterial(), []);
  const ref = useRef<Points>(null);

  useFrame(({ camera, clock }) => {
    const u = (ref.current?.material as ShaderMaterial | undefined)?.uniforms;
    if (!u) return;
    u.uTime.value = clock.elapsedTime;
    u.uPx.value = gl.getPixelRatio();
    u.uCam.value.copy(camera.position);
  });

  return <points ref={ref} geometry={geo} material={mat} frustumCulled={false} renderOrder={5} />;
};

export default Dust;
