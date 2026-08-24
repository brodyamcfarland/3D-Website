import { Canvas, useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import { Group } from "three";
import { AvatarSkin } from "../lib/profileShared";
import { AvatarFigure, makeHawaiianTexture } from "./avatarPieces";

/** Spinning 3D preview of the character, drag to rotate. Renders the same AvatarFigure the
 *  game and the Hall of Fame use. Spin state is a module-scope scratch object (house pattern,
 *  like lib/input.ts) — only one preview is ever on screen. */
const spin = { y: 0, auto: true };

const Body = ({ skin }: { skin: AvatarSkin }) => {
  const g = useRef<Group>(null);
  // this Canvas is its own WebGL context — it needs its own copy of the hawaiian print.
  // Deliberately NOT disposed in an effect cleanup: StrictMode's mount→cleanup→mount cycle would
  // dispose the very texture the material keeps using (a black shirt in the create-character
  // modal). Nothing is leaked — unmounting this <Canvas> tears down its whole WebGL context.
  const hawaiian = useMemo(() => makeHawaiianTexture(), []);
  useFrame((_, dt) => {
    if (spin.auto) spin.y += dt * 0.9;
    if (g.current) g.current.rotation.y = spin.y;
  });
  return (
    <group ref={g} position={[0, -17, 0]}>
      <AvatarFigure skin={skin} hawaiianMap={hawaiian} />
    </group>
  );
};

const AvatarPreview = ({ skin }: { skin: AvatarSkin }) => {
  const drag = useRef<{ id: number; x: number } | null>(null);
  return (
    <div
      className="h-52 w-full touch-none cursor-grab select-none active:cursor-grabbing"
      title="drag to spin"
      onPointerDown={(e) => {
        drag.current = { id: e.pointerId, x: e.clientX };
        spin.auto = false;
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || d.id !== e.pointerId) return;
        spin.y += (e.clientX - d.x) * 0.02;
        d.x = e.clientX;
      }}
      onPointerUp={() => {
        drag.current = null;
        spin.auto = true;
      }}
      onPointerCancel={() => {
        drag.current = null;
        spin.auto = true;
      }}
    >
      <Canvas camera={{ position: [0, 0, -53], fov: 42 }} dpr={[1, 2]} gl={{ alpha: true, antialias: true }}>
        <ambientLight intensity={1.15} />
        <directionalLight position={[-18, 30, -28]} intensity={1.4} />
        <directionalLight position={[16, 10, 24]} intensity={0.9} />
        <Body skin={skin} />
      </Canvas>
    </div>
  );
};

export default AvatarPreview;
