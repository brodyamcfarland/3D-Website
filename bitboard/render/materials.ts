import * as THREE from 'three';

/**
 * Shared look for 3D pixel art: cel-shaded light bands and pixel textures drawn
 * in world space, so every surface has texels roughly the size of screen pixels.
 */

/** Surface patterns, stored per vertex in the `pattern` attribute. */
export const PATTERN = {
  plain: 0,
  concrete: 1,
  planks: 2,
  stucco: 3,
  sand: 4,
  tiles: 5,
  leaves: 6,
  asphalt: 7,
  /** Lit windows, neon and bulbs: shown at full colour regardless of light. */
  glow: 8,
  /** Brick walls: a running bond with pale mortar. */
  bricks: 9,
  /**
   * Window glass: lit from inside at night, the sky in it by day (see windowGlass in
   * world/facade.ts, which gives each window its own value from 10 to 10.5: whether and when it lights).
   */
  window: 10,
  /** Clapboard and log walls: boards lapped one over the next, a shadow line under each. */
  siding: 11,
  /** Corrugated metal: warehouses and sheds, ribs running up the sheet. */
  metal: 12,
  /** Dressed stone: big blocks in courses, joints between. */
  stone: 13,
} as const;

export type PatternName = keyof typeof PATTERN;

/**
 * The windows (PATTERN.window): how many of the ones that light at night are lit now, 0 by day
 * to 1 at night, and the colour of the sky the glass shows (see setWindowLighting).
 */
export const windowUniforms = { windowLit: { value: 1 }, windowSky: { value: new THREE.Color(0x3a2d5c) } };

/**
 * Windows for a time of day and weather: at night every one that lights is lit, at dusk a few, by
 * day none (a dark storm brings a few on); the glass shows the sky low down, dimmer under cloud.
 */
export function setWindowLighting(l: { name: string; sky: { mid: number; horizon: number } }, weather: string): void {
  const dark = weather === 'storm';
  const lit = l.name === 'night' ? 1 : l.name === 'sunset' ? 0.3 : l.name === 'sunrise' ? 0.12 : 0;
  windowUniforms.windowLit.value = dark ? Math.max(lit, 0.45) : lit;
  const sky = windowUniforms.windowSky.value.setHex(l.sky.horizon).lerp(new THREE.Color(l.sky.mid), 0.35);
  if (dark || weather === 'rain') sky.multiplyScalar(0.62);
}

/**
 * Coloured shade: the shaded side of everything takes the sky's hue instead of just going darker,
 * lavender at golden hour, blue by day and moonlight (see setShadeTint). It's what keeps a shadow
 * from reading as the same paint, only dimmer. Fully on in the deepest shade, gone in full light.
 */
export const shadeUniforms = { shadeTint: { value: new THREE.Color(1, 1, 1) } };

/** The shade hue for each time of day, as a multiplier on the shaded colour. */
const SHADE_TINT: Record<string, [number, number, number]> = {
  sunset: [0.84, 0.76, 1.12],
  sunrise: [0.86, 0.8, 1.12],
  day: [0.86, 0.9, 1.14],
  night: [0.82, 0.88, 1.18],
};

export function setShadeTint(name: string): void {
  shadeUniforms.shadeTint.value.setRGB(...(SHADE_TINT[name] ?? [1, 1, 1]));
}

/**
 * Tints `outgoingLight` toward shadeTint by how little light reached it: about 0.45 of the
 * surface's own colour is the hemisphere's fill alone (full shade), 1 and over is in the sun.
 */
const SHADE_GLSL = /* glsl */ `
  float shadeLit = dot(outgoingLight, vec3(0.299, 0.587, 0.114)) / max(dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)), 0.02);
  outgoingLight *= mix(shadeTint, vec3(1.0), smoothstep(0.5, 1.0, shadeLit));
`;

