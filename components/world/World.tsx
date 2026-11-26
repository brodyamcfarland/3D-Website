import { PerformanceMonitor } from "@react-three/drei";
import { Canvas } from "@react-three/fiber";
import { Bloom, EffectComposer, Vignette } from "@react-three/postprocessing";
import { Suspense, useState } from "react";
import { projects } from "../../lib/portfolio";
import { perf } from "../../lib/perf";
import { QualityContext, useQuality } from "../../lib/quality";
import { landmarkById } from "../../lib/world";
import Dust from "./Dust";
import Flames from "./Flames";
import Hero from "./Hero";
import Motes from "./Motes";
import Nebula from "./Nebula";
import Peers from "./Peers";
import Portal from "./Portal";
import Ride from "./Ride";
import Sidewalk from "./Sidewalk";
import Skills from "./Skills";
import Sky from "./Sky";
import Station from "./Station";

const CAMERA = { position: [0, -2, 100] as [number, number, number], near: 0.1, far: 2000, fov: 70 };

/** Bloom and the site's vignette. Desktop only — phones get the raw frame. */
const Effects = () => (
  <EffectComposer multisampling={0} enableNormalPass={false}>
    <Bloom mipmapBlur luminanceThreshold={0.55} luminanceSmoothing={0.25} intensity={1.1} radius={0.7} />
    <Vignette offset={0.22} darkness={0.78} />
  </EffectComposer>
);

/**
 * The whole world in one canvas: the sky, the dust, the starry plaza you skate round past every
 * project, you and the room.
 * Nothing here is keyed or torn down during a visit; the overlay above is plain DOM.
 */
const World = () => {
  const q = useQuality();
  const maxDpr = Math.min(q.dpr[1], typeof window === "undefined" ? 1 : window.devicePixelRatio || 1);
  const [dpr, setDpr] = useState(maxDpr);
  // if the frame rate keeps sagging even at the lowest resolution, the bloom pass goes too
  const [degraded, setDegraded] = useState(false);
  const post = q.post && !degraded;
  return (
    <Canvas
      dpr={dpr}
      camera={CAMERA}
      gl={{ antialias: !post && q.tier === "high", powerPreference: "high-performance", stencil: false }}
      performance={{ min: 0.5 }}
      className="!absolute inset-0"
    >
      <QualityContext.Provider value={q}>
        <PerformanceMonitor
          factor={1}
          flipflops={3}
          onChange={({ factor }) => {
            setDpr(Math.round((q.dpr[0] + (maxDpr - q.dpr[0]) * factor) * 4) / 4);
            // and the particle layers thin out with it (see lib/perf.ts)
            perf.level = 0.45 + 0.55 * factor;
          }}
          onFallback={() => {
            setDpr(q.dpr[0]);
            setDegraded(true);
            perf.level = 0.35;
          }}
        />
        <color attach="background" args={["#070708"]} />
        {/* cool sky light from above, near-black bounce from the void, one key light for the facets */}
        <hemisphereLight args={["#b4d2ff", "#0b0b10", 1.1]} />
        <directionalLight position={[120, 200, 90]} intensity={2.2} color="#e6ecff" />
        <Sky />
        <Nebula />
        <Dust />
        <Motes />
        <Flames />
        <Hero />
        <Sidewalk />
        {projects.map((p, i) => (
          <Suspense key={p.id} fallback={null}>
            <Station project={p} landmark={landmarkById(p.id)!} index={i} />
          </Suspense>
        ))}
        <Suspense fallback={null}>
          <Skills />
        </Suspense>
        <Portal landmark={landmarkById("contact")!} color="#5b9cff" radius={11} lines={[{ text: "Contact", size: 3.4, weight: 800, tracking: -0.02 }]} />
        <Portal
          landmark={landmarkById("exit")!}
          color="#e5e7eb"
          radius={8}
          lines={[
            { text: "EXIT", size: 0.8, weight: 600, tracking: 0.3, gap: 0.8, bright: 0.55 },
            { text: "2-D site", size: 2.5, weight: 800, tracking: -0.02 },
          ]}
        />
        <Ride />
        <Peers />
        {post && <Effects />}
      </QualityContext.Provider>
    </Canvas>
  );
};

export default World;
