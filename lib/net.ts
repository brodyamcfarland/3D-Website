import { useSyncExternalStore } from "react";
import { Vector3 } from "three";
import { getClientId } from "./clientId";
import { getProfile } from "./profile";
import type { AvatarSkin } from "./profileShared";
import {
  DEFAULT_ROOM,
  type RoomId,
  CHAT_BURST,
  CHAT_LOG_MAX,
  CHAT_LOG_MS,
  CHAT_MAX_PER_MIN,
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

/** Which room this client is dialling. Only ever changed through setNetRoom(), which hangs up first. */
let netRoom: RoomId = DEFAULT_ROOM;
const roomUrl = () => `${ROOM_URL}?r=${netRoom}`;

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
  const ws = new WebSocket(roomUrl());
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
  /** the last few poses, oldest first, stamped with arrival time; rendered ~INTERP_MS behind (see samplePeer) */
  buf: PeerSample[];
  flags: number;
  /** False until the first position packet lands. A join packet carries no coordinates, so a peer
   *  starts life at the room origin — which renders as a body standing waist-deep in the floor at
   *  the centre of the room. RemotePlayers keeps them hidden until this flips. */
  placed: boolean;
  /** current chat bubble; `until` is a performance.now() deadline, expired by the renderer */
  chat?: { text: string; until: number; at: number };
  /** inbound spam guard: this peer's token bucket and last line, mirrored from the server's */
  said: { tokens: number; t: number; last: string };
}

/** Render peers this far in the past so there is always a packet on both sides to lerp between.
 *  One send interval plus a margin. */
export const INTERP_MS = 1000 / SEND_HZ + 60;

export interface PeerSample {
  p: Vector3;
  y: number;
  t: number;
}
const BUF_LEN = 6; // ~0.75 s at SEND_HZ: comfortably more than INTERP_MS of history

/**
 * Where to draw a peer at render time `t` (already INTERP_MS in the past): between the two samples
 * that bracket it. Keeping a short history instead of just the last two packets is what stops the
 * pause-then-snap: with two, every arrival replaced the segment the renderer was still halfway along.
 */
export const samplePeer = (peer: Peer, t: number, out: Vector3): number => {
  const b = peer.buf;
  if (t <= b[0].t) return (out.copy(b[0].p), b[0].y);
  for (let i = 1; i < b.length; i++) {
    if (t <= b[i].t) {
      const a = b[i - 1],
        c = b[i];
      const k = (t - a.t) / (c.t - a.t || 1);
      out.lerpVectors(a.p, c.p, k);
      let d = (c.y - a.y) % (Math.PI * 2); // shortest way round, so a turn past ±π doesn't spin
      if (d > Math.PI) d -= Math.PI * 2;
      if (d < -Math.PI) d += Math.PI * 2;
      return a.y + d * k;
    }
  }
  const last = b[b.length - 1];
  return (out.copy(last.p), last.y); // they stopped sending: they stopped moving
};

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
  url: roomUrl(),
  room: netRoom,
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

// ---------- chat log ----------
/**
 * The corner chat log: the last few lines said in the room, newest last. Purely client-side and
 * purely in memory — the room relays messages and stores nothing, so reloading the page is the same
 * as never having heard them. Lines age out after CHAT_LOG_MS.
 */
export interface ChatLine {
  /** stable render key; the log is a queue, so array indices shift */
  key: number;
  name: string;
  text: string;
  /** wall clock, because the log renders an age ("2m") rather than a countdown */
  at: number;
  /** your own line, which the relay never echoes back — pushed locally when it is sent */
  self: boolean;
}

const chatLog: ChatLine[] = [];
let chatKey = 0;
const chatListeners = new Set<() => void>();
let chatSnapshot: ChatLine[] = [];
const EMPTY_LOG: ChatLine[] = [];

const emitChat = () => {
  chatSnapshot = [...chatLog];
  chatListeners.forEach((l) => l());
};

const pushChatLine = (name: string, text: string, self: boolean) => {
  chatLog.push({ key: ++chatKey, name, text, at: Date.now(), self });
  // the box only has room for so many; the oldest go early rather than growing a scrollback
  if (chatLog.length > CHAT_LOG_MAX) chatLog.splice(0, chatLog.length - CHAT_LOG_MAX);
  emitChat();
};

/** Drop everything past CHAT_LOG_MS. Driven by the log's own ticker — the store has no timer of its
 *  own, so a room nobody is chatting in costs nothing. Returns true if anything was dropped. */
export const pruneChatLog = () => {
  const cut = Date.now() - CHAT_LOG_MS;
  let gone = 0;
  // lines are appended in order, so everything expired is a prefix
  while (gone < chatLog.length && chatLog[gone].at <= cut) gone++;
  if (!gone) return false;
  chatLog.splice(0, gone);
  emitChat();
  return true;
};

const subscribeChat = (l: () => void) => {
  chatListeners.add(l);
  return () => {
    chatListeners.delete(l);
  };
};
const getChatSnapshot = () => chatSnapshot;
/** Live chat log, oldest first. */
export const useChatLog = () => useSyncExternalStore(subscribeChat, getChatSnapshot, () => EMPTY_LOG);

/** Mirrors the server's token bucket so an honest client never has a line silently swallowed.
 *  `last` and the rolling minute mirror the server's other two rules (see chatAllowed in
 *  realtime/src/room.ts): a repeat of your own last line is dropped, and the per-minute ceiling is
 *  refused here rather than being allowed to reach the server, which answers it by kicking you. */
const bucket = { tokens: CHAT_BURST, t: 0, last: "", min: 0, minAt: 0 };

