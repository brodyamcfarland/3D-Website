import { useSphere } from "@react-three/cannon";
import { useTexture } from "@react-three/drei";
import { Mesh } from "three";
import { skills, type Skill } from "../lib/portfolio";
import { playBounce } from "../lib/sfx";
import { useQuality } from "../lib/quality";

const R = 2;

// warm the cache so dropping the balls does not suspend the scene
skills.forEach((s) => useTexture.preload(s.texture));

const SkillBall = ({ skill, position }: { skill: Skill; position: [number, number, number] }) => {
  const q = useQuality();
  const [ref] = useSphere<Mesh>(() => ({
    args: [R],
    mass: 3,
    position,
    angularDamping: 0.4,
    linearDamping: 0.1,
    onCollide: (e) => playBounce(e.contact.impactVelocity, 1.9, 0.08), // tiny ball: higher pitch, whisper volume
  }));
  const map = useTexture(skill.texture);
  return (
    <mesh ref={ref} name={`skill_${skill.id}`} castShadow>
      <sphereGeometry args={[R, q.sphereSegments, q.sphereSegments]} />
      <meshStandardMaterial map={map} roughness={0.5} />
    </mesh>
  );
};

interface Props {
  /** where the balls spawn (e.g. above the ceiling trapdoor); they are scattered around it */
  origin: [number, number, number];
}

/** One ball per skill on the 2-D site, dropped in a loose spiral from `origin`. */
const SkillsBalls = ({ origin }: Props) => (
  <>
    {skills.map((s, i) => {
      const a = i * 2.4,
        r = 3 + (i % 5) * 2.2;
      return <SkillBall key={s.id} skill={s} position={[origin[0] + r * Math.cos(a), origin[1] + i * 4, origin[2] + r * Math.sin(a)]} />;
    })}
  </>
);

export default SkillsBalls;
