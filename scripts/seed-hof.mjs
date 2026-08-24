// Seed the Hall of Fame with fake inductees (dev tool).
//   node scripts/seed-hof.mjs          → insert 30 seed entries
//   node scripts/seed-hof.mjs --clear  → remove ONLY seed entries (clientId "seed-*")
// Reads Upstash creds from .env.development.local / .env.local. Values are never printed.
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
const HOF = "hof";

if (process.argv.includes("--clear")) {
  const all = await redis.hgetall(HOF);
  const seeds = Object.keys(all ?? {}).filter((k) => k.startsWith("seed-"));
  if (seeds.length) await redis.hdel(HOF, ...seeds);
  console.log(`removed ${seeds.length} seed entries`);
  process.exit(0);
}

// keep these EXACTLY in sync with lib/profileShared.ts palettes, or the client filters them out
const TONES = ["#f3c89a", "#e0ac69", "#c68642", "#8d5524", "#5c3a1e", "#a8b2ba"];
const HAT_COLORS = ["#2b2b30", "#b3261e", "#1d4ed8", "#14532d", "#eab308", "#e5e7eb"];
const TOP_COLORS = ["#3b82f6", "#dc2626", "#16a34a", "#eab308", "#7c3aed", "#f97316", "#e5e7eb", "#1f2937"];
const LEG_COLORS = ["#1f5d3a", "#1f2937", "#334155", "#7c2d12", "#e5e7eb", "#701a75"];
const HATS = ["beanie", "none"];
const TOPS = ["tee", "hawaiian", "bikini"];
const LEGS = ["pants", "shorts", "baggy", "bikini"];

const NAMES = [
  "Air Bud", "SlamGod", "Buckets", "Sir Swish", "MJ Wannabe", "Downtown Dana", "BeanieMan", "Big Boy Rick",
  "Hoop Dreams", "Swish Kid", "Lady Buckets", "Trey Point", "AlleyOop Al", "Bank Shot Bev", "Curry Flurry",
  "Dunkin D", "Fadeaway Fay", "GlassCleaner", "HalfCourtHank", "IcyVeins", "JumpmanJr", "KneeBrace Kev",
  "Layup Lucy", "MidRangeMike", "NothinButNet", "OopCity", "PickNRoll Pat", "Rainmaker Rae", "SplashSis", "TripleDouble T",
];

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const fields = {};
NAMES.forEach((name, i) => {
  const skin = {
    tone: pick(TONES),
    hat: pick(HATS),
    hatColor: pick(HAT_COLORS),
    shades: Math.random() < 0.4,
    top: pick(TOPS),
    topColor: pick(TOP_COLORS),
    legs: pick(LEGS),
    legsColor: pick(LEG_COLORS),
  };
  const clientId = `seed-${String(i).padStart(2, "0")}-${Math.random().toString(36).slice(2, 8)}`;
  fields[clientId] = JSON.stringify({ clientId, name, skin, at: Date.now() - (NAMES.length - i) * 86_400_000 });
});
await redis.hset(HOF, fields);
console.log(`seeded ${NAMES.length} hall-of-famers`);
