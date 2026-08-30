import { useThree } from "@react-three/fiber";
import { useLayoutEffect } from "react";
import { roomReady } from "../lib/rooms";

/**
 * Compile the current room's materials before the swap veil lifts, so the first frame you actually
 * see is not the one paying for every shader in the place.
 *
 * Deliberately NOT drei's <Preload all/>, which this replaced. That one also runs a
 * CubeCamera(0.01, 100000).update() — six full renders of the scene — which on a phone is the most
 * expensive thing in a room swap and buys nothing here, because neither room uses an environment
 * map. It also ran once for the whole app, where this runs once per room.
 *
 * Mounted as the last child INSIDE the room's Suspense boundary, so React cannot commit this layout
 * effect until every texture and model in the room has resolved. That is what makes calling
 * roomReady() here an honest "the room is ready" signal rather than a guess.
 */
const RoomPreload = () => {
  const get = useThree((s) => s.get);
  useLayoutEffect(() => {
    const { gl, scene, camera } = get();
    gl.compile(scene, camera);
    roomReady();
  }, [get]);
  return null;
};

export default RoomPreload;
