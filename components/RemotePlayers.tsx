import { useSphere } from "@react-three/cannon";
import { Billboard } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useRef, useState } from "react";
import { Group, Mesh, Vector3 } from "three";
import { F_BALL, F_CROUCH, F_MOVING, INTERP_MS, samplePeer, usePeers, type Peer } from "../lib/net";
import { useQuality } from "../lib/quality";
import { playChatter } from "../lib/sfx";
import { ChatBubble, NamePlate, WalkingAvatar } from "./avatarPieces";
import { GROUP_BALL, GROUP_REMOTE, PLAYER_R } from "../lib/collision";

/**
 * Everyone else in the room. Renders nothing at all when multiplayer is off or nobody else is
 * here, so the single-player scene is untouched.
 *
 * Peers are drawn ~INTERP_MS behind the newest packet and lerped through the last few, which is
 * what lets the client send only 8 packets a second (and none at all while standing still)
 * without anyone looking like they are teleporting.
 */

/** How far the eye drops when crouching — mirrors CROUCH_DROP in Player.tsx. */
const CROUCH_DROP = 11;

/** Walk-cycle radians per world unit travelled. Tuned to match the local player's stride
 *  (9 rad/s at WALK 80), so a peer's legs move like yours do at the same speed. */
const SWING_PER_UNIT = 0.11;

const tmp = new Vector3();

const RemotePlayer = ({ peer, showName }: { peer: Peer; showName: boolean }) => {
  const root = useRef<Group>(null);
  const swing = useRef(0);
  const carrying = useRef(false);
  const lastPos = useRef(new Vector3());
  const placed = useRef(false); // the collider starts parked underground until the first real pose
  const bodyAt = useRef(new Vector3()); // where the collider was last put, for its velocity
  const bodyMoving = useRef(false);

  // The bubble is state (it changes the rendered tree), but `peer.chat` is mutated by the net layer,
  // so it's read here rather than being a prop. Set only on change — a per-frame setState would thrash.
  const [bubble, setBubble] = useState<string | null>(null);
  const spoken = useRef(0);

  useEffect(() => {
    const c = peer.chat;
    if (!c || c.at === spoken.current) return;
    spoken.current = c.at;
    playChatter(c.text, peer.i); // each peer index gets its own pitch, so voices stay distinct
  }, [peer.chat, peer.i]);

  // A body that exists purely so the ball can bounce off this person. Kinematic, so it shoves the ball
  // when they move rather than dead-stopping it, and masked to GROUP_BALL alone — it never meets the local
  // player's body, which is what keeps walking through each other (and clean spawns) working.
  const [, remoteBody] = useSphere<Mesh>(() => ({
    type: "Kinematic",
    args: [PLAYER_R],
    position: [0, -1000, 0], // parked underground until the first interpolated frame places it
    collisionFilterGroup: GROUP_REMOTE,
    collisionFilterMask: GROUP_BALL,
  }));

  useFrame((_, dt) => {
    const g = root.current;
    if (!g) return;

    // A peer exists from the moment they join, but the join packet carries no coordinates — they
    // sit at the room origin until their first movement packet, which draws a body standing in the
    // floor in the middle of the room. Stay invisible (and out of the physics world) until then.
    if (!peer.placed) {
      g.visible = false;
      return;
    }
    g.visible = true;

    // ---------- interpolate through the recent packets, INTERP_MS behind ----------
    const renderYaw = samplePeer(peer, performance.now() - INTERP_MS, tmp);

    // ---------- walk cycle from apparent speed ----------
    const moved = Math.hypot(tmp.x - lastPos.current.x, tmp.z - lastPos.current.z);
    lastPos.current.copy(tmp);
    if (moved > 0.001 && peer.flags & F_MOVING) swing.current += moved * SWING_PER_UNIT;
    else swing.current *= 0.9; // settle into a stand instead of freezing mid-stride
    carrying.current = !!(peer.flags & F_BALL);

    // the wire carries the physics body centre; the avatar's root is at floor level
    const crouch = peer.flags & F_CROUCH ? CROUCH_DROP : 0;
    g.position.set(tmp.x, tmp.y - PLAYER_R - crouch, tmp.z);
    g.rotation.y = renderYaw;
    // The collider tracks the body centre the wire carries, not the floor-level render root. Only
    // pushed when it actually moved: every api call crosses the bridge to the physics worker, and a
    // room of people standing still was posting one message per peer per frame for nothing.
    if (moved > 0.01 || !placed.current) {
      // A Kinematic body only shoves what it touches by its velocity; set the position alone and it
      // teleports through the ball instead of knocking it. One extra message, only while moving.
      if (placed.current && dt > 0) remoteBody.velocity.set((tmp.x - bodyAt.current.x) / dt, 0, (tmp.z - bodyAt.current.z) / dt);
      placed.current = true;
      remoteBody.position.set(tmp.x, tmp.y - crouch, tmp.z);
      bodyAt.current.copy(tmp);
      bodyMoving.current = true;
    } else if (bodyMoving.current) {
      bodyMoving.current = false;
      remoteBody.velocity.set(0, 0, 0);
    }

    // chat bubbles expire on the client — the room has no timers by design
    const c = peer.chat;
    const live = c && performance.now() < c.until ? c.text : null;
    if (live !== bubble) setBubble(live);
  });

  return (
    <group ref={root}>
      <WalkingAvatar skin={peer.skin} swing={swing} carrying={carrying} />
      {showName && (
        <Billboard position={[0, 38, 0]}>
          <NamePlate text={peer.name} width={7} />
        </Billboard>
      )}
      {bubble && (
        <Billboard position={[0, 47, 0]}>
          <ChatBubble text={bubble} />
        </Billboard>
      )}
    </group>
  );
};

const RemotePlayers = () => {
  const peers = usePeers();
  const q = useQuality();
  // low-end devices draw fewer bodies rather than dropping the frame rate for everyone
  const cap = q.tier === "low" ? 3 : 8;
  const shown = peers.slice(0, cap);
  return (
    <>
      {shown.map((p) => (
        <RemotePlayer key={p.i} peer={p} showName={q.tier !== "low" || shown.length <= 2} />
      ))}
    </>
  );
};

export default RemotePlayers;
