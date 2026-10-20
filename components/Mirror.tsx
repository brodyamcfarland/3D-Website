import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import { Matrix4, Mesh, Object3D, PlaneGeometry, ShaderMaterial } from "three";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import { useQuality } from "../lib/quality";

/**
 * Flat mirrors that only cost a render pass when they are actually on screen.
 *
 * These replaced drei's <MeshReflectorMaterial>, which re-renders the whole scene from useFrame on
 * every frame whether or not the mirror can be seen (its "facing away" check returns from the
 * camera setup, not from the render). With four mirrors in the bedroom that was five full scene
 * renders a frame. three's Reflector renders from onBeforeRender, which only fires when the mirror
 * survives frustum culling, and skips the pass entirely when the camera is behind it.
 *
 * One reflection pass at a time: a mirror seen inside another mirror shows its last frame instead
 * of starting a nested pass (which is what multiplies the cost of facing mirrors).
 */
let reflecting = false;

// 0x7f7f7f is the neutral overlay colour (output == reflection); a touch above it brightens the glass.
const TINT = 0x8a8a8a;

/**
 * A Reflector whose pass is guarded against nesting and hides `alsoHide` while it renders.
 * With `alsoHide` it is a pass source only: it draws nothing itself (see SharedMirror).
 */
const useReflector = (width: number, height: number, res: number, alsoHide?: Set<Object3D>) => {
  const q = useQuality();
  const mirror = useMemo(() => {
    // match the target's aspect to the glass so the reflection is not stretched
    const w = width >= height ? res : Math.round((res * width) / height);
    const h = width >= height ? Math.round((res * height) / width) : res;
    const m = new Reflector(new PlaneGeometry(width, height), {
      textureWidth: w,
      textureHeight: h,
      color: TINT,
      multisample: q.tier === "high" ? 4 : 0,
    });
    if (alsoHide) {
      const mat = m.material as ShaderMaterial;
      mat.colorWrite = false;
      mat.depthWrite = false;
    }
    const reflect = m.onBeforeRender;
    m.onBeforeRender = (...args) => {
      if (reflecting) return;
      reflecting = true;
      // faces that sample this mirror's texture must not be drawn into it (a feedback loop)
      alsoHide?.forEach((o) => (o.visible = false));
      try {
        reflect.apply(m, args);
      } finally {
        alsoHide?.forEach((o) => (o.visible = true));
        reflecting = false;
      }
    };
    return m;
  }, [width, height, res, q.tier, alsoHide]);
  useEffect(
    () => () => {
      mirror.geometry.dispose();
      mirror.dispose();
    },
    [mirror],
  );
  return mirror;
};

/** A single mirror: the glass is the Reflector itself. */
export const Mirror = ({ width, height, res }: { width: number; height: number; res: number }) => {
  const mirror = useReflector(width, height, res);
  return <primitive object={mirror} />;
};

const FACE_VERTEX = /* glsl */ `
  uniform mat4 textureMatrix;
  uniform mat4 sourceInverse;
  varying vec4 vUv;
  #include <common>
  #include <logdepthbuf_pars_vertex>
  void main() {
    vUv = textureMatrix * sourceInverse * modelMatrix * vec4( position, 1.0 );
    gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
    #include <logdepthbuf_vertex>
  }
`;

const SharedCtx = createContext<{ material: ShaderMaterial; faces: Set<Object3D> } | null>(null);

/**
 * One reflection pass shared by every <MirrorFace> inside it — for panes that sit on (nearly) the
 * same plane, like the closet's three sliding mirror doors. The Reflector here spans the whole
 * wall and draws nothing itself (no colour, no depth); it exists so the pass runs whenever any
 * part of the wall is on screen. Each face draws with a material that shares its uniforms, so
 * it reads the same texture through the same projection.
 */
export const SharedMirror = ({
  width,
  height,
  res,
  position,
  enabled = true,
  children,
}: {
  width: number;
  height: number;
  res: number;
  /** where the reflecting plane sits (the faces place themselves) */
  position?: [number, number, number];
  /** false = no reflection pass at all (the faces are expected to draw something else) */
  enabled?: boolean;
  children: ReactNode;
}) => {
  const faces = useMemo(() => new Set<Object3D>(), []);
  const source = useReflector(width, height, res, faces);
  const material = useMemo(() => {
    const src = source.material as ShaderMaterial;
    // The Reflector's textureMatrix already includes ITS world matrix, so it expects positions in the
    // source plane's local space. A face elsewhere converts its own vertices into that space first.
    // The uniform objects are shared, so textureMatrix and the texture follow the source's pass.
    return new ShaderMaterial({
      uniforms: { ...src.uniforms, sourceInverse: { value: new Matrix4() } },
      vertexShader: FACE_VERTEX,
      fragmentShader: src.fragmentShader,
    });
  }, [source]);
  useFrame(() => {
    (material.uniforms.sourceInverse.value as Matrix4).copy(source.matrixWorld).invert();
  });
  useEffect(() => () => material.dispose(), [material]);
  const ctx = useMemo(() => ({ material, faces }), [material, faces]);
  return (
    <>
      {enabled && <primitive object={source} position={position} />}
      <SharedCtx.Provider value={ctx}>{children}</SharedCtx.Provider>
    </>
  );
};

/** A pane of a <SharedMirror>: anywhere on (or within a few cm of) its plane. */
export const MirrorFace = ({ width, height }: { width: number; height: number }) => {
  const ctx = useContext(SharedCtx);
  if (!ctx) throw new Error("MirrorFace must be inside a SharedMirror");
  const ref = useRef<Mesh>(null);
  useEffect(() => {
    const m = ref.current;
    if (!m) return;
    ctx.faces.add(m);
    return () => void ctx.faces.delete(m);
  }, [ctx]);
  return (
    <mesh ref={ref} material={ctx.material}>
      <planeGeometry args={[width, height]} />
    </mesh>
  );
};
