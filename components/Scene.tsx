import { Physics, useContactMaterial } from "@react-three/cannon";
import { Canvas } from "@react-three/fiber";
import { PerformanceMonitor } from "@react-three/drei";
import { Dispatch, SetStateAction, Suspense, useState } from "react";
import { QualityContext, useQuality } from "../lib/quality";
import { ROOMS, useRoom } from "../lib/rooms";
import Player, { GRAVITY } from "./Player";
import RemotePlayers from "./RemotePlayers";
import PromptLabel from "./PromptLabel";
import RoomPreload from "./RoomPreload";
import { MoodAmbient } from "./MoodLights";
import { MAT_GROUND, MAT_PLAYER } from "../lib/collision";

interface Props {
  setLoading: Dispatch<SetStateAction<boolean>>;
}

/**
 * The player-against-the-world contact, registered as a PAIR.
 *
 * This has to be said out loud, because cannon resolves a contact in two steps and both matter:
 *
 *   1. currentContactMaterial = registered pair (bodyA, bodyB) || world.defaultContactMaterial
 *   2. ...but if BOTH bodies carry a material with its own friction / restitution >= 0, those two
 *      numbers are multiplied together and used instead (see createFrictionEquationsFromContact and
 *      the restitution line in World.step).
 *
 * Step 2 is what used to hold the player still: the body and every floor both carried a literal
 * { friction: 0, restitution: 0 }, so 0 x 0 came out of the multiply. Named materials carry -1 for
 * both, which skips step 2 — and the world default is deliberately bouncy (0.5) and draggy (0.45)
 * because the BASKETBALL wants it that way. The player must not have it: STICK pulls the body into
 * the floor every step, and a floor that hands that back is exactly the shake this room used to
 * have. So the pair is registered here, with the numbers the player used to get by accident.
 *
 * Inside <Physics>, because useContactMaterial posts to the worker that owns the world.
 */
const WorldContacts = () => {
  useContactMaterial(MAT_PLAYER, MAT_GROUND, { friction: 0, restitution: 0 });
  return null;
};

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
  // Start at the tier's best pixel ratio and let the monitor walk it down on a machine that can't
  // hold the frame rate (and back up when it can): resolution is the cheapest thing to give up.
  const maxDpr = Math.min(q.dpr[1], typeof window === "undefined" ? 1 : window.devicePixelRatio || 1);
  const [dpr, setDpr] = useState(maxDpr);
  return (
    <Canvas
      dpr={dpr}
      camera={{ ...CAMERA, fov: q.isTouch ? 88 : 75 }}
      gl={{ antialias: q.tier === "high", powerPreference: "high-performance" }}
      performance={{ min: 0.5 }}
      shadows={q.shadows}
    >
      {/* Context does not cross the Canvas renderer boundary automatically; re-provide it. */}
      <QualityContext.Provider value={q}>
        {/* factor 1 = maxDpr, where we start (drei's default of 0.5 would drop it on the first incline) */}
        <PerformanceMonitor
          factor={1}
          flipflops={3}
          onChange={({ factor }) => setDpr(Math.round((q.dpr[0] + (maxDpr - q.dpr[0]) * factor) * 4) / 4)}
          onFallback={() => setDpr(q.dpr[0])}
        />
        <color attach="background" args={[def.background]} />
        {/* soft fill; each room's own lights do the real work. Follows day / night and the mood switch. */}
        <MoodAmbient />
        {/* One physics world for the whole building, created once and never keyed. Remounting
            <Physics> terminates the cannon Web Worker and spins up a new one — re-parsing the engine
            and re-adding every body — which is the most expensive thing a phone could be asked to do
            at a doorway. Rooms unmount their own colliders instead: cannon's useBody cleanup calls
            removeBodies for each of them, so nothing is left behind. */}
        <Physics gravity={GRAVITY_V} allowSleep iterations={q.tier === "low" ? 5 : 8} broadphase="SAP" defaultContactMaterial={CONTACT}>
          <WorldContacts />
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
