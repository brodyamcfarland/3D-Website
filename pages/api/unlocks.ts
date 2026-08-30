import type { NextApiRequest, NextApiResponse } from "next";
import { adminDenied, getIp, getRedis, KEY, overDailyBudget, overLimit } from "../../lib/apiKv";
import { CLIENT_ID_RE, type Unlocks } from "../../lib/profileShared";

/**
 * Earned cosmetics. Write-once per item and never revoked — the same "once you're in, you're in"
 * shape as the Hall of Fame, because the champion gear is won by *reaching* the top 3, not by
 * currently sitting there. Getting bumped off the board later does not take the jersey back.
 *
 * Not every reward is a rank: the flame helmet, the Robinhood cap and the Gunslinger are won by
 * playing the Lava Run, the bow range and the gun range. Their boards still prove it — a result only
 * gets written when the game was actually played through.
 *
 * The award itself is decided server-side from the leaderboard rank in pages/api/scores.ts; this
 * route only reads, and takes a claim that is re-checked against the board before it is granted.
 */

const UNLOCKS = KEY.unlocks;
const SCORES = "scores:baskets";
const WEENY = "scores:weeny";
/** The three arcade boards. Being on one is itself the proof that game was played through: a Lava
 *  Run time is only written when the summit pad is crossed, and either range's score only when a
 *  round was actually shot. None of these three rewards looks at rank. */
const PARKOUR = "scores:parkour";
const RANGE = "scores:range";
const GUNS = "scores:guns";
/**
 * The gun range replaced surf in the same arm, and the Gunslinger it grants is the same item under the
 * same id — so surf's old board still counts as having earned it. Kept rather than dropped because
 * the alternative is quietly taking a mask off someone who beat surf and never came back to claim
 * it; the unlocks hash is write-once, so anyone already granted is unaffected either way. Costs one
 * extra ZSCORE on a claim that has not yet earned the mask, which is why the POST budget below is 13.
 */
const SURF_LEGACY = "scores:surf";
/** SET of clientIds that have pressed the "dave yo" button — see pages/api/easy.ts */
const EASY_WHO = "easy:who";
/** Placing this high on either all-time board earns the champion set. */
export const CHAMP_RANK = 3;

export const config = { api: { bodyParser: { sizeLimit: "4kb" } } };

const parse = (raw: unknown): Unlocks => {
  try {
    const v: unknown = typeof raw === "string" ? JSON.parse(raw) : raw;
    return v && typeof v === "object" ? (v as Unlocks) : {};
  } catch {
    return {};
  }
};

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const db = getRedis();
  if (!db) return res.status(503).json({ error: "storage not configured" });
  res.setHeader("Cache-Control", "no-store"); // per-player, never cacheable
  try {
    // GET spends ~4 commands (budget, rate limit, one hget); a POST that actually grants something
    // spends ~12 (plus up to seven source lookups and the write). Declared in the right unit — the
    // default of 5 would have under-counted every claim.
    if (await overDailyBudget(db, req.method === "POST" ? 13 : 4)) return res.status(503).json({ error: "daily capacity reached" });

    const clientId = req.method === "GET" ? req.query.clientId : (req.body as { clientId?: unknown } | null)?.clientId;
    if (typeof clientId !== "string" || !CLIENT_ID_RE.test(clientId)) return res.status(400).json({ error: "bad clientId" });

    if (req.method === "GET") {
      if (await overLimit(db, `rl:unlocks-get:${getIp(req)}`, 30)) return res.status(429).json({ error: "slow down" });
      return res.status(200).json({ unlocks: parse(await db.hget<unknown>(UNLOCKS, clientId)) });
    }

    if (req.method === "POST") {
      if (await overLimit(db, `rl:unlocks:${getIp(req)}`, 10)) return res.status(429).json({ error: "slow down" });
      const existing = parse(await db.hget<unknown>(UNLOCKS, clientId));
      if (existing.weenie && existing.jersey && existing.cig && existing.flame && existing.robin && existing.surfgod && existing.shades)
        return res.status(200).json({ unlocks: existing, already: true });

      // Never trust the client's word for it — ask the source of each reward directly. The hat comes
      // from Weeny Jump, the jersey from hoops, the cigarette from having pressed the "dave yo"
      // button, the three arcade rewards from having played their games, and the shades from being
      // in the Hall of Fame (which itself requires every quest).
      const [hoops, weeny, pressed, lava, bow, shot, surfed, enshrined] = await Promise.all([
        existing.jersey ? null : db.zrevrank(SCORES, clientId),
        existing.weenie ? null : db.zrevrank(WEENY, clientId),
        existing.cig ? null : db.sismember(EASY_WHO, clientId),
        existing.flame ? null : db.zscore(PARKOUR, clientId),
        existing.robin ? null : db.zscore(RANGE, clientId),
        existing.surfgod ? null : db.zscore(GUNS, clientId),
        existing.surfgod ? null : db.zscore(SURF_LEGACY, clientId),
        existing.shades ? null : db.hget<unknown>(KEY.hof, clientId),
      ]);

      const unlocks: Unlocks = { ...existing };
      const earned: string[] = [];
      const now = Date.now();
      if (!unlocks.weenie && weeny !== null && weeny < CHAMP_RANK) {
        unlocks.weenie = now;
        earned.push("weenie");
      }
      if (!unlocks.jersey && hoops !== null && hoops < CHAMP_RANK) {
        unlocks.jersey = now;
        earned.push("jersey");
      }
      if (!unlocks.cig && pressed) {
        unlocks.cig = now;
        earned.push("cig");
      }
      // no rank test on these three: being on the board means the game was played through
      if (!unlocks.flame && lava !== null && lava !== undefined) {
        unlocks.flame = now;
        earned.push("flame");
      }
      if (!unlocks.robin && bow !== null && bow !== undefined) {
        unlocks.robin = now;
        earned.push("robin");
      }
      if (!unlocks.surfgod && ((shot !== null && shot !== undefined) || (surfed !== null && surfed !== undefined))) {
        unlocks.surfgod = now;
        earned.push("surfgod");
      }
      if (!unlocks.shades && enshrined) {
        unlocks.shades = now;
        earned.push("shades");
      }
      if (!earned.length) return res.status(200).json({ unlocks: existing });

      await db.hset(UNLOCKS, { [clientId]: JSON.stringify(unlocks) });
      return res.status(200).json({ unlocks, earned });
    }

    if (req.method === "DELETE") {
      const denied = adminDenied(req);
      if (denied) return res.status(denied).json({ error: denied === 404 ? "not found" : "unauthorized" });
      await db.hdel(UNLOCKS, clientId);
      return res.status(200).json({ ok: true });
    }

    res.setHeader("Allow", "GET, POST, DELETE");
    return res.status(405).json({ error: "method not allowed" });
  } catch {
    return res.status(500).json({ error: "server error" });
  }
}
