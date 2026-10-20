// Single source of truth for content. Mirrors https://brodymcfarland.com/
export const PORTFOLIO_URL = "https://brodymcfarland.com/";

export const profile = {
  name: "Brody McFarland",
  title: "Web Developer",
  location: "Thousand Oaks, CA",
  email: "brodyamcfarland@gmail.com",
};

export interface Project {
  id: string; // also the cannon body name
  title: string;
  blurb: string;
  href: string;
  github?: string;
  stack: string[];
  texture: string;
  /** shown first and larger in the projects panel */
  featured?: boolean;
}

export const projects: Project[] = [
  {
    id: "starscript",
    featured: true,
    title: "Starscript",
    blurb:
      "A social network for screenwriters, actors and musicians on web, iOS and Android — post feed and reels, real-time messaging, comments, Google sign-in, server-side video/image compression.",
    stack: ["Next.js", "React Native", "Express", "MongoDB", "socket.io", "Redux", "FFMPEG", "sharp"],
    href: "https://www.starscript.com/",
    texture: "/textures/projects/starscript.jpg",
  },
  {
    id: "breatheops",
    featured: true,
    title: "Breathe Ops",
    blurb:
      "Subscription software for medical practices: daily activity logging with automatic financial calculations, lead and referral tracking, a map-based public directory and an exportable finance dashboard.",
    stack: ["Next.js", "React Native", "Express", "MongoDB", "Redux"],
    href: "https://www.breatheops.com/",
    texture: "/textures/projects/breatheops.jpg",
  },
  {
    id: "bitboard",
    featured: true,
    title: "Bitboard",
    blurb:
      "A free browser skate and snowboard game on procedurally generated maps, in low-res 3D pixel art — custom skate physics, stick-flick tricks, grinds on any edge, day/night and weather.",
    stack: ["Three.js", "TypeScript", "Vite", "Cloudflare Workers", "Stripe", "Vitest"],
    href: "https://bitboard.world/",
    texture: "/textures/projects/bitboard.jpg",
  },
  {
    id: "bigger",
    featured: true,
    title: "Bigger.sol",
    blurb:
      "PvP extraction game — the live demo runs bot matches in the browser; the full build adds an authoritative WebSocket server with region matchmaking and a Solana escrow program in Rust/Anchor. Devnet, demo credits only.",
    stack: ["Next.js", "TypeScript", "WebSockets", "Solana", "Rust / Anchor", "Redis", "Docker"],
    href: "https://bigger-sol.vercel.app/",
    texture: "/textures/projects/bigger.jpg",
  },
];

export interface Skill {
  id: string;
  label: string;
  texture: string;
}
export const skills: Skill[] = [
  "nextjs:Next.js",
  "react:React",
  "typescript:TypeScript",
  "javascript:JavaScript",
  "tailwind:Tailwind",
  "threejs:Three.js",
  "node:Node.js",
  "express:Express",
  "postgres:PostgreSQL",
  "mongodb:MongoDB",
  "firebase:Firebase",
  "supabase:Supabase",
  "sqlite:SQLite",
  "git:Git",
  "prisma:Prisma",
  "solidity:Solidity",
  "ethereum:Ethers.js",
  "redux:Redux",
  "socketio:Socket.io",
  "thirdweb:Thirdweb",
  "claude:Claude",
].map((s) => {
  const [id, label] = s.split(":");
  return { id, label, texture: `/textures/skills/${id}.png` };
});

export interface Contact {
  id: string;
  label: string;
  href: string;
  texture: string;
}
export const contacts: Contact[] = [
  {
    id: "github",
    label: "GitHub",
    href: "https://github.com/brodyamcfarland",
    texture: "/textures/contact/github.png",
  },
  {
    id: "linkedin",
    label: "LinkedIn",
    href: "https://www.linkedin.com/in/brody-mcfarland-93a91b106/",
    texture: "/textures/contact/linkedin.png",
  },
  {
    id: "x",
    label: "X / Twitter",
    href: "https://twitter.com/off2eth",
    texture: "/textures/contact/x.png",
  },
];

export const EMAIL_HREF = `mailto:${profile.email}?subject=${encodeURIComponent("Hello from your 3D portfolio")}`;

/** Every cannon body name the ball can hit → where it goes. */
export const targets: Record<string, string> = {
  // the phone is deliberately NOT here — it's a pick-up-and-use prop, not a mailto trigger
  // the door is deliberately NOT here — leaving is E-at-the-door (Door.tsx), not a ball throw
  ...Object.fromEntries(contacts.map((c) => [c.id, c.href])),
};

export const navLinks = [
  { label: "Home", href: "/" },
  { label: "2-D Site", href: PORTFOLIO_URL, external: true },
];
