import { useSyncExternalStore } from "react";

/**
 * What you're playing with, and whether the controls card is open, for the overlay.
 *
 * The device is whichever was used last: a key or the mouse makes it the keyboard, a touch makes
 * it touch, and a controller button or a stick pushed past halfway makes it the controller (polled,
 * since the Gamepad API has no events for presses). The controls card (components/ui/Controls.tsx)
 * shows the buttons for it. Collapsing the card is remembered for next time.
 */

export type Device = "keyboard" | "controller" | "touch";

interface State {
  device: Device;
  /** the controls card is open (not collapsed to its pill) */
  help: boolean;
}

const KEPT = "controls-collapsed";
let state: State = { device: "keyboard", help: true };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => {
  if (Object.entries(patch).every(([k, v]) => state[k as keyof State] === v)) return;
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const SERVER = state;
export const useDevice = () =>
  useSyncExternalStore(
    subscribe,
    () => state,
    () => SERVER,
  );
export const getDevice = () => state;

/** Open or collapse the controls card, and remember it. */
export const setHelp = (help: boolean) => {
  set({ help });
  try {
    if (help) localStorage.removeItem(KEPT);
    else localStorage.setItem(KEPT, "1");
  } catch {}
};
export const toggleHelp = () => setHelp(!state.help);
export const setDevice = (device: Device) => set({ device });

/** Start watching (once, for the page's life). Returns the stop. */
export const watchDevice = (touchFirst: boolean) => {
  if (touchFirst) set({ device: "touch" });
  // collapsed last time: stays collapsed
  try {
    if (localStorage.getItem(KEPT)) set({ help: false });
  } catch {}
  const key = () => set({ device: "keyboard" });
  const point = (e: PointerEvent) => set({ device: e.pointerType === "touch" ? "touch" : "keyboard" });
  const pad = () => {
    for (const p of navigator.getGamepads?.() ?? []) {
      if (!p) continue;
      if (p.buttons.some((b) => b.pressed || b.value > 0.5) || p.axes.some((a) => Math.abs(a) > 0.5)) {
        set({ device: "controller" });
        return;
      }
    }
  };
  const connected = () => set({ device: "controller" });
  window.addEventListener("keydown", key);
  window.addEventListener("pointerdown", point);
  window.addEventListener("gamepadconnected", connected);
  const id = window.setInterval(pad, 150);
  return () => {
    window.removeEventListener("keydown", key);
    window.removeEventListener("pointerdown", point);
    window.removeEventListener("gamepadconnected", connected);
    window.clearInterval(id);
  };
};
