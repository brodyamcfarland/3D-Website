/** GLSL shared by the world's shaders. Same hash / value-noise family as the 2-D site's background. */

export const NOISE3 = /* glsl */ `
  float hash13(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.zyx + 31.32);
    return fract((p.x + p.y) * p.z);
  }
  float noise3(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    vec3 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash13(i), hash13(i + vec3(1, 0, 0)), u.x), mix(hash13(i + vec3(0, 1, 0)), hash13(i + vec3(1, 1, 0)), u.x), u.y),
      mix(mix(hash13(i + vec3(0, 0, 1)), hash13(i + vec3(1, 0, 1)), u.x), mix(hash13(i + vec3(0, 1, 1)), hash13(i + vec3(1, 1, 1)), u.x), u.y),
      u.z);
  }
`;

/** Soft round point, the same falloff the 2-D site's dust uses. */
export const ROUND_POINT = /* glsl */ `
  float r = length(gl_PointCoord - 0.5);
  if (r > 0.5) discard;
  float soft = smoothstep(0.5, 0.0, r);
`;

/**
 * End every fragment shader with this. Colours here are authored as the 2-D site's display values;
 * this linearises them and lets three re-encode for wherever the frame is going — straight to the
 * screen, or into the bloom composer's linear buffer — so the ink black is the same ink black either way.
 */
export const OUT = /* glsl */ `
  gl_FragColor.rgb = pow(max(gl_FragColor.rgb, 0.0), vec3(2.2));
  #include <colorspace_fragment>
`;

/** Shared palette, mirrored from the site's CSS tokens. */
export const INK = "#070708";
export const ACCENT = "#5b9cff";
export const ACCENT_SOFT = "#b4d2ff";
export const SILVER = "#b3b5bd";
