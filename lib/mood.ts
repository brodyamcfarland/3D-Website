import { useSyncExternalStore } from "react";

/**
 * Room lighting mood, set from the wall switch by the mirror. "normal" is the warm default;
 * the others dim every light in the room and tint it. All lights read `moodSpec()` each frame
 * and ease toward it (see components/MoodLights.tsx).
 */
export type Mood = "normal" | "red" | "blue" | "purple" | "orange";

export interface MoodSpec {
  key: Mood;
  /** prompt wording */
  name: string;
  /** colour of the square button on the switch plate */
  button: string;
  /** point-light colour */
  light: string;
  /** glow of the bulb / can meshes */
  emissive: string;
  /** ambient + hemisphere fill colour */
  ambient: string;
  /** multiplier on the normal light intensity (1 = full brightness) */
  dim: number;
}

export const MOODS: MoodSpec[] = [
  { key: "normal", name: "normal", button: "#8d8d94", light: "#ffe0b8", emissive: "#ffe7bd", ambient: "#ffe9c9", dim: 1 },
  { key: "red", name: "red", button: "#e11d24", light: "#ff2020", emissive: "#ff3838", ambient: "#5a0c0c", dim: 0.66 },
  { key: "blue", name: "blue", button: "#2563eb", light: "#2f6fff", emissive: "#4d8dff", ambient: "#0c1a5a", dim: 0.66 },
  { key: "purple", name: "purple", button: "#8b3fd9", light: "#a04dff", emissive: "#b266ff", ambient: "#2a0c50", dim: 0.66 },
  { key: "orange", name: "orange", button: "#d9480f", light: "#ff5a00", emissive: "#ff7a1a", ambient: "#4a1600", dim: 0.74 },
];

const state = { mood: "normal" as Mood };
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
let snapshot = { ...state };
const get = () => snapshot;

export const setMood = (mood: Mood) => {
  if (state.mood === mood) return;
  state.mood = mood;
  snapshot = { ...state };
  listeners.forEach((l) => l());
};
export const getMood = () => state.mood;
export const moodSpec = () => MOODS.find((m) => m.key === state.mood) ?? MOODS[0];
export const useMood = () => useSyncExternalStore(subscribe, get, get);
