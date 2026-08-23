import { useBox, useCylinder } from "@react-three/cannon";
import { useTexture } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef, useState } from "react";
import { BackSide, Euler, Group, PointLight, Quaternion, Vector3 } from "three";
import { registerInteractable } from "../lib/interact";
import { isAsleep, isNight, sleep } from "../lib/daynight";
import { player } from "../lib/player";
import { completeQuest } from "../lib/quests";
import { DOOR_X, HALF, WALL_H } from "./Room";

/**
 * Bedroom furniture along the near wall (+z), to the left of the entry door:
 * door → mini fridge → cylindrical side table → bed running along the wall.
 * 1 unit ≈ 5.5 cm (eye height 29 ≈ 1.6 m).
 */
const WALL_Z = HALF; // near wall plane

// ---------- mini fridge (black, hip height, door opens with E when you stand near it) ----------
const FRIDGE: [number, number, number] = [11, 18, 11]; // w, h, d — 18 ≈ 1 m
const FRIDGE_X = DOOR_X - 14 - FRIDGE[0] / 2 - 2; // door is 25 wide; leave a small gap
const FRIDGE_Z = WALL_Z - FRIDGE[2] / 2 - 1;
const USE_DIST = 30;
const DOOR_OPEN = -1.9; // radians, hinge on the right edge, swings toward the room
const black = "#151517";
const steel = "#c9c9c9";

type DrinkKind = "spicy" | "beer";
interface DrinkSlot {
  kind: DrinkKind;
  /** fridge-local position of the drink's base (x across, y up from the floor, z toward the room is -z) */
  pos: [number, number, number];
}
const SHELF_YS = [3.2, 8.4, 13.2]; // shelf tops, from the fridge floor
const DRINK_XS = [-3.3, -1.1, 1.1, 3.3];
const DRINKS: DrinkSlot[] = SHELF_YS.flatMap((y, row) =>
  DRINK_XS.map((x, col): DrinkSlot => ({ kind: (row + col) % 2 === 0 ? "spicy" : "beer", pos: [x, y, -1.5 + (row === 1 ? 0.6 : 0)] })),
);

// slim white sparkling-water can with a teal band
const SpicyCan = () => (
  <group position={[0, 1.55, 0]}>
    {/* rolled rim at the top edge */}
    <mesh position={[0, 1.55, 0]} rotation={[Math.PI / 2, 0, 0]}>
      <torusGeometry args={[0.7, 0.06, 8, 24]} />
      <meshStandardMaterial color="#cfcfcf" metalness={0.9} roughness={0.2} />
    </mesh>
    <mesh>
      <cylinderGeometry args={[0.7, 0.7, 3.1, 14]} />
      <meshStandardMaterial color="#f4f6f4" metalness={0.6} roughness={0.3} />
    </mesh>
    <mesh position={[0, 0.3, 0]}>
      <cylinderGeometry args={[0.71, 0.71, 0.9, 14]} />
      <meshStandardMaterial color="#2bb5a0" metalness={0.4} roughness={0.4} />
    </mesh>
    <mesh position={[0, 1.61, 0]}>
      <cylinderGeometry args={[0.64, 0.64, 0.12, 14]} />
      <meshStandardMaterial color="#8f8f92" metalness={0.9} roughness={0.35} />
    </mesh>
    {/* pull tab: hollow ring on a rivet */}
    <mesh position={[0, 1.64, -0.18]} rotation={[Math.PI / 2, 0, 0]}>
      <torusGeometry args={[0.26, 0.05, 8, 20]} />
      <meshStandardMaterial color="#d9d9d9" metalness={0.9} roughness={0.25} />
    </mesh>
    <mesh position={[0, 1.64, 0.12]}>
      <cylinderGeometry args={[0.08, 0.08, 0.12, 8]} />
      <meshStandardMaterial color="#bfbfbf" metalness={0.9} roughness={0.3} />
    </mesh>
  </group>
);

