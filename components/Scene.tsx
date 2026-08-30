import { Physics } from "@react-three/cannon";
import { Canvas } from "@react-three/fiber";
import { Dispatch, SetStateAction, Suspense } from "react";
import { QualityContext, useQuality } from "../lib/quality";
import { ROOMS, useRoom } from "../lib/rooms";
import Player, { GRAVITY } from "./Player";
import RemotePlayers from "./RemotePlayers";
import PromptLabel from "./PromptLabel";
import RoomPreload from "./RoomPreload";
import { MoodAmbient } from "./MoodLights";

interface Props {
  setLoading: Dispatch<SetStateAction<boolean>>;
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

/**
 * The shell every room is played inside: one canvas, one renderer, one physics world, one player.
 *
 * None of it is ever torn down. Walking through a door swaps the room subtree below and nothing
 * else, which is what keeps the WebGL context, the compiled shaders, the audio, the pointer lock
 * and the multiplayer socket alive across a move — a Next route change would drop all five.
 */
const Scene = ({ setLoading }: Props) => {
  const q = useQuality();
  const { room } = useRoom();
  const def = ROOMS[room];
  const RoomScene = def.Scene;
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
        <color attach="background" args={[def.background]} />
        {/* soft fill; each room's own lights do the real work. Follows day / night and the mood switch. */}
        <MoodAmbient />
        {/* One physics world for the whole building, created once and never keyed. Remounting
            <Physics> terminates the cannon Web Worker and spins up a new one — re-parsing the engine
            and re-adding every body — which is the most expensive thing a phone could be asked to do
            at a doorway. Rooms unmount their own colliders instead: cannon's useBody cleanup calls
            removeBodies for each of them, so nothing is left behind. */}
        <Physics gravity={GRAVITY_V} allowSleep iterations={q.tier === "low" ? 5 : 8} broadphase="SAP" defaultContactMaterial={CONTACT}>
          {/*
            The room gets its OWN Suspense boundary, keyed by room. Both halves are load-bearing.

            When a boundary suspends after mount React hides the tree and disconnects its layout
            effects — which for @react-three/cannon means removeBodies(). Sharing a boundary with the
            Player would delete the player's own body the moment a room texture suspended, and drop
            them through the floor.

            Keying it means a swap mounts a *fresh* boundary already in its fallback (the cheap path)
            instead of making an established one fall back.
          */}
          <Suspense key={room} fallback={null}>
            <RoomScene setLoading={setLoading} />
            <RoomPreload />
          </Suspense>
          <Player setLoading={setLoading} />
          {/* everyone else in the room — renders nothing when multiplayer is off or you are alone */}
          <RemotePlayers />
          <PromptLabel />
        </Physics>
      </QualityContext.Provider>
    </Canvas>
  );
};

export default Scene;
