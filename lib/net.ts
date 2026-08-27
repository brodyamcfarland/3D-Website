import { useSyncExternalStore } from "react";
import { Vector3 } from "three";
import { getClientId } from "./clientId";
import { getProfile } from "./profile";
import type { AvatarSkin } from "./profileShared";
import {
  CHAT_BURST,
  CHAT_MS,
  CHAT_REFILL_MS,
  cleanChat,
  F_BALL,
  F_CROUCH,
  F_MOVING,
  F_SPRINT,
  IDLE_MS,
  KEEPALIVE_MS,
  packVec,
  SEND_HZ,
  type ClientMsg,
  type PeerInfo,
  type ServerMsg,
  type Vec3,
} from "./netShared";
import { bump } from "./stats";

/**
 * Multiplayer client. Always on: it dials the room below on every visit. If that room is
 * unreachable the reconnect backoff gives up quietly and the game plays exactly as it did
 * single-player, so a dead worker is never a broken site.
 *
 * Cost discipline lives on this side, because the client is what generates billable traffic:
 *  - nothing is sent while the player is standing still (dead-band on position and yaw)
 *  - at most SEND_HZ packets a second while moving
 *  - a hidden tab disconnects outright
 *  - IDLE_MS without input disconnects, and the next input reconnects
 */

/**
 * The room server (see realtime/). Hardcoded on purpose: multiplayer is always on, and this is a
 * public websocket endpoint the browser dials directly — there is nothing secret about it.
 * NEXT_PUBLIC_ROOM_URL still overrides it, which is only useful for pointing at a local
 * `npm run rt:dev` worker (ws://localhost:8787/room).
 */
const DEFAULT_ROOM_URL = "wss://portfolio-room.3d-portfolio-room.workers.dev/room";

export const ROOM_URL = process.env.NEXT_PUBLIC_ROOM_URL || DEFAULT_ROOM_URL;
/** False only if the URL above is blanked out — the room being unreachable is handled by the
 *  reconnect backoff, and the game simply stays single-player. */
export const netEnabled = () => !!ROOM_URL && !ROOM_URL.includes("CHANGEME");

// ---------- transport seam ----------
// Everything below talks to this interface, so moving off Cloudflare (to Ably, Supabase
// Realtime, a plain ws server, …) means writing one more implementation and nothing else.
export interface Transport {
  send(msg: ClientMsg): void;
  close(): void;
}
export interface TransportFactory {
  (handlers: { onMessage: (m: ServerMsg) => void; onOpen: () => void; onClose: () => void }): Transport;
}

const webSocketTransport: TransportFactory = ({ onMessage, onOpen, onClose }) => {
  const ws = new WebSocket(ROOM_URL);
  let closed = false;
  ws.onopen = onOpen;
  ws.onmessage = (e) => {
    try {
      onMessage(JSON.parse(e.data as string) as ServerMsg);
    } catch {
      /* ignore junk */
    }
  };
  ws.onerror = () => ws.close();
  ws.onclose = () => {
    if (!closed) {
      closed = true;
      onClose();
    }
  };
  return {
    send: (msg) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
    },
    close: () => {
      closed = true;
      try {
        ws.close();
      } catch {
        /* already gone */
      }
    },
  };
};

let makeTransport: TransportFactory = webSocketTransport;
/** Swap the transport (tests, or a different provider). Call before startNet(). */
export const setTransport = (f: TransportFactory) => {
  makeTransport = f;
};

// ---------- peer state ----------
export interface Peer {
  i: number;
  name: string;
  skin: AvatarSkin;
  /** interpolation endpoints: we render ~INTERP_MS behind the newest packet */
  from: { p: Vector3; y: number; t: number };
  to: { p: Vector3; y: number; t: number };
  flags: number;
  /** False until the first position packet lands. A join packet carries no coordinates, so a peer
   *  starts life at the room origin — which renders as a body standing waist-deep in the floor at
   *  the centre of the room. RemotePlayers keeps them hidden until this flips. */
  placed: boolean;
  /** current chat bubble; `until` is a performance.now() deadline, expired by the renderer */
  chat?: { text: string; until: number; at: number };
}

/** Render peers this far in the past so there is always a packet on both sides to lerp between.
 *  One send interval plus a margin. */
