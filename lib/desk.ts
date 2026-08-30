import { HALF } from "./bedroom";

/** Shared standing-desk state: props sitting on the desk read `lift` each frame to ride up and down with it. */
export const desk = {
  /** 0 = sitting height, 1 = standing height (animated) */
  lift: 0,
  /** target the switch toggles between */
  raised: false,
};

export const DESK_TRAVEL = 8; // units the top moves between sitting and standing

/** Virtual desktop spanning both monitors: portrait (15 x 26) on the left, ultrawide (40 x 16) on the right. */
export const VDESK = { leftW: 15, leftH: 26, rightW: 40, rightH: 16 };
export const cursor = {
  /** true while the player is "using the mouse" (movement/look captured) */
  active: false,
  /** position on the virtual desktop; x 0..55, y 0..26 (screen space, y down) */
  x: 7.5,
  y: 13,
  /** raw mouse deltas accumulated since the last frame */
  dx: 0,
  dy: 0,
  /** the player is close and looking at the mouse (it glows) */
  hover: false,
  /** grabbed with the mouse button; releasing lets go */
  dragging: false,
};

// ---------- desk layout ----------
// Geometry, not state — but it lives here rather than in components/Desk.tsx because Player.tsx and
// Phone.tsx both need a couple of these numbers, and importing them from the component dragged 21 KB
// of desk into whatever chunk did the importing. All dimensions are room units (1 unit ~ 5.5 cm).
export const DESK_W = 78;
export const DESK_D = 28;
/** top height when fully raised (standing); lowered = DESK_H - DESK_TRAVEL */
export const DESK_H = 21;
export const DESK_X = 60;
export const DESK_Z = -HALF + DESK_D / 2 + 2;
/** world position of the laptop spot on the right end of the desk (at standing height) */
export const LAPTOP_SPOT: [number, number, number] = [DESK_X + 29, DESK_H, DESK_Z + 2];
export const PHONE_LOCAL_X = -33;
/** phone size + resting lean, shared with Phone.tsx and the first-person model in Player.tsx */
export const PHONE_SCALE = 2.4;
export const STAND_TILT = 0.2; // radians; the magnet pad and the resting phone share this lean
/** how far the phone's base floats above the desk top on the stand's arm — the pad, the arm
 *  length and the resting phone all follow this, so the stand stays one piece when it changes */
export const PHONE_LIFT = 3.2;
/** world position of the phone stand on the left end of the desk (at standing height) */
export const PHONE_SPOT: [number, number, number] = [DESK_X + PHONE_LOCAL_X, DESK_H + PHONE_LIFT, DESK_Z + 4 + 0.2];
export const MOUSE_LOCAL: [number, number, number] = [7, 0.24, 5]; // rest position on the mousepad (desk-top space)
/** world position of the mouse at standing height (desk mode prompt anchor) */
export const DESK_MOUSE: [number, number, number] = [DESK_X + MOUSE_LOCAL[0], DESK_H + 1, DESK_Z + MOUSE_LOCAL[2]];
