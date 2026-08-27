import type { NextApiRequest, NextApiResponse } from "next";
import { adminDenied, getIp, getRedis, overDailyBudget, overLimit } from "../../lib/apiKv";
import { CLIENT_ID_RE } from "../../lib/profileShared";
import { COUNTER_KEYS, SiteStats } from "../../lib/statsShared";

/**
 * Site-wide stats for the poster on the wall.
 *  - `stats:counters` HASH: event counters bumped by the client in batches (allow-listed keys only)
 *  - `stats:visitors` SET: every clientId that has ever reported anything
 *  - the rest is derived read-only from the other features' keys (easy button, HoF, profiles, hoops, whiteboard)
 */
const COUNTERS = "stats:counters";
const VISITORS = "stats:visitors";

export const config = { api: { bodyParser: { sizeLimit: "4kb" } } };

const ALLOWED = new Set<string>(COUNTER_KEYS);

const readAll = async (db: NonNullable<ReturnType<typeof getRedis>>): Promise<SiteStats> => {
  const p = db.pipeline();
  p.hgetall(COUNTERS);
  p.scard(VISITORS);
  p.get("easy:count");
  p.scard("easy:who");
  p.hlen("hof");
  p.hlen("profiles");
  p.zrange("scores:baskets", 0, -1, { withScores: true });
  p.zcard("scores:baskets");
  p.hlen("wb:strokes");
  const [rawCounters, visitors, easyCount, easyPeople, hallOfFamers, characters, scores, hoopers, boardStrokes] = (await p.exec()) as [
    Record<string, unknown> | null,
    number,
    unknown,
    number,
    number,
    number,
    (string | number)[],
    number,
    number,
  ];
  const counters: Record<string, number> = {};
  for (const k of COUNTER_KEYS) counters[k] = Number(rawCounters?.[k]) || 0;
  // ZSET scores are total points (2 per basket); every other element of the flat [member, score, ...] list
  let points = 0;
  for (let i = 1; i < (scores?.length ?? 0); i += 2) points += Number(scores[i]) || 0;
  return {
    counters,
    visitors: visitors || 0,
    easyPresses: Number(easyCount) || 0,
    easyPeople: easyPeople || 0,
    hallOfFamers: hallOfFamers || 0,
    characters: characters || 0,
    baskets: Math.round(points / 2),
    hoopers: hoopers || 0,
    boardStrokes: boardStrokes || 0,
  };
};

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const db = getRedis();
  if (!db) return res.status(503).json({ error: "storage not configured" });
  res.setHeader("Cache-Control", "no-store");
  try {
    // GET spends the 9-command readAll pipeline; POST spends a short write pipeline
    if (await overDailyBudget(db, req.method === "GET" ? 12 : 6)) return res.status(503).json({ error: "daily capacity reached" });

    if (req.method === "GET") {
      if (await overLimit(db, `rl:stats-get:${getIp(req)}`, 30)) return res.status(429).json({ error: "slow down" });
      const stats = await readAll(db);
      // Shared by every visitor and nobody can tell a wall poster is half a minute stale, so let the
      // CDN answer the once-a-minute poll: N visitors collapse to two origin reads a minute.
      res.setHeader("Cache-Control", "public, s-maxage=30, stale-while-revalidate=60");
      return res.status(200).json(stats);
    }

    if (req.method === "POST") {
      if (await overLimit(db, `rl:stats:${getIp(req)}`, 60)) return res.status(429).json({ error: "slow down" });
      const body = req.body as { clientId?: unknown; inc?: unknown } | null;
      const clientId = body?.clientId;
      const inc = body?.inc;
      if (typeof clientId !== "string" || !CLIENT_ID_RE.test(clientId)) return res.status(400).json({ error: "bad clientId" });
      if (!inc || typeof inc !== "object") return res.status(400).json({ error: "bad inc" });
      const p = db.pipeline();
      for (const [key, n] of Object.entries(inc as Record<string, unknown>)) {
        if (!ALLOWED.has(key) || typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > 500) continue;
        p.hincrby(COUNTERS, key, n);
      }
      p.sadd(VISITORS, clientId);
      await p.exec();
      // Deliberately NOT echoing the whole readAll here: the client already counted these
      // optimistically, and re-reading every counter on each flush tripled the cost of a write.
      return res.status(200).json({ ok: true });
    }

    if (req.method === "DELETE") {
      const denied = adminDenied(req);
      if (denied) return res.status(denied).json({ error: denied === 404 ? "not found" : "unauthorized" });
      await db.del(COUNTERS);
      await db.del(VISITORS);
      return res.status(200).json({ ok: true });
    }

    res.setHeader("Allow", "GET, POST, DELETE");
    return res.status(405).json({ error: "method not allowed" });
  } catch {
    return res.status(500).json({ error: "server error" });
  }
}
