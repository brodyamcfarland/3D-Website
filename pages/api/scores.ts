import type { NextApiRequest, NextApiResponse } from "next";
import { adminDenied, getIp, getRedis, overDailyBudget, overLimit } from "../../lib/apiKv";
import { CLIENT_ID_RE, PlayerProfile } from "../../lib/profileShared";

export const config = { api: { bodyParser: { sizeLimit: "4kb" } } };

const SCORES = "scores:baskets"; // ZSET: clientId → total points
const WEENY = "scores:weeny"; // ZSET: clientId → best Weeny Jump score
const PROFILES = "profiles";
const POINTS_PER_BASKET = 2; // server-decided; the client only reports "I scored"
const WEENY_MAX = 99999; // sanity cap on a submitted run

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const db = getRedis();
  if (!db) return res.status(503).json({ error: "storage not configured" });
  res.setHeader("Cache-Control", "no-store");
  try {
    if (await overDailyBudget(db)) return res.status(503).json({ error: "daily capacity reached" });
    if (req.method === "GET" && (await overLimit(db, `rl:score-get:${getIp(req)}`, 30))) return res.status(429).json({ error: "slow down" });
    if (req.method === "GET") {
      // both boards in one call: [id, score, id, score, ...] per ZSET
      const [basketRows, weenyRows] = await Promise.all([
        db.zrange<(string | number)[]>(SCORES, 0, 9, { rev: true, withScores: true }),
        db.zrange<(string | number)[]>(WEENY, 0, 9, { rev: true, withScores: true }),
      ]);
      const parse = (rows: (string | number)[]) => {
        const ids: string[] = [];
        const points: number[] = [];
        for (let i = 0; i < rows.length; i += 2) {
          ids.push(String(rows[i]));
          points.push(Number(rows[i + 1]));
        }
        return { ids, points };
      };
      const baskets = parse(basketRows);
      const weeny = parse(weenyRows);
      const allIds = [...new Set([...baskets.ids, ...weeny.ids])];
      const names: Record<string, string> = {};
      if (allIds.length) {
        const profs = await db.hmget<Record<string, unknown>>(PROFILES, ...allIds);
        allIds.forEach((id) => {
          try {
            const raw = profs?.[id];
            const p = (typeof raw === "string" ? JSON.parse(raw) : raw) as PlayerProfile | null;
            if (p?.name) names[id] = p.name;
          } catch {
            /* skip unparsable profile */
          }
        });
      }
      const board = ({ ids, points }: { ids: string[]; points: number[] }) => ids.map((id, i) => ({ name: names[id] ?? "???", points: points[i] }));
      // optionally include the caller's own totals
      let me: number | null = null;
      let weenyMe: number | null = null;
      const clientId = req.query.clientId;
      if (typeof clientId === "string" && CLIENT_ID_RE.test(clientId)) {
        const [b, w] = await Promise.all([db.zscore(SCORES, clientId), db.zscore(WEENY, clientId)]);
        me = b === null || b === undefined ? null : Number(b);
        weenyMe = w === null || w === undefined ? null : Number(w);
      }
      return res.status(200).json({ top: board(baskets), me, weenyTop: board(weeny), weenyMe });
    }

    if (req.method === "POST") {
      const ip = getIp(req);
      // more than a basket / finished run every ~4s sustained is not a human
      if (await overLimit(db, `rl:score:${ip}`, 15)) return res.status(429).json({ error: "slow down" });
      const body = req.body as { clientId?: unknown; game?: unknown; score?: unknown } | null;
      const clientId = body?.clientId;
      if (typeof clientId !== "string" || !CLIENT_ID_RE.test(clientId)) return res.status(400).json({ error: "bad clientId" });
      const profile = await db.hget<unknown>(PROFILES, clientId);
      if (!profile) return res.status(403).json({ error: "no character" }); // must create a character first
      if (body?.game === "weeny") {
        // best-run board: only keep the score if it beats the stored one (ZADD GT)
        const score = body?.score;
        if (typeof score !== "number" || !Number.isInteger(score) || score < 1 || score > WEENY_MAX) return res.status(400).json({ error: "bad score" });
        await db.zadd(WEENY, { gt: true }, { score, member: clientId });
        const [best, rank] = await Promise.all([db.zscore(WEENY, clientId), db.zrevrank(WEENY, clientId)]);
        // rank is 0-based; the client uses it to decide whether to try claiming the champion gear
        return res.status(200).json({ best: Number(best ?? score), rank });
      }
      const total = await db.zincrby(SCORES, POINTS_PER_BASKET, clientId);
      const rank = await db.zrevrank(SCORES, clientId);
      return res.status(200).json({ points: Number(total), rank });
    }

    if (req.method === "DELETE") {
      // admin: reset the leaderboard (or one player with ?clientId=)
      const denied = adminDenied(req);
      if (denied) return res.status(denied).json({ error: denied === 404 ? "not found" : "unauthorized" });
      const clientId = req.query.clientId;
      if (typeof clientId === "string" && CLIENT_ID_RE.test(clientId)) await Promise.all([db.zrem(SCORES, clientId), db.zrem(WEENY, clientId)]);
      else await Promise.all([db.del(SCORES), db.del(WEENY)]);
      return res.status(200).json({ ok: true });
    }

    res.setHeader("Allow", "GET, POST, DELETE");
    return res.status(405).json({ error: "method not allowed" });
  } catch {
    return res.status(500).json({ error: "server error" });
  }
}
