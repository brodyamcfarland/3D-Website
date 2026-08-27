import type { NextApiRequest, NextApiResponse } from "next";
import { adminDenied, getIp, getRedis, overDailyBudget, overLimit } from "../../lib/apiKv";

export const config = { api: { bodyParser: { sizeLimit: "128kb" } } };
import { MAX_STROKES, Stroke, validateStroke } from "../../lib/whiteboardShared";

/** How far over MAX_STROKES the board is allowed to drift before a trim pass runs. */
const TRIM_SLACK = 24;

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

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const db = getRedis();
  if (!db) return res.status(503).json({ error: "storage not configured" });
  res.setHeader("Cache-Control", "no-store");
  try {
    // a read is 3 commands (4 when the board actually changed); an add is 6, or ~9 on a trim pass
    if (await overDailyBudget(db, req.method === "GET" ? 3 : 7)) return res.status(503).json({ error: "daily capacity reached" });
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
        // Trim the oldest strokes beyond the cap. Deliberately slack: trimming the instant the board
        // is one over would make every single stroke on a full board pay for a whole-board hgetall,
        // so it runs once per TRIM_SLACK strokes instead and takes the backlog down in one pass.
        const len = await db.hlen(STROKES);
        if (len > MAX_STROKES + TRIM_SLACK) {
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
      const denied = adminDenied(req);
      if (denied) return res.status(denied).json({ error: denied === 404 ? "not found" : "unauthorized" });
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
