import { useFrame } from "@react-three/fiber";
import { ReactNode, useRef } from "react";
import { AmbientLight, Color, HemisphereLight, Mesh, MeshStandardMaterial, PointLight } from "three";
import { isNight } from "../lib/daynight";
import { moodSpec } from "../lib/mood";

/**
 * Lights that follow the room mood (lib/mood.ts). Each eases its colour and intensity toward the
 * current mood every frame, so switching feels like dimmers rather than a hard cut.
 */
const EASE = 4; // per second; ~0.5 s to settle
const k = (dt: number) => 1 - Math.exp(-EASE * dt);
const target = new Color();
const WARM = "#ffe0b8";

/** A point light with a base (full-brightness, warm) intensity. */
export const MoodPoint = ({ position, intensity, decay = 1 }: { position: [number, number, number]; intensity: number; decay?: number }) => {
  const ref = useRef<PointLight>(null);
  useFrame((_, dt) => {
    const l = ref.current;
    if (!l) return;
    const m = moodSpec();
    l.color.lerp(target.set(m.light), k(dt));
    l.intensity += (intensity * m.dim - l.intensity) * k(dt);
  });
  return <pointLight ref={ref} position={position} intensity={intensity} color={WARM} decay={decay} />;
};

/** A glowing bulb / can face: pass the geometry as children. */
export const MoodBulb = ({ position, children }: { position: [number, number, number]; children: ReactNode }) => {
  const ref = useRef<Mesh>(null);
  useFrame((_, dt) => {
    const mat = ref.current?.material as MeshStandardMaterial | undefined;
    if (!mat) return;
    const m = moodSpec();
    mat.emissive.lerp(target.set(m.emissive), k(dt));
    // tinted moods still glow strongly (the bulb reads as the source of the colour) while the room itself is dim
    mat.emissiveIntensity += ((m.dim === 1 ? 2 : 1.4) - mat.emissiveIntensity) * k(dt);
  });
  return (
    <mesh ref={ref} position={position}>
      {children}
      <meshStandardMaterial color="#fff4dc" emissive="#ffe7bd" emissiveIntensity={2} />
    </mesh>
  );
};

/** Scene fill: ambient + hemisphere. Normal mood keeps the day / night look; tinted moods go dim and coloured. */
export const MoodAmbient = () => {
  const amb = useRef<AmbientLight>(null);
  const hemi = useRef<HemisphereLight>(null);
  useFrame((_, dt) => {
    const a = amb.current;
    const h = hemi.current;
    if (!a || !h) return;
    const m = moodSpec();
    const night = isNight();
    const f = k(dt);
    if (m.dim === 1) {
      a.color.lerp(target.set(night ? "#b9c6ff" : "#ffe9c9"), f);
      a.intensity += ((night ? 0.18 : 0.45) - a.intensity) * f;
      h.color.lerp(target.set(night ? "#8fa3ff" : "#fff4e0"), f);
      h.intensity += ((night ? 0.2 : 0.45) - h.intensity) * f;
    } else {
      a.color.lerp(target.set(m.ambient), f);
      a.intensity += (0.55 - a.intensity) * f;
      h.color.lerp(target.set(m.ambient), f);
      h.intensity += (0.33 - h.intensity) * f;
    }
  });
  return (
    <>
      <ambientLight ref={amb} intensity={0.45} color="#ffe9c9" />
      <hemisphereLight ref={hemi} args={["#fff4e0", "#6b5a4a", 0.45]} />
    </>
  );
};
