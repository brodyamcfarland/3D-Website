import { Html } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import { TbHandFinger } from "react-icons/tb";
import { Group } from "three";
import { getPrompt, usePrompt } from "../lib/interact";
import { useQuality } from "../lib/quality";

/** "Press E to …" label floating in the scene above the thing you can use. */
const PromptLabel = () => {
  const prompt = usePrompt();
  const { isTouch } = useQuality();
  const anchor = useRef<Group>(null);
  // the anchor can move without a render (see setPrompt), so follow it here
  useFrame(() => {
    const p = getPrompt();
    if (p && anchor.current) anchor.current.position.copy(p.anchor);
  });
  if (!prompt) return null;
  return (
    <group ref={anchor} position={prompt.anchor}>
      <Html center zIndexRange={[5, 0]} style={{ pointerEvents: "none" }}>
        <div className="w-max max-w-[13rem] rounded-xl border border-[#4ec2e2]/50 bg-black/75 px-3 py-1.5 text-center text-sm tracking-wide text-white backdrop-blur-md md:max-w-none md:whitespace-nowrap md:text-base">
          {isTouch ? (
            <>
              Tap{" "}
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-white/20 bg-white/10 align-middle text-[#4ec2e2]">
                <TbHandFinger size={14} />
              </span>{" "}
              to {prompt.text}
            </>
          ) : (
            <>
              Press <kbd className="rounded bg-white/15 px-1.5 font-semibold">E</kbd> to {prompt.text}
            </>
          )}
        </div>
      </Html>
    </group>
  );
};

export default PromptLabel;
