import type { NextApiRequest, NextApiResponse } from "next";
import { getIp, getRedis, overDailyBudget, overLimit } from "../../lib/apiKv";
import { CLIENT_ID_RE } from "../../lib/profileShared";

const COUNT = "easy:count"; // total presses ever
const WHO = "easy:who"; // SET of clientIds that have pressed it

export const config = { api: { bodyParser: { sizeLimit: "2kb" } } };

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const db = getRedis();
  if (!db) return res.status(503).json({ error: "storage not configured" });
  res.setHeader("Cache-Control", "no-store");
  try {
    if (await overDailyBudget(db)) return res.status(503).json({ error: "daily capacity reached" });
    if (await overLimit(db, `rl:easy:${getIp(req)}`, 30)) return res.status(429).json({ error: "slow down" });

    if (req.method === "GET") {
      const count = Number(await db.get(COUNT)) || 0;
      const people = await db.scard(WHO);
      // global counter — CDN-cache reads; your own presses are counted optimistically anyway
      res.setHeader("Cache-Control", "public, s-maxage=30, stale-while-revalidate=60");
      return res.status(200).json({ count, people });
    }

    if (req.method === "POST") {
      // presses arrive batched from the client (mash-friendly without hammering Redis)
      const body = req.body as { clientId?: unknown; n?: unknown } | null;
      const clientId = body?.clientId;
      const n = body?.n;
      if (typeof clientId !== "string" || !CLIENT_ID_RE.test(clientId)) return res.status(400).json({ error: "bad clientId" });
      if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > 50) return res.status(400).json({ error: "bad count" });
      const count = await db.incrby(COUNT, n);
      await db.sadd(WHO, clientId);
      const people = await db.scard(WHO);
      return res.status(200).json({ count, people });
    }

    if (req.method === "DELETE") {
      const key = process.env.WHITEBOARD_ADMIN_KEY;
      const given = req.headers["x-wb-admin"];
      if (!key) return res.status(404).json({ error: "not found" });
      if (typeof given !== "string" || given !== key) return res.status(401).json({ error: "unauthorized" });
      await db.del(COUNT);
      await db.del(WHO);
      return res.status(200).json({ ok: true });
    }

    res.setHeader("Allow", "GET, POST, DELETE");
    return res.status(405).json({ error: "method not allowed" });
  } catch {
    return res.status(500).json({ error: "server error" });
  }
}
