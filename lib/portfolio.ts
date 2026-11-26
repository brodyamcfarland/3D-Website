// Single source of truth for content. Mirrors https://brodymcfarland.com/ — keep the two in step.
export const PORTFOLIO_URL = "https://brodymcfarland.com/";
export const RESUME_URL = "https://brodymcfarland.com/BrodyMcFarland-Resume.pdf";

export const profile = {
  name: "Brody McFarland",
  title: "Software Engineer",
  location: "Thousand Oaks, CA",
  email: "brodyamcfarland@gmail.com",
  phone: "(805) 551-3036",
  phoneHref: "tel:+18055513036",
  blurb: "Open to full-time roles and freelance projects. Drop a message and I'll get back to you within a day.",
};

export interface ProjectLink {
  label: string;
  href: string;
}

export interface Project {
  id: string;
  title: string;
  blurb: string;
  stack: string[];
  image: string;
  links: ProjectLink[];
  /** commit stats exactly as the 2-D site shows them */
  commits: string;
  activeDays: string;
  teamTotal?: string;
  from: string;
  to: string;
  private?: boolean;
}

export const projectsIntro = "Two production apps I build with a small team, and two games I built solo this year.";

export const projects: Project[] = [
  {
    id: "starscript",
    title: "Starscript",
    blurb:
      "A social network for screenwriters, actors, and musicians to find collaborators, on web, iOS, and Android. I built the whole stack: post feed and reels, real-time messaging, comments, Google sign-in, and server-side video/image compression.",
    stack: ["NextJS", "React Native", "Express", "Mongo DB", "JS", "socket.io", "Redux", "Vanilla CSS", "FFMPEG", "sharp"],
    image: "/world/projects/starscript.jpg",
    links: [{ label: "Visit site", href: "https://www.starscript.com/" }],
    commits: "1,608",
    activeDays: "433",
    teamTotal: "10,595",
    from: "Aug 2023",
    to: "Nov 2026",
    private: true,
  },
  {
    id: "breatheops",
    title: "Breathe Ops",
    blurb:
      "Subscription software for medical practices: log daily activity with automatic financial calculations, track leads and referrals, and get found through a map-based public directory. Includes an exportable finance dashboard.",
    stack: ["NextJS", "React Native", "Express", "Mongo DB", "JS", "Redux", "Vanilla CSS"],
    image: "/world/projects/breatheops.jpg",
    links: [{ label: "Visit site", href: "https://www.breatheops.com/" }],
    commits: "826",
    activeDays: "365",
    teamTotal: "1,679",
    from: "Jul 2023",
    to: "Nov 2026",
    private: true,
  },
  {
    id: "bitboard",
    title: "Bitboard",
    blurb:
      "A free browser skateboarding and snowboarding game on procedurally generated maps, in low-res 3D pixel art. Custom skate physics, stick-flick trick recognition, grinds on any edge, day/night and weather, with a desktop build headed to Steam.",
    stack: ["Three.js", "Typescript", "Vite", "Cloudflare Workers", "Stripe", "Vitest"],
    image: "/world/projects/bitboard.jpg",
    links: [{ label: "Visit site", href: "https://bitboard.world/" }],
    commits: "199",
    activeDays: "27",
    from: "Sep 2026",
    to: "Nov 2026",
    private: true,
  },
  {
    id: "bigger",
    title: "Bigger.sol",
    blurb:
      "PvP extraction game: grow, hunt, and get out alive. The live demo runs bot matches in the browser; the full build adds an authoritative WebSocket game server with region matchmaking and a Solana escrow program in Rust/Anchor. Devnet and demo credits only.",
    stack: ["NextJS", "Typescript", "WebSockets", "Solana", "Rust / Anchor", "Redis", "Docker"],
    image: "/world/projects/bigger.jpg",
    links: [{ label: "Visit site", href: "https://bigger-sol.vercel.app/" }],
    commits: "6",
    activeDays: "4",
    from: "Sep 2026",
    to: "Oct 2026",
    private: true,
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

export interface Social {
  id: string;
  label: string;
  href: string;
}
export const socials: Social[] = [
  { id: "github", label: "GitHub", href: "https://github.com/brodyamcfarland" },
  { id: "linkedin", label: "LinkedIn", href: "https://www.linkedin.com/in/brody-mcfarland-93a91b106/" },
  { id: "x", label: "X / Twitter", href: "https://twitter.com/off2eth" },
];

export const EMAIL_HREF = `mailto:${profile.email}?subject=${encodeURIComponent("Hello from your 3-D portfolio")}`;
