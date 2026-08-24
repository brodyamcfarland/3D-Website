// Generates mobile-friendly textures. Run: npm run assets
// - Ball PBR set: 1k (mobile) + 2k (desktop) JPG from the 4k source files
// - Skill / contact logo spheres from simple-icons (512px PNG, dark disc)
// - Project cards: resized screenshots + generated title cards for projects without one
import sharp from "sharp";
import * as icons from "simple-icons";
import { mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const PUB = "public";
const out = (p) => {
  const d = join(PUB, p);
  mkdirSync(d, { recursive: true });
  return d;
};

// ---------- 1. Ball PBR textures ----------
const SRC = "assets-src";
const pbr = [
  ["slab_tiles_diff_4k.jpg", "diff"],
  ["slab_tiles_nor_gl_4k.jpg", "nor"],
  ["slab_tiles_arm_4k.jpg", "arm"],
];
const ballDir = out("textures/ball");
for (const [file, name] of pbr) {
  const src = join(SRC, file);
  if (!existsSync(src)) {
    console.warn("missing", src);
    continue;
  }
  for (const [size, tag] of [
    [1024, "1k"],
    [2048, "2k"],
  ]) {
    await sharp(src)
      .resize(size, size)
      .jpeg({ quality: 78, mozjpeg: true })
      .toFile(join(ballDir, `${name}_${tag}.jpg`));
  }
}

// ---------- 2. Logo spheres ----------
const logo = async (icon, file, { bg = "#0f172a", fg } = {}) => {
  const color = fg ?? `#${icon.hex}`;
  // dark hex logos get a light foreground so they read on the dark disc
  const lum = parseInt(icon.hex, 16);
  const r = (lum >> 16) & 255,
    g = (lum >> 8) & 255,
    b = lum & 255;
  const bright = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const fill = fg ?? (bright < 60 ? "#e2e8f0" : color);
  // Equirect layout: the logo is repeated twice around the sphere so it is visible from most angles.
  // simple-icons paths are on a 24x24 grid; render each at LOGO px, centred in a 512x512 tile.
  const LOGO = 240,
    pad = (512 - LOGO) / 2,
    s = LOGO / 24;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="512">
    <rect width="1024" height="512" fill="${bg}"/>
    ${[0, 512].map((x) => `<g transform="translate(${x + pad} ${pad}) scale(${s})"><path fill="${fill}" d="${icon.path}"/></g>`).join("")}
  </svg>`;
  await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toFile(file);
};

const skillsDir = out("textures/skills");
const skills = {
  nextjs: icons.siNextdotjs,
  react: icons.siReact,
  typescript: icons.siTypescript,
  javascript: icons.siJavascript,
  tailwind: icons.siTailwindcss,
  threejs: icons.siThreedotjs,
  node: icons.siNodedotjs,
  express: icons.siExpress,
  postgres: icons.siPostgresql,
  mongodb: icons.siMongodb,
  firebase: icons.siFirebase,
  supabase: icons.siSupabase,
  sqlite: icons.siSqlite,
  git: icons.siGit,
  prisma: icons.siPrisma,
  solidity: icons.siSolidity,
  ethereum: icons.siEthereum,
  redux: icons.siRedux,
  socketio: icons.siSocketdotio,
  thirdweb: icons.siThirdweb,
};
for (const [name, icon] of Object.entries(skills)) await logo(icon, join(skillsDir, `${name}.png`));

const contactDir = out("textures/contact");
await logo(icons.siGithub, join(contactDir, "github.png"));
await logo(icons.siX, join(contactDir, "x.png"));
await logo(icons.siGmail, join(contactDir, "email.png"));
// simple-icons no longer ships LinkedIn; resize the existing asset onto the same layout
if (existsSync(join(SRC, "linkedin.png"))) {
  // The source has a grey backdrop; crop to the round "in" badge (measured bounds) and mask it to a circle.
  const LOGO = 260,
    pad = (512 - LOGO) / 2;
  const mask = Buffer.from(`<svg width="${LOGO}" height="${LOGO}"><circle cx="${LOGO / 2}" cy="${LOGO / 2}" r="${LOGO / 2 - 1}" fill="#fff"/></svg>`);
  const badge = await sharp(join(SRC, "linkedin.png"))
    .extract({ left: 1201, top: 733, width: 815, height: 805 })
    .resize(LOGO, LOGO)
    .composite([{ input: mask, blend: "dest-in" }])
    .png()
    .toBuffer();
  await sharp({ create: { width: 1024, height: 512, channels: 4, background: "#0f172a" } })
    .composite([
      { input: badge, left: pad, top: pad },
      { input: badge, left: 512 + pad, top: pad },
    ])
    .png()
    .toFile(join(contactDir, "linkedin.png"));
}

// ---------- 3. Project cards (512 x 768 portrait) ----------
const projDir = out("textures/projects");
const W = 512,
  H = 768;
const screenshots = { starscript: "starscript.png", breatheops: "breatheops.png" };
for (const [name, file] of Object.entries(screenshots)) {
  const src = join(SRC, "project_screenshots", file);
  if (!existsSync(src)) continue;
  await sharp(src)
    .resize(W, H, { fit: "cover", position: "top" })
    .jpeg({ quality: 82, mozjpeg: true })
    .toFile(join(projDir, `${name}.jpg`));
}
const titleCard = async (name, title, subtitle, accent) => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0b1220"/><stop offset="1" stop-color="${accent}"/></linearGradient></defs>
    <rect width="${W}" height="${H}" fill="url(#g)"/>
    <rect x="24" y="24" width="${W - 48}" height="${H - 48}" fill="none" stroke="#ffffff55" stroke-width="3" rx="18"/>
    <text x="${W / 2}" y="${H / 2 - 20}" font-family="Arial, Helvetica, sans-serif" font-size="54" font-weight="700" fill="#ffffff" text-anchor="middle">${title}</text>
    <text x="${W / 2}" y="${H / 2 + 40}" font-family="Arial, Helvetica, sans-serif" font-size="26" fill="#cbd5e1" text-anchor="middle">${subtitle}</text>
  </svg>`;
  await sharp(Buffer.from(svg))
    .jpeg({ quality: 85, mozjpeg: true })
    .toFile(join(projDir, `${name}.jpg`));
};

// hero avatar for the HUD
if (existsSync(join(SRC, "hero.png")))
  await sharp(join(SRC, "hero.png"))
    .resize(256, 256)
    .png({ compressionLevel: 9 })
    .toFile(join(out("textures/ui"), "hero.png"));
console.log("assets generated");

// ---------- 4. Hardwood floor (procedural planks) ----------
// Deterministic pseudo-random so the texture is stable between runs.
let seed = 7;
const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
const roomDir = out("textures/room");
{
  const S = 2048,
    rows = 10,
    plankH = S / rows,
    plankW = S / 2.5;
  const shades = ["#8a5a34", "#9a6a3f", "#7d4f2c", "#a8774a", "#8f6038", "#74492a", "#a06e42"];
  let parts = "";
  for (let r = 0; r < rows; r++) {
    const y = r * plankH;
    let x = -rnd() * plankW; // stagger the seams
    while (x < S) {
      const w = plankW * (0.7 + rnd() * 0.6);
      const c = shades[Math.floor(rnd() * shades.length)];
      parts += `<rect x="${x}" y="${y}" width="${w}" height="${plankH}" fill="${c}"/>`;
      // grain lines
      for (let g = 0; g < 14; g++) {
        const gy = y + rnd() * plankH;
        const alpha = (0.05 + rnd() * 0.12).toFixed(2);
        parts += `<path d="M${x} ${gy} q${w / 3} ${(rnd() - 0.5) * 10} ${w / 2} ${(rnd() - 0.5) * 6} t${w / 2} ${(rnd() - 0.5) * 6}" stroke="#2b1a0e" stroke-opacity="${alpha}" stroke-width="${1 + rnd() * 2}" fill="none"/>`;
      }
      // plank seam
      parts += `<rect x="${x + w - 3}" y="${y}" width="3" height="${plankH}" fill="#3a2414" fill-opacity="0.8"/>`;
      x += w;
    }
    parts += `<rect x="0" y="${y + plankH - 3}" width="${S}" height="3" fill="#3a2414" fill-opacity="0.85"/>`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}">
    <defs><linearGradient id="sheen" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.06"/><stop offset="1" stop-color="#000" stop-opacity="0.06"/></linearGradient></defs>
    ${parts}<rect width="${S}" height="${S}" fill="url(#sheen)"/></svg>`;
  const base = sharp(Buffer.from(svg));
  await base.clone().resize(2048, 2048).jpeg({ quality: 82, mozjpeg: true }).toFile(join(roomDir, "wood_2k.jpg"));
  await base.clone().resize(1024, 1024).jpeg({ quality: 80, mozjpeg: true }).toFile(join(roomDir, "wood_1k.jpg"));
}
console.log("floor generated");

// ---------- 5. Outdoor backdrop seen through the windows ----------
{
  const W = 1536,
    H = 768;
  let trees = "";
  for (let i = 0; i < 9; i++) {
    const x = 80 + i * 170 + (rnd() - 0.5) * 60,
      s = 0.8 + rnd() * 0.6;
    trees += `<g transform="translate(${x} 540) scale(${s})">
      <rect x="-8" y="-10" width="16" height="70" fill="#5a3b22"/>
      <circle cx="0" cy="-40" r="52" fill="#2f7d3a"/><circle cx="-30" cy="-20" r="40" fill="#3a9446"/><circle cx="32" cy="-18" r="42" fill="#2a6f33"/>
    </g>`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a9ee8"/><stop offset="1" stop-color="#cfe7fb"/></linearGradient>
      <linearGradient id="lawn" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6db05a"/><stop offset="1" stop-color="#3f8a3a"/></linearGradient>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#sky)"/>
    <circle cx="1250" cy="130" r="70" fill="#fff7d6"/>
    <ellipse cx="300" cy="200" rx="140" ry="40" fill="#ffffff" opacity="0.85"/><ellipse cx="380" cy="185" rx="90" ry="32" fill="#ffffff" opacity="0.85"/>
    <ellipse cx="900" cy="150" rx="120" ry="34" fill="#ffffff" opacity="0.8"/>
    <path d="M0 470 Q 250 380 500 450 T 1000 430 T 1536 460 L1536 560 L0 560 Z" fill="#5b8f5a"/>
    <rect y="540" width="${W}" height="${H - 540}" fill="url(#lawn)"/>
    ${trees}
    <g fill="#e9e4d8"><rect y="600" width="${W}" height="6"/><rect y="640" width="${W}" height="6"/>
      ${Array.from({ length: 40 }, (_, i) => `<rect x="${i * 40}" y="580" width="8" height="90"/>`).join("")}</g>
  </svg>`;
  await sharp(Buffer.from(svg)).jpeg({ quality: 80, mozjpeg: true }).toFile(join(roomDir, "outside.jpg"));
}
console.log("backdrop generated");

// ---------- 6. Mini basketball texture (equirect: brown leather, pebble grain, real seam layout) ----------
{
  const W = 2048,
    H = 1024;
  let dots = "";
  for (let i = 0; i < 14000; i++) {
    const dark = rnd() < 0.5;
    dots += `<circle cx="${rnd() * W}" cy="${rnd() * H}" r="${1.2 + rnd() * 2.2}" fill="${dark ? "#000" : "#fff"}" opacity="${dark ? 0.16 : 0.08}"/>`;
  }
  const seam = "#1b100a",
    sw = 18;
  // curved channel seams: circles on the sphere offset from the meridian → sinusoids in equirect
  const curve = (phase) => {
    let d = "";
    for (let x = 0; x <= W; x += 16) {
      const y = H / 2 + H * 0.27 * Math.sin((x / W) * Math.PI * 2 + phase);
      d += (x === 0 ? "M" : "L") + x.toFixed(1) + " " + y.toFixed(1) + " ";
    }
    return `<path d="${d}" stroke="${seam}" stroke-width="${sw}" fill="none" stroke-linejoin="round"/>`;
  };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
    <defs><radialGradient id="sh" cx="0.5" cy="0.5" r="0.7"><stop offset="0" stop-color="#b8642f"/><stop offset="1" stop-color="#8d4a22"/></radialGradient></defs>
    <rect width="${W}" height="${H}" fill="url(#sh)"/>
    <rect width="${W}" height="${H}" fill="#a0552a" opacity="0.35"/>
    ${dots}
    <rect x="0" y="${H / 2 - sw / 2}" width="${W}" height="${sw}" fill="${seam}"/>
    <rect x="${W / 4 - sw / 2}" y="0" width="${sw}" height="${H}" fill="${seam}"/>
    <rect x="${(3 * W) / 4 - sw / 2}" y="0" width="${sw}" height="${H}" fill="${seam}"/>
    ${curve(0)}${curve(Math.PI)}
  </svg>`;
  await sharp(Buffer.from(svg)).jpeg({ quality: 88, mozjpeg: true }).toFile(join(roomDir, "basketball.jpg"));
}
console.log("basketball generated");

// ---------- 7. Night-time backdrop for the windows ----------
{
  const W = 1536,
    H = 768;
  let stars = "";
  for (let i = 0; i < 260; i++) stars += `<circle cx="${rnd() * W}" cy="${rnd() * 430}" r="${0.6 + rnd() * 1.6}" fill="#fff" opacity="${0.4 + rnd() * 0.6}"/>`;
  let trees = "";
  for (let i = 0; i < 9; i++) {
    const x = 80 + i * 170 + (rnd() - 0.5) * 60,
      s = 0.8 + rnd() * 0.6;
    trees += `<g transform="translate(${x} 540) scale(${s})"><rect x="-8" y="-10" width="16" height="70" fill="#1a1410"/><circle cx="0" cy="-40" r="52" fill="#15301c"/><circle cx="-30" cy="-20" r="40" fill="#183a21"/><circle cx="32" cy="-18" r="42" fill="#122a18"/></g>`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#060a1a"/><stop offset="1" stop-color="#1a2547"/></linearGradient>
      <linearGradient id="lawn" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1f3a24"/><stop offset="1" stop-color="#10241a"/></linearGradient>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#sky)"/>${stars}
    <circle cx="1200" cy="150" r="58" fill="#f5f1da"/>
    <circle cx="1185" cy="160" r="9" fill="#d9d4bd" opacity="0.6"/><circle cx="1212" cy="128" r="6" fill="#d9d4bd" opacity="0.5"/>
    <path d="M0 470 Q 250 380 500 450 T 1000 430 T 1536 460 L1536 560 L0 560 Z" fill="#17301f"/>
    <rect y="540" width="${W}" height="${H - 540}" fill="url(#lawn)"/>
    ${trees}
    <g fill="#6a6659"><rect y="600" width="${W}" height="6"/><rect y="640" width="${W}" height="6"/>
      ${Array.from({ length: 40 }, (_, i) => `<rect x="${i * 40}" y="580" width="8" height="90"/>`).join("")}</g>
  </svg>`;
  await sharp(Buffer.from(svg)).jpeg({ quality: 80, mozjpeg: true }).toFile(join(roomDir, "outside_night.jpg"));
}
console.log("night backdrop generated");

// ---------- 8. Monitor screen captures (cropped to each monitor's aspect) ----------
{
  const screens = [
    ["monitor_vert.png", "monitor_vert.jpg", 720, 1248], // portrait monitor 15:26
    ["monitor_wide.png", "monitor_wide.jpg", 1600, 640], // ultrawide 40:16
  ];
  for (const [src, out, w, h] of screens) {
    const p = join(SRC, "screens", src);
    if (!existsSync(p)) {
      console.warn("missing", p);
      continue;
    }
    await sharp(p).resize(w, h, { fit: "cover", position: "top" }).jpeg({ quality: 86, mozjpeg: true }).toFile(join(roomDir, out));
  }
}
console.log("monitor screens generated");

// ---------- 9. Laptop screen: a dark "projects" desktop with the project cards tiled ----------
{
  const W = 1024,
    H = 640;
  const cards = ["starscript", "breatheops"];
  const cw = 240,
    ch = 360,
    gap = 60,
    x0 = (W - (cards.length * cw + (cards.length - 1) * gap)) / 2,
    y0 = 200;
  const bg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0b1220"/><stop offset="1" stop-color="#13233f"/></linearGradient></defs>
    <rect width="${W}" height="${H}" fill="url(#g)"/>
    <rect x="0" y="0" width="${W}" height="44" fill="#0a0f1a"/>
    <circle cx="22" cy="22" r="7" fill="#ff5f57"/><circle cx="44" cy="22" r="7" fill="#febc2e"/><circle cx="66" cy="22" r="7" fill="#28c840"/>
    <text x="${W / 2}" y="30" font-family="Arial, Helvetica, sans-serif" font-size="18" fill="#9fb3c8" text-anchor="middle">brody@portfolio — projects</text>
    <text x="${W / 2}" y="120" font-family="Arial, Helvetica, sans-serif" font-size="54" font-weight="700" fill="#ffffff" text-anchor="middle">Projects</text>
    <text x="${W / 2}" y="160" font-family="Arial, Helvetica, sans-serif" font-size="22" fill="#4ec2e2" text-anchor="middle">press E to browse</text>
    ${cards.map((_, i) => `<rect x="${x0 + i * (cw + gap) - 4}" y="${y0 - 4}" width="${cw + 8}" height="${ch + 8}" rx="10" fill="#ffffff" opacity="0.08"/>`).join("")}
  </svg>`;
  const tiles = [];
  for (let i = 0; i < cards.length; i++) {
    const p = join(projDir, `${cards[i]}.jpg`);
    if (!existsSync(p)) continue;
    tiles.push({ input: await sharp(p).resize(cw, ch, { fit: "cover", position: "top" }).toBuffer(), left: Math.round(x0 + i * (cw + gap)), top: y0 });
  }
  await sharp(Buffer.from(bg)).composite(tiles).jpeg({ quality: 86, mozjpeg: true }).toFile(join(roomDir, "laptop_screen.jpg"));
}
console.log("laptop screen generated");

// ---------- 10. Full-size project screenshots for the projects panel (long side 1000px, aspect kept) ----------
{
  const fullDir = out("textures/projects/full");
  for (const [name, file] of Object.entries(screenshots)) {
    const src = join(SRC, "project_screenshots", file);
    if (!existsSync(src)) continue;
    await sharp(src)
      .resize(1000, 1000, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 86, mozjpeg: true })
      .toFile(join(fullDir, `${name}.jpg`));
  }
}
console.log("full screenshots generated");

// ---------- 11. Skills legend for the inside of the ceiling trapdoor ----------
{
  const SIZE = 1024;
  const names = {
    nextjs: "Next.js",
    react: "React",
    typescript: "TypeScript",
    javascript: "JavaScript",
    tailwind: "Tailwind",
    threejs: "Three.js",
    node: "Node.js",
    express: "Express",
    postgres: "PostgreSQL",
    mongodb: "MongoDB",
    firebase: "Firebase",
    supabase: "Supabase",
    sqlite: "SQLite",
    git: "Git",
    prisma: "Prisma",
    solidity: "Solidity",
    ethereum: "Ethers.js",
    redux: "Redux",
    socketio: "Socket.io",
    thirdweb: "Thirdweb",
  };
  const ids = Object.keys(names);
  const cols = 2,
    rows = Math.ceil(ids.length / cols);
  const cellW = (SIZE - 120) / cols,
    cellH = (SIZE - 220) / rows,
    icon = Math.min(56, cellH - 8);
  let labels = "";
  const tiles = [];
  for (let i = 0; i < ids.length; i++) {
    const c = Math.floor(i / rows),
      r = i % rows;
    const x = 60 + c * cellW,
      y = 170 + r * cellH;
    // each skill texture is 1024x512 with the logo twice; crop one logo (drawn at 136..376 of the first 512px)
    const p = join(skillsDir, `${ids[i]}.png`);
    if (existsSync(p))
      tiles.push({
        input: await sharp(p).extract({ left: 116, top: 116, width: 280, height: 280 }).resize(icon, icon).png().toBuffer(),
        left: Math.round(x),
        top: Math.round(y),
      });
    labels += `<text x="${x + icon + 18}" y="${y + icon / 2 + 10}" font-family="Arial, Helvetica, sans-serif" font-size="30" fill="#e8eef4">${names[ids[i]]}</text>`;
  }
  const bg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}">
    <rect width="${SIZE}" height="${SIZE}" fill="#101418"/>
    <rect x="14" y="14" width="${SIZE - 28}" height="${SIZE - 28}" fill="none" stroke="#4ec2e2" stroke-opacity="0.5" stroke-width="4" rx="18"/>
    <text x="${SIZE / 2}" y="86" font-family="Arial, Helvetica, sans-serif" font-size="52" font-weight="700" fill="#ffffff" text-anchor="middle">Skill Balls</text>
    <text x="${SIZE / 2}" y="128" font-family="Arial, Helvetica, sans-serif" font-size="24" fill="#4ec2e2" text-anchor="middle">every ball that just fell, decoded</text>
    ${labels}
  </svg>`;
  await sharp(Buffer.from(bg)).composite(tiles).png({ compressionLevel: 9 }).toFile(join(roomDir, "skills_legend.png"));
}
console.log("skills legend generated");

// ---------- 12. Whiteboard background (doodles only; the live to-do list is drawn at runtime) ----------
{
  const W = 1024,
    H = 600;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
    <rect width="${W}" height="${H}" fill="#fbfcfd"/>
      </svg>`;
  await sharp(Buffer.from(svg)).jpeg({ quality: 88, mozjpeg: true }).toFile(join(roomDir, "whiteboard_bg.jpg"));
}
console.log("whiteboard generated");