// gold beer can with a red band
const BeerCan = () => (
  <group position={[0, 1.4, 0]}>
    {/* rolled rim at the top edge */}
    <mesh position={[0, 1.4, 0]} rotation={[Math.PI / 2, 0, 0]}>
      <torusGeometry args={[0.8, 0.07, 8, 24]} />
      <meshStandardMaterial color="#cfcfcf" metalness={0.9} roughness={0.2} />
    </mesh>
    <mesh>
      <cylinderGeometry args={[0.8, 0.8, 2.8, 14]} />
      <meshStandardMaterial color="#d4af37" metalness={0.6} roughness={0.3} />
    </mesh>
    <mesh position={[0, 0.5, 0]}>
      <cylinderGeometry args={[0.81, 0.81, 0.9, 14]} />
      <meshStandardMaterial color="#b3261e" metalness={0.4} roughness={0.4} />
    </mesh>
    <mesh position={[0, 1.46, 0]}>
      <cylinderGeometry args={[0.74, 0.74, 0.12, 14]} />
      <meshStandardMaterial color="#8f8f92" metalness={0.9} roughness={0.35} />
    </mesh>
    {/* pull tab: hollow ring on a rivet */}
    <mesh position={[0, 1.5, -0.18]} rotation={[Math.PI / 2, 0, 0]}>
      <torusGeometry args={[0.26, 0.05, 8, 20]} />
      <meshStandardMaterial color="#d9d9d9" metalness={0.9} roughness={0.25} />
    </mesh>
    <mesh position={[0, 1.5, 0.12]}>
      <cylinderGeometry args={[0.08, 0.08, 0.12, 8]} />
      <meshStandardMaterial color="#bfbfbf" metalness={0.9} roughness={0.3} />
    </mesh>
  </group>
);

/** Round logo sticker cut from one of the skill textures (each texture holds the logo twice side by side). */
const STICKERS: { id: string; x: number; y: number; r: number; rot: number }[] = [
  { id: "react", x: -2.6, y: 12.5, r: 1.6, rot: 0.2 },
  { id: "typescript", x: 2.2, y: 10.8, r: 1.4, rot: -0.35 },
  { id: "threejs", x: -1.2, y: 8.2, r: 1.5, rot: 0.5 },
  { id: "nextjs", x: 2.8, y: 6.2, r: 1.2, rot: -0.1 },
];
const Sticker = ({ id, x, y, r, rot }: (typeof STICKERS)[number]) => {
  const tex = useTexture(`/textures/skills/${id}.png`, (t) => {
    t.repeat.set(0.5, 1); // show only the first logo
    t.offset.set(0, 0);
  });
  return (
    <group position={[x, y, -1.06]} rotation={[0, Math.PI, rot]}>
      <mesh position={[0, 0, -0.01]}>
        <circleGeometry args={[r + 0.18, 28]} />
        <meshStandardMaterial color="#f4f4f2" roughness={0.7} />
      </mesh>
      <mesh>
        <circleGeometry args={[r, 28]} />
        <meshStandardMaterial map={tex} roughness={0.7} />
      </mesh>
    </group>
  );
};