/** Adds coloured shade (see shadeUniforms) to a toon material's shader. */
function addShade(shader: THREE.WebGLProgramParametersWithUniforms): void {
  shader.uniforms.shadeTint = shadeUniforms.shadeTint;
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\nuniform vec3 shadeTint;`)
    .replace('#include <opaque_fragment>', `${SHADE_GLSL}\n#include <opaque_fragment>`);
}

/**
 * Marks a light in the frame for the glow round lights (see bloom.ts): an opaque surface's alpha
 * is otherwise always 1 and nothing reads it, so a light writes 1 less how much it glows.
 */
export const EMIT_GLSL = /* glsl */ `
  #ifdef OPAQUE
    gl_FragColor.a = 1.0 - pixelEmit;
  #endif
`;

/** A plain material that's a light (a lamp's bulb): glows round it, all of it (see bloom.ts). */
export function glowing<M extends THREE.Material>(material: M): M {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `#include <opaque_fragment>
float pixelEmit = 1.0;
${EMIT_GLSL}`);
  };
  material.customProgramCacheKey = () => 'glowing';
  return material;
}

/** Texels per metre. */
const TEXELS = 8;

/** Shared clock for animated materials. */
export const timeUniform = { value: 0 };

/** The billboards' lamps, 0 off to 1 on: on with the street lamps, at night (see ads/adBoard.ts). */
export const adLightUniform = { value: 0 };

/**
 * Weather on the world's surfaces, 0..1. Snow settles only on what you don't skate (sand,
 * trees, building tops, decor): streets, sidewalks and obstacles stay bare concrete. Rain
 * darkens everything that faces up, wet.
 */
export const weatherUniforms = { snowCover: { value: 0 }, wetness: { value: 0 } };

/**
 * The THANKSGIVING theme's fall (see theme.ts), 0..1: every green leaf (the 'leaves' pattern) turns
 * red, orange, gold or rust, a tone a tree, with the odd clump of another mixed in. Pink blossom,
 * flowers and the like stay as they are. The renderer fades it in and out with the theme.
 */
export const seasonUniforms = { fallLeaves: { value: 0 } };

const WEATHER_GLSL = /* glsl */ `
  uniform float snowCover;
  uniform float wetness;
  float weatherHash(vec2 p) {
    p = fract(p * vec2(233.34, 851.73));
    p += dot(p, p + 23.45);
    return fract(p.x * p.y);
  }
  vec3 applyWeather(vec3 color, float pattern, vec3 world, vec3 normal) {
    float up = smoothstep(0.55, 0.85, normal.y);
    // Only non-skate surfaces take snow: plain decor (0), stucco (3), sand (4), leaves (6), bricks (9)
    // and the walls of siding (11) and stone (13). Not corrugated sheet (12): it lines Skatelab's hall.
    float settles = (pattern < 0.5 || abs(pattern - 3.0) < 0.5 || abs(pattern - 4.0) < 0.5 || abs(pattern - 6.0) < 0.5 || abs(pattern - 9.0) < 0.5 || abs(pattern - 11.0) < 0.5 || abs(pattern - 13.0) < 0.5) ? 1.0 : 0.0;
    // A snowCover past 1 is a deep snow (a snowed-in city): no bare pixels, steeper faces
    // holding it, and walls plastered far more thickly.
    float deep = clamp(snowCover - 1.0, 0.0, 1.0);
    // Thick on anything facing up, even sloped (fronds, awnings, roofs), with only the odd bare pixel.
    float lying = smoothstep(0.2 - 0.12 * deep, 0.55 - 0.2 * deep, normal.y) * step(0.05 * (1.0 - deep), weatherHash(floor(world.xz * 8.0)));
    // Blown onto walls facing the wind in clumps.
    vec3 cell = floor(world * 3.5);
    float windward = smoothstep(0.2 - 0.35 * deep, 0.7 - 0.3 * deep, dot(normal, normalize(vec3(-0.94, 0.0, -0.34))));
    float stuck = windward * step(0.8 - 0.45 * deep, weatherHash(cell.xy + cell.z * 1.7));
    float snow = max(lying, stuck * 0.9) * settles * min(snowCover, 1.0);
    vec3 snowColor = vec3(0.91, 0.93, 0.98) * (0.94 + 0.06 * weatherHash(floor(world.xz * 4.0) + 7.0));
    color = mix(color, snowColor, snow);
    // Wet: darker and a little cooler where the rain lands.
    color = mix(color, color * vec3(0.72, 0.76, 0.84), wetness * up);
    return color;
  }
`;