export const INTERP_MS = 1000 / SEND_HZ + 60;

const peers = new Map<number, Peer>();
let myIndex: number | null = null;

const listeners = new Set<() => void>();
const emit = () => {
  snapshot = [...peers.values()];
  listeners.forEach((l) => l());
};
let snapshot: Peer[] = [];
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const getSnapshot = () => snapshot;
const EMPTY: Peer[] = [];
/** Live peer list. Re-renders only on join/leave, never on movement (movement is read per frame). */
export const usePeers = () => useSyncExternalStore(subscribe, getSnapshot, () => EMPTY);

export const peerList = () => snapshot;

/** Dev diagnostics: why am I not seeing anyone? Read by the dev-only HUD badge. */
export const netStatus = () => ({
  url: ROOM_URL,
  connecting,
  open: !!transport,
  joined,
  me: myIndex,
  peers: peers.size,
  /** ms until the next reconnect attempt (the socket backs off after a failure) */
  retryIn: Math.max(0, Math.round(retryAt - performance.now())),
  /** ms of no input; past IDLE_MS the client hangs up until you move again */
  idleFor: lastActivity ? Math.round(performance.now() - lastActivity) : 0,
});

// ---------- ball ----------
/** null = nobody has claimed it; otherwise the peer index that owns the simulation. */
let ballOwner: number | null = null;
/** newest ball pose from the owner (only meaningful when someone else owns it) */
export const remoteBall = { p: new Vector3(), v: new Vector3(), held: false, at: 0, valid: false };

/** True when this client is allowed to simulate the ball, detect baskets and score.
 *  Single-player (net off, or alone in the room) always owns it. */
export const ownsBall = () => !netEnabled() || myIndex === null || ballOwner === null || ballOwner === myIndex;

/** Fires when ownership flips away from us, so Player.tsx can drop the ball it was holding. */
let onLostBall: (() => void) | null = null;
export const setOnLostBall = (f: (() => void) | null) => {
  onLostBall = f;
};

/** Ask for the ball. Optimistic: we assume it worked and the server corrects us if not. */
export const claimBall = () => {
  if (!transport || myIndex === null) return;
  if (ballOwner === myIndex) return;
  ballOwner = myIndex;
  send({ t: "c" });
};

export const sendBall = (p: Vector3, v: Vector3, held: boolean) => {
  if (!transport || !netEnabled() || ballOwner !== myIndex || myIndex === null) return;
  if (peers.size === 0) return; // nobody to relay it to
  if (!throttle(ballClock)) return;
  send({ t: "b", p: packVec(p.x, p.y, p.z), v: packVec(v.x, v.y, v.z), h: held ? 1 : 0 });
};

// ---------- chat ----------
/** Your own last line. The relay doesn't echo it back, but your avatar still needs one so the bubble
 *  shows up in the closet mirrors — which render from their own camera. Set even when alone. */
export const myChat = { text: "", until: 0, at: 0 };

/** Mirrors the server's token bucket so an honest client never has a line silently swallowed. */
const bucket = { tokens: CHAT_BURST, t: 0 };

/** How long until another message may be sent, in ms (0 = right now). Drives the composer's UI. */
export const chatCooldown = () => {
  const now = performance.now();
  const tokens = Math.min(CHAT_BURST, bucket.tokens + Math.floor((now - bucket.t) / CHAT_REFILL_MS));
  return tokens >= 1 ? 0 : CHAT_REFILL_MS - ((now - bucket.t) % CHAT_REFILL_MS);
};

/**
 * Say something. Returns false if it was rejected locally (empty, or still on cooldown).
 *
 * Deliberately not throttled through `throttle()` — that clock is for the movement stream. It does
 * reconnect first, because a visitor who has been reading for IDLE_MS has already been hung up on.
 */