const MiniFridge = () => {
  useBox(() => ({ type: "Static", position: [FRIDGE_X, FRIDGE[1] / 2, FRIDGE_Z], args: FRIDGE }));
  const [w, h, d] = FRIDGE;
  const door = useRef<Group>(null);
  const open = useRef(false);
  const light = useRef<PointLight>(null);
  const get = useThree((s) => s.get);
  const [taken, setTaken] = useState<boolean[]>(() => DRINKS.map(() => false));
  const aimed = useRef<number>(-1); // index of the drink under the crosshair

  const drinkWorld = (i: number) => new Vector3(FRIDGE_X + DRINKS[i].pos[0], DRINKS[i].pos[1] + 1.4, FRIDGE_Z + DRINKS[i].pos[2]);

  useEffect(() => {
    const unDoor = registerInteractable({
      id: "fridge",
      position: new Vector3(FRIDGE_X, 0, FRIDGE_Z),
      radius: USE_DIST,
      // once the door is open the drinks take over the prompt when you look at one
      label: () => (open.current ? (aimed.current >= 0 ? null : "close the fridge") : "open the fridge"),
      anchor: () => new Vector3(FRIDGE_X, FRIDGE[1] + 4, FRIDGE_Z - 4),
      onUse: () => {
        open.current = !open.current;
      },
    });
    const unDrink = registerInteractable({
      id: "drink",
      position: new Vector3(FRIDGE_X, 0, FRIDGE_Z - 4),
      radius: USE_DIST - 4,
      label: () => {
        const i = aimed.current;
        if (!open.current || i < 0 || player.held || player.action) return null;
        return DRINKS[i].kind === "beer" ? "grab the beer" : "grab the spicy water";
      },
      anchor: () => (aimed.current >= 0 ? drinkWorld(aimed.current).add(new Vector3(0, 2.6, 0)) : new Vector3(FRIDGE_X, FRIDGE[1], FRIDGE_Z)),
      onUse: () => {
        const i = aimed.current;
        if (i < 0 || taken[i]) return;
        player.held = DRINKS[i].kind;
        setTaken((t) => t.map((v, j) => (j === i ? true : v)));
      },
    });
    return () => {
      unDoor();
      unDrink();
    };
  }, [taken]);

  useFrame((_, dt) => {
    if (door.current) {
      const target = open.current ? DOOR_OPEN : 0;
      door.current.rotation.y += (target - door.current.rotation.y) * Math.min(1, dt * 8);
    }
    if (light.current) light.current.intensity += ((open.current ? 40 : 0) - light.current.intensity) * Math.min(1, dt * 8);
    // which drink is under the crosshair? nearest untaken drink to the camera ray, within a small tolerance
    aimed.current = -1;
    if (open.current) {
      const { camera, raycaster } = get();
      raycaster.setFromCamera({ x: 0, y: 0 } as never, camera);
      let best = 2.2;
      DRINKS.forEach((_, i) => {
        if (taken[i]) return;
        const dist = raycaster.ray.distanceToPoint(drinkWorld(i));
        if (dist < best) {
          best = dist;
          aimed.current = i;
        }
      });
    }
  });

  return (
    <group position={[FRIDGE_X, 0, FRIDGE_Z]}>
      {/* cabinet: five panels — back, sides, top, bottom — open toward the room (-z) */}
      {(() => {
        const t = 0.8; // panel thickness
        const depth = d; // full depth so the door sits flush on the front edge
        const zc = 0;
        const shell = <meshStandardMaterial color={black} metalness={0.4} roughness={0.45} />;
        return (
          <>
            <mesh position={[0, h / 2, d / 2 - t / 2]}>
              <boxGeometry args={[w, h, t]} />
              {shell}
            </mesh>
            {[-1, 1].map((sx) => (
              <mesh key={sx} position={[sx * (w / 2 - t / 2), h / 2, zc]}>
                <boxGeometry args={[t, h, depth]} />
                {shell}
              </mesh>
            ))}
            <mesh position={[0, h - t / 2, zc]}>
              <boxGeometry args={[w, t, depth]} />
              {shell}
            </mesh>
            <mesh position={[0, t / 2, zc]}>
              <boxGeometry args={[w, t, depth]} />
              {shell}
            </mesh>
          </>
        );
      })()}
      {/* interior cavity: bright white liner */}
      <mesh position={[0, h / 2, 0.6]}>
        <boxGeometry args={[w - 1.7, h - 1.7, d - 2.6]} />
        <meshStandardMaterial color="#eef1f4" roughness={0.8} side={BackSide} />
      </mesh>
      {/* wire shelves */}
      {SHELF_YS.map((y, i) => (
        <group key={i} position={[0, y, 0.6]}>
          <mesh>
            <boxGeometry args={[w - 1.8, 0.2, d - 3]} />
            <meshStandardMaterial color="#d9dde2" metalness={0.6} roughness={0.3} />
          </mesh>
          {[-2.6, -1.3, 0, 1.3, 2.6].map((z) => (
            <mesh key={z} position={[0, 0.15, z]}>
              <boxGeometry args={[w - 1.8, 0.12, 0.12]} />
              <meshStandardMaterial color="#f4f6f8" metalness={0.7} roughness={0.25} />
            </mesh>
          ))}
        </group>
      ))}
      {/* drinks, one per slot; a grabbed one disappears */}
      {DRINKS.map((drink, i) =>
        taken[i] ? null : (
          <group key={i} position={[drink.pos[0], drink.pos[1], drink.pos[2] + 0.6]}>
            {drink.kind === "spicy" ? <SpicyCan /> : <BeerCan />}
          </group>
        ),
      )}
      {/* interior light: a glowing strip at the top plus a point light that comes on with the door */}
      <mesh position={[0, h - 1.2, -d / 2 + 2.2]}>
        <boxGeometry args={[w - 3, 0.4, 1.2]} />
        <meshStandardMaterial color="#ffffff" emissive="#eaf4ff" emissiveIntensity={1.5} />
      </mesh>
      <pointLight ref={light} position={[0, h - 2.5, -d / 2 + 3]} intensity={0} color="#eaf4ff" decay={1.5} distance={40} />
      {/* hinges: two steel barrels on the right edge, straddling door and cabinet */}
      {[4, h - 4].map((y) => (
        <mesh key={y} position={[w / 2 + 0.35, y, -d / 2 + 0.1]}>
          <cylinderGeometry args={[0.45, 0.45, 3, 10]} />
          <meshStandardMaterial color={steel} metalness={0.85} roughness={0.3} />
        </mesh>
      ))}
      {/* door, hinged on the right edge (+x) */}
      <group ref={door} position={[w / 2, 0, -d / 2]}>
        <mesh position={[-w / 2, h / 2, -0.5]}>
          <boxGeometry args={[w, h, 1]} />
          <meshStandardMaterial color={black} metalness={0.45} roughness={0.4} />
        </mesh>
        <mesh position={[-w + 1.4, h / 2 + 1, -1.6]}>
          <boxGeometry args={[0.7, 7, 0.7]} />
          <meshStandardMaterial color={steel} metalness={0.8} roughness={0.3} />
        </mesh>
        {/* stickers on the door front */}
        <group position={[-w / 2, 0, 0]}>
          {STICKERS.map((st) => (
            <Sticker key={st.id} {...st} />
          ))}
        </group>
        {[4, 9, 14].map((y, i) => (
          <mesh key={i} position={[-w / 2, y, 0.8]}>
            <boxGeometry args={[w - 2, 0.3, 1.6]} />
            <meshStandardMaterial color="#e6e9ec" roughness={0.6} />
          </mesh>
        ))}
      </group>
    </group>
  );
};

