import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { CanvasTexture, Group, Mesh, MeshStandardMaterial, SRGBColorSpace, Vector3 } from "three";
import { registerInteractable } from "../lib/interact";
import { completeQuest, questAvailable } from "../lib/quests";
import { getMood, MOODS, setMood } from "../lib/mood";
import { player } from "../lib/player";
import { playSfx } from "../lib/sfx";
import { bump } from "../lib/stats";

/**
 * Small wall plate with five square buttons (grey = normal, red, blue, purple, orange) that set the room
 * lighting mood. Look at a button and press E to pick it; pressing E while not aimed at one cycles to the next.
 * Positioned in wall-local space (child of a <Wall>), so it can sit on any wall.
 */
const BTN = 1.15;
const PITCH = 1.5;
const PLATE_W = PITCH * MOODS.length + 0.9;
const PLATE_H = 2.7;
const USE_DIST = 26;
const LOOK_DIST = 40;
const AIM_SLOP = 1.6; // world units off the view ray that still counts as aiming at a button

const world = new Vector3();
const tmp = new Vector3();

/** brushed-metal label plate with engraved lettering */
const LABEL_W = PLATE_W - 0.6;
const LABEL_H = 1.25;
const useLabelTexture = () =>
  useMemo(() => {
    if (typeof document === "undefined") return null;
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 96;
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    // brushed steel: a soft vertical gradient plus faint horizontal grain
    const g = ctx.createLinearGradient(0, 0, 0, 96);
    g.addColorStop(0, "#d9dbdf");
    g.addColorStop(0.5, "#b8bbc1");
    g.addColorStop(1, "#dcdee2");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 96);
    for (let y = 0; y < 96; y += 2) {
      const grain = ((y * 9301 + 49297) % 233280) / 233280; // deterministic "noise" (render must stay pure)
      ctx.fillStyle = `rgba(255,255,255,${(grain * 0.12).toFixed(3)})`;
      ctx.fillRect(0, y, 512, 1);
    }
    ctx.strokeStyle = "rgba(0,0,0,0.35)";
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, 508, 92);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "800 44px 'Trebuchet MS', Arial, sans-serif";
    // engraved: a light highlight offset below, dark letters on top
    ctx.fillStyle = "rgba(255,255,255,0.7)";
    ctx.fillText("VIBE SETTER", 256, 51, 470);
    ctx.fillStyle = "#2a2c31";
    ctx.fillText("VIBE SETTER", 256, 48, 470);
    const t = new CanvasTexture(c);
    t.colorSpace = SRGBColorSpace;
    return t;
  }, []);

const MoodSwitch = ({ x, y = -8 }: { x: number; y?: number }) => {
  const root = useRef<Group>(null);
  const buttons = useRef<(Mesh | null)[]>([]);
  const aimed = useRef(-1);
  const get = useThree((s) => s.get);
  const labelTex = useLabelTexture();

  useEffect(() => {
    const g = root.current;
    if (!g) return;
    g.getWorldPosition(world);
    const pos = world.clone();
    return registerInteractable({
      id: "mood-switch",
      position: new Vector3(pos.x, 0, pos.z),
      radius: USE_DIST,
      anchor: () => new Vector3(pos.x, pos.y + 3, pos.z),
      label: () => {
        if (player.deskMode || player.action || !questAvailable("vibe")) return null;
        const i = aimed.current;
        if (i < 0) return "cycle the lights";
        return MOODS[i].key === getMood() ? `${MOODS[i].name} lights (on)` : `${MOODS[i].name} lights`;
      },
      onUse: () => {
        const cur = MOODS.findIndex((m) => m.key === getMood());
        const next = aimed.current >= 0 ? aimed.current : (cur + 1) % MOODS.length;
        setMood(MOODS[next].key);
        playSfx("click");
        bump("moodSwitches");
        completeQuest("vibe");
      },
    });
  }, []);

  useFrame(() => {
    const { camera, raycaster } = get();
    const meshes = buttons.current.filter((m): m is Mesh => !!m);
    raycaster.setFromCamera({ x: 0, y: 0 } as never, camera);
    const hit = raycaster.intersectObjects(meshes, false)[0];
    let aim = hit && hit.distance < LOOK_DIST ? meshes.indexOf(hit.object as Mesh) : -1;
    if (aim < 0) {
      // forgiving aim (thumb-look on phones is coarse): the button nearest the view ray, if it's within about one button of it
      let best = AIM_SLOP;
      meshes.forEach((m, i) => {
        m.getWorldPosition(tmp);
        const d = raycaster.ray.distanceToPoint(tmp);
        if (d < best && tmp.distanceTo(camera.position) < LOOK_DIST) {
          best = d;
          aim = i;
        }
      });
    }
    aimed.current = aim;
    const cur = getMood();
    meshes.forEach((m, i) => {
      const mat = m.material as MeshStandardMaterial;
      const on = MOODS[i].key === cur;
      const hover = i === aimed.current;
      mat.emissiveIntensity += ((on ? 0.9 : hover ? 0.35 : 0) - mat.emissiveIntensity) * 0.25;
      m.position.z += ((hover ? 0.55 : 0.45) - m.position.z) * 0.3;
    });
  });

  return (
    <group ref={root} position={[x, y, 0.6]}>
      {/* plate */}
      <mesh>
        <boxGeometry args={[PLATE_W, PLATE_H, 0.5]} />
        <meshStandardMaterial color="#f1ece2" roughness={0.6} />
      </mesh>
      {MOODS.map((m, i) => (
        <mesh
          key={m.key}
          ref={(el) => {
            buttons.current[i] = el;
          }}
          position={[(i - (MOODS.length - 1) / 2) * PITCH, 0, 0.45]}
        >
          <boxGeometry args={[BTN, BTN, 0.4]} />
          <meshStandardMaterial color={m.button} emissive={m.button} emissiveIntensity={0} roughness={0.45} />
        </mesh>
      ))}
      {/* "Vibe Setter" metal label just above the plate */}
      {labelTex && (
        <mesh position={[0, PLATE_H / 2 + LABEL_H / 2 + 0.35, 0.05]}>
          <boxGeometry args={[LABEL_W, LABEL_H, 0.25]} />
          <meshStandardMaterial map={labelTex} metalness={0.85} roughness={0.35} />
        </mesh>
      )}
      {/* two little screws */}
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * (PLATE_W / 2 - 0.45), PLATE_H / 2 - 0.4, 0.26]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.12, 0.12, 0.1, 10]} />
          <meshStandardMaterial color="#9a958c" metalness={0.6} roughness={0.4} />
        </mesh>
      ))}
    </group>
  );
};

export default MoodSwitch;