export const sendChat = (raw: string): string | null => {
  if (!netEnabled()) return null;
  const text = cleanChat(raw);
  if (!text) return null;

  const now = performance.now();
  const gained = Math.floor((now - bucket.t) / CHAT_REFILL_MS);
  if (gained > 0) {
    bucket.tokens = Math.min(CHAT_BURST, bucket.tokens + gained);
    bucket.t = now;
  }
  if (bucket.tokens < 1) return null;

  // your own bubble goes up regardless of whether anyone is listening
  myChat.text = text;
  myChat.at = now;
  myChat.until = now + CHAT_MS;

  lastActivity = now; // typing is activity: don't let the idle timer hang up mid-conversation
  if (!transport) {
    retryAt = 0;
    connect();
    return null; // the socket won't be open yet; the line is dropped rather than queued
  }
  bump("chats"); // counted once the line is really said — the dropped-while-connecting case above isn't
  // Alone in the room there is nobody to hear it, and a packet nobody receives is pure cost.
  if (!joined || peers.size === 0) return text;

  bucket.tokens--;
  send({ t: "m", m: text });
  return text;
};

/** Tell the room about an outfit change; the join packet's skin is otherwise the only one peers see. */
export const sendSkin = (skin: AvatarSkin) => {
  if (!transport || !joined || peers.size === 0) return;
  send({ t: "s", s: skin });
};

// ---------- connection ----------
let transport: Transport | null = null;
let connecting = false;
let joined = false;
let retryAt = 0;
let retries = 0;
/** One-shot override for the next backoff, in ms (see the "dupe" kick). */
let standDown = 0;
let lastActivity = 0;
let keepaliveTimer: ReturnType<typeof setInterval> | null = null;

const send = (m: ClientMsg) => transport?.send(m);

const reset = () => {
  peers.clear();
  myIndex = null;
  ballOwner = null;
  remoteBall.valid = false;
  joined = false;
  emit();
};

const teardown = () => {
  if (keepaliveTimer) clearInterval(keepaliveTimer);
  keepaliveTimer = null;
  transport?.close();
  transport = null;
  connecting = false;
  reset();
};

const onMessage = (m: ServerMsg) => {
  switch (m.t) {
    case "w": {
      myIndex = m.you;
      ballOwner = m.owner;
      for (const p of m.peers) addPeer(p);
      last.flags = -1;
      joined = true;
      emit();
      return;
    }
    case "j":
      addPeer(m.peer);
      last.flags = -1;
      emit();
      return;
    case "l":
      peers.delete(m.i);
      emit();
      return;
    case "u": {
      const peer = peers.get(m.i);
      if (!peer) return;
      const now = performance.now();
      const to = { p: new Vector3(m.p[0], m.p[1], m.p[2]), y: m.y, t: now };
      // On the FIRST packet both ends of the interpolation are the new spot: the placeholder the
      // peer was created with sits at the room origin, and lerping out of it would walk a body up
      // through the floor in the middle of the room.
      peer.from = peer.placed ? peer.to : { p: to.p.clone(), y: to.y, t: now };
      peer.to = to;
      peer.placed = true;
      peer.flags = m.f;
      return;
    }
    case "b": {
      remoteBall.p.set(m.p[0], m.p[1], m.p[2]);
      remoteBall.v.set(m.v[0], m.v[1], m.v[2]);
      remoteBall.held = !!m.h;
      remoteBall.at = performance.now();
      remoteBall.valid = true;
      return;
    }
    case "bo": {
      const lost = ballOwner === myIndex && m.i !== myIndex;
      ballOwner = m.i;
      if (m.i === null) remoteBall.valid = false;
      if (lost) onLostBall?.();
      return;
    }
    case "m": {
      const peer = peers.get(m.i);
      if (!peer) return;
      const now = performance.now();
      peer.chat = { text: m.m, until: now + CHAT_MS, at: now };
      emit(); // movement deliberately doesn't emit, so a bubble would never render without this
      return;
    }
    case "s": {
      const peer = peers.get(m.i);
      if (!peer) return;
      peer.skin = m.s;
      emit();
      return;
    }
    case "x": {
      // full / over budget / flooding: stop trying for a while and stay single-player
      retries = m.r === "full" ? 4 : 8;
      // "dupe" is this same device in another tab, and that tab is the one being looked at. Coming
      // straight back would just kick it out again, and the two would trade the room back and forth
      // every half minute — each swap parading a copy of your own avatar through the room.
      if (m.r === "dupe") standDown = 5 * 60_000;
      teardown();
      return;
    }
  }
};

