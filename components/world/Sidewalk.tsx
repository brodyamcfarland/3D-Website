import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  EdgesGeometry,
  Group,
  Mesh,
  MeshLambertMaterial,
  Points,
  type PerspectiveCamera,
  ShaderMaterial,
  Vector3,
  Vector4,
} from "three";
import { astralMaterial, bakePoints, FORM_GLSL, frameAstral, pointsGeometry, toDisplay } from "../../lib/astral";
import { NOISE3 } from "../../lib/glsl";
import { ORIGIN, QUARTER, SCALE, SQUARE, WALK_THEME, type Theme } from "../../lib/layout";
import { useQuality } from "../../lib/quality";
import { BORDER, getWorld } from "../../lib/sidewalk";
import { perf } from "../../lib/perf";
import { pilot } from "../../lib/world";

/**
 * The square and everything on it, as astral dust: Bitboard's builder makes the geometry (the
 * ground, every ledge, stair, bank and rail), and each surface is scattered with points in the
 * square's greys. Under the dust the shapes are solid, softly lit in the same
 * colours, so you can read what you're riding at; every corner of every feature, every edge you can
 * grind and the edge of the ground itself are traced in thicker, brighter dots.
 *
 * The features materialise as you come near (FORM_GLSL in lib/astral.ts): far off, each is a faint
 * scatter of its own dust; closer, the dust gathers into its shape, glowing as it comes together,
 * and the solid surface dissolves in behind it through a noise pattern with a glowing edge. The
 * ground, the quarters round the edge and the arches are always there.
 */

/** Points per square metre, by what Bitboard's builder called the mesh. */
const DENSITY: Record<string, number> = { ground: 7, solids: 70, decor: 45, overlay: 45, thin: 120, rails: 420 };
/** Which colour of the theme each kind takes, how bright its dust is, and how bright its solid surface (0 for none). */
const KIND: Record<string, { key: keyof Theme; bright: number; surface: number }> = {
  ground: { key: "ground", bright: 0.32, surface: 0.32 },
  solids: { key: "solid", bright: 0.75, surface: 0.55 },
  decor: { key: "solid", bright: 0.6, surface: 0.45 },
  overlay: { key: "solid", bright: 0.6, surface: 0 },
  thin: { key: "metal", bright: 0.8, surface: 0.6 },
  rails: { key: "metal", bright: 1, surface: 0.75 },
};
/** The features traced along their corners (creases sharper than this, degrees). */
const OUTLINED = new Set(["solids", "decor"]);
const CREASE = 30;
/** Dots per metre: along feature corners, grind edges, and the edge of the ground. */
const LINE = { corner: 34, grind: 70, border: 32 };
/** At most this many corner dots, however much there is to trace (they're thinned out to fit). */
const CORNER_MAX = { high: 160000, low: 60000 };
/** Far off, chunks draw only part of their dots: all of them up to `near` (scene units), thinning to `least` over `span`. */
const LOD = { near: 140, span: 520, least: 0.22, step: 0.125 };
const lodAt = new Vector3();
/** The share of its dots each chunk's drawing (see LOD), kept so it only changes in steps. */
const shares = new WeakMap<object, number>();
/** Chunks of the square (metres each way), so what's out of view isn't drawn. */
const CHUNK = 48;

/**
 * Materialising (see FORM_GLSL): everything above the ground inside the quarters' run-up does it.
 * It's all there within `near` of you, nothing but scattered dust past `far` (metres, across the ground).
 */
const FORM = {
  box: SQUARE.half - Math.sqrt(QUARTER.radius ** 2 - (QUARTER.radius - QUARTER.height) ** 2) - 0.3,
  near: 16,
  far: 36,
};
/** The uniforms the solid surfaces materialise by (the dust's own materials carry the same). */
const form = {
  uNear: { value: new Vector3(0, -1e5, 0) },
  uForm: { value: new Vector4(FORM.box, FORM.near * SCALE, FORM.far * SCALE, 1) },
};
/** The glow along the edge where a surface is forming (the site's blue). */
const FORM_EDGE = "vec3(0.36, 0.61, 1.0)";

/** The colour a kind of thing takes: the same everywhere (the square's greys: dark ground, light grey features). */
const paint = (_x: number, _z: number, key: keyof Theme) => WALK_THEME[key];

const tint = new Color();
const lum = new Color();

