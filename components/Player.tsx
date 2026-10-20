import { useSphere } from "@react-three/cannon";
import { useTexture } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useRouter } from "next/router";
import { Dispatch, SetStateAction, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Euler, Group, Mesh, Object3D, Quaternion, Vector3 } from "three";
import { type ActionKind, setHudActions, shortLabel } from "../lib/action";
import { cursor } from "../lib/desk";
import { getSettings, useSettings } from "../lib/settings";
import { beginCharge, chargeLevel, input, playerPos, playerView, releaseThrow } from "../lib/input";
import { nearestInteractable, registerInteractable, setPrompt } from "../lib/interact";
import { canRecallBall, getViewing, player, respawn, setViewing, viewTarget } from "../lib/player";
import { useProfile } from "../lib/profile";
import { DEFAULT_SKIN, wearsMiniShades } from "../lib/profileShared";
import { recordBasket } from "../lib/score";
import { completeQuest } from "../lib/quests";
import { ChatBubble, Cigarette, HatMesh, LegMeshes, MemeShades, MiniShades, TorsoMesh } from "./avatarPieces";
import { go } from "../lib/navigate";
import { claimBall, flagsFor, myChat, netEnabled, ownsBall, remoteBall, sendBall, sendState, setOnLostBall, startNet, stopNet } from "../lib/net";
import { targets } from "../lib/portfolio";
import { toggleFullscreen } from "../lib/fullscreen";
import { playBounce, playFootstep, playSfx } from "../lib/sfx";
import { bump } from "../lib/stats";
import { useQuality } from "../lib/quality";
import { rimScored } from "../lib/hoops";
import { GROUP_BALL, GROUP_PLAYER, GROUP_REMOTE, GROUP_WORLD, MAT_PLAYER, PLAYER_R } from "../lib/collision";
import { DESK_MOUSE, PHONE_SCALE } from "../lib/desk";
import { TABLE_H, TABLE_X, TABLE_Z } from "./Furniture";
import PhoneModel from "./PhoneModel";
import { getRoom, isSwapping, ROOMS, useRoom, type RoomId } from "../lib/rooms";
import { ARCADE_DOOR_X, ARM_Z1, LEFT_X0, RIGHT_X1, STEM_Z0 } from "../lib/arcade";

interface Props {
  setLoading: Dispatch<SetStateAction<boolean>>;
}

const EYE = 29; // eye height above the floor
const WALK = 80;
/** World gravity magnitude, in units/s². Scene.tsx feeds it to the physics world; the jump integrates against it. */
export const GRAVITY = 120;
const MASS = 70;
const JUMP = 64; // ~17 units of hop: clears the low furniture, tuned against GRAVITY
const JUMP_CUT = 2; // extra gravity once jump is released on the way up — tap for a hop, hold for the full arc
const CUT_AFTER = 0.12; // ...but never sooner than this, so a quick tap (or the phone's jump button) still jumps properly
const FALL_G = 1.3; // heavier coming down than going up, which reads as snappy instead of floaty
// The stick has to stay small: the world bounces at 0.5 restitution, so anything we lean on the floor
// with comes back at us as a per-step rebound — i.e. as visible shake. A few units is plenty of signal.
const STICK = 6; // constant downward pull while grounded: pins you to the floor and powers the ground probe
const GROUND_LIFT = 3; // the solver must hold us up by this much against that pull before we count as standing
const BONK = 30; // ...and kill this much of a climb before we count it as a head bang
const BONK_AFTER = 0.08; // ...but not until the body's reported velocity has caught up with the jump we just gave it
const PROBE_LAG = 0.08; // how far back the ground probe looks: the body reports its velocity this late, roughly
const MAX_FALL = 320; // terminal velocity, so a long drop can't tunnel through the floor
const COYOTE = 0.12; // you can still jump this long after walking off an edge
const JUMP_BUFFER = 0.15; // a press this soon before landing fires the moment you touch down
const JUMP_LOCK = 0.2; // no second jump for this long after one (nothing mid-air can be mistaken for ground)
const CROUCH_DROP = 11; // how far the eye drops when crouching
const KILL_Y = -150; // below every floor in every room: falling past this means we left the world
const LOOK = 0.0022;
const TOUCH_LOOK = 0.005;

export const BALL_R = 3.5;
// throw speeds scale with sqrt(gravity): same range as the old 60/190 at -60 gravity, much flatter faster arcs
const THROW_MIN = 85; // release with no charge
const THROW_MAX = 265; // fully charged
const RECALL_CLAIM_MS = 600; // how long to wait for the room to confirm our claim before giving up
const RECALL_FLY_MS = 450; // how long the ball takes to arc back into the hand
const RECALL_LIFT = 26; // extra height at the midpoint of that arc, so it sails over the furniture
const BALL_START: [number, number, number] = [TABLE_X, TABLE_H + BALL_R + 1, TABLE_Z]; // resting on the side table

/**
 * Where a ball that has left the world comes back, per room, and what counts as having left.
 *
 * The rooms share one coordinate space but not one floor. The bedroom is a box you can bound with a
 * single number; the arcade is a T whose right arm reaches x=640 and whose stem drops to y=-730, so
 * the bedroom's "further than 200 from the middle" test would have snatched the ball back the
 * instant it was thrown at the hoop over the arcade door.
 */
const BALL_HOME: Record<RoomId, [number, number, number]> = {
  bedroom: BALL_START,
  arcade: [ARCADE_DOOR_X + 46, BALL_R + 1, ARM_Z1 - 46], // on the hub floor, off to one side of the door
};
const ballLost = (room: RoomId, x: number, y: number, z: number) =>
  room === "bedroom"
    ? y < -40 || Math.abs(x) > 200 || Math.abs(z) > 200
    : // the whole T, floor to far wall: the arcade is all on one level, so anything below it is gone
      y < -20 || x < LEFT_X0 || x > RIGHT_X1 || z < STEM_Z0 || z > ARM_Z1 + 10;

// scratch vectors reused every frame (module scope so the frame loop may mutate them)
const tmpDir = new Vector3();
const tmpHand = new Vector3();
const rootQ = new Quaternion();
const parentQ = new Quaternion();
const tiltQ = new Quaternion();
const tiltE = new Euler();
const phoneE = new Euler();
const phoneOff = new Vector3();
const tmpBall = new Vector3();
const ZERO = new Vector3(); // the recall arc is positional, so peers get no velocity to extrapolate along

let lastStride = 0; // footstep tracker (a step at each half leg-swing cycle)

