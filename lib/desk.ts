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
