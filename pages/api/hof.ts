import type { NextApiRequest, NextApiResponse } from "next";
import { getIp, getRedis, overDailyBudget, overLimit } from "../../lib/apiKv";
import { CLIENT_ID_RE, HofEntry, PlayerProfile } from "../../lib/profileShared";

const HOF = "hof"; // HASH: clientId → JSON HofEntry (outfit snapshot at induction)
const PROFILES = "profiles";

export const config = { api: { bodyParser: { sizeLimit: "4kb" } } };

const parse = <T,>(raw: unknown): T | null => {
  try {
    const v: unknown = typeof raw === "string" ? JSON.parse(raw) : raw;
    return v && typeof v === "object" ? (v as T) : null;
  } catch {
    return null;
  }
};

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const db = getRedis();
  if (!db) return res.status(503).json({ error: "storage not configured" });
  res.setHeader("Cache-Control", "no-store");
  try {
    if (await overDailyBudget(db)) return res.status(503).json({ error: "daily capacity reached" });

    if (req.method === "GET") {
      if (await overLimit(db, `rl:hof-get:${getIp(req)}`, 30)) return res.status(429).json({ error: "slow down" });
      const all = await db.hgetall<Record<string, unknown>>(HOF);
      const entries = Object.values(all ?? {})
        .map((raw) => parse<HofEntry>(raw))
        .filter((e): e is HofEntry => !!e)
        .sort((a, b) => a.at - b.at) // founders first
        .slice(0, 96); // the stands hold 16 tiers × 6 trophies
      // global + slow-moving: let Vercel's CDN absorb most reads
      res.setHeader("Cache-Control", "public, s-maxage=30, stale-while-revalidate=60");
      return res.status(200).json({ entries });
    }

    if (req.method === "POST") {
      if (await overLimit(db, `rl:hof:${getIp(req)}`, 10)) return res.status(429).json({ error: "slow down" });
      const body = req.body as { clientId?: unknown } | null;
      const clientId = body?.clientId;
      if (typeof clientId !== "string" || !CLIENT_ID_RE.test(clientId)) return res.status(400).json({ error: "bad clientId" });
      const existing = await db.hget<unknown>(HOF, clientId);
      if (existing) return res.status(200).json({ ok: true, already: true }); // once you're in, you're in
      const profile = parse<PlayerProfile>(await db.hget<unknown>(PROFILES, clientId));
      if (!profile) return res.status(403).json({ error: "no character" });
      const entry: HofEntry = { clientId, name: profile.name, skin: profile.skin, at: Date.now() };
      await db.hset(HOF, { [clientId]: JSON.stringify(entry) });
      // hand the entry back so the inductee's client can show it without waiting out the CDN TTL
      return res.status(200).json({ ok: true, entry });
    }

    if (req.method === "DELETE") {
      const key = process.env.WHITEBOARD_ADMIN_KEY;
      const given = req.headers["x-wb-admin"];
      if (!key) return res.status(404).json({ error: "not found" });
      if (typeof given !== "string" || given !== key) return res.status(401).json({ error: "unauthorized" });
      const clientId = req.query.clientId;
      if (typeof clientId === "string" && CLIENT_ID_RE.test(clientId)) await db.hdel(HOF, clientId);
      else await db.del(HOF);
      return res.status(200).json({ ok: true });
    }

    res.setHeader("Allow", "GET, POST, DELETE");
    return res.status(405).json({ error: "method not allowed" });
  } catch {
    return res.status(500).json({ error: "server error" });
  }
}