let gradient: THREE.DataTexture | null = null;

/** Light ramp: deep shade, shade, lit, full sun. Nearest filtering keeps the bands hard. */
function toonGradient(): THREE.DataTexture {
  if (gradient) return gradient;
  const steps = [70, 120, 200, 255];
  const data = new Uint8Array(steps.length * 4);
  steps.forEach((v, i) => data.set([v, v, v, 255], i * 4));
  gradient = new THREE.DataTexture(data, steps.length, 1, THREE.RGBAFormat);
  gradient.minFilter = THREE.NearestFilter;
  gradient.magFilter = THREE.NearestFilter;
  gradient.generateMipmaps = false;
  gradient.needsUpdate = true;
  return gradient;
}

const PATTERN_GLSL = /* glsl */ `
  varying vec3 vPixelWorld;
  varying vec3 vPixelNormal;
  varying float vPattern;
  uniform float windowLit;
  uniform vec3 windowSky;
  uniform float fallLeaves;
  // Set by applyPattern: 1 where the surface shows its own colour whatever the light (glow, windows).
  float pixelGlow = 0.0;
  // Set by applyPattern: how much the surface is a light, for the glow round lights (see bloom.ts).
  float pixelEmit = 0.0;

  float pixelHash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  // Fall: a green leaf turned to its tree's fall colour (red, orange, gold, rust), as bright as it was.
  // Flat ground painted as leaves (a grass field, a lawn) only goes a dry olive gold, a touch.
  vec3 fallColor(vec3 color, vec3 world, vec3 normal) {
    float green = smoothstep(0.0, 0.05, color.g - max(color.r, color.b));
    if (green <= 0.0) return color;
    // A tone a tree (cells about a tree across), and here and there a clump of another.
    float tree = pixelHash(floor(world.xz / 3.2) + 17.0);
    float clump = pixelHash(floor(world.xz * 1.3) + floor(world.y * 1.3) * 7.1);
    float pick = clump > 0.8 ? fract(tree + 0.37) : tree;
    vec3 tone = pick < 0.3 ? vec3(0.62, 0.06, 0.03) : pick < 0.62 ? vec3(0.80, 0.22, 0.02) : pick < 0.85 ? vec3(0.86, 0.50, 0.04) : vec3(0.40, 0.11, 0.03);
    float lying = smoothstep(0.9, 0.99, normal.y);
    tone = mix(tone, vec3(0.42, 0.34, 0.08), lying);
    float bright = clamp(dot(color, vec3(0.299, 0.587, 0.114)) / 0.16, 0.5, 1.6);
    return mix(color, min(tone * bright, vec3(1.0)), green * fallLeaves * (1.0 - 0.45 * lying));
  }

  // Picks the two world axes facing the surface, so textures project cleanly on every face.
  // A face square between two (a 45° bank, a wall at 45° across the street) leans on the walls
  // and then on X by a margin, so it doesn't flicker between both pixel to pixel.
  vec2 surfaceUv(vec3 w, vec3 n) {
    vec3 a = abs(n);
    if (a.y > max(a.x, a.z) + 0.05) return w.xz;
    if (a.x > a.z - 0.05) return w.zy;
    return w.xy;
  }

  // How finely a pattern's detail is laid (its grid over the texels'), and what it comes to on
  // average: far off, where that grid gets finer than the screen's pixels, the pattern fades to it.
  float patternGrid(int p) {
    return p == 9 || p == 12 ? 3.0 : p == 13 ? 2.0 : 1.0;
  }
  float patternMean(int p) {
    return p == 2 ? 0.92 : p == 5 ? 0.93 : p == 11 ? 0.9 : p == 12 ? 0.94 : p == 13 ? 0.95 : 1.0;
  }

  vec3 patternDetail(vec3 color, float pattern, int p, float n, vec2 uv, vec2 texel, vec3 world, vec3 normal);

  vec3 applyPattern(vec3 color, float pattern, vec3 world, vec3 normal) {
    vec2 uv = surfaceUv(world, normal);
    vec2 texel = floor(uv * ${TEXELS.toFixed(1)});
    float n = pixelHash(texel);
    int p = int(pattern + 0.5);
    // Texels to a screen pixel here (worked out before any branch, for the derivatives). Past
    // about one, a texel-wide seam or fleck lands on some pixels and not the next, and the pattern
    // turns to speckle that crawls as you ride: it's faded out first, to its average colour.
    vec2 footprint = fwidth(uv * ${TEXELS.toFixed(1)});
    float blur = smoothstep(0.45, 0.9, max(footprint.x, footprint.y) * patternGrid(p));
    if (p == 6 && fallLeaves > 0.0) color = fallColor(color, world, normal);
    vec3 plain = p == 9 ? mix(color, vec3(0.78, 0.74, 0.7), 0.14) : color * patternMean(p);
    if (blur >= 1.0 && p != 8 && p != 10) return plain;
    vec3 patterned = patternDetail(color, pattern, p, n, uv, texel, world, normal);
    return p == 8 || p == 10 ? patterned : mix(patterned, plain, blur);
  }

  vec3 patternDetail(vec3 color, float pattern, int p, float n, vec2 uv, vec2 texel, vec3 world, vec3 normal) {
    if (p == 1) {
      // Concrete: sparse dark pits and light flecks.
      if (n > 0.93) color *= 0.86;
      else if (n < 0.04) color *= 1.08;
    } else if (p == 2) {
      // Planks four texels wide with a one-texel seam; boards staggered, each its own tone.
      float board = floor(texel.y / 4.0);
      float along = texel.x + floor(pixelHash(vec2(board, 7.0)) * 20.0);
      color *= 0.9 + pixelHash(vec2(board, floor(along / 20.0))) * 0.16;
      if (mod(texel.y, 4.0) < 0.5) color *= 0.72;
      if (mod(along, 20.0) < 0.5) color *= 0.8;
      if (n > 0.96) color *= 0.85;
    } else if (p == 3) {
      // Stucco: soft blotches.
      float blotch = pixelHash(floor(uv * 2.0));
      color *= 0.96 + blotch * 0.06;
      if (n > 0.95) color *= 0.93;
    } else if (p == 4) {
      // Sand: warm grains and faint wind ripples, snapped to texels.
      if (n > 0.9) color *= 1.07;
      else if (n < 0.06) color *= 0.9;
      vec2 q = (texel + 0.5) / ${TEXELS.toFixed(1)};
      if (fract(q.x * 0.35 + sin(q.y * 0.6) * 0.8) < 0.06) color *= 0.95;
    } else if (p == 5) {
      // Plaza tiles four texels square with one-texel grout.
      if (mod(texel.x, 4.0) < 0.5 || mod(texel.y, 4.0) < 0.5) color *= 0.84;
      color *= 0.97 + pixelHash(floor(texel / 4.0)) * 0.06;
    } else if (p == 6) {
      if (n > 0.7) color *= 1.15;
      else if (n < 0.25) color *= 0.82;
    } else if (p == 7) {
      if (n > 0.85) color *= 1.12;
      else if (n < 0.1) color *= 0.85;
    } else if (p == 9) {
      // Bricks four texels long and two high, every other course shifted half a brick, each
      // brick its own tone, with thin pale mortar between: laid on a grid three times finer
      // than the texels, so a joint is a third of a texel rather than half the brick.
      vec2 fine = floor(uv * ${(TEXELS * 3).toFixed(1)});
      float course = floor(fine.y / 6.0);
      float along = fine.x + mod(course, 2.0) * 6.0;
      color *= 0.9 + pixelHash(vec2(floor(along / 12.0), course)) * 0.18;
      if (mod(fine.y, 6.0) < 0.5 || mod(along, 12.0) < 0.5) color = mix(color, vec3(0.78, 0.74, 0.7), 0.55);
    } else if (p == 8) {
      pixelGlow = 1.0;
      pixelEmit = 1.0;
    } else if (p == 10) {
      // Window glass. Each window's value says when it lights: below 1, it's lit once windowLit
      // passes it (all of them at night, a few at dusk); 1 and over, never.
      pixelGlow = 1.0;
      float t = (pattern - 10.0) / 0.45;
      float pane = pixelHash(vec2(t * 61.7, 2.3));
      if (t < windowLit) {
        pixelEmit = 0.35;
        // The room's light, with blinds part down in some.
        if (pane > 0.72 && mod(floor(world.y * 16.0), 2.0) < 0.5) color *= 0.82;
        color *= 0.9 + 0.2 * pane;
      } else {
        // The sky in the glass over the dark room behind: more of it the more glancing the view
        // and the higher up (lower down it's the street and the fronts across it), pane to pane a little different.
        float facing = abs(dot(normalize(cameraPosition - world), normal));
        float sheen = (0.1 + 0.5 * pow(1.0 - facing, 2.0) + 0.2 * pane) * (0.7 + 0.3 * clamp(world.y / 24.0, 0.0, 1.0));
        color = mix(vec3(0.05, 0.06, 0.08) + color * 0.05, windowSky, sheen);
      }
    } else if (p == 11) {
      // Siding: boards two texels deep, each its own tone, a dark line where one laps the next.
      float board = floor(texel.y / 2.0);
      color *= 0.94 + pixelHash(vec2(board, floor(texel.x / 24.0))) * 0.1;
      if (mod(texel.y, 2.0) < 0.5) color *= 0.8;
      if (n > 0.97) color *= 0.9;
    } else if (p == 12) {
      // Corrugated sheet: a rib every three of a finer grid, shadow and highlight, streaked down.
      vec2 fine = floor(uv * ${(TEXELS * 3).toFixed(1)});
      float rib = mod(fine.x, 3.0);
      color *= rib < 0.5 ? 0.82 : rib < 1.5 ? 1.06 : 0.96;
      color *= 0.95 + pixelHash(vec2(floor(fine.x / 9.0), 5.0)) * 0.08;
      if (mod(texel.y, 24.0) < 0.5) color *= 0.86;
    } else if (p == 13) {
      // Dressed stone: courses half a metre high, blocks a metre long, staggered, fine joints.
      vec2 fine = floor(uv * ${(TEXELS * 2).toFixed(1)});
      float course = floor(fine.y / 8.0);
      float along = fine.x + mod(course, 2.0) * 8.0;
      color *= 0.93 + pixelHash(vec2(floor(along / 16.0), course)) * 0.1;
      if (mod(fine.y, 8.0) < 0.5 || mod(along, 16.0) < 0.5) color *= 0.8;
      else if (n > 0.95) color *= 0.94;
    }
    return color;
  }
`;

