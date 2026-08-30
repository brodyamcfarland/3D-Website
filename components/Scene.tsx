import { Physics } from "@react-three/cannon";
import { Preload } from "@react-three/drei";
import { Canvas } from "@react-three/fiber";
import { Dispatch, ReactNode, SetStateAction, Suspense } from "react";
import { QualityContext, useQuality } from "../lib/quality";
import Desk from "./Desk";
import Fan from "./Fan";
import Furniture from "./Furniture";
import Hoop from "./Hoop";
import Player, { GRAVITY } from "./Player";
import RemotePlayers from "./RemotePlayers";
import PromptLabel from "./PromptLabel";
import { MoodAmbient } from "./MoodLights";
import Room from "./Room";

interface Props {
  setLoading: Dispatch<SetStateAction<boolean>>;
  children: ReactNode;
}

// Hoisted to module scope on purpose. <Physics> re-posts setGravity / setIterations to the physics
// worker whenever a prop's *identity* changes, and an inline array or object literal is a new identity
// on every render — so these were costing a worker message per render for values that never change.
//
// Room scale is ~6 cm per unit, so realistic gravity is far stronger than the -60 this started at.
// -120 keeps throws snappy instead of floaty; throw/jump speeds in Player.tsx are tuned to match.
const GRAVITY_V: [number, number, number] = [0, -GRAVITY, 0];
const CONTACT = { restitution: 0.5, friction: 0.45 };
// phones are tall and narrow, so a wider vertical FOV is what buys back the view to the sides
const CAMERA = { position: [0, 29, 90] as [number, number, number], near: 0.5, far: 800 };

/** Shared bedroom: canvas, lights, physics world, room shell, first-person player. Pages add their own props inside. */
const Scene = ({ setLoading, children }: Props) => {
  const q = useQuality();
  return (
    <Canvas
      dpr={q.dpr}
      camera={{ ...CAMERA, fov: q.isTouch ? 88 : 75 }}
      gl={{ antialias: q.tier === "high", powerPreference: "high-performance" }}
      performance={{ min: 0.5 }}
      shadows={q.shadows}
    >
      {/* Context does not cross the Canvas renderer boundary automatically; re-provide it. */}
      <QualityContext.Provider value={q}>
        <color attach="background" args={["#0b0a10"]} />
        {/* soft fill; the four recessed cans in Room.tsx are the main lights. Follows day / night and the mood switch. */}
        <MoodAmbient />
        <Suspense fallback={null}>
          <Physics gravity={GRAVITY_V} allowSleep iterations={q.tier === "low" ? 5 : 8} broadphase="SAP" defaultContactMaterial={CONTACT}>
            <Hoop />
            <Room />
            <Desk />
            <Furniture />
            <Fan />
            {children}
            <Player setLoading={setLoading} />
            {/* everyone else in the room — renders nothing when multiplayer is off or you are alone */}
            <RemotePlayers />
            <PromptLabel />
          </Physics>
          <Preload all />
        </Suspense>
      </QualityContext.Provider>
    </Canvas>
  );
};

export default Scene;
