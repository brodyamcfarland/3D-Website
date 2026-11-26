import Head from "next/head";
import { useEffect } from "react";
import { unlockAudio } from "../lib/audio";
import { watchDevice } from "../lib/device";
import { startNet } from "../lib/net";
import { profile } from "../lib/portfolio";
import { useQuality } from "../lib/quality";
import Chat from "./ui/Chat";
import Controls from "./ui/Controls";
import Hud from "./ui/Hud";
import Panel from "./ui/Panel";
import World from "./world/World";

/**
 * Full-screen world with the DOM overlay stacked on top: HUD → controls card → chat → panels. No
 * title card: you're on the board on the square as soon as it loads.
 */
const Page = () => {
  const { isTouch } = useQuality();

  useEffect(() => {
    // the room, straight away (your call sign and colour are in Settings)
    startNet();
    // the browser only lets sound start from a key or a tap
    const unlock = () => unlockAudio();
    window.addEventListener("keydown", unlock, { once: true });
    window.addEventListener("pointerdown", unlock, { once: true });
    const stopWatching = watchDevice(isTouch);
    return () => {
      window.removeEventListener("keydown", unlock);
      window.removeEventListener("pointerdown", unlock);
      stopWatching();
    };
  }, [isTouch]);

  return (
    <div className="relative h-dvh w-full touch-none overflow-hidden overscroll-none bg-ink text-white select-none">
      <Head>
        <title>{`${profile.name} · 3-D`}</title>
      </Head>
      <World />
      <Hud />
      <Controls />
      <Chat />
      <Panel />
    </div>
  );
};

export default Page;
