import { Howl } from "howler";

/**
 * The fan-off party track: loops from the moment the chain switches the fan off until the fan is
 * switched back on (or the page closes). The track is public/music/6926.mp3 (copied from Downloads); swap the file to change it.
 *
 * WebAudio (not html5) on purpose: on phones the chain is pulled from the game loop, not inside the tap gesture,
 * and iOS only lets HTML5 <audio> start inside a gesture. WebAudio just needs Howler's one-time unlock on the first touch.
 */
const SRC = "/music/6926.mp3";
const VOLUME = 0.35;
const FADE_MS = 600;

let howl: Howl | null = null;
const get = () => (howl ??= new Howl({ src: [SRC], loop: true, volume: VOLUME }));

/** Fetch + decode ahead of time (called once the room is up, on idle) so the first pull starts instantly. */
export const preloadFanMusic = () => {
  if (typeof window === "undefined" || howl) return;
  const idle = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  const go = () => void get();
  if (idle) idle(go, { timeout: 8000 });
  else setTimeout(go, 4000);
};

export const startFanMusic = () => {
  if (typeof window === "undefined") return;
  try {
    const h = get();
    if (h.playing()) return;
    h.volume(VOLUME);
    h.play(); // if still loading, Howler queues the play for when the buffer is ready
  } catch {
    /* audio not unlocked yet */
  }
};

export const stopFanMusic = () => {
  if (!howl) return;
  const h = howl;
  try {
    if (h.state() !== "loaded") {
      h.stop(); // cancels a queued play
      return;
    }
    if (!h.playing()) return;
    h.fade(h.volume(), 0, FADE_MS);
    setTimeout(() => {
      if (h.volume() === 0) h.stop();
    }, FADE_MS + 50);
  } catch {
    h.stop();
  }
};
