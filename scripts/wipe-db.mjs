// Wipe the production Upstash database (dev/admin tool). DESTRUCTIVE.
//   node scripts/wipe-db.mjs            → delete ONLY the Hall of Fame + character profiles
//   node scripts/wipe-db.mjs --all      → FLUSHDB: everything (whiteboard, scores, stats, easy button, rate limits)
// Reads Upstash creds from .env.development.local / .env.local (`vercel env pull .env.development.local`).
// Values are never printed. Lists what's there before deleting.
//
// Since e86fb72 the client treats the server as the source of truth: a device whose profile is gone
// server-side drops its cached character, resets quest progress and goes back to the builder — so a
// wipe sticks and trophies have to be earned again.
import { Redis } from "@upstash/redis";
import { readFileSync } from "node:fs";

const env = {};
for (const file of [".env.development.local", ".env.local"]) {
  try {
    for (const line of readFileSync(file, "utf8").split("\n")) {
      const m = line.match(/^([A-Z_][A-Z0-9_]*)="?([^"\r\n]*)"?$/);
      if (m && !(m[1] in env)) env[m[1]] = m[2];
    }
  } catch {
    /* file may not exist */
  }
}
const url = process.env.KV_REST_API_URL ?? env.KV_REST_API_URL;
const token = process.env.KV_REST_API_TOKEN ?? env.KV_REST_API_TOKEN;
if (!url || !token) {
  console.error("No KV_REST_API_URL/TOKEN found (run `vercel env pull .env.development.local`)");
  process.exit(1);
}
const redis = new Redis({ url, token });
console.log("db:", new URL(url).host);

const describe = async (k) => {
  const t = await redis.type(k);
  if (t === "hash") return `${k} (hash, ${await redis.hlen(k)} fields)`;
  if (t === "zset") return `${k} (zset, ${await redis.zcard(k)} members)`;
  if (t === "set") return `${k} (set, ${await redis.scard(k)} members)`;
  if (t === "string") return `${k} = ${await redis.get(k)}`;
  return `${k} (${t})`;
};

if (process.argv.includes("--all")) {
  const keys = (await redis.keys("*")).filter((k) => !k.startsWith("rl:") && !k.startsWith("wb:rl:")).sort();
  for (const k of keys) console.log("  " + (await describe(k)));
  await redis.flushdb();
  console.log(`FLUSHDB done — keys left: ${await redis.dbsize()}`);
} else {
  const hof = await redis.hgetall("hof");
  for (const v of Object.values(hof ?? {})) {
    const e = typeof v === "string" ? JSON.parse(v) : v;
    console.log(`  hof: ${e.name}`);
  }
  console.log("  " + (await describe("profiles")));
  await redis.del("hof", "profiles");
  console.log(`done — hof: ${await redis.hlen("hof")} entries, profiles: ${await redis.hlen("profiles")}`);
}