// ---------- queen bed in the left corner (headboard on the near wall, side against the left wall) ----------
const BED_W = 40; // along x (king-ish width)
const BED_L = 54; // along z, into the room
const FRAME_H = 9; // tall platform frame that houses the drawers
const MATTRESS_H = 6;
const BED_X = -HALF + BED_W / 2 + 1.5;
const BED_Z = WALL_Z - BED_L / 2 - 1;

// ---------- cylindrical side table (black), beside the bed ----------
const TABLE_R = 6;
const TABLE_H = 13;
const TABLE_X = BED_X + BED_W / 2 + 2 + TABLE_R;
const TABLE_Z = WALL_Z - TABLE_R - 2;

const SideTable = () => {
  useCylinder(() => ({
    type: "Static",
    position: [TABLE_X, TABLE_H / 2, TABLE_Z],
    args: [TABLE_R, TABLE_R, TABLE_H, 16],
  }));
  return (
    <group position={[TABLE_X, 0, TABLE_Z]}>
      <mesh position={[0, TABLE_H / 2, 0]} castShadow>
        <cylinderGeometry args={[TABLE_R, TABLE_R, TABLE_H, 24]} />
        <meshStandardMaterial color="#141416" roughness={0.5} metalness={0.2} />
      </mesh>
      <mesh position={[0, TABLE_H + 0.3, 0]}>
        <cylinderGeometry args={[TABLE_R + 0.4, TABLE_R + 0.4, 0.6, 24]} />
        <meshStandardMaterial color="#1c1c1f" roughness={0.4} metalness={0.2} />
      </mesh>
    </group>
  );
};

