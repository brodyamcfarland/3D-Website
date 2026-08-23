import { Center, Text3D } from "@react-three/drei";
import { useQuality } from "../lib/quality";

interface Props {
  children: string;
  position: [number, number, number];
  rotation?: [number, number, number];
  size?: number;
}

/** Centered 3D text; tessellation drops on low-end devices. */
const Label = ({ children, position, rotation = [0, 0, 0], size = 10 }: Props) => {
  const q = useQuality();
  return (
    <Center position={position} rotation={rotation}>
      <Text3D font="/3dFonts/Roboto.json" size={size} height={size * 0.25} curveSegments={q.tier === "low" ? 3 : 8}>
        {children}
        <meshNormalMaterial />
      </Text3D>
    </Center>
  );
};

export default Label;
