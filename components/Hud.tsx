import { useProgress } from "@react-three/drei";
import Link from "next/link";
import { useRouter } from "next/router";
import { ReactNode, useEffect, useState, useSyncExternalStore } from "react";
import type { IconType } from "react-icons";
import {
  TbArrowDown,
  TbArrowUp,
  TbArrowsMove,
  TbChevronDown,
  TbChevronUp,
  TbKeyboard,
  TbMaximize,
  TbBallBasketball,
  TbBottle,
  TbBrandGithub,
  TbDeviceLaptop,
  TbCheck,
  TbExternalLink,
  TbEye,
  TbEyeOff,
  TbHandClick,
  TbHandFinger,
  TbHome,
  TbLock,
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
import { chargeLevel, input } from "../lib/input";
import { navLinks, profile, projects } from "../lib/portfolio";
import { player, setViewing, useViewing } from "../lib/player";
import { useInducted } from "../lib/hof";
import { loadProfile, useEditingCharacter, useProfileStatus } from "../lib/profile";
import { useQuality } from "../lib/quality";
import { type QuestId, questAvailable, useQuests } from "../lib/quests";
import CharacterGate from "./CharacterGate";
import EmailPanel from "./EmailPanel";
import TouchControls from "./TouchControls";
import WhiteboardPanel from "./WhiteboardPanel";

interface Props {
  loading: boolean;
}

const card = "rounded-2xl border border-white/10 bg-black/70 shadow-lg shadow-black/40 backdrop-blur-md";

/** Shot power meter; polls the charge each frame while the throw button is held. */
const PowerBar = () => {
  const [level, setLevel] = useState(0);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      setLevel(input.charging ? chargeLevel() : 0);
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

const QuestLog = ({ compact = false }: { compact?: boolean }) => {
  const quests = useQuests();
  const done = quests.filter((q) => q.done).length;
  // Expanded by default; the header collapses it. On phones the collapse is session-only (never persisted) so
  // every visit starts with the full list on screen — no digging through the UI to find it.
  const [open, toggle] = useToggle("quests", true, !compact);
  return (
    <div className={`pointer-events-auto text-xs md:text-sm ${compact && !open ? "w-auto" : "w-44 md:w-56"} ${card}`}>
      <button onClick={toggle} className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 hover:bg-white/5">
        <span className="flex items-center gap-1.5 font-semibold uppercase tracking-widest text-[#4ec2e2]">
          <TbTarget size={15} /> Quests
        </span>
        <span className="flex items-center gap-2">
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] text-gray-300">
            {done}/{quests.length}
          </span>
          {open ? <TbChevronUp size={15} /> : <TbChevronDown size={15} />}
        </span>
      </button>
      {open && (
        <ul className="space-y-1 border-t border-white/10 px-2.5 py-1.5">
          {quests.map((q) => {
            const Icon = QUEST_ICONS[q.id];
            const active = !q.done && questAvailable(q.id); // current ordered quest + the always-available ones
            return (
              <li key={q.id} className={`flex items-center gap-2 ${q.done ? "text-gray-500" : active ? "text-gray-100" : "text-gray-100 opacity-40"}`}>
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${
                    q.done ? "bg-[#4ec2e2]/20 text-[#4ec2e2]" : active ? "bg-white/10 text-gray-200 ring-1 ring-[#4ec2e2]/60" : "bg-white/10 text-gray-200"
                  }`}
                >
                  {q.done ? <TbCheck size={15} /> : <Icon size={15} />}
                </span>
                <span className={q.done ? "line-through" : ""}>
                  {q.title}
                  {q.hint && <span className="text-gray-400"> ({q.hint})</span>}
                </span>
                {/* gated: the quests ahead of this one haven't been done yet */}
                {!q.done && !active && <TbLock size={13} className="ml-auto shrink-0 text-gray-400" aria-label="locked" />}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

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

const Controls = () => {
  const [open, toggle] = useToggle("controls", true);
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
          <Hint icon={TbRefresh} keys={["R"]} label="recall ball" />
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
  const { active, progress } = useProgress();
  const router = useRouter();
  const { asleep, night } = useDayNight();
  const viewing = useViewing();
  const [uiOn, toggleUi] = useToggle("hud", true);
  const inducted = useInducted();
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
          <div className={`pointer-events-auto flex items-center gap-3 px-3 py-2 ${isTouch ? "hidden" : ""} ${card}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/textures/ui/hero.png" alt="" className="h-10 w-10 rounded-full border border-[#4ec2e2]/60 object-cover" />
            <div>
              <p className="text-sm font-semibold leading-tight tracking-wide md:text-base">{profile.name}</p>
              <p className={`text-[10px] uppercase tracking-widest text-[#4ec2e2] ${isTouch ? "hidden" : ""}`}>{profile.title}</p>
            </div>
          </div>
          <QuestLog compact={isTouch} />
        </div>
        <nav className={`pointer-events-auto flex max-w-[calc(100vw-1.5rem)] items-center gap-0.5 p-1 text-xs md:text-sm sm:gap-1 ${card}`}>
          {navLinks.map((l) => {
            const activeLink = !l.external && router.pathname === l.href;
            if (isTouch && activeLink) return null;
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
          <span className="mx-1 h-5 w-px bg-white/10" />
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

      {viewing === "laptop" && <ProjectsPanel onClose={() => setViewing(null)} />}
      {viewing === "whiteboard" && <WhiteboardPanel onClose={() => setViewing(null)} />}
      {viewing === "email" && <EmailPanel onClose={() => setViewing(null)} />}

      {gateOpen && <CharacterGate />}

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

      {/* crosshair */}
      <div className="pointer-events-none absolute left-1/2 top-1/2 z-10 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white/70 mix-blend-difference" />

      <PowerBar />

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