/** Split a baked cloud into chunks of the square, each its own Points (culled on its own). */
const chunked = (g: BufferGeometry, material: ShaderMaterial, out: Points[]) => {
  const pos = g.getAttribute("position").array as Float32Array;
  const col = g.getAttribute("color").array as Float32Array;
  const seed = g.getAttribute("aSeed").array as Float32Array;
  const buckets = new Map<number, number[]>();
  for (let i = 0; i < pos.length / 3; i++) {
    const k = Math.floor(pos[i * 3] / CHUNK) * 1000 + Math.floor(pos[i * 3 + 2] / CHUNK);
    let b = buckets.get(k);
    if (!b) buckets.set(k, (b = []));
    b.push(i);
  }
  for (const idx of buckets.values()) {
    // in random order, so drawing only the first part of a chunk (far off, see LOD) thins it evenly
    for (let i = idx.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [idx[i], idx[j]] = [idx[j], idx[i]];
    }
    const p = new Float32Array(idx.length * 3);
    const c = new Float32Array(idx.length * 3);
    const s = new Float32Array(idx.length);
    idx.forEach((i, j) => {
      p.set(pos.subarray(i * 3, i * 3 + 3), j * 3);
      c.set(col.subarray(i * 3, i * 3 + 3), j * 3);
      s[j] = seed[i];
    });
    const pts = new Points(pointsGeometry(p, c, s), material);
    pts.geometry.computeBoundingSphere();
    pts.userData.count = idx.length;
    pts.raycast = () => {};
    out.push(pts);
  }
  g.dispose();
};

/** A run of dots: collects lines of them, each in its own colour, into one cloud. */
class Dots {
  pos: number[] = [];
  col: number[] = [];
  /** dots from a to b, `per` to the metre, scattered a hair (`jitter`) off the line */
  line(ax: number, ay: number, az: number, bx: number, by: number, bz: number, per: number, c: Color, jitter = 0.02) {
    const len = Math.hypot(bx - ax, by - ay, bz - az);
    const n = Math.max(2, Math.round(len * per));
    for (let i = 0; i < n; i++) {
      const u = (i + Math.random()) / n;
      this.pos.push(
        ax + (bx - ax) * u + (Math.random() - 0.5) * jitter,
        ay + (by - ay) * u + (Math.random() - 0.5) * jitter * 0.5,
        az + (bz - az) * u + (Math.random() - 0.5) * jitter,
      );
      this.col.push(c.r, c.g, c.b);
    }
  }
  geometry() {
    return pointsGeometry(new Float32Array(this.pos), new Float32Array(this.col));
  }
}

/** The shape itself, solid, lit, painted in the theme of the pad it's on. */
const surfaceOf = (mesh: Mesh, kind: (typeof KIND)[string]) => {
  // a triangle at a time (no shared corners), each painted by where its middle is, so a pad's
  // colour stops at its edge rather than fading out over the square
  const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
  for (const name of Object.keys(g.attributes)) if (name !== "position" && name !== "normal" && name !== "color") g.deleteAttribute(name);
  const pos = g.getAttribute("position");
  const was = g.getAttribute("color");
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const t0 = i - (i % 3);
    const cx = (pos.getX(t0) + pos.getX(t0 + 1) + pos.getX(t0 + 2)) / 3;
    const cz = (pos.getZ(t0) + pos.getZ(t0 + 1) + pos.getZ(t0 + 2)) / 3;
    tint.set(paint(cx, cz, kind.key));
    // keep Bitboard's own light and dark in it, a little
    const l = was ? 0.75 + 0.35 * Math.min(1, (was.getX(i) + was.getY(i) + was.getZ(i)) / 1.5) : 1;
    tint.multiplyScalar(kind.surface * l);
    col.set([tint.r, tint.g, tint.b], i * 3);
  }
  g.setAttribute("color", new BufferAttribute(col, 3));
  if (!g.getAttribute("normal")) g.computeVertexNormals();
  return g;
};

