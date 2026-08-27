import type { NextApiRequest, NextApiResponse } from "next";
import { adminDenied, getIp, getRedis, KEY, overDailyBudget, overLimit } from "../../lib/apiKv";
import {
  CLIENT_ID_RE,
  cleanName,
  HofEntry,
  LOCKED_HATS,
  LOCKED_TOPS,
  PlayerProfile,
  skinAllowed,
  unlockedHats,
  unlockedTops,
  type Unlocks,
  validSkin,
} from "../../lib/profileShared";

export const config = { api: { bodyParser: { sizeLimit: "8kb" } } };

const PROFILES = KEY.profiles;

const parseProfile = (raw: unknown): PlayerProfile | null => {
  try {
    const p: unknown = typeof raw === "string" ? JSON.parse(raw) : raw;
    return p && typeof p === "object" ? (p as PlayerProfile) : null;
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
    if (req.method === "GET" && (await overLimit(db, `rl:profile-get:${getIp(req)}`, 60))) return res.status(429).json({ error: "slow down" });
    if (req.method === "GET") {
      // batch lookup for attribution: ?ids=a,b,c → names + full looks (for floating artist models)
      if (typeof req.query.ids === "string") {
        const ids = req.query.ids.split(",").filter((id) => CLIENT_ID_RE.test(id)).slice(0, 100);
        const names: Record<string, string> = {};
        const profiles: Record<string, { name: string; skin: unknown }> = {};
        if (ids.length) {
          const rows = await db.hmget<Record<string, unknown>>(PROFILES, ...ids);
          ids.forEach((id) => {
            const p = parseProfile(rows?.[id]);
            if (p?.name) {
              names[id] = p.name;
              profiles[id] = { name: p.name, skin: p.skin };
            }
          });
        }
        // attribution lookups repeat across visitors for the same artists — CDN-cache per ids-set
        res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=120");
        return res.status(200).json({ names, profiles });
      }
      const clientId = req.query.clientId;
      if (typeof clientId !== "string" || !CLIENT_ID_RE.test(clientId)) return res.status(400).json({ error: "bad clientId" });
      const profile = parseProfile(await db.hget<unknown>(PROFILES, clientId));
      return res.status(200).json({ profile });
    }

    if (req.method === "POST") {
      const ip = getIp(req);
      if (await overLimit(db, `rl:profile:${ip}`, 10)) return res.status(429).json({ error: "slow down" });

      const body = req.body as { clientId?: unknown; name?: unknown; skin?: unknown } | null;
      const clientId = body?.clientId;
      if (typeof clientId !== "string" || !CLIENT_ID_RE.test(clientId)) return res.status(400).json({ error: "bad clientId" });
      const name = cleanName(body?.name);
      if (!name) return res.status(400).json({ error: "bad name" });
      if (!validSkin(body?.skin)) return res.status(400).json({ error: "bad skin" });

      // Champion gear is in the HATS/TOPS allowlists (validSkin has to accept it for anyone wearing
      // it), so this is what actually stops a hand-rolled POST from handing itself the jersey.
      const skin = body!.skin as PlayerProfile["skin"];
      // Every gated item has to appear in this condition or its check never runs: skinAllowed knows
      // about the shades, but nothing was asking it about them.
      if (LOCKED_HATS.includes(skin.hat) || LOCKED_TOPS.includes(skin.top) || skin.cig || skin.shades || skin.miniShades) {
        const raw = await db.hget<unknown>(KEY.unlocks, clientId);
        let earned: Unlocks = {};
        try {
          const v: unknown = typeof raw === "string" ? JSON.parse(raw) : raw;
          if (v && typeof v === "object") earned = v as Unlocks;
        } catch {
          /* unparsable → treat as nothing earned */
        }
        if (!skinAllowed(skin, earned)) {
          // name the offenders — a generic refusal is impossible to act on when three separate
          // items can trigger it and only one of them is actually the problem
          const locked = [
            LOCKED_HATS.includes(skin.hat) && !unlockedHats(earned).includes(skin.hat) ? skin.hat : null,
            LOCKED_TOPS.includes(skin.top) && !unlockedTops(earned).includes(skin.top) ? skin.top : null,
            skin.cig && !earned.cig ? "cigarette" : null,
            skin.shades && !earned.shades ? "shades" : null,
            skin.miniShades && !earned.shades ? "mini shades" : null,
          ].filter(Boolean);
          return res.status(403).json({ error: "not unlocked", locked });
        }
      }

      const existing = parseProfile(await db.hget<unknown>(PROFILES, clientId));
      if (!existing) {
        // creation brake: a handful of fresh characters per IP per day is plenty
        if (await overLimit(db, `rl:profile-new:${ip}`, 5, 60 * 60 * 24)) return res.status(429).json({ error: "too many characters from this network today" });
      }
      const profile: PlayerProfile = { name, skin: body!.skin as PlayerProfile["skin"], createdAt: existing?.createdAt ?? Date.now() };
      await db.hset(PROFILES, { [clientId]: JSON.stringify(profile) });
      // A re-dress restyles your trophy too, so the Hall of Fame shows the character you are
      // now rather than the outfit you happened to be wearing at induction. `at` is preserved,
      // so the founders order in the stands never shifts.
      const enshrined = parseProfile(await db.hget<unknown>(KEY.hof, clientId)) as HofEntry | null;
      if (enshrined) await db.hset(KEY.hof, { [clientId]: JSON.stringify({ ...enshrined, name, skin: profile.skin }) });
      return res.status(200).json({ profile });
    }

    if (req.method === "DELETE") {
      // admin: remove a profile (e.g. a name that slipped the filter)
      const denied = adminDenied(req);
      if (denied) return res.status(denied).json({ error: denied === 404 ? "not found" : "unauthorized" });
      const clientId = req.query.clientId;
      if (typeof clientId !== "string" || !CLIENT_ID_RE.test(clientId)) return res.status(400).json({ error: "bad clientId" });
      await db.hdel(PROFILES, clientId);
      return res.status(200).json({ ok: true });
    }

    res.setHeader("Allow", "GET, POST, DELETE");
    return res.status(405).json({ error: "method not allowed" });
  } catch {
    return res.status(500).json({ error: "server error" });
  }
}
