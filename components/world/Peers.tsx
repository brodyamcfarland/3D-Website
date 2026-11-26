import { Vector3 } from "three";
import { F_SKATE, INTERP_MS, samplePeer, usePeers, type Peer } from "../../lib/net";
import { toMetres } from "../../lib/layout";
import { getWorld } from "../../lib/sidewalk";
import { F_SPRINT } from "../../lib/netShared";
import Rider, { type RiderPose } from "./Rider";

/**
 * The wire only carries position, heading and a boost flag, so a peer's velocity (which drives how
 * far they lean into the flight) and bank are inferred from how they move. Kept per peer object,
 * outside React — it's frame-loop state.
 */
interface Motion {
  last: Vector3;
  vel: Vector3;
  yaw: number;
  turn: number;
}
const motion = new WeakMap<Peer, Motion>();
const step = new Vector3();
const metres = new Vector3();

const wrap = (a: number) => {
  let d = a % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};

const peerPose = (peer: Peer) => (o: RiderPose, dt: number) => {
  if (!peer.placed) return false;
  const yaw = samplePeer(peer, performance.now() - INTERP_MS, o.pos);
  let m = motion.get(peer);
  if (!m) {
    m = { last: o.pos.clone(), vel: new Vector3(), yaw, turn: 0 };
    motion.set(peer, m);
  }
  const k = 1 - Math.exp(-8 * dt);
  if (dt > 0) {
    step.copy(o.pos).sub(m.last).divideScalar(dt);
    if (step.lengthSq() < 400 * 400) m.vel.lerp(step, k); // ignore teleports
  }
  m.last.copy(o.pos);
  m.turn += (wrap(yaw - m.yaw) / Math.max(dt, 1e-4) - m.turn) * k;
  m.yaw = yaw;

  o.yaw = yaw;
  o.vel.copy(m.vel);
  o.boost = peer.flags & F_SPRINT ? 1 : 0;
  o.roll = Math.max(-1, Math.min(1, m.turn * 0.3));
  o.punch = 99;
  // on a board: the position is where the wheels are; the slope under them comes off the ground
  o.skate = peer.flags & F_SKATE ? 1 : 0;
  o.air = false;
  o.normal.set(0, 1, 0);
  if (o.skate) {
    toMetres(o.pos, metres);
    const g = getWorld().groundAt(metres.x, metres.z, metres.y + 0.3);
    o.air = metres.y > g.height + 0.15;
    if (!o.air) o.normal.set(g.normal.z, g.normal.y, -g.normal.x);
  }
  return true;
};

/** The beanie colour rides the skin's topColor (see lib/me.ts). */
const PeerRider = ({ peer }: { peer: Peer }) => (
  <Rider color={peer.skin?.topColor ?? "#eab308"} name={peer.name} chat={peer.chat ?? null} pose={peerPose(peer)} />
);

/** Everyone else in the room. Renders nothing while you're alone or offline. */
const Peers = () => {
  const peers = usePeers();
  return (
    <>
      {peers.map((p) => (
        <PeerRider key={p.i} peer={p} />
      ))}
    </>
  );
};

export default Peers;
