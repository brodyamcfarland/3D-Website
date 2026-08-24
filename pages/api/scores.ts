import type { NextApiRequest, NextApiResponse } from "next";
import { getIp, getRedis, overDailyBudget, overLimit } from "../../lib/apiKv";
import { CLIENT_ID_RE, PlayerProfile } from "../../lib/profileShared";

export const config = { api: { bodyParser: { sizeLimit: "4kb" } } };

const SCORES = "scores:baskets"; // ZSET: clientId → total points
const PROFILES = "profiles";
const POINTS_PER_BASKET = 2; // server-decided; the client only reports "I scored"

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const db = getRedis();
  if (!db) return res.status(503).json({ error: "storage not configured" });
  res.setHeader("Cache-Control", "no-store");
  try {
    if (await overDailyBudget(db)) return res.status(503).json({ error: "daily capacity reached" });
    if (req.method === "GET" && (await overLimit(db, `rl:score-get:${getIp(req)}`, 30))) return res.status(429).json({ error: "slow down" });
    if (req.method === "GET") {
      const rows = await db.zrange<(string | number)[]>(SCORES, 0, 9, { rev: true, withScores: true });
      const ids: string[] = [];
      const points: number[] = [];
      for (let i = 0; i < rows.length; i += 2) {
        ids.push(String(rows[i]));
        points.push(Number(rows[i + 1]));
      }
      const names: Record<string, string> = {};
      if (ids.length) {
        const profs = await db.hmget<Record<string, unknown>>(PROFILES, ...ids);
        ids.forEach((id) => {
          try {
            const raw = profs?.[id];
            const p = (typeof raw === "string" ? JSON.parse(raw) : raw) as PlayerProfile | null;
            if (p?.name) names[id] = p.name;
          } catch {
            /* skip unparsable profile */
          }
        });
      }
      const top = ids.map((id, i) => ({ name: names[id] ?? "???", points: points[i] }));
      // optionally include the caller's own total
      let me: number | null = null;
      const clientId = req.query.clientId;
      if (typeof clientId === "string" && CLIENT_ID_RE.test(clientId)) {
        const s = await db.zscore(SCORES, clientId);
        me = s === null || s === undefined ? null : Number(s);
      }
      return res.status(200).json({ top, me });
    }

    if (req.method === "POST") {
      const ip = getIp(req);
      // more than a basket every ~4s sustained is not a human
      if (await overLimit(db, `rl:score:${ip}`, 15)) return res.status(429).json({ error: "slow down" });
      const body = req.body as { clientId?: unknown } | null;
      const clientId = body?.clientId;
      if (typeof clientId !== "string" || !CLIENT_ID_RE.test(clientId)) return res.status(400).json({ error: "bad clientId" });
      const profile = await db.hget<unknown>(PROFILES, clientId);
      if (!profile) return res.status(403).json({ error: "no character" }); // must create a character first
      const total = await db.zincrby(SCORES, POINTS_PER_BASKET, clientId);
      return res.status(200).json({ points: Number(total) });
    }

    if (req.method === "DELETE") {
      // admin: reset the leaderboard (or one player with ?clientId=)
      const key = process.env.WHITEBOARD_ADMIN_KEY;
      const given = req.headers["x-wb-admin"];
      if (!key) return res.status(404).json({ error: "not found" });
      if (typeof given !== "string" || given !== key) return res.status(401).json({ error: "unauthorized" });
      const clientId = req.query.clientId;
      if (typeof clientId === "string" && CLIENT_ID_RE.test(clientId)) await db.zrem(SCORES, clientId);
      else await db.del(SCORES);
      return res.status(200).json({ ok: true });
    }

    res.setHeader("Allow", "GET, POST, DELETE");
    return res.status(405).json({ error: "method not allowed" });
  } catch {
    return res.status(500).json({ error: "server error" });
  }
}