/**
 * Your own chat bubble, floating above your avatar. You can't see it from inside your own head — the
 * point of it is the closet mirrors, which is where you read back what you just said.
 *
 * Deliberately NOT a <Billboard> like the remote players' bubbles: drei's Billboard orients toward
 * the main camera, so in a mirror pass it turns edge-on and the single-sided plane vanishes. Instead
 * it's pinned facing the avatar's front (local -z, the same convention as the face and the shades),
 * which is the way you're looking when you stand at a mirror.
 */
const MyChatBubble = () => {
  const [text, setText] = useState<string | null>(null);
  useFrame(() => {
    const live = myChat.text && performance.now() < myChat.until ? myChat.text : null;
    if (live !== text) setText(live);
  });
  if (!text) return null;
  return (
    // just above the head (top of the skull is ~32.5) so it stays inside the mirror's frame
    <group position={[0, 39, 0]} rotation={[0, Math.PI, 0]}>
      <ChatBubble text={text} mirrored />
    </group>
  );
};

/** Blocky first-person avatar: arms and legs swing while walking, right hand carries the ball. */
const Avatar = ({
  hand,
  leftHand,
  swing,
  throwAnim,
  pitch,
}: {
  hand: React.RefObject<Object3D | null>;
  leftHand: React.RefObject<Object3D | null>;
  swing: React.RefObject<number>;
  throwAnim: React.RefObject<number>;
  pitch: React.RefObject<number>;
}) => {
  const can = useRef<Group>(null);
  const root = useRef<Group>(null);
  const bottle = useRef<Group>(null);
  const phone = useRef<Group>(null);
  const leftArm = useRef<Group>(null);
  const rightArm = useRef<Group>(null);
  const leftLeg = useRef<Group>(null);
  const rightLeg = useRef<Group>(null);
  const hat = useRef<Group>(null);

  // Hats sit proud of the head, so a tall one (chef, cowboy) hangs into the first-person view.
  // three calls scene.onBeforeRender for every pass, so the hat can be hidden from the player's own
  // camera while still showing up in the closet mirrors, which render from their own camera.
  const getState = useThree((s) => s.get);
  useEffect(() => {
    const { scene } = getState();
    scene.onBeforeRender = (_gl, _scene, cam) => {
      if (hat.current) hat.current.visible = cam !== getState().camera;
    };
    return () => {
      scene.onBeforeRender = () => {};
    };
  }, [getState]);

  useFrame(() => {
    const s = swing.current;
    const t = throwAnim.current; // 1 → 0 after a throw
    // Both arms are raised forward and follow the view pitch so the hands stay in frame (FPS view model).
    const p = pitch.current;
    // +x rotation swings the arm forward (toward -z, where the camera looks)
    // one-shot actions: drink (left arm up to the face) / pet (right arm patting forward-down)
    const a = player.action;
    const at = player.actionT;
    const drink = a === "drink" ? Math.sin(Math.min(1, at / 1.6) * Math.PI) : 0; // 0→1→0 over 1.6 s
    const pet = a === "pet" ? Math.abs(Math.sin(at * 9)) * (at < 1.4 ? 1 : 0) : 0;
    const phoneUp = player.held === "phone" ? 1 : 0; // hold the phone up in front of the face
    if (leftArm.current) {
      leftArm.current.rotation.x = 1.25 + p + Math.sin(s) * 0.12 + drink * 1.1 + phoneUp * 0.35;
      leftArm.current.rotation.z = 0.45 + drink * 0.35 + phoneUp * 0.55; // angle inward so the hand is in frame; more when drinking
    }
    if (rightArm.current) {
      const charge = chargeLevel();
      rightArm.current.rotation.x = 1.45 + p + t * 0.9 + Math.sin(s + Math.PI) * 0.08 - pet * 0.5 + charge * 0.9; // winds up overhead while charging
      rightArm.current.rotation.z = -0.45;
    }
    // phone: centre of the view, a little low, ~10 units out; faces the camera (root space = yaw already applied)
    if (phone.current) {
      const eyeY = EYE - PLAYER_R + PLAYER_R; // root is at floor level (avatar offset), eye height from the floor
      phoneE.set(p, 0, 0);
      phoneOff.set(0, -2.2, -10).applyEuler(phoneE);
      phone.current.position.set(phoneOff.x, eyeY + phoneOff.y, phoneOff.z);
      phone.current.rotation.set(p - 0.12, 0, 0);
    }
    // held items: exact world-upright orientation facing the player (yaw only), regardless of the arm pose;
    // the drink tips toward the face while drinking, the phone leans back a touch for readability
    if (root.current) {
      root.current.getWorldQuaternion(rootQ);
      for (const [item, tilt] of [
        [can.current, drink * 1.2],
        [bottle.current, drink * 1.2],
      ] as [Group | null, number][]) {
        if (!item || !item.parent) continue;
        item.parent.getWorldQuaternion(parentQ).invert();
        tiltQ.setFromEuler(tiltE.set(tilt, 0, 0));
        item.quaternion.copy(parentQ).multiply(rootQ).multiply(tiltQ);
      }
    }
    if (can.current) can.current.visible = player.held === "spicy";
    if (phone.current) phone.current.visible = player.held === "phone";
    if (bottle.current) bottle.current.visible = player.held === "beer";
    if (leftLeg.current) leftLeg.current.rotation.x = -Math.sin(s) * 0.7;
    if (rightLeg.current) rightLeg.current.rotation.x = Math.sin(s) * 0.7;
  });

  // the avatar wears whatever character this visitor built (defaults until then)
  const look = useProfile()?.skin ?? DEFAULT_SKIN;
  const skin = look.tone;

  return (
    <group ref={root} position={[0, -PLAYER_R, 0]}>
      <MyChatBubble />
      {/* phone, shown while held: pinned in front of the camera (positioned every frame in root space) */}
      <group ref={phone} visible={false}>
        <group position={[-(2 * PHONE_SCALE) / 14, -(19 * PHONE_SCALE) / 14, 0]}>
          <PhoneModel scale={PHONE_SCALE} />
        </group>
      </group>
      {/* head: y 24..32 — the camera sits inside it; back-face culling keeps it out of the first-person view */}
      <group position={[0, 28.5, 0]}>
        <mesh>
          <boxGeometry args={[8, 8, 8]} />
          <meshStandardMaterial color={skin} />
        </mesh>
        {/* Every feature is a single-sided plane facing outward, so nothing renders from inside the head. */}
        {/* The hat, the cigarette and the mini shades are the exceptions — solid geometry standing off
            the head, above it and in front of it — so they ride the group hidden from our own camera
            (see above). Mirrors and other players render from their own cameras and still see them. */}
        <group ref={hat}>
          <HatMesh skin={look} />
          {look.cig && <Cigarette />}
          {wearsMiniShades(look) && <MiniShades />}
        </group>

        {/* eyes + mouth on the front face (-z) */}
        {[-1.8, 1.8].map((ex, i) => (
          <mesh key={i} position={[ex, 0.6, -4.02]} rotation={[0, Math.PI, 0]}>
            <planeGeometry args={[1.2, 1.6]} />
            <meshStandardMaterial color="#111" />
          </mesh>
        ))}
        <mesh position={[0, -2, -4.02]} rotation={[0, Math.PI, 0]}>
          <planeGeometry args={[3, 0.5]} />
          <meshStandardMaterial color="#7a3b2e" />
        </mesh>
        {look.shades && <MemeShades />}
      </group>
      {/* torso: y 12..24 */}
      <TorsoMesh skin={look} />
      {/* legs pivot at hip (y 12) */}
      <group ref={leftLeg} position={[-2.4, 12, 2]}>
        <LegMeshes skin={look} />
      </group>
      <group ref={rightLeg} position={[2.4, 12, 2]}>
        <LegMeshes skin={look} />
      </group>
      {/* arms pivot at shoulder (y 23) */}
      <group ref={leftArm} position={[-6.6, 23, 1]}>
        <mesh position={[0, -6, 0]}>
          <boxGeometry args={[2.8, 12, 2.8]} />
          <meshStandardMaterial color={skin} />
        </mesh>
        <object3D ref={leftHand} position={[0, -13, -1.5]} />
        {/* spicy water can, shown while held */}
        <group ref={can} position={[0, -13, -1.5]} visible={false}>
          {/* rolled rim at the top edge */}
          <mesh position={[0, 1.9, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.95, 0.09, 8, 24]} />
            <meshStandardMaterial color="#cfcfcf" metalness={0.9} roughness={0.2} />
          </mesh>
          <mesh>
            <cylinderGeometry args={[0.95, 0.95, 3.8, 16]} />
            <meshStandardMaterial color="#f4f6f4" metalness={0.6} roughness={0.3} />
          </mesh>
          <mesh position={[0, 1.75, 0]}>
            <cylinderGeometry args={[1.05, 1.05, 0.15, 16]} />
            <meshStandardMaterial color="#8f8f92" metalness={0.9} roughness={0.35} />
          </mesh>{" "}
          {/* pull tab: hollow ring on a rivet */}
          <mesh position={[0, 1.85, -0.23]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.34, 0.07, 8, 20]} />
            <meshStandardMaterial color="#d9d9d9" metalness={0.9} roughness={0.25} />
          </mesh>
          <mesh position={[0, 1.85, 0.16]}>
            <cylinderGeometry args={[0.1, 0.1, 0.16, 8]} />
            <meshStandardMaterial color="#bfbfbf" metalness={0.9} roughness={0.3} />
          </mesh>
          <mesh position={[0, 0, 0]}>
            <cylinderGeometry args={[0.96, 0.96, 1.1, 16]} />
            <meshStandardMaterial color="#2bb5a0" metalness={0.4} roughness={0.4} />
          </mesh>
        </group>
        {/* beer can, shown while held */}
        <group ref={bottle} position={[0, -13, -1.5]} visible={false}>
          {/* rolled rim at the top edge */}
          <mesh position={[0, 1.7, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[1.05, 0.09, 8, 24]} />
            <meshStandardMaterial color="#cfcfcf" metalness={0.9} roughness={0.2} />
          </mesh>
          <mesh>
            <cylinderGeometry args={[1.05, 1.05, 3.4, 16]} />
            <meshStandardMaterial color="#d4af37" metalness={0.6} roughness={0.3} />
          </mesh>
          <mesh position={[0, 0.5, 0]}>
            <cylinderGeometry args={[1.06, 1.06, 1.1, 16]} />
            <meshStandardMaterial color="#b3261e" metalness={0.4} roughness={0.4} />
          </mesh>
          <mesh position={[0, 1.75, 0]}>
            <cylinderGeometry args={[1, 1, 0.15, 16]} />
            <meshStandardMaterial color="#8f8f92" metalness={0.9} roughness={0.35} />
          </mesh>{" "}
          {/* pull tab: hollow ring on a rivet */}
          <mesh position={[0, 1.85, -0.23]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.34, 0.07, 8, 20]} />
            <meshStandardMaterial color="#d9d9d9" metalness={0.9} roughness={0.25} />
          </mesh>
          <mesh position={[0, 1.85, 0.16]}>
            <cylinderGeometry args={[0.1, 0.1, 0.16, 8]} />
            <meshStandardMaterial color="#bfbfbf" metalness={0.9} roughness={0.3} />
          </mesh>
        </group>
      </group>
      <group ref={rightArm} position={[6.6, 23, 1]}>
        <mesh position={[0, -6, 0]}>
          <boxGeometry args={[2.8, 12, 2.8]} />
          <meshStandardMaterial color={skin} />
        </mesh>
        {/* hand socket: the ball is snapped here every frame while held */}
        <object3D ref={hand} position={[0, -13, -2]} />
      </group>
    </group>
  );
};

