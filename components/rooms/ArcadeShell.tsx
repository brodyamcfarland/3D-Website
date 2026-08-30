import { useBox } from "@react-three/cannon";
import { Mesh } from "three";
import { GROUND_MAT } from "../../lib/collision";

/**
 * The arcade's structure, built from solid boxes rather than infinite planes.
 *
 * The room started as six planes, which was right when it was one box. It stopped being right the
 * moment the arms wanted their own heights — a plane cannot be high over the lava tower and low
 * over the hub — and it broke outright when the surf stem needed its floor 300 units below
 * everything else. So: every surface here is a finite box, positioned from the region extents in
 * lib/arcade.ts.
 *
 * The two helpers exist so that a wall can never be *nearly* right. Slab takes the span it has to
 * cover rather than a centre and a size, because every gap this room has had — the one above the
 * tower, the one over the doorway — came from computing a centre by hand and being a few units out.
 */

const WALL = "#2a2340";
const FLOOR = "#221c33";
const CEIL = "#15101f";

interface Span {
  x: [number, number];
  y: [number, number];
  z: [number, number];
}

const mid = (a: number, b: number) => (a + b) / 2;
const len = (a: number, b: number) => Math.abs(b - a);

/**
 * A solid slab filling the given span. Physics and visuals are the same box, so what you can see is
 * exactly what you can walk into — the tower gap existed because those two were separate.
 */
export const Slab = ({ span, color = WALL, solid = true }: { span: Span; color?: string; solid?: boolean }) => {
  const args: [number, number, number] = [len(...span.x), len(...span.y), len(...span.z)];
  const pos: [number, number, number] = [mid(...span.x), mid(...span.y), mid(...span.z)];
  const [ref] = useBox<Mesh>(() => ({ type: "Static", position: pos, args, material: GROUND_MAT }));
  return (
    <mesh ref={solid ? ref : undefined} position={solid ? undefined : pos} receiveShadow>
      <boxGeometry args={args} />
      <meshStandardMaterial color={color} roughness={0.85} />
    </mesh>
  );
};

/** A floor: a slab whose TOP surface is at `y`. */
export const Floor = ({ x, z, y, color = FLOOR }: { x: [number, number]; z: [number, number]; y: number; color?: string }) => (
  <Slab span={{ x, y: [y - 6, y], z }} color={color} />
);

/** A ceiling: a slab whose UNDERSIDE is at `y`. */
export const Ceiling = ({ x, z, y, color = CEIL }: { x: [number, number]; z: [number, number]; y: number; color?: string }) => (
  <Slab span={{ x, y: [y, y + 6], z }} color={color} />
);

/** A wall along x (constant z). */
export const WallZ = ({ x, y, z, t }: { x: [number, number]; y: [number, number]; z: number; t: number }) => (
  <Slab span={{ x, y, z: [z - t / 2, z + t / 2] }} />
);

/** A wall along z (constant x). */
export const WallX = ({ z, y, x, t }: { z: [number, number]; y: [number, number]; x: number; t: number }) => (
  <Slab span={{ x: [x - t / 2, x + t / 2], y, z }} />
);