/**
 * Cel-shaded material with vertex colours and per-vertex pixel patterns.
 * Geometry must carry `color` and `pattern` attributes.
 */
export function pixelMaterial(options: THREE.MeshToonMaterialParameters = {}): THREE.MeshToonMaterial {
  const material = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonGradient(), ...options });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.snowCover = weatherUniforms.snowCover;
    shader.uniforms.wetness = weatherUniforms.wetness;
    shader.uniforms.windowLit = windowUniforms.windowLit;
    shader.uniforms.windowSky = windowUniforms.windowSky;
    shader.uniforms.fallLeaves = seasonUniforms.fallLeaves;
    addShade(shader);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float pattern;
        varying vec3 vPixelWorld;
        varying vec3 vPixelNormal;
        varying float vPattern;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vPixelWorld = (modelMatrix * vec4(position, 1.0)).xyz;
        vPixelNormal = normalize(mat3(modelMatrix) * normal);
        vPattern = pattern;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${PATTERN_GLSL}\n${WEATHER_GLSL}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        diffuseColor.rgb = applyPattern(diffuseColor.rgb, vPattern, vPixelWorld, vPixelNormal);
        if (pixelGlow < 0.5) diffuseColor.rgb = applyWeather(diffuseColor.rgb, vPattern, vPixelWorld, vPixelNormal);`,
      )
      .replace(
        '#include <opaque_fragment>',
        `if (pixelGlow > 0.5) outgoingLight = diffuseColor.rgb;
        #include <opaque_fragment>
        ${EMIT_GLSL}`,
      );
  };
  material.customProgramCacheKey = () => 'pixel-toon';
  return material;
}

/** Plain cel-shaded colour for the skater and small props. */
export function toonColor(color: number): THREE.MeshToonMaterial {
  const material = new THREE.MeshToonMaterial({ color, gradientMap: toonGradient() });
  material.onBeforeCompile = addShade;
  material.customProgramCacheKey = () => 'toon-shade';
  return material;
}

/**
 * Ocean: colour bands by distance, drifting wave lines, and sparkles along
 * the sun's reflection. `seaward` points out to sea (x, z) from a shoreline passing through `shorePoint`.
 */
export function oceanMaterial(
  sunDirection: THREE.Vector3,
  seaward = new THREE.Vector2(0, -1),
  shorePoint = new THREE.Vector2(0, -80),
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    fog: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        time: timeUniform,
        sun: { value: new THREE.Vector3(sunDirection.x, 0, sunDirection.z).normalize() },
        near: { value: new THREE.Color(0x5aaed6) },
        mid: { value: new THREE.Color(0x2c7db0) },
        far: { value: new THREE.Color(0xe889a8) },
        glint: { value: new THREE.Color(0xfff1cf) },
        seaward: { value: seaward.clone().normalize() },
        shore: { value: shorePoint.dot(seaward.clone().normalize()) },
      },
    ]),
    vertexShader: /* glsl */ `
      #include <fog_pars_vertex>
      varying vec3 vWorld;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        vec4 mvPosition = viewMatrix * world;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      uniform float time;
      uniform vec3 sun;
      uniform vec3 near;
      uniform vec3 mid;
      uniform vec3 far;
      uniform vec3 glint;
      uniform vec2 seaward;
      uniform float shore;
      varying vec3 vWorld;

      float hash2(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      void main() {
        float out_ = dot(vWorld.xz, seaward) - shore;
        float alongShore = dot(vWorld.xz, vec2(-seaward.y, seaward.x));
        // Stepped colour bands rather than a smooth gradient.
        float t = floor(clamp(out_ / 900.0, 0.0, 1.0) * 7.0) / 7.0;
        vec3 color = t < 0.15 ? mix(near, mid, t / 0.15) : mix(mid, far, pow((t - 0.15) / 0.85, 0.7));

        // Foam where the water meets the sand.
        if (out_ < 2.5 + sin(alongShore * 0.3 + time * 1.2) * 1.2) color = mix(color, glint, 0.75);

        // Wave lines drifting toward shore.
        vec2 cell = floor(vec2(alongShore * 0.5, -out_));
        float wave = fract(-out_ * 0.12 + time * 0.08 + hash2(vec2(cell.x, 3.0)) * 0.6);
        if (wave < 0.035 && hash2(cell) > 0.45) color = mix(color, glint, 0.35);

        // Sparkles along the sun's reflection path.
        vec3 toPoint = normalize(vec3(vWorld.x - cameraPosition.x, 0.0, vWorld.z - cameraPosition.z));
        float along = dot(toPoint, sun);
        vec2 grid = floor(vWorld.xz * 2.0);
        float twinkle = hash2(grid + floor(time * 3.0));
        if (along > 0.985 && twinkle > 0.82) color = glint;
        else if (along > 0.96 && twinkle > 0.93) color = mix(color, glint, 0.6);

        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
}
