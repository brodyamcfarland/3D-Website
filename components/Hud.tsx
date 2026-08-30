import { useProgress } from "@react-three/drei";
import Link from "next/link";
import { useRouter } from "next/router";
import { Suspense, ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { IconType } from "react-icons";
import {
  TbArrowDown,
  TbArrowUp,
  TbArrowsMove,
  TbChevronDown,
  TbChevronUp,
  TbCrown,
  TbKeyboard,
  TbMaximize,
  TbBallBasketball,
  TbBottle,
  TbBrandGithub,
  TbBrandLinkedin,
  TbBrandX,
  TbDeviceLaptop,
  TbExternalLink,
  TbEye,
  TbEyeOff,
  TbHandClick,
  TbHandFinger,
  TbHome,
  TbInfoCircle,
  TbLock,
  TbMail,
  TbMapPin,
  TbMessage,
  TbAdjustmentsHorizontal,
  TbMoon,
  TbMouse,
  TbBulb,
  TbPaw,
  TbPencil,
  TbTrophy,
  TbRefresh,
  TbRun,
  TbStar,
  TbSun,
  TbTarget,
  TbWind,
  TbX,
} from "react-icons/tb";
import { SLEEP_FADE_MS, useDayNight } from "../lib/daynight";
import { fullscreenSupported, toggleFullscreen } from "../lib/fullscreen";
import { nextQuest, questPosition, UNITS_TO_M } from "../lib/compass";
import { chargeLevel, input, playerPos, playerView } from "../lib/input";
import { contacts, EMAIL_HREF, navLinks, PORTFOLIO_URL, profile, projects } from "../lib/portfolio";
import { player, setViewing, useViewing } from "../lib/player";
import { useInducted } from "../lib/hof";
import { netEnabled, netStatus } from "../lib/net";
import { loadProfile, openCharacterEditor, useEditingCharacter, useProfile, useProfileStatus } from "../lib/profile";
import { useQuality } from "../lib/quality";
import { ROOM_FADE_MS, ROOMS, useRoom, useRoomFeatures } from "../lib/rooms";
import { clearEarned, useJustEarned } from "../lib/unlocks";
import { availableIn, type QuestId, resetQuests, useQuests } from "../lib/quests";
import AvatarFace from "./AvatarFace";
import CharacterGate from "./CharacterGate";
import ChatComposer, { requestChat } from "./ChatComposer";
import ChatLog from "./ChatLog";
import PhonePanel from "./PhonePanel";
import SettingsPanel from "./SettingsPanel";
import TouchControls from "./TouchControls";
import WhiteboardPanel from "./WhiteboardPanel";

interface Props {
  loading: boolean;
}

const card = "rounded-2xl border border-white/10 bg-black/70 shadow-lg shadow-black/40 backdrop-blur-md";

/** Shot power meter; polls the charge each frame while the throw button is held. Skipped entirely
 *  for a weapon whose trigger is instant — a pistol has nothing to wind up, so a filling bar would
 *  be describing a mechanic that is not there. */
const PowerBar = () => {
  const [level, setLevel] = useState(0);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      setLevel(input.charging && player.chargeable !== "instant" ? chargeLevel() : 0);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  if (level <= 0) return null;
  return (
    <div className="pointer-events-none absolute left-1/2 top-[56%] z-10 h-2 w-44 -translate-x-1/2 overflow-hidden rounded-full border border-white/30 bg-black/70">
      <div className="h-full bg-gradient-to-r from-[#4ec2e2] to-[#ff8a3d]" style={{ width: `${Math.round(level * 100)}%` }} />
    </div>
  );
};

/**
 * Dev-only multiplayer readout. Presence has a lot of deliberate silent failure modes — the client
 * hangs up after IDLE_MS of no input and only redials when you move, a hidden/occluded window tears
 * the socket down outright, and the room refuses a duplicate clientId — all of which look identical
 * from the outside ("nobody is here"). This says which one you're in.
 */
const NetBadge = () => {
  const [s, setS] = useState(() => netStatus());
  useEffect(() => {
    if (process.env.NODE_ENV !== "development") return;
    const t = setInterval(() => setS(netStatus()), 500);
    return () => clearInterval(t);
  }, []);
  if (process.env.NODE_ENV !== "development" || !netEnabled()) return null;
  const state = s.joined ? "joined" : s.open ? "opening" : s.connecting ? "dialing" : "offline";
  const ok = s.joined && s.peers > 0;
  return (
    <div
      className={`pointer-events-none absolute bottom-2 left-2 z-30 rounded-lg border px-2 py-1 font-mono text-[10px] leading-tight backdrop-blur-md ${
        ok ? "border-emerald-400/40 bg-emerald-400/10 text-emerald-200" : "border-amber-400/40 bg-amber-400/10 text-amber-200"
      }`}
    >
      net {state} · peers {s.peers} · me {s.me ?? "—"}
      {s.retryIn > 0 && <> · retry {Math.ceil(s.retryIn / 1000)}s</>}
      {!s.open && s.idleFor > 0 && <> · idle {Math.round(s.idleFor / 1000)}s</>}
    </div>
  );
};

const QUEST_ICONS: Record<QuestId, IconType> = {
  vibe: TbBulb,
  drink: TbBottle,
  pet: TbPaw,
  draw: TbPencil,
  basket: TbBallBasketball,
  desk: TbArrowUp,
  hof: TbTrophy,
  sleep: TbMoon,
  fan: TbWind,
};

/** What the quest log becomes once every quest is done: a gold crown, permanently. Quest progress
 *  persists per device, so this is what a returning Hall of Famer sees from then on — no log, no
 *  counter, nothing left to track. */
const HallOfFamerBadge = () => (
  <div className="pointer-events-auto flex items-center gap-2 rounded-2xl border border-[#d4af37]/50 bg-black/70 px-3 py-2 shadow-lg shadow-black/40 backdrop-blur-md">
    <TbCrown size={18} className="shrink-0 text-[#d4af37]" />
    <span className="text-[11px] font-semibold uppercase tracking-widest text-[#d4af37] md:text-xs">Hall of Famer</span>
  </div>
);

const QuestLog = ({ compact = false }: { compact?: boolean }) => {
  const quests = useQuests();
  const done = quests.filter((q) => q.done).length;
  // Finished quests drop off the list — only what's left to do is shown. The counter in the
  // header still tracks the total, so progress is visible without the clutter.
  const todo = quests.filter((q) => !q.done);
  // The CURRENT quest (first undone one that's actually doable) gets the big card with its
  // description; everything else stays a slim one-liner so the log doesn't swallow the screen.
  const current = todo.find((q) => availableIn(quests, q.id));
  // Expanded by default on desktop, collapsed on phones — the list covers most of a small screen, so it
  // starts as just its header and opens on a tap. The phone state is session-only (never persisted), so
  // every visit starts the same way instead of remembering a collapse from weeks ago.
  // Separate keys per layout: quality detection reports touch on the very first (hydration) render before
  // it settles, and readToggle caches the first value it sees for a key — one shared key would let that
  // throwaway pass decide the desktop default.
  const [open, toggle] = useToggle(compact ? "quests-touch" : "quests", !compact, !compact);
  // ping whenever the done count goes up (skipping the count restored from localStorage on load)
  const [ping, setPing] = useState(false);
  const prevDone = useRef<number | null>(null);
  useEffect(() => {
    const was = prevDone.current;
    prevDone.current = done;
    if (was === null || done <= was) return;
    setPing(true);
    const t = setTimeout(() => setPing(false), 1100);
    return () => clearTimeout(t);
  }, [done]);
  // every quest done → the log retires for good and the crown takes its place
  if (!todo.length) return <HallOfFamerBadge />;
  return (
    <div
      className={`pointer-events-auto text-xs transition-shadow duration-300 md:text-sm ${compact && !open ? "w-auto" : "w-48 md:w-64"} ${card} ${
        ping ? "ring-2 ring-[#4ec2e2] shadow-[0_0_22px_rgba(78,194,226,0.55)]" : "ring-0"
      }`}
    >
      <button onClick={toggle} className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 hover:bg-white/5">
        <span className="flex items-center gap-1.5 font-semibold uppercase tracking-widest text-[#4ec2e2]">
          <TbTarget size={15} className={ping ? "animate-spin" : ""} /> Quests
        </span>
        <span className="flex items-center gap-2">
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] transition-colors ${ping ? "bg-[#4ec2e2] font-bold text-black" : "bg-white/10 text-gray-300"}`}
          >
            {done}/{quests.length}
          </span>
          {open ? <TbChevronUp size={15} /> : <TbChevronDown size={15} />}
        </span>
      </button>
      {open && (
        <ul className="space-y-1 border-t border-white/10 px-2 py-1.5">
          {todo.map((q) => {
            const Icon = QUEST_ICONS[q.id];
            const unlocked = availableIn(quests, q.id); // everything except the finale quests, which wait on the rest
            if (q.id === current?.id)
              return (
                <li key={q.id} className="rounded-xl bg-[#4ec2e2]/10 p-2 ring-1 ring-[#4ec2e2]/40">
                  <div className="flex items-center gap-2 text-gray-100">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/10 text-[#4ec2e2]">
                      <Icon size={17} />
                    </span>
                    <span className="text-[13px] font-semibold leading-tight md:text-[15px]">{q.title}</span>
                  </div>
                  <p className="mt-1.5 text-[11px] leading-snug text-gray-300 md:text-xs">{q.desc}</p>
                </li>
              );
            return (
              <li key={q.id} className={`flex items-center gap-2 text-[11px] md:text-xs ${unlocked ? "text-gray-200" : "text-gray-200 opacity-40"}`}>
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-white/10 text-gray-200">
                  <Icon size={13} />
                </span>
                <span>{q.title}</span>
                {/* gated: a finale quest — the rest of the list has to be done first */}
                {!unlocked && <TbLock size={12} className="ml-auto shrink-0 text-gray-400" aria-label="locked" />}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

/** DEV ONLY: wipe this device's quest progress so the run can be replayed — the log comes back
 *  and the Hall of Famer crown goes away. Lives outside QuestLog because QuestLog is gone once
 *  everything is done, which is exactly when you want this. `process.env.NODE_ENV` is inlined at
 *  build time, so a production bundle drops the button (and this whole component) entirely. */
const IS_DEV = process.env.NODE_ENV === "development";

const DevResetQuests = () => (
  <button
    onClick={() => resetQuests()}
    title="Development only — resets quest progress on this device"
    className="pointer-events-auto flex items-center gap-1.5 self-start rounded-xl border border-dashed border-amber-400/70 bg-amber-400/15 px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-widest text-amber-300 transition hover:bg-amber-400/30"
  >
    <TbRefresh size={14} /> Dev · Reset Quests
  </button>
);

const Key = ({ children }: { children: ReactNode }) => (
  <kbd className="rounded-md border border-white/15 bg-white/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-gray-100 md:text-[11px]">{children}</kbd>
);

const Hint = ({ icon: Icon, keys, label }: { icon: IconType; keys: ReactNode[]; label: string }) => (
  <li className="flex items-center gap-1.5 whitespace-nowrap">
    <Icon size={16} className="text-[#4ec2e2]" />
    {keys.map((k, i) => (
      <Key key={i}>{k}</Key>
    ))}
    <span className="text-gray-300">{label}</span>
  </li>
);

/** Controls cheat-sheet pinned bottom-left as a vertical list; collapsible (remembered per browser). */
// Small persisted toggles (controls / quests / whole UI) kept outside React so localStorage can seed them
// without a setState-in-effect; read through useSyncExternalStore.
const toggles = new Map<string, boolean>();
const toggleListeners = new Set<() => void>();
const readToggle = (key: string, fallback: boolean, persist = true) => {
  if (!toggles.has(key)) {
    let v = fallback;
    if (persist) {
      try {
        const stored = localStorage.getItem("ui:" + key);
        if (stored === "0") v = false;
        if (stored === "1") v = true;
      } catch {}
    }
    toggles.set(key, v);
  }
  return toggles.get(key)!;
};
const setToggle = (key: string, v: boolean, persist = true) => {
  toggles.set(key, v);
  if (persist) {
    try {
      localStorage.setItem("ui:" + key, v ? "1" : "0");
    } catch {}
  }
  toggleListeners.forEach((l) => l());
};
const subscribeToggles = (l: () => void) => {
  toggleListeners.add(l);
  return () => {
    toggleListeners.delete(l);
  };
};
/** `persist=false` keeps the toggle in memory only: it starts from `fallback` on every page load. */
const useToggle = (key: string, fallback: boolean, persist = true): [boolean, () => void] => {
  const v = useSyncExternalStore(
    subscribeToggles,
    () => readToggle(key, fallback, persist),
    () => fallback,
  );
  return [v, () => setToggle(key, !readToggle(key, fallback, persist), persist)];
};

/**
 * Top-centre compass: just the needle, lying flat in 3D (CSS perspective + rotateX), pointing at
 * the current quest's target with the distance underneath.
 *
 * The rotation and the distance text are written straight to the DOM each frame — React only
 * re-renders when the tracked quest changes, so nothing reconciles at 60fps.
 */
const ARRIVED = 3.2; // world units — close enough that "here" beats a distance
const DEG = 180 / Math.PI;
/** Fat 8-bit arrow as [y, x, width] pixel rows on a 16x16 grid: 6 rows of head, then a stubby shaft. */
const NEEDLE_PX: [number, number, number][] = [
  [1, 6, 4],
  [2, 5, 6],
  [3, 4, 8],
  [4, 3, 10],
  [5, 2, 12],
  [6, 1, 14],
  [7, 5, 6],
  [8, 5, 6],
  [9, 5, 6],
  [10, 5, 6],
  [11, 5, 6],
  [12, 5, 6],
];
const Compass = () => {
  const { isTouch } = useQuality();
  const quests = useQuests();
  const quest = nextQuest(quests);
  const questId = quest?.id;
  const needle = useRef<HTMLDivElement>(null);
  const dist = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!questId) return;
    let raf = 0;
    let shownText = "";
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const target = questPosition(questId);
      if (!target || !needle.current) return;
      const dx = target.x - playerPos.x;
      const dz = target.z - playerPos.z;
      // camera basis: forward = (-sin yaw, -cos yaw), right = (cos yaw, -sin yaw)
      const y = playerView.yaw;
      const fwd = -dx * Math.sin(y) - dz * Math.cos(y);
      const right = dx * Math.cos(y) - dz * Math.sin(y);
      const d = Math.hypot(dx, dz);
      // the target's bearing from straight ahead
      needle.current.style.transform = `rotate(${Math.atan2(right, fwd) * DEG}deg)`;
      needle.current.style.opacity = d < ARRIVED ? "0.4" : "1";
      const text = d < ARRIVED ? "here" : `${(d * UNITS_TO_M).toFixed(1)} m`;
      if (text !== shownText && dist.current) {
        shownText = text;
        dist.current.textContent = text;
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [questId]);
  if (!quest) return null;
  return (
    // touch: down in the gap between the joystick and the button stack, clear of the quest log and
    // nav that crowd the top of a phone screen. Desktop: top centre.
    <div
      className={`pointer-events-none absolute left-1/2 z-10 flex -translate-x-1/2 flex-col items-center ${
        isTouch ? "bottom-6 origin-bottom scale-90" : "top-2 origin-top scale-90 md:top-4 md:scale-100"
      }`}
    >
      <div style={{ perspective: "260px" }}>
        {/* the needle alone, tipped back so it reads as lying flat in front of you */}
        <div className="relative h-16 w-16" style={{ transform: "rotateX(58deg)" }}>
          <div ref={needle} className="absolute inset-0" style={{ willChange: "transform" }}>
            <svg viewBox="0 0 16 16" shapeRendering="crispEdges" className="h-full w-full" aria-hidden>
              {/* every row dilated by 1px makes the dark outline the fill then sits inside */}
              {NEEDLE_PX.map(([y, x, w], i) => (
                <rect key={`o${i}`} x={x - 1} y={y - 1} width={w + 2} height={3} fill="#08111d" />
              ))}
              {NEEDLE_PX.map(([y, x, w], i) => (
                <rect key={`f${i}`} x={x} y={y} width={w} height={1} fill="#4ec2e2" />
              ))}
              {/* one lighter column down the left edge — cheap 8-bit shading */}
              {NEEDLE_PX.map(([y, x], i) => (
                <rect key={`h${i}`} x={x} y={y} width={1} height={1} fill="#a8e9fb" />
              ))}
            </svg>
          </div>
        </div>
      </div>
      <span ref={dist} className="-mt-1 font-mono text-[11px] font-semibold text-[#4ec2e2] [text-shadow:0_1px_3px_rgba(0,0,0,0.9)] md:text-xs">
        …
      </span>
    </div>
  );
};

const Controls = () => {
  const [open, toggle] = useToggle("controls", true);
  const { ball } = useRoomFeatures(); // the cheat sheet should not teach keys this room has no use for
  return (
    <div className={`pointer-events-auto absolute bottom-4 left-4 z-10 text-[11px] md:text-xs ${card}`}>
      <button onClick={toggle} className="flex w-full items-center justify-between gap-4 px-3 py-2 text-gray-200 hover:bg-white/5">
        <span className="flex items-center gap-1.5 font-semibold uppercase tracking-widest text-[#4ec2e2]">
          <TbKeyboard size={15} /> Controls
        </span>
        {open ? <TbChevronDown size={15} /> : <TbChevronUp size={15} />}
      </button>
      {open && (
        <ul className="flex flex-col gap-1.5 border-t border-white/10 px-3 py-2">
          <Hint icon={TbArrowsMove} keys={["W", "A", "S", "D"]} label="move" />
          <Hint icon={TbMouse} keys={["mouse"]} label="look" />
          <Hint icon={TbHandClick} keys={["hold click"]} label="shoot / throw" />
          <Hint icon={TbHandFinger} keys={["E"]} label="use" />
          {ball && <Hint icon={TbRefresh} keys={["R"]} label="call the ball back" />}
          <Hint icon={TbMessage} keys={["enter"]} label="chat" />
          <Hint icon={TbRun} keys={["shift"]} label="sprint" />
          <Hint icon={TbArrowDown} keys={["C"]} label="crouch" />
          <Hint icon={TbMaximize} keys={["F"]} label="fullscreen (locks Ctrl/Alt combos)" />
          <Hint icon={TbEyeOff} keys={["H"]} label="hide UI" />
          <Hint icon={TbArrowUp} keys={["space"]} label="jump" />
        </ul>
      )}
    </div>
  );
};

/** Projects browser shown while viewing the laptop screen. */
const ProjectCard = ({ p, big }: { p: (typeof projects)[number]; big?: boolean }) => (
  <li className={`overflow-hidden rounded-xl border border-white/10 bg-white/5 ${big ? "sm:flex" : ""}`}>
    <div className={`flex items-center justify-center bg-black/40 p-2 ${big ? "h-56 sm:h-auto sm:w-1/2" : "h-40"}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/textures/projects/full/${p.id}.jpg`} alt={p.title} className="max-h-full max-w-full rounded-md object-contain" />
    </div>
    <div className={`p-3 ${big ? "sm:w-1/2 sm:p-4" : ""}`}>
      <p className={`font-semibold ${big ? "text-base" : ""}`}>{p.title}</p>
      <p className="mt-0.5 text-xs text-gray-300">{p.blurb}</p>
      <p className="mt-1.5 flex flex-wrap gap-1">
        {p.stack.map((t) => (
          <span key={t} className="rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] text-gray-300">
            {t}
          </span>
        ))}
      </p>
      <div className="mt-2 flex gap-2 text-xs">
        <a
          href={p.href}
          target="_blank"
          rel="noreferrer"
          className="flex items-center gap-1 rounded-lg bg-[#4ec2e2]/20 px-2 py-1 text-[#4ec2e2] hover:bg-[#4ec2e2]/30"
        >
          <TbExternalLink size={13} /> Live
        </a>
        {p.github && (
          <a
            href={p.github}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-1 rounded-lg bg-white/10 px-2 py-1 text-gray-200 hover:bg-white/20"
          >
            <TbBrandGithub size={13} /> Code
          </a>
        )}
      </div>
    </div>
  </li>
);

/** Icon per contact id in lib/portfolio — the 3-D room uses the textures, the HUD uses these. */
const CONTACT_ICONS: Record<string, IconType> = {
  github: TbBrandGithub,
  linkedin: TbBrandLinkedin,
  x: TbBrandX,
};

const linkRow =
  "flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-gray-100 transition hover:border-[#4ec2e2]/50 hover:bg-white/10";

/** "About" popup behind the nav's info button: who built the room, and where to find him.
 *  This is where the old always-on name card in the corner went — the HUD corner now belongs
 *  to the visitor's own character. */
const AboutPanel = ({ onClose }: { onClose: () => void }) => (
  <div className="pointer-events-auto absolute inset-0 z-20 flex items-center justify-center bg-black/40 p-3 backdrop-blur-[2px] md:p-4" onClick={onClose}>
    <div className={`max-h-[88dvh] w-full max-w-sm overflow-y-auto ${card}`} onClick={(e) => e.stopPropagation()}>
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold tracking-wide">
          <TbInfoCircle className="text-[#4ec2e2]" /> About
        </h2>
        <button onClick={onClose} className="flex items-center gap-1 rounded-xl px-3 py-2 text-sm text-gray-200 hover:bg-white/10">
          <TbX size={18} /> Close
        </button>
      </div>
      <div className="flex items-center gap-3 px-4 pt-4">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/textures/ui/hero.png" alt="" className="h-14 w-14 shrink-0 rounded-full border border-[#4ec2e2]/60 object-cover" />
        <div>
          <p className="text-base font-semibold leading-tight tracking-wide">{profile.name}</p>
          <p className="text-[10px] uppercase tracking-widest text-[#4ec2e2]">{profile.title}</p>
          <p className="mt-0.5 flex items-center gap-1 text-xs text-gray-400">
            <TbMapPin size={12} /> {profile.location}
          </p>
        </div>
      </div>
      <p className="px-4 pt-3 text-xs leading-relaxed text-gray-400">This room is a portfolio, built with Next.js, React Three Fiber and Three.js.</p>
      <div className="flex flex-col gap-2 p-4">
        {contacts.map((c) => {
          const Icon = CONTACT_ICONS[c.id] ?? TbExternalLink;
          return (
            <a key={c.id} href={c.href} target="_blank" rel="noopener noreferrer" className={linkRow}>
              <Icon size={18} className="text-[#4ec2e2]" /> {c.label}
            </a>
          );
        })}
        <a href={EMAIL_HREF} className={linkRow}>
          <TbMail size={18} className="text-[#4ec2e2]" /> Email
        </a>
        <a href={PORTFOLIO_URL} target="_blank" rel="noopener noreferrer" className={linkRow}>
          <TbExternalLink size={18} className="text-[#4ec2e2]" /> 2-D Site
        </a>
      </div>
    </div>
  </div>
);

const ProjectsPanel = ({ onClose }: { onClose: () => void }) => {
  const { isTouch } = useQuality();
  const featured = projects.filter((p) => p.featured);
  const older = projects.filter((p) => !p.featured);
  return (
    <div className="pointer-events-auto absolute inset-0 z-20 flex items-center justify-center bg-black/40 p-3 backdrop-blur-[2px] md:p-4" onClick={onClose}>
      <div className={`max-h-[80dvh] w-full max-w-4xl overflow-y-auto ${card}`} onClick={(e) => e.stopPropagation()}>
        <div className="sticky top-0 z-10 mb-3 flex items-center justify-between border-b border-white/10 bg-black/80 px-4 py-3 backdrop-blur-md md:px-5">
          <h2 className="flex items-center gap-2 text-lg font-semibold tracking-wide">
            <TbDeviceLaptop className="text-[#4ec2e2]" /> Projects
          </h2>
          <button onClick={onClose} className="flex items-center gap-1 rounded-xl px-3 py-2 text-sm text-gray-200 hover:bg-white/10">
            <TbX size={18} /> Close{" "}
            {!isTouch && (
              <span className="hidden md:inline">
                <Key>E</Key>
              </span>
            )}
          </button>
        </div>
        <div className="px-4 pb-4 md:px-5 md:pb-5">
          <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-widest text-[#4ec2e2]">
            <TbStar size={14} /> Featured
          </h3>
          <ul className="mb-5 grid gap-3 lg:grid-cols-2">
            {featured.map((p) => (
              <ProjectCard key={p.id} p={p} big />
            ))}
          </ul>
          {older.length > 0 && (
            <>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-widest text-gray-400">Earlier projects</h3>
              <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {older.map((p) => (
                  <ProjectCard key={p.id} p={p} />
                ))}
              </ul>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

/** Everything that sits on top of the canvas: name, nav, quest log, power meter, help, touch controls, loader. */
const Hud = ({ loading }: Props) => {
  const { isTouch } = useQuality();
  const { room, dark: swapping } = useRoom();
  const features = useRoomFeatures();
  const RoomHud = ROOMS[room].Hud;
  const { active, progress } = useProgress();
  const router = useRouter();
  const { asleep, night } = useDayNight();
  const viewing = useViewing();
  const [uiOn, toggleUi] = useToggle("hud", true);
  const [about, setAbout] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const me = useProfile();
  const inducted = useInducted();
  const earned = useJustEarned();
  const [showInducted, setShowInducted] = useState(false);
  useEffect(() => {
    if (!inducted) return;
    const show = setTimeout(() => setShowInducted(true), 50);
    const hide = setTimeout(() => setShowInducted(false), 7000);
    return () => {
      clearTimeout(show);
      clearTimeout(hide);
    };
  }, [inducted]);
  const pstatus = useProfileStatus();
  const editingChar = useEditingCharacter();
  const gateOpen = pstatus !== "ready" || editingChar;
  useEffect(() => {
    void loadProfile();
  }, []);
  useEffect(() => {
    player.started = !gateOpen;
  }, [gateOpen]);
  // false on the server and during hydration, true right after — keeps SSR markup identical to the first client render
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "KeyH" && !e.repeat && player.started) toggleUi();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleUi]);

  return (
    <>
      <header className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between gap-3 p-3 md:p-5">
        <div className={`flex flex-col gap-2 ${uiOn ? "" : "hidden"}`}>
          {/* the visitor's own character — the site owner's card moved into the About panel */}
          {me && (
            <div className={`pointer-events-auto flex items-center gap-2.5 px-2.5 py-1.5 md:gap-3 md:px-3 md:py-2 ${card}`}>
              <AvatarFace skin={me.skin} className="h-8 w-8 shrink-0 rounded-xl border border-[#4ec2e2]/60 bg-black/30 md:h-10 md:w-10" />
              <p className="truncate text-xs font-semibold leading-tight tracking-wide md:text-base">{me.name}</p>
            </div>
          )}
          {features.quests && <QuestLog compact={isTouch} />}
          {features.quests && IS_DEV && <DevResetQuests />}
        </div>
        <nav className={`pointer-events-auto flex max-w-[calc(100vw-1.5rem)] items-center gap-0.5 p-1 text-xs md:text-sm sm:gap-1 ${card}`}>
          {navLinks.map((l) => {
            const activeLink = !l.external && router.pathname === l.href;
            // on touch: no self-link, and no "2-D Site" button — walking to the door covers leaving
            if (isTouch && (activeLink || l.external)) return null;
            const cls = `flex items-center gap-1.5 rounded-xl px-2 py-1.5 transition sm:px-2.5 ${activeLink ? "bg-[#4ec2e2]/20 text-[#4ec2e2]" : "text-gray-200 hover:bg-white/10"}`;
            return l.external ? (
              <a key={l.href} href={l.href} className={cls}>
                <TbExternalLink size={16} /> <span className="hidden sm:inline">{l.label}</span>
              </a>
            ) : (
              <Link key={l.href} href={l.href} className={cls}>
                <TbHome size={16} /> <span className="hidden sm:inline">{l.label}</span>
              </Link>
            );
          })}
          {/* on touch both nav links are filtered out above — no stray divider */}
          {!isTouch && <span className="mx-1 h-5 w-px bg-white/10" />}
          <button
            onClick={() => setAbout(true)}
            className="flex items-center rounded-xl px-2 py-1.5 text-gray-200 transition hover:bg-white/10 sm:px-2.5"
            title={`About ${profile.name}`}
          >
            <TbInfoCircle size={16} />
          </button>
          {!isTouch && (
            <button
              onClick={() => setSettingsOpen(true)}
              className="flex items-center rounded-xl px-2 py-1.5 text-gray-200 transition hover:bg-white/10 sm:px-2.5"
              title="Settings"
            >
              <TbAdjustmentsHorizontal size={16} />
            </button>
          )}
          {netEnabled() && (
            <button
              onClick={requestChat}
              className="flex items-center rounded-xl px-2 py-1.5 text-gray-200 transition hover:bg-white/10 sm:px-2.5"
              title="Chat (Enter)"
            >
              <TbMessage size={16} />
            </button>
          )}
          <button
            onClick={toggleUi}
            className="flex items-center rounded-xl px-2 py-1.5 text-gray-200 transition hover:bg-white/10 sm:px-2.5"
            title={uiOn ? "Hide UI (H)" : "Show UI (H)"}
          >
            {uiOn ? <TbEye size={16} /> : <TbEyeOff size={16} />}
          </button>
          {mounted && fullscreenSupported() && (
            <button
              onClick={toggleFullscreen}
              className="flex items-center rounded-xl px-2 py-1.5 text-gray-200 transition hover:bg-white/10 sm:px-2.5"
              title="Fullscreen (F)"
            >
              <TbMaximize size={16} />
            </button>
          )}
          <span className={`flex items-center px-1.5 text-gray-300 sm:px-2 ${isTouch ? "hidden" : ""}`} title={night ? "Night" : "Day"}>
            {night ? <TbMoon size={16} /> : <TbSun size={16} />}
          </span>
        </nav>
      </header>

      {features.quests && uiOn && !gateOpen && !viewing && <Compass />}

      {/* whatever this room wants on screen that the shell knows nothing about — the arcade's run
          clock, for instance. Its own chunk, so the bedroom never pays for it. */}
      {RoomHud && !gateOpen && (
        <Suspense fallback={null}>
          <RoomHud />
        </Suspense>
      )}

      {viewing === "laptop" && <ProjectsPanel onClose={() => setViewing(null)} />}
      {viewing === "whiteboard" && <WhiteboardPanel onClose={() => setViewing(null)} />}
      {viewing === "phone" && <PhonePanel onClose={() => setViewing(null)} />}
      {about && <AboutPanel onClose={() => setAbout(false)} />}
      {settingsOpen && !isTouch && <SettingsPanel onClose={() => setSettingsOpen(false)} />}

      {gateOpen && <CharacterGate />}

      {/* an unlock earned → the gear appears in the wardrobe */}
      {earned && (
        <button
          onClick={() => {
            clearEarned();
            openCharacterEditor();
          }}
          className="pointer-events-auto absolute left-1/2 top-24 z-30 -translate-x-1/2 rounded-2xl border border-[#d4af37]/60 bg-black/80 px-6 py-3 text-center backdrop-blur-md transition hover:bg-black/90"
        >
          <p className="text-lg font-bold tracking-wide text-[#d4af37]">
            {earned === "weenie"
              ? "Weeny Jump Top 3 !"
              : earned === "jersey"
                ? "Shooters Top 3 !"
                : earned === "flame"
                  ? "Lava Run Beaten !"
                  : earned === "robin"
                    ? "Bow Range Shot !"
                    : earned === "surfgod"
                      ? "Gun Range Shot !"
                      : earned === "shades"
                    ? "Hall of Fame !"
                    : "Dave Yo !"}
          </p>
          <p className="text-xs text-gray-300">
            {earned === "weenie"
              ? "The weenie hat"
              : earned === "jersey"
                ? "The WEENIE 69 jersey"
                : earned === "flame"
                  ? "The flame helmet"
                  : earned === "robin"
                    ? "The Robinhood hat"
                    : earned === "surfgod"
                      ? "The Gunslinger mask"
                      : earned === "shades"
                        ? "The shades"
                        : "The cigarette"}{" "}
            is in your wardrobe — tap to put it on
          </p>
        </button>
      )}

      {/* every quest done → enshrined */}
      {showInducted && (
        <div className="pointer-events-none absolute left-1/2 top-24 z-30 -translate-x-1/2 rounded-2xl border border-[#d4af37]/60 bg-black/80 px-6 py-3 text-center backdrop-blur-md">
          <p className="text-lg font-bold tracking-wide text-[#d4af37]">Added to the Hall of Fame!</p>
          <p className="text-xs text-gray-300">Your character now has a spot in the closet stadium</p>
        </div>
      )}

      {/* sleep fade */}
      <div
        className="pointer-events-none absolute inset-0 z-30 bg-black transition-opacity ease-in-out"
        style={{ opacity: asleep ? 1 : 0, transitionDuration: `${SLEEP_FADE_MS}ms` }}
      />

      {/* Room swap. Its own overlay rather than the sleep fade above, for two reasons: the nap owns
          that one and the two can legitimately be up at once (walk to the arcade with the lights
          out), and this one lifts on an event — the new room finished compiling — rather than on a
          timer. Deliberately silent, with no spinner: a door should not look like a page load. */}
      <div
        className="pointer-events-none absolute inset-0 z-30 bg-black transition-opacity ease-in-out"
        style={{ opacity: swapping ? 1 : 0, transitionDuration: `${ROOM_FADE_MS}ms` }}
      />

      {/* crosshair */}
      <div className="pointer-events-none absolute left-1/2 top-1/2 z-10 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white/70 mix-blend-difference" />

      <PowerBar />

      {!gateOpen && <ChatComposer />}

      {uiOn && !gateOpen && !viewing && <ChatLog />}

      <NetBadge />

      {isTouch ? <TouchControls /> : uiOn && <Controls />}

      {(loading || active) && (
        <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-black/70 backdrop-blur-sm">
          <div className="h-1.5 w-44 overflow-hidden rounded-full bg-white/10">
            <div className="h-full bg-[#4ec2e2] transition-[width]" style={{ width: `${loading ? 100 : Math.round(progress)}%` }} />
          </div>
          <p className="animate-pulse text-xs uppercase tracking-widest text-[#4ec2e2]">{loading ? "Loading" : `Loading ${Math.round(progress)}%`}</p>
        </div>
      )}
    </>
  );
};

export default Hud;
