import { timingSafeEqual } from "crypto";
import type { NextApiRequest, NextApiResponse } from "next";
import { getIp, getRedis, overDailyBudget, overLimit } from "../../lib/apiKv";

export const config = { api: { bodyParser: { sizeLimit: "128kb" } } };
import { MAX_STROKES, Stroke, validateStroke } from "../../lib/whiteboardShared";

const STROKES = "wb:strokes"; // HASH: stroke id → JSON Stroke (O(1) undo, idempotent add)
const REV = "wb:rev"; // INCR'd on every mutation; doubles as the stroke seq source

/** @upstash/redis auto-deserializes JSON values, but be tolerant of raw strings too. */
const parseStroke = (raw: unknown): Stroke | null => {
  try {
    const s: unknown = typeof raw === "string" ? JSON.parse(raw) : raw;
    return s && typeof s === "object" ? (s as Stroke) : null;
  } catch {
    return null;
  }
};

const safeEqual = (a: string, b: string) => {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
};

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const db = getRedis();
  if (!db) return res.status(503).json({ error: "storage not configured" });
  res.setHeader("Cache-Control", "no-store");
  try {
    if (await overDailyBudget(db)) return res.status(503).json({ error: "daily capacity reached" });
    if (await overLimit(db, `wb:rl:${getIp(req)}`, req.method === "GET" ? 60 : 30)) return res.status(429).json({ error: "slow down" });
    if (req.method === "GET") {
      const clientRev = Number(req.query.rev ?? -1);
      const rev = (await db.get<number>(REV)) ?? 0;
      if (rev === clientRev) return res.status(200).json({ rev });
      const all = await db.hgetall<Record<string, unknown>>(STROKES);
      const strokes = Object.values(all ?? {})
        .map(parseStroke)
        .filter((s): s is Stroke => !!s)
        .sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
      return res.status(200).json({ rev, strokes });
    }

    if (req.method === "POST") {
      const body = req.body as { op?: string; stroke?: unknown; clientId?: unknown; strokeId?: unknown } | null;

      if (body?.op === "add") {
        const stroke = body.stroke;
        if (!validateStroke(stroke) || JSON.stringify(stroke).length > 64_000) return res.status(400).json({ error: "bad stroke" });
        const seq = await db.incr(REV);
        await db.hset(STROKES, { [stroke.id]: JSON.stringify({ ...stroke, seq }) });
        // trim the oldest strokes beyond the cap
        const len = await db.hlen(STROKES);
        if (len > MAX_STROKES) {
          const all = await db.hgetall<Record<string, unknown>>(STROKES);
          const drop = Object.entries(all ?? {})
            .map(([id, raw]) => ({ id, seq: parseStroke(raw)?.seq ?? 0 }))
            .sort((a, b) => a.seq - b.seq)
            .slice(0, len - MAX_STROKES)
            .map((p) => p.id);
          // note: trimming an old *eraser* stroke can make older surviving ink reappear — cosmetic, accepted
          if (drop.length) {
            await db.hdel(STROKES, ...drop);
            await db.incr(REV);
          }
        }
        const rev = (await db.get<number>(REV)) ?? seq;
        return res.status(200).json({ rev });
      }

      if (body?.op === "undo") {
        const { clientId, strokeId } = body;
        if (typeof clientId !== "string" || typeof strokeId !== "string") return res.status(400).json({ error: "bad request" });
        const raw = await db.hget<unknown>(STROKES, strokeId);
        if (raw == null) {
          const rev = (await db.get<number>(REV)) ?? 0;
          return res.status(200).json({ rev }); // already gone (concurrent undo/trim/clear) — benign
        }
        const s = parseStroke(raw);
        if (!s || s.clientId !== clientId) return res.status(403).json({ error: "not yours" });
        await db.hdel(STROKES, strokeId);
        const rev = await db.incr(REV);
        return res.status(200).json({ rev });
      }

      return res.status(400).json({ error: "unknown op" });
    }

    if (req.method === "DELETE") {
      const key = process.env.WHITEBOARD_ADMIN_KEY;
      if (!key) return res.status(404).json({ error: "not found" });
      const given = req.headers["x-wb-admin"];
      if (typeof given !== "string" || !safeEqual(given, key)) return res.status(401).json({ error: "unauthorized" });
      await db.del(STROKES);
      const rev = await db.incr(REV);
      return res.status(200).json({ rev });
    }

    res.setHeader("Allow", "GET, POST, DELETE");
    return res.status(405).json({ error: "method not allowed" });
  } catch {
    return res.status(500).json({ error: "server error" });
  }
}