const addPeer = (info: PeerInfo) => {
  if (myIndex !== null && info.i === myIndex) return;
  const now = performance.now();
  const p = new Vector3(0, 0, 0);
  peers.set(info.i, {
    i: info.i,
    name: info.n,
    skin: info.s,
    from: { p: p.clone(), y: 0, t: now },
    to: { p: p.clone(), y: 0, t: now },
    flags: 0,
    placed: false, // the origin above is a placeholder; nothing renders until a real packet lands
  });
};

const connect = () => {
  if (transport || connecting || !netEnabled()) return;
  if (typeof document !== "undefined" && document.hidden) return;
  if (performance.now() < retryAt) return;
  const profile = getProfile();
  if (!profile) return; // no character yet — nothing to show other people

  connecting = true;
  transport = makeTransport({
    onOpen: () => {
      connecting = false;
      retries = 0;
      send({ t: "j", id: getClientId(), n: profile.name, s: profile.skin });
      keepaliveTimer = setInterval(() => {
        if (joined) send({ t: "k" });
      }, KEEPALIVE_MS);
    },
    onMessage,
    onClose: () => {
      // exponential backoff, capped — a room that is down must not turn into a reconnect storm
      retries = Math.min(retries + 1, 8);
      retryAt = performance.now() + (standDown || Math.min(30_000, 1000 * 2 ** retries));
      standDown = 0;
      teardown();
    },
  });
};

/** Called once the character screen is dismissed. Safe to call repeatedly. */
export const startNet = () => {
  if (!netEnabled()) return;
  lastActivity = performance.now();
  connect();
};

export const stopNet = () => {
  retryAt = 0;
  retries = 0;
  teardown();
};

if (typeof document !== "undefined") {
  // A backgrounded tab must cost nothing at all.
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) teardown();
    else if (lastActivity) {
      retryAt = 0;
      retries = 0;
      connect();
    }
  });
}

// ---------- outbound state ----------
const last = { x: 0, y: 0, z: 0, yaw: 0, flags: -1, t: 0 };
const stateClock = { t: 0 };
const ballClock = { t: 0 };
const MIN_INTERVAL = 1000 / SEND_HZ;

const throttle = (clock: { t: number }) => {
  const now = performance.now();
  if (now - clock.t < MIN_INTERVAL) return false;
  clock.t = now;
  return true;
};

/** Position/yaw movement below these is not worth a packet. The room is ~6 cm per unit. */
const POS_EPS = 0.6;
const YAW_EPS = 0.02;

export const flagsFor = (moving: boolean, crouch: boolean, hasBall: boolean, sprint: boolean) =>
  (moving ? F_MOVING : 0) | (crouch ? F_CROUCH : 0) | (hasBall ? F_BALL : 0) | (sprint ? F_SPRINT : 0);

/**
 * Called every frame by Player.tsx. Sends only when something actually changed and at most
 * SEND_HZ times a second — a player reading the room sends nothing, which is most of a visit.
 */
export const sendState = (pos: Vector3, yaw: number, flags: number) => {
  if (!netEnabled()) return;
  const now = performance.now();

  const moved = Math.abs(pos.x - last.x) > POS_EPS || Math.abs(pos.y - last.y) > POS_EPS || Math.abs(pos.z - last.z) > POS_EPS;
  const turned = Math.abs(yaw - last.yaw) > YAW_EPS;
  const changed = moved || turned || flags !== last.flags;

  if (changed) lastActivity = now;
  // long enough with nobody touching the controls: hang up entirely and reconnect on the next move
  if (transport && now - lastActivity > IDLE_MS) {
    teardown();
    return;
  }
  if (!transport) {
    if (changed) connect();
    return;
  }
  if (!joined || !changed) return;
  // Alone in the room, which at low traffic is most visits: keep the socket open so we hear
  // about an arrival, but send nothing. Drops a solo visit from ~800 packets to ~12 keepalives.
  if (peers.size === 0) return;
  if (!throttle(stateClock)) return;

  last.x = pos.x;
  last.y = pos.y;
  last.z = pos.z;
  last.yaw = yaw;
  last.flags = flags;
  send({ t: "u", p: packVec(pos.x, pos.y, pos.z) as Vec3, y: Math.round(yaw * 1000) / 1000, f: flags });
};

export { F_BALL, F_CROUCH, F_MOVING, F_SPRINT };
