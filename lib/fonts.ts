import { Manrope, Syne } from "next/font/google";

/** Same pairing as brodymcfarland.com: Syne for display, Manrope for everything else. */
export const syne = Syne({ subsets: ["latin"], weight: ["600", "700", "800"], variable: "--font-syne", display: "swap" });
export const manrope = Manrope({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-manrope", display: "swap" });

/** For canvas text (3-D labels and the particle title), which needs the real family names. */
export const DISPLAY_FAMILY = syne.style.fontFamily;
export const BODY_FAMILY = manrope.style.fontFamily;

/** Resolves once a face is usable by canvas — drawing before that silently falls back to a system font. */
export const fontReady = async (weight: number, family: string) => {
  if (typeof document === "undefined" || !document.fonts) return;
  try {
    await document.fonts.load(`${weight} 64px ${family}`);
  } catch {
    /* draw with the fallback */
  }
};
