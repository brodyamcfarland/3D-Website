import type { NextApiRequest, NextApiResponse } from "next";
import { adminDenied, getIp, getRedis, overDailyBudget, overLimit } from "../../lib/apiKv";
import { CLIENT_ID_RE, PlayerProfile } from "../../lib/profileShared";

export const config = { api: { bodyParser: { sizeLimit: "4kb" } } };

const SCORES = "scores:baskets"; // ZSET: clientId → total points
const WEENY = "scores:weeny"; // ZSET: clientId → best Weeny Jump score
const PROFILES = "profiles";
const POINTS_PER_BASKET = 2; // server-decided; the client only reports "I scored"
const WEENY_MAX = 99999; // sanity cap on a submitted run

// ---------- arcade boards ----------
// Separate ZSETs, and crucially a separate SORT: parkour and surf store a run time in ms, where the
// lowest wins, so they are written with ZADD LT and read ascending. The range stores points like the
// hoops board. Reading these is opt-in via ?board=arcade rather than folded into the default GET —
// the bedroom marquee and the dresser TV want different data, and every extra ZSET on the default
// path would be Redis commands spent on every visitor whether they look at the board or not.
const ARCADE_KEYS = { parkour: "scores:parkour", range: "scores:range", surf: "scores:surf" } as const;
type ArcadeGame = keyof typeof ARCADE_KEYS;
const ARCADE_LOWER: Record<ArcadeGame, boolean> = { parkour: true, range: false, surf: true };
const isArcadeGame = (v: unknown): v is ArcadeGame => typeof v === "string" && v in ARCADE_KEYS;
/** Sanity bounds. A time board especially needs a floor, or a client can post 1 ms and own it. */
const ARCADE_MIN: Record<ArcadeGame, number> = { parkour: 1500, range: 1, surf: 2000 };
const ARCADE_MAX: Record<ArcadeGame, number> = { parkour: 600_000, range: 99_999, surf: 600_000 };

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const db = getRedis();
  if (!db) return res.status(503).json({ error: "storage not configured" });
  res.setHeader("Cache-Control", "no-store");
  try {
    if (await overDailyBudget(db)) return res.status(503).json({ error: "daily capacity reached" });
    if (req.method === "GET" && (await overLimit(db, `rl:score-get:${getIp(req)}`, 30))) return res.status(429).json({ error: "slow down" });
    if (req.method === "GET" && req.query.board === "arcade") {
      // three boards in one call. Time boards read ascending (lowest first); the range reads rev.
      const games = Object.keys(ARCADE_KEYS) as ArcadeGame[];
      const raw = await Promise.all(games.map((g) => db.zrange<(string | number)[]>(ARCADE_KEYS[g], 0, 7, { rev: !ARCADE_LOWER[g], withScores: true })));
      const parsed = games.map((g, i) => {
        const ids: string[] = [];
        const values: number[] = [];
        for (let k = 0; k < raw[i].length; k += 2) {
          ids.push(String(raw[i][k]));
          values.push(Number(raw[i][k + 1]));
        }
        return { game: g, ids, values };
      });
      const allIds = [...new Set(parsed.flatMap((b) => b.ids))];
      const names: Record<string, string> = {};
      if (allIds.length) {
        const profs = await db.hmget<Record<string, unknown>>(PROFILES, ...allIds);
        allIds.forEach((id) => {
          try {
            const rawProfile = profs?.[id];
            const prof = (typeof rawProfile === "string" ? JSON.parse(rawProfile) : rawProfile) as PlayerProfile | null;
            if (prof?.name) names[id] = prof.name;
          } catch {
            /* skip unparsable profile */
          }
        });
      }
      const boards: Record<string, { name: string; value: number }[]> = {};
      parsed.forEach((b) => {
        boards[b.game] = b.ids.map((id, i) => ({ name: names[id] ?? "???", value: b.values[i] }));
      });
      const mine: Record<string, number> = {};
      const clientId = req.query.clientId;
      if (typeof clientId === "string" && CLIENT_ID_RE.test(clientId)) {
        const own = await Promise.all(games.map((g) => db.zscore(ARCADE_KEYS[g], clientId)));
        games.forEach((g, i) => {
          const v = own[i];
          if (v !== null && v !== undefined) mine[g] = Number(v);
        });
      }
      return res.status(200).json({ boards, mine });
    }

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
      const body = req.body as { clientId?: unknown; game?: unknown; score?: unknown; board?: unknown } | null;
      const clientId = body?.clientId;
      if (typeof clientId !== "string" || !CLIENT_ID_RE.test(clientId)) return res.status(400).json({ error: "bad clientId" });
      const profile = await db.hget<unknown>(PROFILES, clientId);
      if (!profile) return res.status(403).json({ error: "no character" }); // must create a character first
      if (body?.board === "arcade") {
        const game = body?.game;
        if (!isArcadeGame(game)) return res.status(400).json({ error: "bad game" });
        const score = body?.score;
        if (typeof score !== "number" || !Number.isInteger(score) || score < ARCADE_MIN[game] || score > ARCADE_MAX[game]) {
          return res.status(400).json({ error: "bad score" });
        }
        const key = ARCADE_KEYS[game];
        // LT for a time board, GT for a score board — either way the server keeps the better one,
        // so a slower run never overwrites a personal best and the client can post optimistically.
        await db.zadd(key, ARCADE_LOWER[game] ? { lt: true } : { gt: true }, { score, member: clientId });
        const [best, rank] = await Promise.all([
          db.zscore(key, clientId),
          ARCADE_LOWER[game] ? db.zrank(key, clientId) : db.zrevrank(key, clientId),
        ]);
        return res.status(200).json({ best: Number(best ?? score), rank });
      }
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
      const arcade = Object.values(ARCADE_KEYS);
      if (typeof clientId === "string" && CLIENT_ID_RE.test(clientId))
        await Promise.all([db.zrem(SCORES, clientId), db.zrem(WEENY, clientId), ...arcade.map((k) => db.zrem(k, clientId))]);
      else await Promise.all([db.del(SCORES), db.del(WEENY), ...arcade.map((k) => db.del(k))]);
      return res.status(200).json({ ok: true });
    }

    res.setHeader("Allow", "GET, POST, DELETE");
    return res.status(405).json({ error: "method not allowed" });
  } catch {
    return res.status(500).json({ error: "server error" });
  }
}
