/**
 * Player settings that aren't saved anywhere else: music, effects and rain volume, the
 * pixel size and quality, the controller's scheme. (Time of day, weather, stance and the camera keep their own saves.)
 */

export interface Settings {
  /** 0..1, multiplying each part's built-in level. */
  music: number;
  effects: number;
  rain: number;
  /** Screen pixels per game pixel. */
  pixelSize: number;
  /** 0 low, 1 medium, 2 high (see Renderer.setQuality). */
  quality: number;
  /** The controller shown live on screen: 0 off, 1 sticks, 2 sticks and buttons (see inputDisplay.ts). */
  inputDisplay: number;
  /** The missions still to do, small in the top left while riding: 0 off, 1 on (see missionHud.ts). */
  missionList: number;
  /**
   * How a controller skates (see PadScheme): 0 SKATER XL, each stick a foot; 1 SKATE., flick-it
   * on the right stick. The keyboard, a phone's thumbs and the snowboard always ride their own way.
   */
  padScheme: number;
  /** Locals skating and chilling about the map (see npc/bots.ts): 0 none, 1 a few (3, the default everywhere), 2 lots (6). */
  npcs: number;
}

/** The controller's ways to skate, by Settings.padScheme. */
export type PadScheme = 'xl' | 'skate';
export const padSchemeOf = (n: number): PadScheme => (n === 1 ? 'skate' : 'xl');

const KEY = 'sk8bit.settings';
/**
 * Phones start on medium quality, computers on high. Pixel size means the same everywhere
 * (see Renderer.resize); phones start chunkier (and see less far) to hold 60 fps.
 */
const phone = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
const DEFAULTS: Settings = { music: 1, effects: 1, rain: 1, pixelSize: phone ? 3 : 1, quality: phone ? 1 : 2, inputDisplay: 0, missionList: 1, padScheme: 0, npcs: 1 };

/**
 * Which pixel-size save a saved one is from: 2 since it became a fixed resolution (see
 * Renderer.resize), 3 since the defaults became 1 on computers and 3 on phones. One saved
 * before that is dropped for the default; anything picked since is kept.
 */
const PIXELS = 3;

function load(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings> & { pixels?: number };
    const out = { ...DEFAULTS };
    for (const key of Object.keys(DEFAULTS) as (keyof Settings)[]) {
      if (key === 'pixelSize' && saved.pixels !== PIXELS) continue;
      const value = saved[key];
      if (typeof value === 'number' && Number.isFinite(value)) out[key] = value;
    }
    return out;
  } catch {
    return { ...DEFAULTS };
  }
}

const settings = load();

export function getSettings(): Readonly<Settings> {
  return settings;
}

export function setSetting<K extends keyof Settings>(key: K, value: Settings[K]): void {
  settings[key] = value;
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...settings, pixels: PIXELS }));
  } catch {
    // Storage unavailable: it applies for this session.
  }
}
