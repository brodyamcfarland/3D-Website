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

/** Public identity of a connected peer. Name + skin ride the join packet rather than being
 *  looked up through /api/profile, so peers cost the Vercel side exactly zero requests. */
export interface PeerInfo {
  /** short per-connection index, unique within the room's lifetime */
  i: number;
  /** device clientId — used to dedupe a visitor with two tabs open */
  id: string;
  n: string;
  s: AvatarSkin;
}

// ---------- client → server ----------
export type ClientMsg =
  | { t: "j"; id: string; n: string; s: AvatarSkin }
  | { t: "u"; p: Vec3; y: number; f: number }
  | { t: "b"; p: Vec3; v: Vec3; h: 0 | 1 }
  | { t: "c" }
  | { t: "k" };

// ---------- server → client ----------
export type ServerMsg =
  | { t: "w"; you: number; peers: PeerInfo[]; owner: number | null }
  | { t: "j"; peer: PeerInfo }
  | { t: "l"; i: number }
  | { t: "u"; i: number; p: Vec3; y: number; f: number }
  | { t: "b"; p: Vec3; v: Vec3; h: 0 | 1 }
  | { t: "bo"; i: number | null }
  | { t: "x"; r: "full" | "budget" | "flood" | "bad" };

/** Positions are quantised to 2 decimals before sending — the room is ~6 cm per unit, so this is
 *  sub-millimetre and it keeps the JSON short. */
export const q2 = (n: number) => Math.round(n * 100) / 100;

export const packVec = (x: number, y: number, z: number): Vec3 => [q2(x), q2(y), q2(z)];

/** Cheap shape check so one malformed packet can't take the room down. */
export const isVec3 = (v: unknown): v is Vec3 =>
  Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === "number" && Number.isFinite(n) && Math.abs(n) < 1e4);