/** A line said while the socket was down. The client hangs up after IDLE_MS of no input and on a
 *  hidden tab, so "stand still, read, then type" is an ordinary way to arrive here — the line is
 *  held and sent once the room answers, rather than silently vanishing. */
let pending: { text: string; at: number } | null = null;
/** Past this a held line has fallen out of the conversation it belonged to, so it is dropped. */
const PENDING_MS = 20_000;

/** How long until another message may be sent, in ms (0 = right now). Drives the composer's UI. */
export const chatCooldown = () => {
  const now = performance.now();
  const tokens = Math.min(CHAT_BURST, bucket.tokens + Math.floor((now - bucket.t) / CHAT_REFILL_MS));
  return tokens >= 1 ? 0 : CHAT_REFILL_MS - ((now - bucket.t) % CHAT_REFILL_MS);
};

/**
 * Say something. Returns the line as it was said, or null if it was rejected locally (empty, still
 * on cooldown, a repeat of your own last line, or the socket was down and had to be redialled).
 *
 * Deliberately not throttled through `throttle()` — that clock is for the movement stream.
 */
export const sendChat = (raw: string): string | null => {
  if (!netEnabled()) return null;
  const text = cleanChat(raw);
  if (!text) return null;

  const now = performance.now();
  lastActivity = now; // typing is activity: don't let the idle timer hang up mid-conversation

  const gained = Math.floor((now - bucket.t) / CHAT_REFILL_MS);
  if (gained > 0) {
    bucket.tokens = Math.min(CHAT_BURST, bucket.tokens + gained);
    bucket.t = now;
  }
  if (bucket.tokens < 1) return null;
  if (text === bucket.last) return null; // saying the same thing twice in a row is spam, not conversation
  if (now - bucket.minAt >= 60_000) {
    bucket.min = 0;
    bucket.minAt = now;
  }
  // stop one short of the server's ceiling: reaching it there costs the socket, not just the line
  if (bucket.min >= CHAT_MAX_PER_MIN) return null;

  bucket.tokens--;
  bucket.min++;
  bucket.last = text;

  // your own bubble goes up regardless of whether anyone is listening
  myChat.text = text;
  myChat.at = now;
  myChat.until = now + CHAT_MS;
  // …and so does your own log line, whether or not anyone is on the other end. You said it, so it
  // belongs in your log — a line that vanishes as you press Enter reads as the chat being broken.
  pushChatLine(getProfile()?.name || "you", text, true);
  bump("chats");

  // Hung up on for idling: redial and hold the line for the welcome packet to flush.
  if (!transport) {
    pending = { text, at: now };
    retryAt = 0;
    connect();
    return text;
  }
  // Alone in the room there is nobody to hear it, and a packet nobody receives is pure cost.
  if (!joined || peers.size === 0) return text;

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
      // a line typed while the socket was down, now that there is finally someone to hear it
      if (pending) {
        const held = pending;
        pending = null;
        if (peers.size > 0 && performance.now() - held.at < PENDING_MS) send({ t: "m", m: held.text });
      }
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
      const sample = { p: new Vector3(m.p[0], m.p[1], m.p[2]), y: m.y, t: now };
      // On the FIRST packet the history is just the new spot: the placeholder the peer was created
      // with sits at the room origin, and lerping out of it would walk a body up through the floor.
      if (!peer.placed) peer.buf = [sample];
      else {
        // Nothing is sent while standing still, so after a pause the previous sample can be seconds
        // old. Pin "they were still there" one send interval before this one, or the peer would
        // drift across the whole pause instead of starting to walk when they did.
        const prev = peer.buf[peer.buf.length - 1];
        if (now - prev.t > 2 * (1000 / SEND_HZ)) peer.buf.push({ p: prev.p.clone(), y: prev.y, t: now - 1000 / SEND_HZ });
        peer.buf.push(sample);
        if (peer.buf.length > BUF_LEN) peer.buf.splice(0, peer.buf.length - BUF_LEN);
      }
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
      // The room enforces this too, but it is the only thing standing between a hand-rolled client
      // and a wall of text over the screen — so the same bucket runs here, where the damage would be.
      const said = peer.said;
      const back = Math.floor((now - said.t) / CHAT_REFILL_MS);
      if (back > 0) {
        said.tokens = Math.min(CHAT_BURST, said.tokens + back);
        said.t = now;
      }
      if (said.tokens < 1 || m.m === said.last) return;
      said.tokens--;
      said.last = m.m;

      pushChatLine(peer.name, m.m, false);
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
    buf: [{ p, y: 0, t: now }],
    flags: 0,
    placed: false, // the origin above is a placeholder; nothing renders until a real packet lands
    said: { tokens: CHAT_BURST, t: now, last: "" },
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

/**
 * Point the client at a different room.
 *
 * A hard hangup and redial, not a hot swap, and it has to be: the peer index `i` is only unique
 * within one Durable Object's lifetime, so a stale peer map would render strangers from the other
 * room, and ball ownership is that object's state. teardown() already clears everything that is
 * per-room (peers, myIndex, ballOwner, remoteBall.valid, joined).
 */
export const setNetRoom = (id: RoomId) => {
  if (id === netRoom) return;
  netRoom = id;
  const wasUp = !!transport || connecting;
  teardown();
  // The outbound dedupe is per-room too. flagsFor() only ever returns 0..15, so -1 guarantees the
  // first packet in the new room goes out even if you happen to have spawned near where you left.
  last.flags = -1;
  retryAt = 0;
  retries = 0;
  if (wasUp) connect();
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
