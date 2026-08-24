import { Redis } from "@upstash/redis";
import type { NextApiRequest } from "next";

/** Server-only helpers shared by the API routes (Upstash client, IP, rate limiting). */

/** Redis keys, here so routes that touch the same structure can't drift on the name. */
export const KEY = {
  /** HASH: clientId → JSON PlayerProfile */
  profiles: "profiles",
  /** HASH: clientId → JSON HofEntry (outfit snapshot, restyled when the character is edited) */
  hof: "hof",
} as const;

let redis: Redis | null | undefined;
export const getRedis = () => {
  if (redis !== undefined) return redis;
  const url = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
  redis = url && token ? new Redis({ url, token }) : null;
  return redis;
};

export const getIp = (req: NextApiRequest) => {
  const fwd = req.headers["x-forwarded-for"];
  return (Array.isArray(fwd) ? fwd[0] : fwd)?.split(",")[0]?.trim() || req.socket.remoteAddress || "unknown";
};

/** Naive fixed-window rate limit; returns true when the caller is over the limit. */
export const overLimit = async (db: Redis, key: string, limit: number, windowSeconds = 60) => {
  const count = await db.incr(key);
  if (count === 1) await db.expire(key, windowSeconds);
  return count > limit;
};

/** App-wide daily request budget: a hard ceiling on Redis usage (and therefore cost) no matter
 *  how many IPs an abuser rotates through. Once hit, every route degrades to 503 for the day
 *  (~1 command per rejected request) and the site itself keeps working without persistence. */
export const overDailyBudget = async (db: Redis) => {
  const cap = Number(process.env.API_DAILY_REQUEST_CAP ?? 10_000);
  const key = `budget:${new Date().toISOString().slice(0, 10)}`;
  const count = await db.incr(key);
  if (count === 1) await db.expire(key, 60 * 60 * 25);
  return count > cap;
};