// ---------- bed: platform frame with two drawers on the room side, black cover, green throw, 4 grey pillows ----------
const Bed = () => {
  const totalH = FRAME_H + MATTRESS_H;
  useEffect(
    () =>
      registerInteractable({
        id: "bed",
        position: new Vector3(BED_X + BED_W / 2 + 6, 0, BED_Z),
        radius: 34,
        anchor: () => new Vector3(BED_X, totalH + 10, BED_Z - 6),
        label: () => (player.action || isAsleep() ? null : isNight() ? "go to sleep (wake up to daytime)" : "go to sleep (wake up at night)"),
        onUse: () => {
          sleep().then(() => completeQuest("sleep"));
        },
      }),
    [totalH],
  );
  useBox(() => ({
    type: "Static",
    position: [BED_X, totalH / 2, BED_Z],
    args: [BED_W, totalH, BED_L],
  }));
  const sideX = BED_W / 2 + 0.5; // the +x side faces the room (the -x side is against the wall)
  const drawerL = BED_L / 2 - 4;
  const pillowW = BED_W / 2 - 3;
  return (
    <group position={[BED_X, 0, BED_Z]}>
      {/* platform frame */}
      <mesh position={[0, FRAME_H / 2, 0]} castShadow>
        <boxGeometry args={[BED_W + 1, FRAME_H, BED_L + 1]} />
        <meshStandardMaterial color="#2a2a2d" roughness={0.6} />
      </mesh>
      {/* two drawers along the room-facing side, with slim pulls */}
      {[-BED_L / 4, BED_L / 4].map((dz, i) => (
        <group key={i} position={[sideX + 0.05, FRAME_H / 2, dz]}>
          <mesh rotation={[0, Math.PI / 2, 0]}>
            <boxGeometry args={[drawerL, FRAME_H - 2.5, 0.4]} />
            <meshStandardMaterial color="#1d1d20" roughness={0.55} />
          </mesh>
          <mesh position={[0.5, 0, 0]} rotation={[0, Math.PI / 2, 0]}>
            <boxGeometry args={[drawerL * 0.4, 0.5, 0.6]} />
            <meshStandardMaterial color="#b9b9bd" metalness={0.8} roughness={0.3} />
          </mesh>
        </group>
      ))}
      {/* headboard against the near wall (+z) */}
      <mesh position={[0, FRAME_H + 9, BED_L / 2 - 0.6]}>
        <boxGeometry args={[BED_W + 1, 20, 1.4]} />
        <meshStandardMaterial color="#2a2a2d" roughness={0.6} />
      </mesh>
      {/* mattress */}
      <mesh position={[0, FRAME_H + MATTRESS_H / 2, 0]}>
        <boxGeometry args={[BED_W, MATTRESS_H, BED_L]} />
        <meshStandardMaterial color="#e8e4dc" roughness={0.9} />
      </mesh>
      {/* black comforter: covers the bed from below the pillows to the foot and drapes over the left, right and foot sides */}
      {(() => {
        const coverL = BED_L - 16; // from just below the pillows to the foot edge
        const coverZ = -BED_L / 2 + coverL / 2; // centred on the foot half of the bed
        const topY = FRAME_H + MATTRESS_H + 0.7;
        const drop = MATTRESS_H + 1.5; // how far the sides hang down
        const black = <meshStandardMaterial color="#101012" roughness={0.95} />;
        return (
          <group>
            <mesh position={[0, topY, coverZ]}>
              <boxGeometry args={[BED_W + 1.6, 1.4, coverL]} />
              {black}
            </mesh>
            {/* left + right drapes */}
            {[-1, 1].map((s) => (
              <mesh key={s} position={[s * (BED_W / 2 + 0.8), topY - drop / 2 + 0.7, coverZ]}>
                <boxGeometry args={[0.8, drop, coverL]} />
                {black}
              </mesh>
            ))}
            {/* foot drape */}
            <mesh position={[0, topY - drop / 2 + 0.7, -BED_L / 2 - 0.4]}>
              <boxGeometry args={[BED_W + 1.6, drop, 0.8]} />
              {black}
            </mesh>
          </group>
        );
      })()}
      {/* dark green throw blanket folded across the foot */}
      <mesh position={[0, FRAME_H + MATTRESS_H + 1.9, -BED_L / 2 + 8]}>
        <boxGeometry args={[BED_W + 1, 1.2, 12]} />
        <meshStandardMaterial color="#1f4d36" roughness={0.95} />
      </mesh>
      {/* four light-grey pillows: a pair lying against the headboard with a second pair stacked on top */}
      {[0, 1].map((layer) =>
        [-BED_W / 4, BED_W / 4].map((px, col) => (
          <mesh
            key={`${layer}-${col}`}
            position={[px, FRAME_H + MATTRESS_H + 1.6 + layer * 3.1, BED_L / 2 - 6.5 - layer * 0.6]}
            rotation={[-0.12 - layer * 0.06, 0, 0]}
          >
            <boxGeometry args={[pillowW, 3.2, 11]} />
            <meshStandardMaterial color="#c9cbcf" roughness={0.9} />
          </mesh>
        )),
      )}
    </group>
  );
};

