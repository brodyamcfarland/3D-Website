// Multiplayer wire protocol, shared by the client (lib/net.ts) and the Cloudflare room
// Durable Object (realtime/src/room.ts). Server-safe: no three/DOM imports.
//
// Keys are one or two characters on purpose. Every byte here is multiplied by the room size
// and the send rate, and the whole design goal is that a busy room still costs nothing.

import type { AvatarSkin } from "./profileShared";

/** Hard ceiling on people in one room. Beyond this the N^2 relay cost (and the bedroom) stops
 *  being reasonable, so extra visitors are told the room is full and stay single-player. */
export const ROOM_CAP = 8;

/** Max state packets a client may send per second before the server starts dropping them.
 *  The client aims for SEND_HZ; this is the abuse ceiling, well above it. */
export const MAX_PACKET_HZ = 20;

/** Client send rate while actually moving. Standing still sends nothing at all. */
export const SEND_HZ = 8;

/** No movement for this long → the client closes the socket entirely (costs nothing while away)
 *  and silently reconnects on the next input. Portfolio visitors idle a lot. */
export const IDLE_MS = 90_000;

/** Keepalive cadence while connected but still. Cheap (4/min) and keeps presence honest. */
export const KEEPALIVE_MS = 25_000;

/** Server drops a connection that has gone quiet for longer than this. */
export const STALE_MS = 70_000;

// ---------- avatar state flags (bitfield, packed into one number) ----------
export const F_MOVING = 1;
export const F_CROUCH = 2;
export const F_BALL = 4;
export const F_SPRINT = 8;

export type Vec3 = [number, number, number];

/** Public identity of a connected peer, exactly as it is broadcast to everyone in the room. Name
 *  and skin ride the join packet rather than being looked up through /api/profile, so peers cost
 *  the Vercel side exactly zero requests.
 *
 *  Deliberately NO clientId. That value is the only credential /api/profile, /api/scores and
 *  /api/unlocks accept, so handing every visitor a list of everyone else's would let anyone in the
 *  room rewrite a stranger's character. Nothing on the render path wants it: the relay dedupes a
 *  visitor's second tab by it server-side, where it stays inside the socket attachment. */
export interface PeerInfo {
  /** short per-connection index, unique within the room's lifetime */
  i: number;
  n: string;
  s: AvatarSkin;
}

// ---------- rooms ----------
/**
 * Every room a client may dial, and therefore every Durable Object this worker will ever create.
 *
 * It lives in the wire module rather than in lib/rooms.ts because a room id is *addressing*: the
 * worker has to validate against exactly the list the client picks from, and lib/rooms.ts imports
 * React and three. It is deliberately not a field on any message either — the socket already
 * implies the room, so putting it in the frame would cost bytes on every packet to say something
 * the connection already said.
 *
 * The validation on the worker side is the load-bearing part: idFromName() will mint a Durable
 * Object for any string at all, each with its own storage and its own daily budget, so an
 * unvalidated name is an unbounded number of billable objects for anyone who can reach the URL.
 */
export const ROOM_IDS = ["bedroom", "arcade"] as const;
export type RoomId = (typeof ROOM_IDS)[number];
export const DEFAULT_ROOM: RoomId = "bedroom";
export const isRoomId = (v: unknown): v is RoomId => typeof v === "string" && (ROOM_IDS as readonly string[]).includes(v);

// ---------- chat ----------
/** Longest chat message. Bubbles are read at a glance across a room, not scrolled. */
export const CHAT_MAX = 80;
/** How long a bubble floats above its speaker before fading. Expired client-side — the room has no timers. */
export const CHAT_MS = 8000;
/** How long a line survives in the corner chat log. Nothing is stored anywhere, so this is the
 *  entire history anyone ever has of the room's conversation. */
export const CHAT_LOG_MS = 5 * 60_000;
/** Most lines the log shows at once; older ones fall off the top before they expire. */
export const CHAT_LOG_MAX = 10;
// Chat spam control: a token bucket, sized so a real back-and-forth never notices it and a script
// can't spend the room's daily budget. Enforced on the server; the client self-limits to the same
// numbers so an honest visitor never trips it.
/** Messages you may fire off back-to-back before the refill rate starts to bite. */
export const CHAT_BURST = 4;
/** One token comes back this often. Sustained rate ends up ~40/min, well under a conversation's needs. */
export const CHAT_REFILL_MS = 1500;
/** Hard ceiling. Past this it isn't a conversation, so the socket is dropped rather than throttled. */
export const CHAT_MAX_PER_MIN = 20;

/**
 * Clean a chat message, or null to drop it. Deliberately not cleanName: that one's charset forbids
 * punctuation, which is right for a name and useless for a sentence.
 */
export const cleanChat = (raw: unknown): string | null => {
  if (typeof raw !== "string") return null;
  // strip control characters (including anything that could break the bubble's line layout)
  const text = raw
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, CHAT_MAX);
  return text || null;
};

// ---------- client → server ----------
export type ClientMsg =
  | { t: "j"; id: string; n: string; s: AvatarSkin }
  | { t: "u"; p: Vec3; y: number; f: number }
  | { t: "b"; p: Vec3; v: Vec3; h: 0 | 1 }
  | { t: "c" }
  | { t: "m"; m: string }
  | { t: "s"; s: AvatarSkin }
  | { t: "k" };

// ---------- server → client ----------
export type ServerMsg =
  | { t: "w"; you: number; peers: PeerInfo[]; owner: number | null }
  | { t: "j"; peer: PeerInfo }
  | { t: "l"; i: number }
  | { t: "u"; i: number; p: Vec3; y: number; f: number }
  | { t: "b"; p: Vec3; v: Vec3; h: 0 | 1 }
  | { t: "bo"; i: number | null }
  // chat carries no name: every client already has one from the join packet
  | { t: "m"; i: number; m: string }
  | { t: "s"; i: number; s: AvatarSkin }
  | { t: "x"; r: "full" | "budget" | "flood" | "bad" | "dupe" };

/** Positions are quantised to 2 decimals before sending — the room is ~6 cm per unit, so this is
 *  sub-millimetre and it keeps the JSON short. */
export const q2 = (n: number) => Math.round(n * 100) / 100;

export const packVec = (x: number, y: number, z: number): Vec3 => [q2(x), q2(y), q2(z)];

/** Cheap shape check so one malformed packet can't take the room down. */
export const isVec3 = (v: unknown): v is Vec3 =>
  Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === "number" && Number.isFinite(n) && Math.abs(n) < 1e4);
