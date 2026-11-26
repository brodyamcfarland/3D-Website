import { useFrame, useThree } from "@react-three/fiber";
import { useCallback, useMemo, useRef } from "react";
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, Group, Points, ShaderMaterial } from "three";
import { OUT, ROUND_POINT } from "../../lib/glsl";
import { getUi, openPanel, pilot, type Landmark } from "../../lib/world";
import { useQuality } from "../../lib/quality";
import { sampleText, type TextLine } from "../../lib/sample";
import Formation from "./Formation";

interface Props {
  landmark: Landmark;
  color: string;
  radius: number;
  /** its words, in dust (scene units) */
  lines: TextLine[];
}

const COUNT = 2200;

const makeGeometry = () => {
  const g = new BufferGeometry();
  const pos = new Float32Array(COUNT * 3);
  const seed = new Float32Array(COUNT);
  for (let i = 0; i < COUNT; i++) {
    // stored as (angle, band offset, depth offset); the shader turns it into a ring
    pos[i * 3] = Math.random() * Math.PI * 2;
    pos[i * 3 + 1] = (Math.random() - 0.5) * (Math.random() * 2);
    pos[i * 3 + 2] = (Math.random() - 0.5) * (Math.random() * 2);
    seed[i] = Math.random();
  }
  g.setAttribute("position", new BufferAttribute(pos, 3));
  g.setAttribute("aSeed", new BufferAttribute(seed, 1));
  return g;
};

const makeMaterial = (radius: number, color: string) =>
  new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPx: { value: 1 },
      uR: { value: radius },
      uHot: { value: 0 },
      uColor: { value: new Color(color) },
    },
    vertexShader: /* glsl */ `
      uniform float uTime, uPx, uR, uHot;
      attribute float aSeed;
      varying float vAlpha;
      void main() {
        float a = position.x + uTime * (0.18 + aSeed * 0.25) * (1.0 + uHot * 1.5);
        float band = 1.2 + uHot * 1.6;
        float r = uR + position.y * band + sin(a * 3.0 + uTime) * 0.4;
        vec3 p = vec3(cos(a) * r, sin(a) * r, position.z * band * 0.8);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float dist = -mv.z;
        gl_Position = projectionMatrix * mv;
        float size = (0.6 + aSeed) * 24.0 / max(dist, 0.5);
        gl_PointSize = max(clamp(size, 1.0, 7.0) * uPx, 1.0);
        vAlpha = (0.35 + uHot * 0.5) * min(size, 1.0) * (0.5 + 0.5 * sin(uTime * 2.0 + aSeed * 50.0));
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uHot;
      varying float vAlpha;
      void main() {
        ${ROUND_POINT}
        gl_FragColor = vec4(uColor * (1.0 + uHot), vAlpha * soft);
        ${OUT}
      }
    `,
  });

/**
 * A ring of dust spinning around an open centre — the contact beacon and the way out to the 2-D site.
 * Points swirl in a torus whose band thickens and brightens as you approach, round its words in
 * dust (like the name and the cards: they gather on load and scatter when you fly through).
 */
const Portal = ({ landmark, color, radius, lines }: Props) => {
  const gl = useThree((s) => s.gl);
  const group = useRef<Group>(null);
  const geo = useMemo(() => makeGeometry(), []);
  const mat = useMemo(() => makeMaterial(radius, color), [radius, color]);
  const pts = useRef<Points>(null);
  const { formStep } = useQuality();
  /** canvas px per unit for the lettering: finer on the high tier */
  const px = formStep === 2 ? 9 : 6;
  const words = useCallback(() => sampleText(lines, 1, { px, maxWidth: radius * 1.7 }), [lines, px, radius]);

  useFrame(({ camera, clock }, dt) => {
    const u = (pts.current?.material as ShaderMaterial | undefined)?.uniforms;
    if (!u) return;
    u.uTime.value = clock.elapsedTime;
    u.uPx.value = gl.getPixelRatio();
    const d = pilot.pos.distanceTo(landmark.pos);
    const hot = Math.min(1, Math.max(0, (landmark.reach * 1.5 - d) / landmark.reach));
    u.uHot.value += (hot - u.uHot.value) * (1 - Math.exp(-dt * 4));
    // the ring faces you; it's a doorway, not a coin seen edge-on
    group.current?.lookAt(camera.position);
  });

  return (
    <group position={landmark.pos}>
      <group ref={group}>
        <points ref={pts} geometry={geo} material={mat} frustumCulled={false} renderOrder={7} />
        <mesh
          onClick={(e) => {
            // (a drag to look round isn't a click)
            if (getUi().locked || e.delta > 6) return;
            e.stopPropagation();
            openPanel(landmark.id);
          }}
        >
          <circleGeometry args={[radius, 32]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
        <Formation sample={words} size={1.35 / px} reach={6} />
      </group>
    </group>
  );
};

export default Portal;
