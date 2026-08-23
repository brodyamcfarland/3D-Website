import { Howl } from "howler";
import { useEffect, useState } from "react";
import { TbMusic, TbMusicOff } from "react-icons/tb";

let howl: Howl | null = null;
const KEY = "music";

const start = () => {
  howl ??= new Howl({
    src: ["/music/bgmusic.mp3"],
    loop: true,
    volume: 0.2,
    html5: true,
  });
  if (!howl.playing()) howl.play();
};

/** Background music. Off by default (browsers block autoplay anyway); preference persists across pages. */
const MusicToggle = () => {
  const [on, setOn] = useState(false);

  // Resume on page change if the visitor turned it on earlier in this visit.
  useEffect(() => {
    let wanted = false;
    try {
      wanted = localStorage.getItem(KEY) === "on";
    } catch {}
    if (wanted && howl?.playing()) {
      const id = requestAnimationFrame(() => setOn(true));
      return () => cancelAnimationFrame(id);
    }
  }, []);

  const toggle = () => {
    const next = !on;
    if (next) start();
    else howl?.pause();
    setOn(next);
    try {
      localStorage.setItem(KEY, next ? "on" : "off");
    } catch {}
  };

  return (
    <button
      onClick={toggle}
      aria-label={on ? "Mute music" : "Play music"}
      className="flex items-center rounded-xl px-2 py-1.5 text-gray-200 transition hover:bg-white/10 sm:px-2.5"
    >
      {on ? <TbMusic size={16} /> : <TbMusicOff size={16} />}
    </button>
  );
};

export default MusicToggle;
