import { createContext, useContext, useSyncExternalStore } from "react";

export type Tier = "low" | "high";

export interface Quality {
  tier: Tier;
  isTouch: boolean;
  dpr: [number, number];
  /** texture size suffix for the ball PBR set */
  tex: "1k" | "2k";
  sphereSegments: number;
  reflections: boolean; // expensive floor reflection (desktop only)
  mirrorRes: number; // mirrors always reflect; this is their render-target size
  shadows: boolean;
}

const LOW: Quality = {
  tier: "low",
  isTouch: true,
  dpr: [1, 1.5],
  tex: "1k",
  sphereSegments: 24,
  reflections: false,
  mirrorRes: 256,
  shadows: false,
};
const HIGH: Quality = {
  tier: "high",
  isTouch: false,
  dpr: [1, 2],
  tex: "2k",
  sphereSegments: 48,
  reflections: true,
  mirrorRes: 1024,
  shadows: false,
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