const Sidewalk = () => {
  const { tier } = useQuality();
  const gl = useThree((s) => s.gl);
  const group = useRef<Group>(null);
  const mats = useRef<ShaderMaterial[]>([]);
  const chunks = useRef<Points[]>([]);

  useEffect(() => {
    const host = group.current;
    if (!host) return;
    const world = getWorld();
    const k = tier === "high" ? 1 : 0.45;
    const fine = astralMaterial(0.045 * SCALE, 1.2);
    const coarse = astralMaterial(0.07 * SCALE, 1.1);
    // the outlines: fatter dots, brighter
    const thick = astralMaterial(0.095 * SCALE, 1.75);
    mats.current = [fine, coarse, thick];
    for (const m of mats.current) m.uniforms.uForm.value.copy(form.uForm.value);
    const made: Points[] = [];
    const solid: Mesh[] = [];
    const surfaceMat = new MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: 3, polygonOffsetUnits: 4 });
    // the features' surfaces dissolve in as you come near, a glowing edge where they're forming
    surfaceMat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, form);
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vMetres;\nvarying vec3 vWorldAt;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvMetres = position;\nvWorldAt = (modelMatrix * vec4(position, 1.0)).xyz;");
      sh.fragmentShader = sh.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
          varying vec3 vMetres;
          varying vec3 vWorldAt;
          uniform vec3 uNear;
          uniform vec4 uForm;
          ${NOISE3}
          ${FORM_GLSL}`,
        )
        .replace(
          "#include <emissivemap_fragment>",
          `#include <emissivemap_fragment>
          float rev = formReveal(vMetres, vWorldAt);
          if (rev < 1.0) {
            float n = clamp((noise3(vMetres * 2.6) - 0.22) / 0.56, 0.0, 1.0);
            if (n > rev) discard;
            totalEmissiveRadiance += ${FORM_EDGE} * (1.0 - smoothstep(0.0, 0.07, rev - n)) * 2.4;
          }`,
        );
    };
    const corners: [EdgesGeometry, Mesh][] = [];

    for (const child of world.group.children) {
      const mesh = child as Mesh;
      if (!mesh.isMesh) continue;
      const kind = KIND[mesh.name];
      if (!kind) continue;
      const geo = bakePoints(mesh, DENSITY[mesh.name] * k, (p, c) => {
        // keep a little of what Bitboard painted it (its light and dark), in our grey
        lum.copy(c);
        const l = 0.55 + 0.45 * Math.min(1, (lum.r + lum.g + lum.b) / 1.6);
        c.set(paint(p.x, p.z, kind.key));
        toDisplay(c, 0.25).multiplyScalar(kind.bright * l);
      });
      chunked(geo, mesh.name === "ground" ? coarse : fine, made);
      if (kind.surface > 0) {
        const m = new Mesh(surfaceOf(mesh, kind), surfaceMat);
        m.matrixAutoUpdate = false;
        m.raycast = () => {};
        solid.push(m);
      }
      if (OUTLINED.has(mesh.name)) corners.push([new EdgesGeometry(mesh.geometry, CREASE), mesh]);
    }

    // every corner of every feature: thinned to fit the budget if there's a lot of them
    let length = 0;
    for (const [e] of corners) {
      const p = e.getAttribute("position");
      for (let i = 0; i < p.count; i += 2) length += Math.hypot(p.getX(i + 1) - p.getX(i), p.getY(i + 1) - p.getY(i), p.getZ(i + 1) - p.getZ(i));
    }
    const per = Math.min(LINE.corner * k, CORNER_MAX[tier] / Math.max(1, length));
    const lines = new Dots();
    for (const [e] of corners) {
      const p = e.getAttribute("position");
      for (let i = 0; i < p.count; i += 2) {
        const ax = p.getX(i),
          ay = p.getY(i),
          az = p.getZ(i);
        const bx = p.getX(i + 1),
          by = p.getY(i + 1),
          bz = p.getZ(i + 1);
        // (corners down on the ground are the ground's edge, traced below; skip the ones flush with it)
        if (ay < 0.02 && by < 0.02) continue;
        tint.set(WALK_THEME.edge);
        toDisplay(tint, 0.12).multiplyScalar(0.85);
        lines.line(ax, ay, az, bx, by, bz, per, tint, 0.015);
      }
      e.dispose();
    }

    // every edge you can grind, brightest of all
    for (const e of world.grinds.edges) {
      tint.set(WALK_THEME.edge);
      toDisplay(tint, 0.15);
      lines.line(e.a.x, e.a.y + 0.01, e.a.z, e.b.x, e.b.y + 0.01, e.b.z, LINE.grind * k, tint);
    }

    // and the edge of the ground, so you always know where it stops
    for (const b of BORDER) {
      const mx = (b.ax + b.bx) / 2 - b.nx * 0.2;
      const mz = (b.az + b.bz) / 2 - b.nz * 0.2;
      tint.set(WALK_THEME.edge);
      toDisplay(tint, 0.1);
      lines.line(b.ax, 0.03, b.az, b.bx, 0.03, b.bz, LINE.border * k, tint, 0.05);
    }
    if (lines.pos.length) chunked(lines.geometry(), thick, made);

    host.add(...solid, ...made);
    chunks.current = made;
    return () => {
      host.remove(...solid, ...made);
      chunks.current = [];
      for (const p of made) p.geometry.dispose();
      for (const m of solid) m.geometry.dispose();
      for (const m of mats.current) m.dispose();
      surfaceMat.dispose();
    };
  }, [tier]);

  useFrame(({ clock, camera }) => {
    const h = gl.domElement.height;
    for (const m of mats.current) frameAstral(m, clock.elapsedTime, h, (camera as PerspectiveCamera).fov, pilot.pos);
    form.uNear.value.copy(pilot.pos);
    // far chunks draw fewer of their dots (they're smaller than a pixel apart out there anyway)
    for (const p of chunks.current) {
      const sphere = p.geometry.boundingSphere;
      if (!sphere) continue;
      lodAt.copy(sphere.center).applyMatrix4(p.matrixWorld);
      const d = camera.position.distanceTo(lodAt);
      const want = Math.min(1, Math.max(LOD.least, 1 - (d - LOD.near) / LOD.span)) * perf.level;
      // in steps, and only once it's drifted a whole step: changed every frame, the dots at the end
      // of the range blink in and out all over the chunk as you move
      const now = shares.get(p) ?? -1;
      if (Math.abs(want - now) < LOD.step && now > 0) continue;
      const share = Math.max(LOD.step, Math.round(want / LOD.step) * LOD.step);
      shares.set(p, share);
      p.geometry.setDrawRange(0, Math.ceil((p.userData.count as number) * share));
    }
  });

  return <group ref={group} position={ORIGIN} rotation={[0, Math.PI / 2, 0]} scale={SCALE} />;
};

export default Sidewalk;
