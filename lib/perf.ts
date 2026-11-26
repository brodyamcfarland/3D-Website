/**
 * How much the frame can afford, 0.35..1, from the frame-rate monitor in World.tsx (1: all of it).
 * The heavy particle layers read it every frame and draw that share of their points (their
 * buffers are in random order, so any share is an even thinning): the square's dust, the dust
 * round you and the nebula. Resolution and the glow are dropped separately, by World.
 */
export const perf = { level: 1 };
