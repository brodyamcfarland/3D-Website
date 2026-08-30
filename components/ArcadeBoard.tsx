import { useFrame } from "@react-three/fiber";
import { useEffect } from "react";
import { arcadeTexture, loadArcadeScores, repaintMarquee, tickMarquee, useArcadeBoards } from "../lib/arcadeScore";

/** Face size in room units, portrait to match the 480x640 canvas. Height is capped by the wall it
 *  hangs on: the mini fridge tops out at 18 and the crown molding starts at 56.5, so a 21-unit face
 *  centred at 34 sits clear of both. */
const W = 15;
const H = W * (640 / 480);

/**
 * The arcade leaderboard, hung in the BEDROOM on the near (+z) wall, centred over the mini fridge in
 * the gap between the whiteboard (ends at x=33) and the door casing (starts at x≈65). It is the one
 * clear stretch of that wall, and it is what you read on the way to the door.
 *
 * Deliberately nothing like the dresser TV: that one is a flat navy panel with two columns of Arial
 * and it is a television. This is a backlit arcade marquee — phosphor palette, monospace, scanlines,
 * neon tubes top and bottom — and it cycles through the three games rather than showing them at once.
 *
 * It shows arcade data from inside the bedroom, which is the point: the room advertises the room
 * next door. lib/arcadeScore.ts holds the state and the drawing so no component imports across the
 * two room chunks.
 */
const ArcadeBoard = ({ position }: { position: [number, number, number] }) => {
  const boards = useArcadeBoards();

  useEffect(() => {
    void loadArcadeScores();
  }, []);
  // repaint whenever the scores land — the rotation itself is driven per frame below
  useEffect(() => {
    repaintMarquee();
  }, [boards]);

  // Rotation runs off the frame loop rather than a setInterval: it costs nothing while the bedroom
  // is unmounted, and there is no timer left behind to clean up when you walk into the arcade.
  useFrame(({ clock }) => tickMarquee(clock.elapsedTime * 1000));

  return (
    <group position={position} rotation={[0, Math.PI, 0]}>
      {/* black plastic housing */}
      <mesh position={[0, 0, -0.5]}>
        <boxGeometry args={[W + 2, H + 2, 1]} />
        <meshStandardMaterial color="#141018" roughness={0.5} metalness={0.2} />
      </mesh>
      <mesh position={[0, 0, 0.06]}>
        <planeGeometry args={[W, H]} />
        {arcadeTexture ? (
          <meshStandardMaterial
            map={arcadeTexture}
            emissive="#ffffff"
            emissiveMap={arcadeTexture}
            emissiveIntensity={0.95}
            toneMapped={false}
            roughness={0.3}
          />
        ) : (
          <meshStandardMaterial color="#050208" emissive="#241a33" emissiveIntensity={0.5} roughness={0.3} />
        )}
      </mesh>
      {/* neon tubes down the long edges — vertical now that the face is taller than it is wide */}
      {[-1, 1].map((s) => (
        <mesh key={s} position={[(s * (W + 1.4)) / 2, 0, 0.2]}>
          <boxGeometry args={[0.5, H + 2, 0.5]} />
          <meshStandardMaterial color="#48f0ff" emissive="#48f0ff" emissiveIntensity={2} toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
};

export default ArcadeBoard;
