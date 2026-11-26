import { useFrame } from "@react-three/fiber";
import { useCallback, useRef } from "react";
import { Group } from "three";
import type { Project } from "../../lib/portfolio";
import { useQuality } from "../../lib/quality";
import { sampleCard, sampleText } from "../../lib/sample";
import { archAt } from "../../lib/layout";
import { getUi, openPanel, pilot, type Landmark } from "../../lib/world";
import Formation from "./Formation";

const CARD_W = 24;
const CARD_H = 24;
const IMG = { x0: -10.8, y0: -1.6, x1: 10.8, y1: 10.8 };

/** How far a card turns from facing the square to look at you (radians). */
const TURN = 0.4;
/** The shortest way round from one angle to another. */
const angleTo = (a: number, b: number) => {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};

/** Each card's brightness (a uniform its formations share) and how near you are, eased; by project. */
const glow = new Map<string, { value: number; hot: number }>();
const glowOf = (id: string) => {
  let g = glow.get(id);
  if (!g) glow.set(id, (g = { value: 1, hot: 0 }));
  return g;
};

interface Props {
  project: Project;
  landmark: Landmark;
  index: number;
}

/**
 * A project, floating in the dust: the 2-D site's project card rebuilt out of points. The
 * screenshot is dots in its own colours, melting into the card at the bottom; the dates, the name
 * and the stack are dust lettering under it; and a dotted hairline traces the card's edge. It hangs
 * over its archway (lib/layout.ts) facing out over the square, pours together out of the dust with the
 * rest of the world, brightens as you come near, and leans a little toward you.
 */
const Station = ({ project, landmark, index }: Props) => {
  const { formStep } = useQuality();
  const group = useRef<Group>(null);
  const card = useRef<Group>(null);

  /** the gap between the picture's points: finer on the high tier */
  const spacing = formStep === 2 ? 0.11 : 0.19;
  /** canvas px per unit for the lettering: the small lines need it to read */
  const textPx = formStep === 2 ? 19 : 12;

  const picture = useCallback(() => sampleCard(project.image, { w: CARD_W, h: CARD_H, r: 1.6, img: IMG, spacing }), [project.image, spacing]);
  const words = useCallback(
    () =>
      sampleText(
        [
          { text: `${project.from} — ${project.to}`.toUpperCase(), size: 0.95, weight: 600, tracking: 0.2, gap: 0.7, bright: 0.55 },
          { text: project.title, size: 2.7, weight: 800, tracking: -0.02, gap: 0.6, bright: 1 },
          { text: project.stack.slice(0, 4).join("  ·  "), size: 0.95, weight: 600, tracking: 0.04, bright: 0.75 },
        ],
        1,
        { px: textPx, anchor: "top-left", maxWidth: IMG.x1 - IMG.x0 },
      ),
    [project.from, project.to, project.title, project.stack, textPx],
  );

  useFrame(({ camera, clock }, dt) => {
    const g = group.current;
    if (!g) return;
    const t = clock.elapsedTime;
    g.position.set(landmark.pos.x, landmark.pos.y + Math.sin(t * 0.6 + index * 1.3) * 0.8, landmark.pos.z);
    // facing out of its archway into the square, turned a little toward you
    // (in toward the square: metres (x, z) show in the scene as (z, -x))
    const arch = archAt(index);
    const base = Math.atan2(-arch.nz, arch.nx);
    const look = Math.atan2(camera.position.x - g.position.x, camera.position.z - g.position.z);
    const want = base + Math.max(-TURN, Math.min(TURN, angleTo(base, look)));
    g.rotation.y += angleTo(g.rotation.y, want) * (1 - Math.exp(-dt * 1.8));

    const dist = pilot.pos.distanceTo(landmark.pos);
    const near = Math.min(1, Math.max(0, (landmark.reach * 1.4 - dist) / (landmark.reach * 0.8)));
    // turned up as you come near
    const shine = glowOf(project.id);
    shine.hot += (near - shine.hot) * (1 - Math.exp(-dt * 6));
    shine.value = 1 + shine.hot * 0.45;
    card.current?.scale.setScalar(1 + shine.hot * 0.04);
  });

  return (
    <group ref={group}>
      <group ref={card}>
        <Formation sample={picture} size={spacing * 1.05} reach={7} gain={glowOf(project.id)} />
        <Formation sample={words} position={[IMG.x0, -2.4, 0.1]} size={1.25 / textPx} reach={7} gain={glowOf(project.id)} />
        {/* nothing drawn: only there to be clicked */}
        <mesh
          onClick={(e) => {
            // (a drag to look round isn't a click)
            if (getUi().locked || e.delta > 6) return;
            e.stopPropagation();
            openPanel(project.id);
          }}
        >
          <planeGeometry args={[CARD_W, CARD_H]} />
          <meshBasicMaterial visible={false} />
        </mesh>
      </group>
    </group>
  );
};

export default Station;
