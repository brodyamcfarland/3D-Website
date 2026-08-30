import Head from "next/head";
import { useEffect, useState } from "react";
import { profile } from "../lib/portfolio";
import { jumpRoom, roomFromUrl, ROOMS, useRoom } from "../lib/rooms";
import Hud from "./Hud";
import Scene from "./Scene";

/** Full-screen page = HUD overlay + the shared 3-D shell, which renders whichever room you are in. */
const Page = () => {
  const [loading, setLoading] = useState(false);
  const { room } = useRoom();
  // ?room= is applied after mount, never during render. The room store's server snapshot is always
  // the bedroom and the HUD renders room-dependent markup, so reading the URL while rendering would
  // be a real hydration mismatch. Same deferral as lib/quality.ts, which reports LOW on the server.
  useEffect(() => {
    jumpRoom(roomFromUrl());
  }, []);
  return (
    <div className="relative h-dvh w-full select-none overflow-hidden overscroll-none bg-black text-white">
      <Head>
        <title>{`${ROOMS[room].name} · ${profile.name}`}</title>
      </Head>
      <Hud loading={loading} />
      <Scene setLoading={setLoading} />
    </div>
  );
};

export default Page;
