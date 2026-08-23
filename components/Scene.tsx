import { Physics } from "@react-three/cannon";
import { Preload } from "@react-three/drei";
import { Canvas } from "@react-three/fiber";
import { Dispatch, ReactNode, SetStateAction, Suspense } from "react";
import { useDayNight } from "../lib/daynight";
import { QualityContext, useQuality } from "../lib/quality";
import Desk from "./Desk";
import Fan from "./Fan";
import Furniture from "./Furniture";
import Hoop from "./Hoop";
import Player from "./Player";
import PromptLabel from "./PromptLabel";
import Room from "./Room";

interface Props {
  setLoading: Dispatch<SetStateAction<boolean>>;
  children: ReactNode;
}

/** Shared bedroom: canvas, lights, physics world, room shell, first-person player. Pages add their own props inside. */
const Scene = ({ setLoading, children }: Props) => {
  const q = useQuality();
  const { night } = useDayNight();
  return (
    <Canvas
      dpr={q.dpr}
      camera={{ position: [0, 29, 90], fov: 75, near: 0.5, far: 800 }}
      gl={{ antialias: q.tier === "high", powerPreference: "high-performance" }}
      performance={{ min: 0.5 }}
      shadows={q.shadows}
    >
      {/* Context does not cross the Canvas renderer boundary automatically; re-provide it. */}
      <QualityContext.Provider value={q}>
        <color attach="background" args={["#0b0a10"]} />
        {/* soft fill; the four recessed cans in Room.tsx are the main lights */}
        <ambientLight intensity={night ? 0.18 : 0.45} color={night ? "#b9c6ff" : "#ffe9c9"} />
        <hemisphereLight args={[night ? "#8fa3ff" : "#fff4e0", "#6b5a4a", night ? 0.2 : 0.45]} />
        <Suspense fallback={null}>
          <Physics
            gravity={[0, -60, 0]}
            allowSleep
            iterations={q.tier === "low" ? 5 : 8}
            broadphase="SAP"
            defaultContactMaterial={{ restitution: 0.62, friction: 0.45 }}
          >
            <Hoop />
            <Room />
            <Desk />
            <Furniture />
            <Fan />
            {children}
            <Player setLoading={setLoading} />
            <PromptLabel />
          </Physics>
          <Preload all />
        </Suspense>
      </QualityContext.Provider>
    </Canvas>
  );
};

export default Scene;
