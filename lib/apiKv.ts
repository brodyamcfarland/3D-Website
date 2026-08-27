import { timingSafeEqual } from "crypto";
import { Redis } from "@upstash/redis";
import type { NextApiRequest } from "next";

/** Server-only helpers shared by the API routes (Upstash client, IP, rate limiting). */

/** Redis keys, here so routes that touch the same structure can't drift on the name. */
export const KEY = {
  /** HASH: clientId → JSON PlayerProfile */
  profiles: "profiles",
  /** HASH: clientId → JSON HofEntry (outfit snapshot, restyled when the character is edited) */
  hof: "hof",
  /** HASH: clientId → JSON Unlocks (earned cosmetics; write-once per item, never revoked) */
  unlocks: "unlocks",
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

/**
 * App-wide daily budget: a hard ceiling on Redis usage (and therefore cost) no matter how many IPs
 * an abuser rotates through. Once hit, every route degrades to 503 for the day (1 command per
 * rejected request) and the site itself keeps working without persistence.
 *
 * The unit is COMMANDS, not requests — Upstash bills per command and a single request spends
 * several, so a request-shaped cap silently ran 4-7x over its own ceiling. Each caller declares
 * roughly what it is about to spend; being approximate is fine, being in the right unit is not.
 */
export const overDailyBudget = async (db: Redis, commands = 5) => {
  const cap = Number(process.env.API_DAILY_COMMAND_CAP ?? process.env.API_DAILY_REQUEST_CAP ?? 15_000);
  const key = `budget:${new Date().toISOString().slice(0, 10)}`;
  const spent = await db.incrby(key, commands);
  if (spent === commands) await db.expire(key, 60 * 60 * 25);
  return spent > cap;
};

/** Constant-time string compare, for the admin header. */
const safeEqual = (a: string, b: string) => {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
};

/**
 * The hidden admin gate on every DELETE branch. Returns the HTTP status to answer with, or 0 when
 * the caller checks out: 404 when no key is configured (the endpoint simply doesn't exist), 401
 * otherwise. One implementation so a route can't quietly end up with a weaker check than its
 * neighbours.
 */
export const adminDenied = (req: NextApiRequest): 0 | 401 | 404 => {
  const key = process.env.WHITEBOARD_ADMIN_KEY;
  if (!key) return 404;
  const given = req.headers["x-wb-admin"];
  return typeof given === "string" && safeEqual(given, key) ? 0 : 401;
};
