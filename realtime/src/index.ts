/// <reference types="@cloudflare/workers-types" />
export { Room } from "./room";

import { DEFAULT_ROOM, isRoomId } from "../../lib/netShared";

/**
 * Entry worker: the only job is to hand a websocket upgrade to the right Room object.
 *
 * One Durable Object per room, named by the ?r= parameter. The building has a bedroom and an
 * arcade, and they are separate objects on purpose: peer indices are only unique within one
 * object's lifetime and ball ownership is that object's state, so people in different rooms
 * genuinely cannot see or collide with each other.
 *
 * The name is validated against the shared allowlist rather than passed through, and that check is
 * the load-bearing line in this file: idFromName() will mint an object for ANY string, each with
 * its own storage and its own daily message budget, so an unvalidated name would be an unbounded
 * number of billable objects for anyone who can reach this URL.
 */

interface Env {
  ROOM: DurableObjectNamespace;
  /** optional: comma-separated list of allowed origins. Unset = allow anything (dev). */
  ALLOWED_ORIGINS?: string;
}

/**
 * Origin allowlist. An empty list allows anything (dev). Entries are either an exact origin
 * ("https://example.com") or a wildcard suffix ("*.vercel.app") — the wildcard form matters
 * because Vercel preview deployments get a fresh random hostname every build, and an
 * exact-match-only list would silently break multiplayer on every preview.
 */
const allowed = (env: Env, origin: string | null) => {
  const list = (env.ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!list.length) return true;
  if (!origin) return false;
  let host: string;
  try {
    host = new URL(origin).hostname;
  } catch {
    return false;
  }
  return list.some((entry) => (entry.startsWith("*.") ? host === entry.slice(2) || host.endsWith(entry.slice(1)) : entry === origin));
};

const worker = {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === "/health") return new Response("ok");
    if (url.pathname !== "/room") return new Response("not found", { status: 404 });

    // Origin allowlist: browsers send Origin on websocket upgrades, so this keeps the room from
    // being used as free infrastructure by anyone who finds the URL.
    if (!allowed(env, req.headers.get("Origin"))) return new Response("forbidden", { status: 403 });

    const r = url.searchParams.get("r") ?? DEFAULT_ROOM;
    if (!isRoomId(r)) return new Response("bad room", { status: 400 });

    const id = env.ROOM.idFromName(r);
    return env.ROOM.get(id).fetch(req);
  },
};

export default worker;
