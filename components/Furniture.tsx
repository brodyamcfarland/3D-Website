import { useBox, useCylinder } from "@react-three/cannon";
import { useTexture } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { RefObject, useEffect, useMemo, useRef, useState } from "react";
import { BackSide, Euler, ExtrudeGeometry, Group, Mesh, PointLight, Quaternion, Shape, Vector2, Vector3 } from "three";
import { registerInteractable } from "../lib/interact";
import { isAsleep, isNight, sleep } from "../lib/daynight";
import { getViewing, player, setViewing } from "../lib/player";
import { completeQuest, questAvailable, useQuests } from "../lib/quests";
import { fetchNames, getKnownName, getKnownSkin, useProfile } from "../lib/profile";
import { playSfx } from "../lib/sfx";
import { bump } from "../lib/stats";
import { boardTexture, getStrokes, loadBoard, setBoardQuests, pickColor, setHighlight, subscribeRepaint } from "../lib/whiteboard";
import { timeAgo } from "../lib/timeAgo";
import { playerPos } from "../lib/input";
import { AvatarFigure, NamePlate } from "./avatarPieces";
import { BOARD_H, BOARD_W, ERASER, ERASER_SIZE, MARKER_SIZE, MARKERS, mostlyErasedIds } from "../lib/whiteboardShared";
import { DOOR_X, FRIDGE_X, HALF, WALL_H } from "../lib/bedroom";

/**
 * Bedroom furniture along the near wall (+z), to the left of the entry door:
 * door → mini fridge → cylindrical side table → bed running along the wall.
 * 1 unit ≈ 5.5 cm (eye height 29 ≈ 1.6 m).
 */
const WALL_Z = HALF; // near wall plane

