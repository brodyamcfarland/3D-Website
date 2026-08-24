// Fetch a CC0 sound effect preview from freesound.org into public/sfx/.
//   node scripts/fetch-sfx.mjs <name> "<search query>" [resultIndex]
// e.g. node scripts/fetch-sfx.mjs fart "wet fart" 2
// Lists what it picked + the source page for CREDITS.md.
import { writeFileSync } from "node:fs";

const [name, query, idx = "0"] = process.argv.slice(2);
if (!name || !query) {
  console.error('usage: node scripts/fetch-sfx.mjs <name> "<query>" [resultIndex]');
  process.exit(1);
}
const ua = { headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" } };
const q = encodeURIComponent(query).replace(/%20/g, "+");
const html = await (await fetch(`https://freesound.org/search/?q=${q}&f=license:%22Creative+Commons+0%22`, ua)).text();
const urls = [...new Set([...html.matchAll(/data-mp3="([^"]+)"/g)].map((m) => m[1].replace("-lq.mp3", "-hq.mp3")))];
const pages = [...new Set([...html.matchAll(/\/people\/[^"]+\/sounds\/\d+\//g)].map((m) => m[0]))];
const i = Number(idx);
if (!urls[i]) {
  console.error(`no result #${i} (found ${urls.length} for "${query}")`);
  process.exit(1);
}
const buf = Buffer.from(await (await fetch(urls[i], ua)).arrayBuffer());
writeFileSync(`public/sfx/${name}.mp3`, buf);
console.log(`${name}.mp3 <- ${urls[i]} (${Math.round(buf.length / 1024)}KB, ~${Math.round(buf.length / 16000)}s)`);
console.log(`credit: https://freesound.org${pages[i] ?? "?"} (CC0)`);
console.log(`others available: ${urls.length} results — retry with a different index to swap`);