const Player = ({ setLoading }: Props) => {
  const q = useQuality();
  const router = useRouter();
  const get = useThree((s) => s.get);
  const { fov } = useSettings();

  // Field of view is a player setting on desktop. Phones keep the wide tuned value from Scene.tsx —
  // tall narrow screens need it, and there is no settings panel on touch.
  useEffect(() => {
    if (q.isTouch) return;
    const cam = get().camera;
    if (!("fov" in cam) || cam.fov === fov) return;
    cam.fov = fov;
    cam.updateProjectionMatrix();
  }, [fov, get, q.isTouch]);

  // ---------- player body ----------
  const [bodyRef, body] = useSphere<Group>(() => ({
    mass: MASS,
    args: [PLAYER_R],
    position: ROOMS[getRoom()].spawn,
    fixedRotation: true,
    linearDamping: 0,
    material: MAT_PLAYER, // named, so Scene can register the player-on-ground contact pair against it
    collisionFilterGroup: GROUP_PLAYER,
    collisionFilterMask: GROUP_WORLD,
  }));
  const pos = useRef(new Vector3(...ROOMS[getRoom()].spawn));
  const vel = useRef(new Vector3());
  // When the worker last reported a NEW position. It posts every frame, but only moves the body on
  // its fixed 60 Hz step, so on a faster screen most frames repeat the last position; the camera
  // extrapolates across those (see "camera follows the body") instead of stuttering at 60 Hz.
  const posAt = useRef(0);
  const smoothPos = useRef(new Vector3());
  useEffect(
    () =>
      body.position.subscribe((p) => {
        if (p[0] !== pos.current.x || p[1] !== pos.current.y || p[2] !== pos.current.z) posAt.current = performance.now();
        pos.current.set(p[0], p[1], p[2]);
      }),
    [body],
  );
  useEffect(() => body.velocity.subscribe((v) => vel.current.set(v[0], v[1], v[2])), [body]);

  const yaw = useRef(0); // camera default looks down -z, i.e. into the room from the door
  const pitch = useRef(0);
  const swing = useRef(0);
  const bob = useRef(0);
  const throwAnim = useRef(0);
  const crouchAmt = useRef(0);
  // vertical state: the y axis is integrated here rather than read back off the body (see the frame loop)
  const vyCmd = useRef(0); // the y velocity handed to the body last frame
  const airT = useRef(0); // seconds since we last stood on something
  const sinceJump = useRef(99); // seconds since the last jump left the ground
  const jumpBuf = useRef(99); // seconds since jump was pressed; a press keeps for JUMP_BUFFER
  const camY = useRef(ROOMS[getRoom()].spawn[1] - PLAYER_R + EYE); // smoothed eye height (see the camera block in the frame loop)
  const probe = useRef(0); // trailing average of the commanded y velocity, PROBE_LAG behind (see the frame loop)
  const viewBlend = useRef(0);

  // ---------- arriving in a room ----------
  // This body is created once and outlives every room in the building: it owns the camera, the input
  // listeners, the pointer lock and the socket, so a room change teleports it rather than making a
  // new one. useLayoutEffect and declared after useSphere, so cannon's own addBodies layout effect
  // has already run by the time we push a position at it.
  //
  // On first mount this moves the body to the spawn it was constructed at, which is a deliberate
  // no-op — cheaper than a "have we mounted yet" ref.
  const { room } = useRoom();
  useLayoutEffect(() => {
    const def = ROOMS[room];
    body.wakeUp();
    body.position.set(...def.spawn);
    body.velocity.set(0, 0, 0);
    pos.current.set(...def.spawn);
    vel.current.set(0, 0, 0);
    playerPos.copy(pos.current); // anything reading it this frame must not see the room you left
    yaw.current = def.yaw;
    pitch.current = 0;
    // vertical state is ours, not the world's — carry none of the old room's fall into the new one
    vyCmd.current = 0;
    probe.current = 0;
    airT.current = 0;
    sinceJump.current = 99;
    jumpBuf.current = 99;
    camY.current = def.spawn[1] - PLAYER_R + EYE;
    viewBlend.current = 0;
  }, [room, body]);

  const hand = useRef<Object3D>(null);
  const leftHand = useRef<Object3D>(null);
  const leftHandWorld = (out: Vector3) => (leftHand.current ? leftHand.current.getWorldPosition(out) : out.copy(pos.current));
  const avatar = useRef<Group>(null);

  // ---------- ball ----------
  const held = useRef(false);
  const followingRemote = useRef(false);
  const netBooted = useRef(false);
  const scored = useRef(false);
  // recall runs as claim → fly so the ball is never held before the room confirms it is ours, and so the
  // trip home streams out over sendBall as a real arc instead of a single teleport packet
  const recallPhase = useRef<null | "claiming" | "flying">(null);
  const recallAt = useRef(0);
  const recallFrom = useRef(new Vector3());
  const lastBallY = useRef(0);
  const navigating = useRef(false);
  const onHit = useRef<(name: string) => void>(null);
  const [ballRef, ball] = useSphere<Mesh>(() => ({
    mass: 8,
    args: [BALL_R],
    position: BALL_START,
    linearDamping: 0.05,
    angularDamping: 0.25,
    collisionFilterGroup: GROUP_BALL,
    collisionFilterMask: GROUP_WORLD | GROUP_REMOTE, // bounces off the room and off other players
    onCollide: (e) => {
      playBounce(e.contact.impactVelocity);
      onHit.current?.(e.body.name);
    },
  }));
  const ballPos = useRef(new Vector3());
  const ballVel = useRef(new Vector3());
  useEffect(() => ball.position.subscribe((p) => ballPos.current.set(p[0], p[1], p[2])), [ball]);
  useEffect(() => ball.velocity.subscribe((v) => ballVel.current.set(v[0], v[1], v[2])), [ball]);
  // The ball stays where it was left when you change rooms (R calls it over), but a ball at rest is
  // asleep, and a sleeping body does not notice the floor under it unmounting: it would hang in the
  // air of the new room. Wake it, and it either drops onto what is there or falls out of bounds and
  // the lost-ball check below sends it home.
  useEffect(() => {
    if (!held.current) ball.wakeUp();
  }, [room, ball]);

  const pickUp = useCallback(() => {
    claimBall(); // optimistic — the room refuses if someone else already has it, and setOnLostBall drops it
    held.current = true;
    recallPhase.current = null; // picking it up by hand beats any recall still in the air
    followingRemote.current = false;
    ball.mass.set(8);
    ball.collisionResponse.set(false);
    ball.velocity.set(0, 0, 0);
    ball.angularVelocity.set(0, 0, 0);
  }, [ball]);

  const ballSpot = useRef(new Vector3(...BALL_START));
  useEffect(
    () =>
      registerInteractable({
        id: "basketball",
        position: ballSpot.current,
        radius: 26,
        anchor: () => ballSpot.current.clone().add(new Vector3(0, BALL_R + 3, 0)),
        label: () => (held.current || player.action || (!ownsBall() && remoteBall.held) ? null : "pick up the basketball"),
        onUse: () => pickUp(),
      }),
    [pickUp],
  );

  useEffect(() => {
    if (!netEnabled()) return;
    // losing the ball mid-hold means someone else's claim landed first — let go of it
    setOnLostBall(() => {
      held.current = false;
    });
    return () => {
      setOnLostBall(null);
      stopNet();
    };
  }, []);

  useEffect(() => {
    onHit.current = (name) => {
      const href = targets[name];
      if (!href || navigating.current || held.current || !ownsBall()) return;
      navigating.current = true;
      setLoading(true);
      pickUp();
      setTimeout(() => go(router, href), 700);
    };
  }, [ball, router, setLoading, pickUp]);

  // ---------- input: keyboard, pointer lock mouse-look, touch look ----------
  useEffect(() => {
    const keys = new Set<string>();
    const sync = () => {
      input.forward = (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0) - (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0);
      input.right = (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0) - (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0);
      input.sprint = keys.has("ShiftLeft") || keys.has("ShiftRight");
      input.crouch = keys.has("KeyC");
      input.jumpHeld = keys.has("Space");
    };
    const GAME_KEYS = new Set([
      "KeyW",
      "KeyA",
      "KeyS",
      "KeyD",
      "KeyC",
      "KeyE",
      "KeyR",
      "KeyF",
      "Space",
      "ShiftLeft",
      "ShiftRight",
      "ArrowUp",
      "ArrowDown",
      "ArrowLeft",
      "ArrowRight",
    ]);
    const down = (e: KeyboardEvent) => {
      if (!player.started) return; // the character screen owns the keyboard until you start
      if (player.typing) return; // chat has the keyboard: every letter is text, not a control
      // while the mouse is captured, keep game keys from reaching the browser (scrolling, find, etc.)
      if (document.pointerLockElement && GAME_KEYS.has(e.code)) e.preventDefault();
      if (e.repeat) return;
      if (e.code === "KeyF") toggleFullscreen();
      keys.add(e.code);
      if (e.code === "Space") input.jump = true;
      if (e.code === "KeyR") input.recall = true;
      if (e.code === "KeyE") input.interact = true;
      sync();
    };
    const up = (e: KeyboardEvent) => {
      keys.delete(e.code);
      sync();
    };
    const blur = () => {
      keys.clear();
      sync();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);

    const el = get().gl.domElement;
    const locked = () => document.pointerLockElement === el;
    // In fullscreen the Keyboard Lock API lets us capture Ctrl+W / Ctrl+T / Alt+Tab-style combos so they never fire.
    const lockKeys = () => {
      const kb = (navigator as Navigator & { keyboard?: { lock?: () => Promise<void> } }).keyboard;
      if (document.fullscreenElement && kb?.lock) kb.lock().catch(() => {});
    };
    const onFullscreen = () => lockKeys();
    const onLockChange = () => lockKeys();
    document.addEventListener("fullscreenchange", onFullscreen);
    document.addEventListener("pointerlockchange", onLockChange);
    const onMouseMove = (e: MouseEvent) => {
      if (!locked()) return;
      if (player.deskMode) {
        cursor.dx += e.movementX;
        cursor.dy += e.movementY;
        return;
      }
      const sens = getSettings().sensitivity;
      input.yawDelta -= e.movementX * LOOK * sens;
      input.pitchDelta -= e.movementY * LOOK * sens;
    };
    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === "touch") return; // touch look/throw handled below
      if (!q.isTouch && !locked()) {
        el.requestPointerLock?.();
        return;
      }
      if (e.button === 0 && cursor.hover && !player.deskMode) {
        // grab the desk mouse: hold to drive the cursor, release to let go
        player.deskMode = true;
        cursor.active = true;
        cursor.dragging = true;
        return;
      }
      if (e.button === 0 && (player.hasBall || player.held === "phone" || player.chargeable)) beginCharge();
    };
    const onPointerUp = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      if (e.button === 0 && cursor.dragging) {
        cursor.dragging = false;
        player.deskMode = false;
        cursor.active = false;
        return;
      }
      if (e.button === 0) releaseThrow();
    };
    // Touch: one finger on the canvas looks around (the joystick / buttons are DOM and never reach the canvas).
    // Native touch events + preventDefault so the browser cannot turn the drag into a scroll / refresh gesture.
    let lookId: number | null = null;
    let lookX = 0,
      lookY = 0;
    const onTouchStart = (e: TouchEvent) => {
      e.preventDefault();
      if (lookId !== null) return;
      const t = e.changedTouches[0];
      lookId = t.identifier;
      lookX = t.clientX;
      lookY = t.clientY;
    };
    const onTouchMove = (e: TouchEvent) => {
      e.preventDefault();
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier !== lookId) continue;
        const dx = t.clientX - lookX,
          dy = t.clientY - lookY;
        lookX = t.clientX;
        lookY = t.clientY;
        if (player.deskMode) {
          cursor.dx += dx * 2;
          cursor.dy += dy * 2;
        } else {
          input.yawDelta -= dx * TOUCH_LOOK;
          input.pitchDelta -= dy * TOUCH_LOOK;
        }
      }
    };
    const onTouchEnd = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) if (t.identifier === lookId) lookId = null;
    };
    el.addEventListener("touchstart", onTouchStart, { passive: false });
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    el.addEventListener("touchend", onTouchEnd);
    el.addEventListener("touchcancel", onTouchEnd);

    el.addEventListener("mousemove", onMouseMove);
    el.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointerup", onPointerUp);
    return () => {
      document.removeEventListener("fullscreenchange", onFullscreen);
      document.removeEventListener("pointerlockchange", onLockChange);
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
      el.removeEventListener("mousemove", onMouseMove);
      el.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointerup", onPointerUp);
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("touchcancel", onTouchEnd);
      if (document.pointerLockElement === el) document.exitPointerLock();
    };
  }, [get, q.isTouch]);

  // ---------- per-frame: look, move, animate, carry / throw / recall the ball ----------
  // Priority -1 runs this callback before every other useFrame in the scene, so props that read the
  // player (the door's crosshair raycast, the cat's proximity check, and shortly the carried ball's hand
  // socket) see this frame's pose instead of last frame's. A negative priority still leaves R3F's
  // automatic gl.render in place — only a priority above 0 takes rendering over.
  useFrame((state, dt) => {
    const cam = state.camera;

    // Mid room swap the new room's colliders may not exist yet (its chunk is still loading, behind
    // the black veil), so the body is held at the spawn rather than left to fall through where the
    // floor will be. And if anything ever does drop us out of the world, put us back at the spawn.
    const swapping = isSwapping();
    if (swapping || pos.current.y < KILL_Y) {
      const [sx, sy, sz] = ROOMS[getRoom()].spawn;
      if (swapping) {
        body.position.set(sx, sy, sz);
        body.velocity.set(0, 0, 0);
        pos.current.set(sx, sy, sz);
        vel.current.set(0, 0, 0);
        vyCmd.current = 0;
        camY.current = sy - PLAYER_R + EYE;
        return;
      }
      respawn.to = [sx, sy, sz];
    }

    // A game asked to put us somewhere (lib/player.ts). Taken at the top of the frame so the rest of
    // this callback runs against the new position rather than the one we just left, and the vertical
    // state is cleared with it — otherwise you arrive still carrying the fall that killed you.
    if (respawn.to) {
      const [rx, ry, rz] = respawn.to;
      const rv = respawn.vel ?? [0, 0, 0];
      respawn.to = null;
      respawn.vel = null;
      body.wakeUp();
      body.position.set(rx, ry, rz);
      body.velocity.set(rv[0], rv[1], rv[2]);
      pos.current.set(rx, ry, rz);
      vel.current.set(rv[0], rv[1], rv[2]);
      playerPos.copy(pos.current);
      vyCmd.current = 0;
      probe.current = 0;
      airT.current = 0;
      sinceJump.current = 99;
      jumpBuf.current = 99;
      camY.current = ry - PLAYER_R + EYE;
    }

    // look (ignored while viewing a screen; the camera is driven to the view target instead)
    if (getViewing()) {
      input.yawDelta = 0;
      input.pitchDelta = 0;
    }
    yaw.current += input.yawDelta;
    pitch.current = Math.max(-1.4, Math.min(1.4, pitch.current + input.pitchDelta));
    input.yawDelta = 0;
    input.pitchDelta = 0;

    // move (velocity on the physics body; keep gravity's y)
    const frozen = player.deskMode || getViewing() !== null || !player.started || player.typing;
    const f = frozen ? 0 : input.forward,
      r = frozen ? 0 : input.right;
    const len = Math.hypot(f, r) || 1;
    const sin = Math.sin(yaw.current),
      cos = Math.cos(yaw.current);
    // forward in world = (-sin yaw, 0, -cos yaw); right = (cos yaw, 0, -sin yaw)
    const speed = WALK * (input.crouch ? 0.5 : input.sprint ? 1.8 : 1);
    const vx = ((-sin * f + cos * r) / len) * speed;
    const vz = ((-cos * f - sin * r) / len) * speed;
    // crouch: ease the eye (and the avatar) down
    crouchAmt.current += ((input.crouch ? 1 : 0) - crouchAmt.current) * Math.min(1, dt * 10);
    const drop = crouchAmt.current * CROUCH_DROP;
    // ---------- vertical ----------
    // The y axis is ours, not the physics world's. Reading the body's own velocity back and writing it
    // out again made the arc depend on the frame rate (the worker reports a frame late, so gravity got
    // dropped at random) and let the world's 0.5 restitution bounce us down the landing. So: integrate y
    // here, and use the *reported* velocity purely as a contact probe. We always ask to move down a
    // little, so if the solver is holding us up instead, we are stood on something — floor or furniture.
    const reportedVy = vel.current.y;
    sinceJump.current += dt;
    const airBefore = airT.current;
    // What came back is a few frames old, and how many varies with the frame rate, so it gets measured
    // against what we were asking for PROBE_LAG ago rather than this frame — a trailing value, never a
    // gentler one than the current command. Otherwise a fast fall, where each command is well below the
    // last, reads as the floor lifting us: a landing in mid-air, and a free second jump off it.
    probe.current += (vyCmd.current - probe.current) * Math.min(1, dt / PROBE_LAG);
    const probeBase = Math.max(probe.current, vyCmd.current);
    const grounded = vyCmd.current <= 0 && sinceJump.current > JUMP_LOCK && reportedVy > probeBase + GROUND_LIFT;
    airT.current = grounded ? 0 : airT.current + dt;
    if (grounded) {
      if (airBefore > 0.15) playFootstep(false); // touchdown
      vyCmd.current = -STICK;
    } else {
      const rising = vyCmd.current > 0;
      const g = GRAVITY * (rising ? (input.jumpHeld || sinceJump.current < CUT_AFTER ? 1 : JUMP_CUT) : FALL_G);
      vyCmd.current = Math.max(-MAX_FALL, vyCmd.current - g * dt);
      // something overhead stopped the climb: give up the rest of the jump instead of grinding into it
      if (rising && sinceJump.current > BONK_AFTER && reportedVy < vyCmd.current - BONK) vyCmd.current = 0;
      // just stepped off an edge: fall at least STICK so the probe still has something to push against
      if (vyCmd.current <= 0 && airT.current < 0.2) vyCmd.current = Math.min(vyCmd.current, -STICK);
    }

    // Jump, buffered and with coyote time: a press just before landing still fires, walking off an edge
    // doesn't eat the jump you were mid-press on, and holding the key hops again each time you land.
    if (input.jump || input.jumpHeld) {
      jumpBuf.current = 0;
      input.jump = false;
    } else jumpBuf.current += dt;
    if (!frozen && jumpBuf.current < JUMP_BUFFER && airT.current < COYOTE && sinceJump.current > JUMP_LOCK) {
      vyCmd.current = JUMP;
      sinceJump.current = 0;
      airT.current = 1; // the coyote window is spent
      jumpBuf.current = 99;
      bump("jumps");
    }
    body.wakeUp();
    body.velocity.set(vx, vyCmd.current, vz);

    // animation
    const moving = f !== 0 || r !== 0;
    swing.current += (moving ? (input.sprint ? 13 : 9) : 0) * dt;
    // footsteps, in sync with the legs (skip while airborne)
    const stride = Math.floor(swing.current / Math.PI);
    if (moving && stride !== lastStride && grounded) playFootstep(input.sprint);
    lastStride = stride;
    if (!moving) swing.current *= 0.9;
    bob.current += (moving ? 9 : 0) * dt;
    throwAnim.current = Math.max(0, throwAnim.current - dt * 4);

    // camera follows the body, carried forward along its reported velocity for however long ago the
    // last physics step landed (capped at ~1.5 steps, so a stalled worker can't fling the view).
    // Horizontal only: the eye height has its own filter below.
    const age = Math.min(0.025, (performance.now() - posAt.current) / 1000);
    const p = smoothPos.current.copy(pos.current);
    p.x += vel.current.x * age;
    p.z += vel.current.z * age;
    playerPos.copy(p);
    playerView.yaw = yaw.current;
    if (netEnabled() && player.started) {
      // connect as soon as the character screen is gone, not on first input — otherwise someone
      // who loads in and stands still sees an empty room
      if (!netBooted.current) {
        netBooted.current = true;
        startNet();
      }
      sendState(p, yaw.current, flagsFor(moving, input.crouch, held.current, input.sprint));
    }
    // Eye height is filtered while we're stood on something: the contact solver nudges the body a fraction
    // of a unit every step, which is nothing on the body but reads as a pixel of shimmer through a
    // first-person camera. Airborne — or on any jump-sized move — it tracks the body exactly, so the arc
    // stays crisp and only the standing noise gets ironed out.
    const eyeY = p.y - PLAYER_R + EYE - drop + (moving ? Math.sin(bob.current * 2) * 0.6 : 0);
    const settle = Math.abs(eyeY - camY.current) < (grounded ? 4 : 0.4);
    camY.current = settle ? camY.current + (eyeY - camY.current) * Math.min(1, dt * 20) : eyeY;
    cam.position.set(p.x, camY.current, p.z);
    cam.rotation.set(pitch.current, yaw.current, 0, "YXZ");
    if (viewTarget) {
      // glide toward the screen and look at it
      viewBlend.current = Math.min(1, viewBlend.current + dt * 2.2);
      cam.position.lerp(viewTarget.pos, viewBlend.current);
      cam.lookAt(viewTarget.look);
    } else viewBlend.current = 0;
    if (avatar.current) {
      avatar.current.position.set(p.x, p.y - drop, p.z);
      avatar.current.rotation.y = yaw.current;
    }

    // interactables: nearest one in range sets the HUD prompt; E uses it
    const near = nearestInteractable(p);
    if (getViewing()) {
      setPrompt("stop viewing", viewTarget ? viewTarget.look.clone().add(new Vector3(0, 6, 0)) : p);
      if (input.interact) {
        input.interact = false;
        setViewing(null);
      }
      input.throwQueued = false;
      input.charging = false;
    } else if (player.deskMode) {
      // sitting at the desk: only the cursor moves; E lets go of the mouse
      setPrompt("let go of the mouse", new Vector3(DESK_MOUSE[0], DESK_MOUSE[1] + 4, DESK_MOUSE[2]));
      if (input.interact) {
        input.interact = false;
        player.deskMode = false;
        cursor.active = false;
      }
      input.throwQueued = false;
      input.charging = false;
    }
    const holdingPhone = player.held === "phone" && !player.action;
    const holdingCan = player.held !== null && !holdingPhone && !player.action;
    // The same tree, in button-sized form, for the one mobile context button (see lib/action.ts).
    // Kept as two primitives rather than an object: this runs every frame.
    let actKind: ActionKind | null = null;
    let actLabel = "";
    if (getViewing()) ((actKind = "close"), (actLabel = "close"));
    else if (player.deskMode) ((actKind = "desk"), (actLabel = "let go"));
    else if (holdingPhone && near && near.id === "phone-stand") ((actKind = "use"), (actLabel = "dock phone"));
    else if (holdingPhone) ((actKind = "phone"), (actLabel = "unlock"));
    else if (holdingCan) ((actKind = "drink"), (actLabel = "drink"));
    else if (near && !near.hidden) ((actKind = "use"), (actLabel = near.short ? near.short() : shortLabel(near.label() ?? "")));
    // nothing in reach: offer the ball back, but only once the shot has had time to land
    else if (canRecallBall()) ((actKind = "recall"), (actLabel = "get ball"));
    setHudActions(actKind, actLabel, player.hasBall || holdingPhone || player.chargeable !== null);

    if (player.deskMode || getViewing()) {
      // prompt already set above
    } else if (holdingPhone && near && near.id === "phone-stand") {
      setPrompt(near.label(), near.anchor ? near.anchor() : near.position);
    } else if (holdingPhone) {
      // the phone is pinned in front of the camera; float the prompt just above it
      cam.getWorldDirection(tmpDir);
      const above = cam.position
        .clone()
        .add(tmpDir.multiplyScalar(10))
        .add(new Vector3(0, 3.2, 0));
      setPrompt(q.isTouch ? "unlock the phone · hold the ball button to throw" : "unlock the phone · hold click to throw", above);
    } else if (holdingCan) {
      leftHandWorld(tmpHand);
      setPrompt(player.held === "beer" ? "drink the beer" : "drink the spicy water", tmpHand.clone().add(new Vector3(0, 4, 0)));
    } else if (near) {
      const a = near.anchor ? near.anchor() : near.position.clone().setY(near.promptHeight ?? 30);
      setPrompt(near.hidden ? null : near.label(), a);
    } else setPrompt(null);
    if (input.interact && !player.deskMode && !getViewing()) {
      input.interact = false;
      if (holdingPhone && near && near.id === "phone-stand") {
        near.onUse();
      } else if (holdingPhone) {
        // unlock the phone: home screen with Mail / Lights / Weeny Jump
        cam.getWorldDirection(tmpDir);
        setViewing("phone", { pos: cam.position.clone(), look: cam.position.clone().add(tmpDir) });
      } else if (holdingCan) {
        player.action = "drink";
        player.actionT = 0;
        playSfx("drink");
        bump("drinks");
      } else if (near) near.onUse();
    }
    // advance the current one-shot action
    if (player.action) {
      player.actionT += dt;
      if (player.action === "drink" && player.actionT > 1.6) {
        player.held = null;
        player.action = null;
        completeQuest("drink");
      } else if (player.action === "pet" && player.actionT > 1.4) {
        player.action = null;
      }
    }

    // throw the phone (same charge as the ball)
    if (player.held === "phone" && input.throwQueued && player.throwPhone) {
      input.throwQueued = false;
      const power = input.throwPower;
      cam.getWorldDirection(tmpDir);
      tmpDir.y += 0.35 - power * 0.1;
      tmpDir.normalize();
      const speed = THROW_MIN + (THROW_MAX - THROW_MIN) * power;
      leftHandWorld(tmpHand);
      const start = tmpHand.clone().add(tmpDir.clone().multiplyScalar(4));
      player.throwPhone([start.x, start.y, start.z], [tmpDir.x * speed + vx * 0.5, tmpDir.y * speed, tmpDir.z * speed + vz * 0.5]);
      player.held = null;
      throwAnim.current = 1;
      playSfx("throw");
      bump("phoneThrows");
    }

    // ---------- ball ----------
    player.hasBall = held.current;
    player.ballHeldByOther = !ownsBall() && remoteBall.held;
    if (input.recall) {
      input.recall = false;
      // Claim only — ownership flips when the room answers, and `held` waits for that. Setting it here
      // optimistically is what used to make the ball pop into the hand and straight back out again.
      if (!recallPhase.current && canRecallBall()) {
        claimBall();
        recallPhase.current = "claiming";
        recallAt.current = performance.now();
      }
    }
    ballSpot.current.copy(ballPos.current);
    const mineBall = ownsBall();

    if (recallPhase.current === "claiming") {
      if (mineBall) {
        // the room handed it over: start the trip home from wherever it was lying
        recallPhase.current = "flying";
        recallAt.current = performance.now();
        recallFrom.current.copy(ballPos.current);
        followingRemote.current = false;
        ball.mass.set(0);
        ball.collisionResponse.set(false);
        ball.velocity.set(0, 0, 0);
        ball.angularVelocity.set(0, 0, 0);
      } else if (performance.now() - recallAt.current > RECALL_CLAIM_MS) {
        recallPhase.current = null; // someone else's claim landed first
      }
    }
    // losing the ball (or picking it up by hand) mid-flight cancels the recall
    if (recallPhase.current === "flying" && (!mineBall || held.current)) recallPhase.current = null;

    if (!mineBall) {
      // Someone else is simulating the ball. Drive our copy from their broadcast pose and let it
      // coast along the last known velocity between packets, so an 8 Hz stream still reads as a
      // smooth arc. Mass 0 keeps the local solver from fighting the snap (and from making the
      // ball rattle off our furniture at a position the owner never sent).
      if (held.current) held.current = false;
      if (!followingRemote.current) {
        followingRemote.current = true;
        ball.mass.set(0);
        ball.collisionResponse.set(false);
      }
      if (remoteBall.valid) {
        const age = Math.min(0.3, (performance.now() - remoteBall.at) / 1000);
        tmpBall.copy(remoteBall.p).addScaledVector(remoteBall.v, age);
        ball.position.set(tmpBall.x, tmpBall.y, tmpBall.z);
        ball.velocity.set(0, 0, 0);
      }
      lastBallY.current = ballPos.current.y;
      scored.current = true; // never score off a ball we are not simulating
    } else if (recallPhase.current === "flying" && hand.current) {
      // Arc it home. We already own it, so the frames below stream out over sendBall and everyone else
      // watches it travel — the old teleport was a single packet with the ball suddenly across the room.
      const t = Math.min(1, (performance.now() - recallAt.current) / RECALL_FLY_MS);
      hand.current.getWorldPosition(tmpHand);
      const ease = t * t * (3 - 2 * t);
      tmpBall.lerpVectors(recallFrom.current, tmpHand, ease);
      tmpBall.y += RECALL_LIFT * Math.sin(Math.PI * t);
      ball.wakeUp();
      ball.position.set(tmpBall.x, tmpBall.y, tmpBall.z);
      ball.velocity.set(0, 0, 0);
      ball.rotation.set(0, yaw.current, 0);
      lastBallY.current = tmpBall.y;
      scored.current = true; // a ball flying home must never register as a bucket on its way past the rim
      if (t >= 1) {
        recallPhase.current = null;
        held.current = true;
        player.hasBall = true;
        ball.mass.set(8);
        ball.collisionResponse.set(false);
        playSfx("throw", { rate: 1.5 });
      }
    } else if (held.current && hand.current) {
      hand.current.getWorldPosition(tmpHand);
      ball.wakeUp();
      ball.position.set(tmpHand.x, tmpHand.y, tmpHand.z);
      ball.velocity.set(0, 0, 0);
      ball.angularVelocity.set(0, 0, 0);
      ball.rotation.set(0, yaw.current, 0);
      if (input.throwQueued) {
        input.throwQueued = false;
        const power = input.throwPower;
        held.current = false;
        player.ballThrownAt = performance.now(); // recall stays out of the way until the shot has landed
        scored.current = false;
        throwAnim.current = 1;
        cam.getWorldDirection(tmpDir);
        // basketball arc: extra lift so a soft charge lobs and a full charge drives
        tmpDir.y += 0.45 - power * 0.15;
        tmpDir.normalize();
        const speed = THROW_MIN + (THROW_MAX - THROW_MIN) * power;
        const start = tmpHand.clone().add(tmpDir.clone().multiplyScalar(BALL_R + 3));
        ball.position.set(start.x, start.y, start.z);
        ball.collisionResponse.set(true);
        ball.velocity.set(tmpDir.x * speed + vx * 0.5, tmpDir.y * speed, tmpDir.z * speed + vz * 0.5);
        ball.angularVelocity.set(-tmpDir.z * 8, 0, tmpDir.x * 8); // backspin
        playSfx("throw");
        playSfx("fart", { rate: 0.9 + Math.random() * 0.25 }); // quiet, and yes, on purpose
        bump("shots");
      }
    } else {
      if (followingRemote.current) {
        followingRemote.current = false;
        ball.mass.set(8);
        ball.collisionResponse.set(true);
        if (remoteBall.valid) {
          ball.velocity.set(remoteBall.v.x, remoteBall.v.y, remoteBall.v.z);
        } else {
          // the owner disconnected: put it back rather than leaving it frozen mid-air
          ball.position.set(...BALL_HOME[room]);
          ball.velocity.set(0, 0, 0);
        }
        scored.current = false;
      }
      // Nothing in hand: drop any throw that was queued, so a press made while holding the ball
      // cannot fire the moment you next pick something up.
      //
      // ...unless a GAME has the fire button, which is what player.chargeable means. This loop runs
      // at priority -1, i.e. before every room's own useFrame, so without that test it wiped
      // throwQueued and charging every single frame before the arcade could read them — and the bow
      // and the pistol, neither of which is the ball or the phone, could not be fired at all.
      if (player.held !== "phone" && !player.chargeable) {
        input.throwQueued = false;
        input.charging = false;
      }
      // bucket detection: the ball passes down through any rim that is currently standing — the
      // bedroom's, or the one over the arcade door. Both are worth the same, because a basket is a
      // basket and the board does not care which room you shot from.
      const bp = ballPos.current;
      if (!scored.current && rimScored(bp.x, bp.y, bp.z, lastBallY.current, ballVel.current.y)) {
        scored.current = true;
        completeQuest("basket");
        recordBasket(); // every made basket counts toward the leaderboard
        playSfx("cheer"); // the invisible crowd goes wild
      }
      lastBallY.current = bp.y;
      // if it ever leaves the room it is in, put it back — each room has its own floor and its own
      // walls, so what counts as lost and where it comes back are the room's business, not a
      // constant here (the arcade's hub alone is wider than the whole bedroom)
      if (ballLost(room, bp.x, bp.y, bp.z)) {
        const home = BALL_HOME[room];
        ball.position.set(home[0], home[1], home[2]);
        ball.velocity.set(0, 0, 0);
      }
    }
    // Mid-flight we stream the pose we just animated, not ballPos — that only catches up when the
    // physics worker reports back, so peers were being sent a stale position for a body we are
    // moving by hand, and the arc arrived at their end lagging and out of step.
    if (mineBall) {
      const flying = recallPhase.current === "flying";
      sendBall(flying ? tmpBall : ballPos.current, flying ? ZERO : ballVel.current, held.current);
    }
  }, -1);

  const ballTex = useTexture("/textures/room/basketball.jpg");

  return (
    <>
      <group ref={bodyRef} name="player" />
      <group ref={avatar}>
        <Avatar hand={hand} leftHand={leftHand} swing={swing} throwAnim={throwAnim} pitch={pitch} />
      </group>
      <mesh ref={ballRef} name="ball" castShadow>
        <sphereGeometry args={[BALL_R, q.sphereSegments, q.sphereSegments]} />
        <meshStandardMaterial map={ballTex} color="#d9a27a" roughness={0.9} />
      </mesh>
    </>
  );
};

export default Player;
