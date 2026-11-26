import { createContext, useContext, useSyncExternalStore } from "react";

export type Tier = "low" | "high";

export interface Quality {
  tier: Tier;
  isTouch: boolean;
  dpr: [number, number];
  /** ambient dust points that fill the space around the camera */
  dust: number;
  /** sampling step (px) when turning the portrait / title into particles — bigger = fewer points */
  formStep: number;
  /** fbm octaves in the sky shader */
  skyOctaves: number;
  /** bloom + grain + vignette composer */
  post: boolean;
  /** points in a ship's engine trail (wingtip contrails use 80% of it) */
  trail: number;
}

const LOW: Quality = {
  tier: "low",
  isTouch: true,
  // phones are 2-3x: everything here is points and soft light, which reads fine at 1.25 and dropping
  // to 0.75 when the frame rate sags (most of a phone's time goes on filling pixels)
  dpr: [0.75, 1.25],
  dust: 7000,
  formStep: 3,
  skyOctaves: 3,
  post: false,
  trail: 28,
};
const HIGH: Quality = {
  tier: "high",
  isTouch: false,
  // 1.5 is plenty under bloom and grain, and it is ~44% fewer pixels than a retina-native 2
  dpr: [1, 1.5],
  dust: 22000,
  formStep: 2,
  skyOctaves: 5,
  post: true,
  trail: 56,
};

function detect(): Quality {
  if (typeof window === "undefined") return LOW;
  const nav = navigator as Navigator & { deviceMemory?: number };
  const isTouch = window.matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 0;
  const small = Math.min(window.innerWidth, window.innerHeight) < 700;
  const weakCpu = (navigator.hardwareConcurrency ?? 8) <= 4;
  const lowMem = (nav.deviceMemory ?? 8) <= 4;
  let low = isTouch || small || weakCpu || lowMem;
  // manual override for testing: ?quality=low|high (remembered), or localStorage "quality"
  try {
    const q = new URLSearchParams(window.location.search).get("quality");
    if (q === "low" || q === "high") localStorage.setItem("quality", q);
    const stored = localStorage.getItem("quality");
    if (stored === "low") low = true;
    if (stored === "high") low = false;
  } catch {}
  return { ...(low ? LOW : HIGH), isTouch };
}

export const QualityContext = createContext<Quality>(LOW);
export const useQuality = () => useContext(QualityContext);

let cached: Quality | null = null;
const getSnapshot = () => (cached ??= detect());
const getServerSnapshot = () => LOW;
const subscribe = () => () => {};

/** Detects once on the client (SSR renders LOW so the first paint is cheap and hydration matches). */
export const useDetectQuality = () => useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
