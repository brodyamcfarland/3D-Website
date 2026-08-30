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
import { DOOR_X, HALF } from "../../lib/bedroom";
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
    {/* lit marquee over the door, in the gap between its head casing (~50.6) and the crown molding
        (~56.5), so the door reads as going somewhere rather than out */}
    <ArcadeSign position={[DOOR_X, 53.4, HALF - 1.4]} />
    {/* the arcade's leaderboard, on this wall rather than in the arcade: it is what you read on the
        way to the door. x=45 is the clear gap between the whiteboard (ends at 32) and the door
        casing (starts near 55), sitting above the mini fridge (top at 18). */}
    <ArcadeBoard position={[45, 33, HALF - 1.4]} />
  </>
);

export default BedroomRoom;