// ---------- doggy ramp along the foot of the bed (grey frame, dark grey carpet) ----------
// Runs sideways, parallel to the foot edge, with its top against the wall (rising toward -x).
const RAMP_W = 11;
const RAMP_RUN = 30; // horizontal length along x
const RAMP_RISE = FRAME_H + MATTRESS_H; // up to the top of the mattress
const RAMP_T = 1.6;
const RAMP_HI_X = BED_X - BED_W / 2; // high end at the wall-side corner of the foot
const RAMP_Z = BED_Z - BED_L / 2 - RAMP_W / 2 - 1; // just past the foot edge

const DogRamp = () => {
  const len = Math.hypot(RAMP_RUN, RAMP_RISE);
  const angle = Math.atan2(RAMP_RISE, RAMP_RUN);
  const mid: [number, number, number] = [RAMP_HI_X + RAMP_RUN / 2, RAMP_RISE / 2, RAMP_Z];
  // slope about the z axis: rising toward -x
  const quat = new Quaternion().setFromEuler(new Euler(0, 0, -angle));
  useBox(() => ({
    type: "Static",
    position: [mid[0], mid[1] - RAMP_T / 2, mid[2]],
    quaternion: [quat.x, quat.y, quat.z, quat.w],
    args: [len, RAMP_T, RAMP_W],
  }));
  const grey = <meshStandardMaterial color="#8a8c90" roughness={0.7} />;
  return (
    <group>
      <group position={mid} rotation={[0, 0, -angle]}>
        <mesh position={[0, -RAMP_T / 2, 0]}>
          <boxGeometry args={[len, RAMP_T, RAMP_W]} />
          {grey}
        </mesh>
        {/* carpet runner on top */}
        <mesh position={[0, 0.2, 0]}>
          <boxGeometry args={[len - 1, 0.4, RAMP_W - 1.6]} />
          <meshStandardMaterial color="#3a3b3f" roughness={1} />
        </mesh>
        {/* low side rails */}
        {[-1, 1].map((s) => (
          <mesh key={s} position={[0, 0.8, s * (RAMP_W / 2 - 0.5)]}>
            <boxGeometry args={[len, 1.6, 1]} />
            {grey}
          </mesh>
        ))}
      </group>
      {/* support legs under the high end */}
      {[-1, 1].map((s) => (
        <mesh key={s} position={[RAMP_HI_X + 4, (RAMP_RISE - RAMP_T) / 2 - 1, RAMP_Z + s * (RAMP_W / 2 - 1.2)]}>
          <boxGeometry args={[1.4, RAMP_RISE - RAMP_T - 2, 1.4]} />
          {grey}
        </mesh>
      ))}
    </group>
  );
};

// ---------- ceiling HVAC vent above the bed ----------
const Vent = () => {
  const w = 14,
    d = 8,
    louvers = 6;
  return (
    <group position={[BED_X, WALL_H - 0.3, WALL_Z - 10]}>
      {/* frame */}
      <mesh>
        <boxGeometry args={[w, 0.6, d]} />
        <meshStandardMaterial color="#f4f4f2" roughness={0.6} metalness={0.1} />
      </mesh>
      {/* dark recess */}
      <mesh position={[0, 0.1, 0]}>
        <boxGeometry args={[w - 2, 0.5, d - 2]} />
        <meshStandardMaterial color="#2a2a2c" roughness={0.9} />
      </mesh>
      {/* angled louvers running the long way */}
      {Array.from({ length: louvers }, (_, i) => (
        <mesh key={i} position={[0, -0.2, -d / 2 + 1 + (i * (d - 2)) / (louvers - 1)]} rotation={[0.6, 0, 0]}>
          <boxGeometry args={[w - 2.4, 0.15, 1.3]} />
          <meshStandardMaterial color="#e8e8e6" roughness={0.5} metalness={0.2} />
        </mesh>
      ))}
    </group>
  );
};

const Furniture = () => (
  <>
    <MiniFridge />
    <SideTable />
    <Bed />
    <DogRamp />
    <Vent />
  </>
);

export default Furniture;
