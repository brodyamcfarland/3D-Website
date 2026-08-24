import { RoundedBox } from "@react-three/drei";
import { CanvasTexture, SRGBColorSpace } from "three";

/**
 * Procedural iPhone-style phone. Replaces the old Draco-compressed iphone gltf (183 KB + decoder)
 * with a handful of primitives, and fills exactly the same box the physics shape uses:
 * centre [2k, 19k, 0], size 22k x 46k x 3k where k = scale / 14 (the gltf's original frame).
 */

// screen wallpaper: aurora over a night sky, notch, clock and the three app icons — matches PhonePanel
let wallpaper: CanvasTexture | null = null;
const getWallpaper = () => {
  if (wallpaper || typeof document === "undefined") return wallpaper;
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  // rounded-rect clip → transparent corners on the plane
  const r = 34;
  ctx.beginPath();
  ctx.roundRect(0, 0, 256, 512, r);
  ctx.clip();
  const sky = ctx.createLinearGradient(0, 0, 60, 512);
  sky.addColorStop(0, "#0b1026");
  sky.addColorStop(0.55, "#151038");
  sky.addColorStop(1, "#1b0f2e");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 256, 512);
  // aurora ribbons
  const blob = (x: number, y: number, rad: number, col: string) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, col);
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 512);
  };
  blob(70, 150, 160, "rgba(45,212,191,0.45)");
  blob(200, 260, 180, "rgba(168,85,247,0.4)");
  blob(140, 420, 170, "rgba(78,194,226,0.35)");
  blob(230, 80, 120, "rgba(236,72,153,0.25)");
  // stars (deterministic)
  for (let i = 0; i < 60; i++) {
    const x = ((i * 9301 + 49297) % 233280) / 233280;
    const y = ((i * 233 + 888) % 971) / 971;
    ctx.fillStyle = `rgba(255,255,255,${0.25 + (i % 5) * 0.12})`;
    ctx.fillRect(12 + x * 232, 20 + y * 460, 1.6, 1.6);
  }
  // clock
  ctx.textAlign = "center";
  ctx.fillStyle = "rgba(255,255,255,0.92)";
  ctx.font = "200 58px 'Segoe UI', system-ui, sans-serif";
  ctx.fillText("9:41", 128, 120);
  // the three app icons, like the home screen
  const apps: [string, string][] = [
    ["#3b82f6", "#0ea5e9"],
    ["#f59e0b", "#fbbf24"],
    ["#ef4444", "#f97316"],
  ];
  apps.forEach(([a, b], i) => {
    const x = 42 + i * 66;
    const g = ctx.createLinearGradient(x, 330, x + 44, 374);
    g.addColorStop(0, a);
    g.addColorStop(1, b);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.roundRect(x, 330, 44, 44, 12);
    ctx.fill();
  });
  // notch pill + home indicator
  ctx.fillStyle = "#000";
  ctx.beginPath();
  ctx.roundRect(78, 10, 100, 22, 11);
  ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.55)";
  ctx.beginPath();
  ctx.roundRect(93, 496, 70, 5, 2.5);
  ctx.fill();
  wallpaper = new CanvasTexture(c);
  wallpaper.colorSpace = SRGBColorSpace;
  wallpaper.anisotropy = 4;
  return wallpaper;
};

const BODY = "#4a4e58";
const PhoneModel = ({ scale }: { scale: number }) => {
  const k = scale / 14;
  const screen = getWallpaper();
  return (
    <group position={[2 * k, 19 * k, 0]} scale={k}>
      {/* body: titanium frame + matte back in one rounded slab */}
      <RoundedBox args={[22, 46, 3]} radius={2.6} smoothness={3} castShadow>
        <meshStandardMaterial color={BODY} metalness={0.75} roughness={0.32} />
      </RoundedBox>
      {/* screen: always-lit wallpaper (basicMaterial so it glows in any mood/night lighting) */}
      {screen && (
        <mesh position={[0, 0, 1.56]}>
          <planeGeometry args={[20.8, 44.6]} />
          <meshBasicMaterial map={screen} transparent alphaTest={0.5} />
        </mesh>
      )}
      {/* camera bump, top-left of the back, with two lenses and a flash */}
      <RoundedBox args={[9, 9, 1.4]} radius={1.6} smoothness={2} position={[-5.5, 17.5, -1.4]}>
        <meshStandardMaterial color="#3c3f48" metalness={0.7} roughness={0.4} />
      </RoundedBox>
      {[
        [-7.3, 19.3],
        [-3.7, 15.7],
      ].map(([lx, ly], i) => (
        <group key={i} position={[lx, ly, -2.15]} rotation={[Math.PI / 2, 0, 0]}>
          <mesh>
            <cylinderGeometry args={[1.7, 1.7, 0.5, 20]} />
            <meshStandardMaterial color="#15161a" metalness={0.6} roughness={0.3} />
          </mesh>
          <mesh position={[0, -0.26, 0]}>
            <cylinderGeometry args={[0.9, 0.9, 0.1, 16]} />
            <meshStandardMaterial color="#1d2f6b" metalness={0.9} roughness={0.15} />
          </mesh>
        </group>
      ))}
      <mesh position={[-3.7, 19.3, -2.12]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.7, 0.7, 0.3, 12]} />
        <meshStandardMaterial color="#f4e9c8" emissive="#fff3c4" emissiveIntensity={0.25} />
      </mesh>
      {/* side buttons: power (right), volume pair + mute (left) */}
      <mesh position={[11.1, 4.5, 0]}>
        <boxGeometry args={[0.5, 6.5, 1.3]} />
        <meshStandardMaterial color={BODY} metalness={0.8} roughness={0.3} />
      </mesh>
      {[
        [8.5, 4.6],
        [3.2, 4.6],
        [13, 2.6],
      ].map(([by, bh], i) => (
        <mesh key={i} position={[-11.1, by, 0]}>
          <boxGeometry args={[0.5, bh, 1.3]} />
          <meshStandardMaterial color={BODY} metalness={0.8} roughness={0.3} />
        </mesh>
      ))}
    </group>
  );
};

export default PhoneModel;
