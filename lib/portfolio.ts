// Single source of truth for content. Mirrors https://website-v3-orcin.vercel.app/
export const PORTFOLIO_URL = "https://website-v3-orcin.vercel.app/";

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
    id: "get",
    title: "GET",
    blurb: "Amazon-style storefront with search, cart and checkout flows. Cart and order history persist client-side — no backend required.",
    stack: ["Next.js", "Tailwind", "TypeScript", "Redux", "Firebase"],
    href: "https://shopping-sepia-seven.vercel.app/",
    github: "https://github.com/brodyamcfarland/shopping-web-app",
    texture: "/textures/projects/get.jpg",
  },
  {
    id: "coincamp",
    title: "Coin Camp",
    blurb: "Kickstarter-style crowdfunding where campaigns and pledges live on-chain, built on the Polygon Mumbai testnet with smart-contract wallet auth.",
    stack: ["Next.js", "TypeScript", "Tailwind", "Thirdweb"],
    href: "https://coin-camp-jade.vercel.app/",
    github: "https://github.com/brodyamcfarland/CoinCamp",
    texture: "/textures/projects/coincamp.jpg",
  },
  {
    id: "siphon",
    title: "Siphon",
    blurb: "Paste a URL, get clean JSON back. A lightweight scraping tool that extracts page text and structure for quick data pulls.",
    stack: ["Next.js", "Tailwind", "Cheerio", "TypeScript"],
    href: "https://siphon-chi.vercel.app/",
    github: "https://github.com/brodyamcfarland/Siphon",
    texture: "/textures/projects/siphon.jpg",
  },
  {
    id: "shipped",
    title: "Shipped",
    blurb: "Full e-commerce flow end to end: product catalog, authenticated accounts, Redux cart and live Stripe checkout with order history in Firebase.",
    stack: ["Next.js", "TypeScript", "Tailwind", "NextAuth", "Stripe", "Redux", "Firebase"],
    href: "https://shipped.vercel.app/",
    github: "https://github.com/brodyamcfarland/shipped",
    texture: "/textures/projects/shipped.jpg",
  },
  {
    id: "connected",
    title: "Connected",
    blurb:
      "A social app with no passwords: log in by minting a non-transferable (soulbound) NFT; the site authenticates you whenever that token is in your wallet.",
    stack: ["React", "TypeScript", "Tailwind", "Ethers.js", "Solidity", "Firebase"],
    href: "https://brodyamcfarland.github.io/c0nn3ct3d/",
    github: "https://github.com/brodyamcfarland/c0nn3ct3d",
    texture: "/textures/projects/connected.jpg",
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
  phone: EMAIL_HREF,
  portfolio_door: PORTFOLIO_URL,
  ...Object.fromEntries(contacts.map((c) => [c.id, c.href])),
};

export const navLinks = [
  { label: "Home", href: "/" },
  { label: "2-D Site", href: PORTFOLIO_URL, external: true },
];
