/// <reference types="@cloudflare/workers-types" />
export { Room } from "./room";

/**
 * Entry worker: the only job is to hand a websocket upgrade to the one Room object.
 * Everything lives in a single room named "bedroom" — there is one bedroom in this portfolio,
 * so there is one Durable Object. (If it ever needs instancing, name the room per shard here.)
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

    const id = env.ROOM.idFromName("bedroom");
    return env.ROOM.get(id).fetch(req);
  },
};

export default worker;
