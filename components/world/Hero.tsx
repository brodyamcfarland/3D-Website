import { useFrame } from "@react-three/fiber";
import { useCallback, useMemo, useRef } from "react";
import type { Group } from "three";
import { domePoint, domeSpan, facingIn } from "../../lib/dome";
import { useQuality } from "../../lib/quality";
import { sampleImage, sampleText } from "../../lib/sample";
import Formation from "./Formation";

/** Where it hangs on the sky's dome (degrees): straight ahead as you arrive, low in the sky. */
const PORTRAIT = { bearing: 0, elevation: 22, height: 22 };
/** The name under it, just over the horizon. */
const NAME = { bearing: 0, elevation: 6.8, height: 4 };
/**
 * Far off on the dome each point is only a pixel or two, so they're drawn wider than the gaps between
 * them (they overlap and add up) and turned up, or the whole picture comes out a faint grey.
 */
const SPREAD = 2;
const BRIGHT = { value: 1.7 };
/** The name block's own height as sampled (its two lines and the gap), in its units. */
const NAME_BLOCK = 12.7;

/**
 * The 2-D site's portrait and name, rebuilt out of dust and hung on the sky's dome (lib/dome.ts),
 * ahead of you as you arrive: the portrait big and low in the sky, the name under it near the
 * horizon. Like the stars, they go wherever you go, so they're always there to look up at.
 */
const Hero = () => {
  const { formStep } = useQuality();
  const sky = useRef<Group>(null);
  const portraitH = domeSpan(PORTRAIT.height);
  const portrait = useCallback(() => sampleImage("/world/hero.png", portraitH, formStep), [portraitH, formStep]);
  const title = useCallback(
    () =>
      sampleText(
        [
          { text: "BRODY MCFARLAND", size: 5.2, weight: 800, tracking: -0.01, gap: 2.2 },
          { text: "SOFTWARE ENGINEER", size: 1.35, weight: 600, tracking: 0.42, bright: 0.6 },
        ],
        formStep === 2 ? 1 : 2,
      ),
    [formStep],
  );

  const place = useMemo(() => {
    const p = domePoint(PORTRAIT.bearing, PORTRAIT.elevation);
    const n = domePoint(NAME.bearing, NAME.elevation);
    return { portrait: p, portraitTurn: facingIn(p), name: n, nameTurn: facingIn(n), nameScale: domeSpan(NAME.height) / NAME_BLOCK };
  }, []);
  /** the gap between the portrait's points (scene units), and the name's once it's scaled up */
  const portraitDot = (portraitH / 500) * formStep * SPREAD;
  const nameDot = ((formStep === 2 ? 1 : 2) / 7) * place.nameScale * SPREAD;

  // carried along with the camera, as the sky is
  useFrame(({ camera }) => sky.current?.position.copy(camera.position));

  return (
    <group ref={sky}>
      <group position={place.portrait} quaternion={place.portraitTurn}>
        <Formation sample={portrait} size={portraitDot} reach={0} gain={BRIGHT} />
      </group>
      <group position={place.name} quaternion={place.nameTurn} scale={place.nameScale}>
        <Formation sample={title} size={nameDot} reach={0} gain={BRIGHT} />
      </group>
    </group>
  );
};

export default Hero;
