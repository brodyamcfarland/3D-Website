import { useSyncExternalStore } from "react";

/**
 * Player-tunable view settings (house pattern: module state + listeners + useSyncExternalStore).
 *
 * Desktop only — both knobs are mouse-look concerns, and the touch camera has its own tuned values.
 * Persisted per device in localStorage; nothing here ever reaches the server.
 */

const SKEY = "settings";

export interface Settings {
  /** vertical field of view in degrees */
  fov: number;
  /** mouse-look multiplier applied on top of the base LOOK constant */
  sensitivity: number;
  /** mouse up pitches the nose down, like a flight stick */
  invertY: boolean;
}

export const FOV_MIN = 60;
export const FOV_MAX = 110;
export const SENS_MIN = 0.3;
export const SENS_MAX = 2.5;

/** Matches the previous hardcoded desktop values, so an untouched install plays identically. */
export const DEFAULT_SETTINGS: Settings = { fov: 75, sensitivity: 1, invertY: false };

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

const sanitize = (raw: unknown): Settings => {
  if (!raw || typeof raw !== "object") return DEFAULT_SETTINGS;
  const o = raw as Partial<Settings>;
  return {
    fov: typeof o.fov === "number" && Number.isFinite(o.fov) ? clamp(o.fov, FOV_MIN, FOV_MAX) : DEFAULT_SETTINGS.fov,
    sensitivity: typeof o.sensitivity === "number" && Number.isFinite(o.sensitivity) ? clamp(o.sensitivity, SENS_MIN, SENS_MAX) : DEFAULT_SETTINGS.sensitivity,
    invertY: typeof o.invertY === "boolean" ? o.invertY : DEFAULT_SETTINGS.invertY,
  };
};

const read = (): Settings => {
  if (typeof localStorage === "undefined") return DEFAULT_SETTINGS;
  try {
    const raw = localStorage.getItem(SKEY);
    return raw ? sanitize(JSON.parse(raw)) : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
};

let settings: Settings = read();
const listeners = new Set<() => void>();

/** Read without subscribing — the frame loop uses this so look sensitivity costs no re-render. */
export const getSettings = () => settings;

export const setSettings = (patch: Partial<Settings>) => {
  const next = sanitize({ ...settings, ...patch });
  if (next.fov === settings.fov && next.sensitivity === settings.sensitivity && next.invertY === settings.invertY) return;
  settings = next;
  try {
    localStorage.setItem(SKEY, JSON.stringify(settings));
  } catch {
    /* private mode */
  }
  listeners.forEach((l) => l());
};

export const resetSettings = () => setSettings(DEFAULT_SETTINGS);

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const get = () => settings;
export const useSettings = () => useSyncExternalStore(subscribe, get, () => DEFAULT_SETTINGS);