// ---------- mini fridge (black, hip height, door opens with E when you stand near it) ----------
const FRIDGE: [number, number, number] = [11, 18, 11]; // w, h, d — 18 ≈ 1 m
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
  // the liner, shelves and twelve cans are ~100 draw calls nobody can see with the door shut
  const inside = useRef<Group>(null);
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
      label: () => (!questAvailable("drink") ? null : open.current ? (aimed.current >= 0 ? null : "close the fridge") : "open the fridge"),
      anchor: () => new Vector3(FRIDGE_X, FRIDGE[1] + 4, FRIDGE_Z - 4),
      onUse: () => {
        open.current = !open.current;
        playSfx("fridge");
        if (open.current) bump("fridgeOpens");
      },
    });
    const unDrink = registerInteractable({
      id: "drink",
      position: new Vector3(FRIDGE_X, 0, FRIDGE_Z - 4),
      radius: USE_DIST - 4,
      label: () => {
        const i = aimed.current;
        if (!open.current || i < 0 || player.held || player.action || !questAvailable("drink")) return null;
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
      if (inside.current) inside.current.visible = open.current || door.current.rotation.y < -0.01;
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
      <group ref={inside} visible={false}>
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
      </group>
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
export const TABLE_H = 13;
export const TABLE_X = BED_X + BED_W / 2 + 2 + TABLE_R;
export const TABLE_Z = WALL_Z - TABLE_R - 2;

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
  const bodyRef = useRef<Group>(null);
  const looking = useRef(false);
  const get = useThree((s) => s.get);
  useFrame(() => {
    // the sleep prompt requires the crosshair to actually be on the bed
    if (!bodyRef.current) return;
    if (Math.hypot(playerPos.x - (BED_X + BED_W / 2), playerPos.z - BED_Z) > 30) {
      looking.current = false; // too far for the prompt — skip the raycast entirely
      return;
    }
    const { raycaster, camera } = get();
    raycaster.setFromCamera(rayCentre, camera);
    looking.current = raycaster.intersectObject(bodyRef.current, true).length > 0;
  });
  useEffect(
    () =>
      registerInteractable({
        id: "bed",
        position: new Vector3(BED_X + BED_W / 2 + 6, 0, BED_Z),
        radius: 15, // right up against the bed
        anchor: () => new Vector3(BED_X, totalH + 10, BED_Z - 6),
        label: () =>
          player.action || isAsleep() || !looking.current || !questAvailable("sleep")
            ? null
            : isNight()
              ? "go to sleep (wake up to daytime)"
              : "go to sleep (wake up at night)",
        onUse: () => {
          bump("sleeps");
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
    <group ref={bodyRef} position={[BED_X, 0, BED_Z]}>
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

// ---------- skateboard rack on the left wall (-x), above the bed ----------
// One horizontal steel mount across the wall: three decks hang vertically off it, side by side,
// grip side (black) to the wall, popsicle nose and tail kicking back toward it.
const DECK_L = 15; // tip to tip (a 32" deck at 1u ≈ 5.5 cm)
const DECK_W = 4.2;
const DECK_T = 0.7;
const GRIP_T = 0.12;
const KICK = 0.42; // radians the nose / tail lift off the deck plane
const DECK_GAP = 8.5; // centre-to-centre spacing along the wall
const DECK_Y = 37; // centre height: clear of the 28-high headboard, under the crown
const DECK_COLORS = ["#4ec2e2", "#d97757", "#efe7db"];
const DECK_X = 3.4; // deck face out from the wall
const RACK_Z = BED_Z; // centred on the bed below
const MID = 8; // flat middle; the two kicked ends make up the rest of DECK_L
const END = 3.8;
const HINGE = MID / 2 - 0.3; // ends overlap the middle slightly so the bend has no gap

/** Popsicle end: straight sides tapering into a half-round tip. `dir` runs it up (nose) or down (tail). */
const endShape = (dir: 1 | -1) => {
  const tip = DECK_W * 0.86,
    r = tip / 2;
  const s = new Shape();
  s.moveTo(-DECK_W / 2, 0);
  s.lineTo(-tip / 2, dir * (END - r));
  s.absarc(0, dir * (END - r), r, Math.PI, 0, dir === 1);
  s.lineTo(DECK_W / 2, 0);
  s.closePath();
  return s;
};
const extrude = (dir: 1 | -1, depth: number) => new ExtrudeGeometry(endShape(dir), { depth, bevelEnabled: false, curveSegments: 10 });
// one geometry each, shared by all three decks
const END_GEO = { 1: extrude(1, DECK_T), [-1]: extrude(-1, DECK_T) };
const END_GRIP_GEO = { 1: extrude(1, GRIP_T), [-1]: extrude(-1, GRIP_T) };

const steelMat = <meshStandardMaterial color="#2b2c30" roughness={0.45} metalness={0.7} />;
const gripMat = <meshStandardMaterial color="#141416" roughness={1} />;

/** A deck stood on its tail, underside (graphic) facing the room, grip against the wall. */
const Deck = ({ z, color }: { z: number; color: string }) => {
  const deckMat = <meshStandardMaterial color={color} roughness={0.45} />;
  return (
    <group position={[DECK_X, DECK_Y, z]}>
      {/* flat middle */}
      <mesh castShadow>
        <boxGeometry args={[DECK_T, MID, DECK_W]} />
        {deckMat}
      </mesh>
      <mesh position={[-DECK_T / 2 - GRIP_T / 2 - 0.02, 0, 0]}>
        <boxGeometry args={[GRIP_T, MID, DECK_W]} />
        {gripMat}
      </mesh>
      {/* nose (up) and tail (down), hinged off the middle and kicked back toward the wall */}
      {([1, -1] as const).map((s) => (
        <group key={s} position={[0, s * HINGE, 0]} rotation={[0, 0, s * KICK]}>
          <mesh position={[-DECK_T / 2, 0, 0]} rotation={[0, Math.PI / 2, 0]} geometry={END_GEO[s]} castShadow>
            {deckMat}
          </mesh>
          <mesh position={[-DECK_T / 2 - GRIP_T - 0.02, 0, 0]} rotation={[0, Math.PI / 2, 0]} geometry={END_GRIP_GEO[s]}>
            {gripMat}
          </mesh>
        </group>
      ))}
    </group>
  );
};

const DeckBody = ({ z }: { z: number }) => {
  useBox(() => ({ type: "Static", position: [-HALF + DECK_X - 0.6, DECK_Y, RACK_Z + z], args: [DECK_T + 2.4, DECK_L, DECK_W] }));
  return null;
};

const RAIL_SPAN = DECK_GAP * 2 + DECK_W + 6; // rail runs a little past the outer decks
const CLIP_Y = DECK_Y + MID / 2 - 1.6; // the single horizontal run, up at the noses
const GRIP_FACE = DECK_X - DECK_T / 2 - GRIP_T - 0.02; // back of the deck: where the grip tape sits
const ARM = GRIP_FACE - 0.05; // brackets stop just shy of the grip instead of running through the deck

const SkateRack = () => (
  <>
    {[-DECK_GAP, 0, DECK_GAP].map((z) => (
      <DeckBody key={z} z={z} />
    ))}
    <group position={[-HALF, 0, RACK_Z]}>
      {/* horizontal mount: one wall-plate run across the top, the decks hang off it */}
      <mesh position={[0.5, CLIP_Y, 0]}>
        <boxGeometry args={[1, 3.4, RAIL_SPAN]} />
        {steelMat}
      </mesh>
      {[-DECK_GAP, 0, DECK_GAP].map((z, i) => (
        <group key={z}>
          <Deck z={z} color={DECK_COLORS[i]} />
          {/* clip: a short arm off the plate, capped by a pad that rests against the grip tape */}
          <group position={[0, CLIP_Y, z]}>
            <mesh position={[ARM / 2, 0, 0]} castShadow>
              <boxGeometry args={[ARM, 1.1, 1.6]} />
              {steelMat}
            </mesh>
            <mesh position={[ARM - 0.12, 0, 0]}>
              <boxGeometry args={[0.3, 2.2, 2.6]} />
              {steelMat}
            </mesh>
          </group>
        </group>
      ))}
    </group>
  </>
);

// ---------- whiteboard on the near wall, between the hoop and the fridge ----------
const WB_W = 50;
const WB_H = 26;
const WB_X = 7; // hoop backboard ends ~-27, fridge starts ~39.75
const WB_Y = 32; // centre height (above fridge height)

// The board canvas, strokes and persistence live in lib/whiteboard.ts; grab a marker
// (or the eraser) from the tray to enter drawing mode with that tool.
const TRAY_ITEMS = [
  ...MARKERS.map((m, i) => ({ id: `marker-${m.id}`, color: m.color as string, x: -12 + i * 8, label: `grab the ${m.id} marker`, size: MARKER_SIZE })),
  { id: "marker-eraser", color: ERASER, x: 12, label: "grab the eraser", size: ERASER_SIZE },
];

const rayCentre = new Vector2(0, 0);

/** Every unique artist gets ONE avatar, floating beside their latest stroke. Walk up to the
 *  board and the few closest to your crosshair fade in (name + when they drew), the very
 *  nearest one a touch bigger with their stroke glowing. Springs smooth all comings/goings. */
const MAX_SHOWN = 4; // artists visible at once when browsing between drawings
/** Within this many board pixels of someone's ink counts as looking *at* them, not near them, and
 *  collapses the display to that one artist. The board is 1024×600, and the boxes already include
 *  the stroke's own thickness, so this is a small halo around the line rather than a wide catchment. */
const DIRECT_R = 14;
const artistTarget = new Vector3();
/** minX, minY, maxX, maxY of one stroke, in board-canvas coords. */
type Box = [number, number, number, number];

interface ArtistAnchor {
  x: number; // board-canvas coords of the top-centre of EVERYTHING they've drawn
  y: number;
  /** their most recent stroke, for the "when they drew" line */
  at?: number;
  /** every stroke of theirs still on the board — aiming at any one lights up all of them */
  strokeIds: Set<string>;
  /** one box per stroke, so proximity measures against the nearest thing they actually drew
   *  rather than against the anchor, which for someone who drew in two corners sits between them */
  boxes: Box[];
}

/** Squared distance from a point to a box; 0 when inside it. */
const boxDist2 = (b: Box, x: number, y: number) => {
  const dx = Math.max(b[0] - x, 0, x - b[2]);
  const dy = Math.max(b[1] - y, 0, y - b[3]);
  return dx * dx + dy * dy;
};
const BoardArtists = ({ board }: { board: RefObject<Mesh | null> }) => {
  const [mounted, setMounted] = useState<{ id: string; at?: number }[]>([]);
  const [, setTick] = useState(0);
  // subscribed for the side effect: re-dressing your character replaces the profile object, and
  // that has to repaint your own avatar here (its look comes from a cache, not from props)
  useProfile();
  const get = useThree((s) => s.get);
  const anchors = useRef(new Map<string, ArtistAnchor>()); // clientId → where their avatar lives
  const anim = useRef(new Map<string, { scale: number; target: number; rank: number }>());
  const groups = useRef(new Map<string, Group>());
  const mountsDirty = useRef(true); // set whenever the visible artist set (or a timestamp) changes
  const lastPick = useRef(0);
  const lastSeen = useRef(0);
  const highlighted = useRef<string | null>(null);

  useEffect(() => {
    const rebuild = () => {
      const all = getStrokes();
      const erased = mostlyErasedIds(all); // ghost strokes (>50% erased) aren't attributable anymore
      // Everything an artist has on the board, not just their most recent stroke: aiming at any part
      // of their work should light up the whole of it.
      const acc = new Map<string, { minX: number; minY: number; maxX: number; at: number; a: ArtistAnchor }>();
      for (const s of all) {
        if (s.color === ERASER || erased.has(s.id)) continue;
        let e = acc.get(s.clientId);
        if (!e) {
          e = { minX: Infinity, minY: Infinity, maxX: -Infinity, at: 0, a: { x: 0, y: 0, strokeIds: new Set(), boxes: [] } };
          acc.set(s.clientId, e);
        }
        e.a.strokeIds.add(s.id);
        if ((s.at ?? 0) >= e.at) e.at = s.at ?? 0;
        const r = s.size / 2;
        let bx0 = Infinity,
          by0 = Infinity,
          bx1 = -Infinity,
          by1 = -Infinity;
        for (let i = 0; i < s.points.length; i += 2) {
          bx0 = Math.min(bx0, s.points[i]);
          bx1 = Math.max(bx1, s.points[i]);
          by0 = Math.min(by0, s.points[i + 1]);
          by1 = Math.max(by1, s.points[i + 1]);
        }
        e.a.boxes.push([bx0 - r, by0 - r, bx1 + r, by1 + r]);
        e.minX = Math.min(e.minX, bx0);
        e.maxX = Math.max(e.maxX, bx1);
        e.minY = Math.min(e.minY, by0 - r);
      }
      anchors.current = new Map([...acc.entries()].map(([id, e]) => [id, { ...e.a, x: (e.minX + e.maxX) / 2, y: e.minY, at: e.at || undefined }]));
      mountsDirty.current = true;
      // the highlighted artist's set was just replaced, so re-point at the fresh one
      if (highlighted.current) setHighlight(anchors.current.get(highlighted.current)?.strokeIds ?? null);
    };
    rebuild();
    return subscribeRepaint(rebuild);
  }, []);

  useFrame(({ clock }, dt) => {
    const t = clock.elapsedTime;
    const near = Math.hypot(playerPos.x - WB_X, playerPos.z - WALL_Z) < 55;
    let cx = -1,
      cy = -1;
    if (near && !getViewing() && board.current && anchors.current.size) {
      const { raycaster, camera } = get();
      raycaster.setFromCamera(rayCentre, camera);
      const uv = raycaster.intersectObject(board.current, false)[0]?.uv;
      if (uv) {
        cx = uv.x * BOARD_W;
        cy = (1 - uv.y) * BOARD_H;
      }
    }
    let hlStroke: string | null = highlighted.current;
    if (cx >= 0) {
      lastSeen.current = t;
      // re-rank ~8x/s; the per-frame springs below keep every change smooth
      if (t - lastPick.current > 0.12) {
        lastPick.current = t;
        const ranked = [...anchors.current.entries()]
          .map(([id, a]) => {
            // nearest of their strokes, not their anchor — the anchor is the centre of everything
            // they drew, which can sit in empty space nowhere near the bit you're aiming at
            let d2 = Infinity;
            for (const b of a.boxes) d2 = Math.min(d2, boxDist2(b, cx, cy));
            return { id, a, d2 };
          })
          .sort((p, q) => p.d2 - q.d2)
          .slice(0, MAX_SHOWN);
        // Land on someone's ink and it's just them — that is the whole point of the feature, and
        // four avatars fanned out over a busy board tells you nothing about who drew what. Aim at
        // the gaps between drawings and the nearby few come back, so you can still browse.
        const direct = ranked.length > 0 && ranked[0].d2 < DIRECT_R ** 2;
        const shown = direct ? ranked.slice(0, 1) : ranked;
        const want = new Set(shown.map((r) => r.id));
        for (const [id, a] of anim.current) if (!want.has(id)) a.target = 0; // fade out anyone who dropped off
        shown.forEach((r, i) => {
          const a = anim.current.get(r.id);
          if (a) {
            a.target = 1;
            a.rank = i;
          } else {
            anim.current.set(r.id, { scale: 0, target: 1, rank: i });
            mountsDirty.current = true;
          }
        });
        // glow ALL of the nearest artist's work once the crosshair is close to any of it
        hlStroke = ranked.length && ranked[0].d2 < 40 ** 2 ? ranked[0].id : null;
      }
    } else if (t - lastSeen.current > 0.35) {
      for (const a of anim.current.values()) a.target = 0;
      hlStroke = null;
    }
    if (hlStroke !== highlighted.current) {
      highlighted.current = hlStroke;
      setHighlight(hlStroke ? (anchors.current.get(hlStroke)?.strokeIds ?? null) : null);
    }
    // springs: scale each avatar toward its target, drop it once fully faded out
    const k = Math.min(1, dt * 10);
    for (const [id, a] of anim.current) {
      a.scale += (a.target - a.scale) * k;
      if (a.target === 0 && a.scale < 0.02) {
        anim.current.delete(id);
        groups.current.delete(id);
        mountsDirty.current = true;
        continue;
      }
      const anc = anchors.current.get(id);
      const g = groups.current.get(id);
      if (!anc || !g) continue;
      const lx = Math.max(-25, Math.min(25, (0.5 - anc.x / BOARD_W) * WB_W));
      const ly = Math.min(15, (0.5 - anc.y / BOARD_H) * WB_H);
      artistTarget.set(lx, ly + Math.sin(t * 1.8 + anc.x * 0.13) * 0.12, -1.6 - a.rank * 0.12);
      if (a.scale < 0.05)
        g.position.copy(artistTarget); // snap while invisible, glide once shown
      else g.position.lerp(artistTarget, k);
      g.scale.setScalar(a.scale * (a.rank === 0 ? 1 : 0.82));
      g.visible = a.scale > 0.02;
    }
    // The mounted list changes maybe once a second, so it is rebuilt on a dirty flag rather than by
    // fingerprinting it every frame — that cost an array, an object and a template string per artist
    // plus a sort and a join, 60 times a second, to detect nothing almost every time.
    if (mountsDirty.current) {
      mountsDirty.current = false;
      const alive = [...anim.current.keys()].map((id) => ({ id, at: anchors.current.get(id)?.at })).sort((p, q) => (p.id < q.id ? -1 : 1)); // stable mount order, independent of rank
      setMounted(alive);
      void fetchNames(alive.map((m) => m.id)).then(() => setTick((n) => n + 1)); // re-render once looks/names arrive
    }
  });

  return (
    <>
      {mounted.map(({ id, at }) => {
        const skin = getKnownSkin(id);
        return (
          <group
            key={id}
            ref={(el) => {
              if (el) groups.current.set(id, el);
              else groups.current.delete(id);
            }}
            visible={false}
          >
            {/* nameplate shows immediately; the model joins once the look is fetched */}
            {skin && (
              <group scale={0.1}>
                <AvatarFigure skin={skin} />
              </group>
            )}
            <group position={[0, 32.5 * 0.1 + 0.8, 0]} rotation={[0, Math.PI, 0]}>
              <NamePlate text={getKnownName(id) ?? "…"} sub={at ? timeAgo(at) : undefined} width={3.2} />
            </group>
          </group>
        );
      })}
    </>
  );
};

const Whiteboard = () => {
  useBox(() => ({ type: "Static", position: [WB_X, WB_Y, WALL_Z - 1], args: [WB_W + 2, WB_H + 2, 2] }));
  const boardFace = useRef<Mesh>(null);
  const quests = useQuests();
  useEffect(() => {
    setBoardQuests(quests);
  }, [quests]);
  // fetch the shared ink once so every visitor sees it on the 3D board
  useEffect(() => {
    void loadBoard();
  }, []);
  useEffect(() => {
    const unregister = TRAY_ITEMS.map((item) =>
      registerInteractable({
        id: item.id,
        position: new Vector3(WB_X + item.x, 0, WALL_Z - 2.2),
        radius: 14,
        anchor: () => new Vector3(WB_X + item.x, WB_Y - WB_H / 2 + 2, WALL_Z - 2.2),
        label: () => (player.held || player.action || getViewing() || !questAvailable("draw") ? null : item.label),
        onUse: () => {
          pickColor(item.color); // width = whatever was last chosen for markers / the eraser
          setViewing("whiteboard", { pos: new Vector3(WB_X, WB_Y, WALL_Z - 38), look: new Vector3(WB_X, WB_Y, WALL_Z - 1.75) });
        },
      }),
    );
    return () => unregister.forEach((u) => u());
  }, []);
  return (
    <group position={[WB_X, WB_Y, WALL_Z - 1.2]}>
      {/* aluminium frame */}
      <mesh>
        <boxGeometry args={[WB_W + 2, WB_H + 2, 1]} />
        <meshStandardMaterial color="#c9ccd1" metalness={0.7} roughness={0.35} />
      </mesh>
      {/* glossy board face with the live canvas */}
      <mesh ref={boardFace} position={[0, 0, -0.55]} rotation={[0, Math.PI, 0]}>
        <planeGeometry args={[WB_W, WB_H]} />
        <meshStandardMaterial map={boardTexture} roughness={0.15} metalness={0.05} />
      </mesh>
      {/* marker tray with grabbable markers + eraser */}
      <mesh position={[0, -WB_H / 2 - 1.6, -1]}>
        <boxGeometry args={[WB_W * 0.6, 0.5, 2.4]} />
        <meshStandardMaterial color="#c9ccd1" metalness={0.7} roughness={0.35} />
      </mesh>
      {/* markers: lying straight and parallel on the tray — light body, coloured cap + tip */}
      {MARKERS.map((m, i) => (
        <group key={m.id} position={[-12 + i * 8, -WB_H / 2 - 0.95, -1.1]} rotation={[0, 0, Math.PI / 2]}>
          <mesh position={[0, -0.5, 0]}>
            <cylinderGeometry args={[0.38, 0.38, 3.1, 12]} />
            <meshStandardMaterial color="#e8e8ea" roughness={0.4} />
          </mesh>
          <mesh position={[0, 1.6, 0]}>
            <cylinderGeometry args={[0.4, 0.4, 1.3, 12]} />
            <meshStandardMaterial color={m.color} roughness={0.45} />
          </mesh>
          <mesh position={[0, 2.35, 0]}>
            <cylinderGeometry args={[0.18, 0.32, 0.3, 10]} />
            <meshStandardMaterial color={m.color} roughness={0.45} />
          </mesh>
        </group>
      ))}
      {/* felt eraser: sitting square on the tray (felt pad + plastic holder) */}
      <group position={[12, -WB_H / 2 - 0.75, -1.1]}>
        <mesh position={[0, -0.25, 0]}>
          <boxGeometry args={[3.4, 0.7, 1.7]} />
          <meshStandardMaterial color="#3b3b40" roughness={0.9} />
        </mesh>
        <mesh position={[0, 0.35, 0]}>
          <boxGeometry args={[3.6, 0.5, 1.9]} />
          <meshStandardMaterial color="#7a7a82" roughness={0.5} />
        </mesh>
      </group>
      <BoardArtists board={boardFace} />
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
    <SkateRack />
    <Whiteboard />
    <Vent />
  </>
);

export default Furniture;
