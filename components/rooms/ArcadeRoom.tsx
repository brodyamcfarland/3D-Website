import { usePlane } from "@react-three/cannon";
import { Mesh } from "three";
import Door from "../Door";
import { MoodPoint } from "../MoodLights";
import { ARCADE, ARCADE_DOOR_X, ARCADE_HALF, ARCADE_WALL_H } from "../../lib/arcade";
import type { RoomProps } from "../../lib/rooms";

/**
 * The arcade: the building's second room, and for now a shell — floor, walls, ceiling, lights and
 * the door home. The minigames (a parkour course, a bow range and a surf ramp) drop in here.
 *
 * Collider discipline matters more here than anywhere else in the site, because this room is the
 * reason the split exists. One invisible plane per surface, exactly as Room.tsx does it, and the
 * visible panelling carries no physics at all. A box collider per prop would hand back the frames
 * the code split just bought.
 */

const FLOOR = "#12101a";
const WALL = "#1a1626";
const TRIM = "#2b2440";

/** One static plane, invisible, no material cost — the visible surface is a separate mesh. */
const Surface = ({
  position,
  rotation,
  size,
  color,
}: {
  position: [number, number, number];
  rotation: [number, number, number];
  size: [number, number];
  color: string;
}) => {
  const [ref] = usePlane<Mesh>(() => ({ type: "Static", position, rotation }));
  return (
    <mesh ref={ref} receiveShadow>
      <planeGeometry args={size} />
      <meshStandardMaterial color={color} roughness={0.85} />
    </mesh>
  );
};

const ArcadeRoom = (_props: RoomProps) => (
  <>
    {/* floor */}
    <Surface position={[0, 0, 0]} rotation={[-Math.PI / 2, 0, 0]} size={[ARCADE, ARCADE]} color={FLOOR} />
    {/* ceiling */}
    <Surface position={[0, ARCADE_WALL_H, 0]} rotation={[Math.PI / 2, 0, 0]} size={[ARCADE, ARCADE]} color="#0b0912" />
    {/* far (-z) and near (+z) walls */}
    <Surface position={[0, ARCADE_WALL_H / 2, -ARCADE_HALF]} rotation={[0, 0, 0]} size={[ARCADE, ARCADE_WALL_H]} color={WALL} />
    <Surface position={[0, ARCADE_WALL_H / 2, ARCADE_HALF]} rotation={[0, Math.PI, 0]} size={[ARCADE, ARCADE_WALL_H]} color={WALL} />
    {/* left (-x) and right (+x) walls */}
    <Surface position={[-ARCADE_HALF, ARCADE_WALL_H / 2, 0]} rotation={[0, Math.PI / 2, 0]} size={[ARCADE, ARCADE_WALL_H]} color={WALL} />
    <Surface position={[ARCADE_HALF, ARCADE_WALL_H / 2, 0]} rotation={[0, -Math.PI / 2, 0]} size={[ARCADE, ARCADE_WALL_H]} color={WALL} />

    {/* a skirting stripe of neon around the room, which is most of what makes it read as an arcade
        rather than a dark box. Emissive and unlit, so it survives night and the mood colours. */}
    {[-1, 1].map((s) => (
      <mesh key={`z${s}`} position={[0, 2, s * (ARCADE_HALF - 0.6)]}>
        <boxGeometry args={[ARCADE, 1.2, 0.5]} />
        <meshStandardMaterial color="#ff4fd8" emissive="#ff4fd8" emissiveIntensity={1.6} toneMapped={false} />
      </mesh>
    ))}
    {[-1, 1].map((s) => (
      <mesh key={`x${s}`} position={[s * (ARCADE_HALF - 0.6), 2, 0]} rotation={[0, Math.PI / 2, 0]}>
        <boxGeometry args={[ARCADE, 1.2, 0.5]} />
        <meshStandardMaterial color="#48f0ff" emissive="#48f0ff" emissiveIntensity={1.6} toneMapped={false} />
      </mesh>
    ))}

    {/* ceiling trim, so the room has a top edge instead of fading out */}
    <mesh position={[0, ARCADE_WALL_H - 1, 0]}>
      <boxGeometry args={[ARCADE - 2, 0.6, ARCADE - 2]} />
      <meshStandardMaterial color={TRIM} roughness={0.7} />
    </mesh>

    {/* four lights in a square, same arrangement as the bedroom's recessed cans. MoodPoint follows
        the day/night cycle and the mood switch, so the arcade stays part of the same building. */}
    {[-1, 1].map((sx) =>
      [-1, 1].map((sz) => (
        <MoodPoint key={`${sx}${sz}`} position={[(sx * ARCADE) / 4, ARCADE_WALL_H - 8, (sz * ARCADE) / 4]} intensity={90} />
      )),
    )}

    <Door
      name="bedroom_door"
      id="bedroom-door"
      position={[ARCADE_DOOR_X, 0, ARCADE_HALF - 1.5]}
      target={{ kind: "room", room: "bedroom" }}
      label="go back to the bedroom"
      short="leave"
    />
  </>
);

export default ArcadeRoom;
