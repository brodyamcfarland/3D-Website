/**
 * The portfolio's stand-in for Bitboard's soundFiles.ts: Bitboard finds its recordings with
 * Vite's import.meta.glob over src/assets/sounds/, which Next doesn't have, so here they're listed
 * by hand and served from public/sounds/skate/ (copied from ~/Projects/Skate/src/assets/sounds/,
 * without the music). Same exports, same behaviour.
 */

const FILES = [
  "bell.mp3",
  "flip.mp3",
  "grind-ledge.mp3",
  "grind-rail.mp3",
  "grind-truck.mp3",
  "land-1.mp3",
  "land-2.mp3",
  "pop-1.mp3",
  "pop-2.mp3",
  "powerslide.mp3",
  "roll.ogg",
  "shove.mp3",
  "slide.mp3",
];

/** Sound name ("pop-1") to its file's URL. */
const URLS = new Map<string, string>(FILES.map((f) => [f.replace(/\.[^.]+$/, ""), `/sounds/skate/${f}`]));

/** Whether there's a file for this sound. */
export function hasSound(name: string): boolean {
  return URLS.has(name);
}

/** Loads and decodes one sound, once: later calls get the same result. Null if there's no such file or it won't load. */
const one = new WeakMap<BaseAudioContext, Map<string, Promise<AudioBuffer | null>>>();
export function loadSound(ctx: BaseAudioContext, name: string): Promise<AudioBuffer | null> {
  let cache = one.get(ctx);
  if (!cache) one.set(ctx, (cache = new Map()));
  let pending = cache.get(name);
  if (!pending) {
    const url = URLS.get(name);
    pending = url
      ? fetch(url)
          .then((r) => r.arrayBuffer())
          .then((data) => ctx.decodeAudioData(data))
          .catch(() => null)
      : Promise.resolve(null);
    cache.set(name, pending);
  }
  return pending;
}

/** Loads and decodes every sound (whose name passes `wanted`) into `ctx`. */
export async function loadSounds(ctx: BaseAudioContext, wanted: (name: string) => boolean = () => true): Promise<Map<string, AudioBuffer>> {
  const out = new Map<string, AudioBuffer>();
  await Promise.all(
    [...URLS]
      .filter(([name]) => wanted(name))
      .map(async ([name]) => {
        const b = await loadSound(ctx, name);
        if (b) out.set(name, b);
      }),
  );
  return out;
}
