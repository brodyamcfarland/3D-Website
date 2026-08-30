import Desk from "../Desk";
import ArcadeBoard from "../ArcadeBoard";
import ArcadeSign from "../ArcadeSign";
import Door from "../Door";
import Fan from "../Fan";
import Furniture from "../Furniture";
import Hoop from "../Hoop";
import Laptop from "../Laptop";
import Phone from "../Phone";
import Room from "../Room";
import { DOOR_X, FRIDGE_X, HALF } from "../../lib/bedroom";
import { LAPTOP_SPOT } from "../../lib/desk";
import type { RoomProps } from "../../lib/rooms";

/**
 * The bedroom, as one lazy chunk: the shell, the furniture, the desk, the fan, the props and the
 * door. Everything in here is downloaded and evaluated only while you are actually standing in it —
 * which is the whole reason this file exists, rather than the contents sitting in Scene.tsx.
 *
 * The three props at the bottom used to live in pages/index.tsx, passed through Scene as children.
 * That was the only per-page variation the site had when there was one room.
 */
const BedroomRoom = (_props: RoomProps) => (
  <>
    <Hoop />
    <Room />
    <Desk />
    <Furniture />
    <Fan />
    <Laptop name="laptop" position={LAPTOP_SPOT} scale={0.7} onDesk rotationY={-0.35} />
    <Phone />
    {/* The entry door now goes to the arcade rather than back to the 2-D site — walking somewhere
        beats leaving, and the 2-D site is still one tap away in the HUD nav. */}
    <Door
      name="arcade_door"
      id="arcade-door"
      position={[DOOR_X, 0, HALF - 1.5]}
      target={{ kind: "room", room: "arcade" }}
      label="head into the arcade"
      short="arcade"
    />
    {/* hung on the door slab itself, from a nail in its room-facing face (z = HALF - 2.5), high
        enough to clear the handle — so the door reads as going somewhere rather than out */}
    <ArcadeSign position={[DOOR_X, 40, HALF - 2.5]} />
    {/* the arcade's leaderboard, on this wall rather than in the arcade: it is what you read on the
        way to the door. Centred on the mini fridge, in the gap between the whiteboard and the door. */}
    <ArcadeBoard position={[FRIDGE_X, 34, HALF - 1.4]} />
  </>
);

export default BedroomRoom;
