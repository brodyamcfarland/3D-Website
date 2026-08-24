import { useEffect, useRef, useState } from "react";
import {
  TbBrandGmail,
  TbBrandYahoo,
  TbBulb,
  TbCheck,
  TbChevronLeft,
  TbChevronUp,
  TbCopy,
  TbDog,
  TbMail,
  TbMailOpened,
  TbWifi,
} from "react-icons/tb";
import { getMood, MOODS, setMood, useMood } from "../lib/mood";
import { EMAIL_HREF, profile } from "../lib/portfolio";
import { completeQuest } from "../lib/quests";
import { playSfx } from "../lib/sfx";
import { bump } from "../lib/stats";
import WeenyJump from "./WeenyJump";

const SUBJECT = encodeURIComponent("Hello from your 3D portfolio");
const MAIL_METHODS = [
  { label: "Gmail", icon: TbBrandGmail, href: `https://mail.google.com/mail/?view=cm&fs=1&to=${profile.email}&su=${SUBJECT}` },
  { label: "Outlook", icon: TbMailOpened, href: `https://outlook.live.com/mail/0/deeplink/compose?to=${profile.email}&subject=${SUBJECT}` },
  { label: "Yahoo", icon: TbBrandYahoo, href: `https://compose.mail.yahoo.com/?to=${profile.email}&subject=${SUBJECT}` },
  { label: "Mail App", icon: TbMail, href: EMAIL_HREF },
];

type Screen = "lock" | "home" | "mail" | "lights" | "weeny";

const WALLPAPER = [
  "radial-gradient(circle at 30% 25%, rgba(45,212,191,.45), transparent 55%)",
  "radial-gradient(circle at 75% 45%, rgba(168,85,247,.4), transparent 60%)",
  "radial-gradient(circle at 50% 80%, rgba(78,194,226,.35), transparent 60%)",
  "radial-gradient(circle at 85% 12%, rgba(236,72,153,.25), transparent 50%)",
  "linear-gradient(160deg, #0b1026, #151038 55%, #1b0f2e)",
].join(", ");

const useClock = () => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 10_000);
    return () => clearInterval(t);
  }, []);
  return now;
};

const APPS: { id: Screen; label: string; icon: typeof TbMail; bg: string }[] = [
  { id: "mail", label: "Mail", icon: TbMail, bg: "linear-gradient(135deg,#3b82f6,#0ea5e9)" },
  { id: "lights", label: "Lights", icon: TbBulb, bg: "linear-gradient(135deg,#f59e0b,#fbbf24)" },
  { id: "weeny", label: "Weeny Jump", icon: TbDog, bg: "linear-gradient(135deg,#ef4444,#f97316)" },
];

const AppHeader = ({ title, onBack }: { title: string; onBack: () => void }) => (
  <div className="flex items-center gap-1 border-b border-white/10 bg-black/25 px-2 py-2 backdrop-blur-sm">
    <button onClick={onBack} className="flex items-center rounded-lg px-1.5 py-1 text-sm text-[#8fd8ff] hover:bg-white/10">
      <TbChevronLeft size={18} /> Home
    </button>
    <span className="ml-1 text-sm font-semibold text-white">{title}</span>
  </div>
);

const MailApp = () => {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    try {
      void navigator.clipboard.writeText(profile.email);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
      bump("emailCopies");
    } catch {
      /* clipboard blocked — the address is visible to copy by hand */
    }
  };
  return (
    <div className="flex flex-col gap-2 p-3">
      <p className="mb-1 text-center text-xs text-gray-300">
        Send Brody an email
        <span className="mt-0.5 block text-[13px] font-medium text-white">{profile.email}</span>
      </p>
      {MAIL_METHODS.map((m) => (
        <a
          key={m.label}
          href={m.href}
          target={m.href.startsWith("http") ? "_blank" : undefined}
          rel="noopener noreferrer"
          onClick={() => bump("emailClicks")}
          className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/10 px-3 py-2.5 text-sm text-gray-100 backdrop-blur-sm transition hover:bg-[#4ec2e2]/25"
        >
          <m.icon size={20} className="text-[#8fd8ff]" /> {m.label}
        </a>
      ))}
      <button
        onClick={copy}
        className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/10 px-3 py-2.5 text-sm text-gray-100 backdrop-blur-sm transition hover:bg-white/20"
      >
        {copied ? <TbCheck size={20} className="text-[#2bd47d]" /> : <TbCopy size={20} className="text-[#8fd8ff]" />}
        {copied ? "Copied!" : "Copy Address"}
      </button>
    </div>
  );
};

const LightsApp = () => {
  useMood(); // re-render when the mood changes (e.g. from the wall switch)
  const current = getMood();
  return (
    <div className="flex flex-col gap-2 p-3">
      <p className="mb-1 text-center text-xs text-gray-300">Room lighting — synced with the Vibe Setter on the wall</p>
      {MOODS.map((m) => {
        const on = m.key === current;
        return (
          <button
            key={m.key}
            onClick={() => {
              if (on) return;
              setMood(m.key);
              playSfx("click");
              bump("moodSwitches");
              completeQuest("vibe");
            }}
            className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 text-sm capitalize backdrop-blur-sm transition ${
              on ? "border-white/60 bg-white/20 text-white" : "border-white/10 bg-white/10 text-gray-200 hover:bg-white/20"
            }`}
          >
            <span className="h-5 w-5 rounded-full border border-white/30" style={{ background: m.button, boxShadow: on ? `0 0 10px ${m.button}` : "none" }} />
            {m.name} {on && <span className="ml-auto text-[10px] uppercase tracking-widest text-white/70">on</span>}
          </button>
        );
      })}
    </div>
  );
};

/** Lock screen: big clock, swipe up (drag with the mouse on desktop) to unlock. */
const LockScreen = ({ now, onUnlock }: { now: Date; onUnlock: () => void }) => {
  const [drag, setDrag] = useState(0);
  const [dragging, setDragging] = useState(false);
  const startY = useRef(0);
  const UNLOCK_AT = 90;
  return (
    <div
      className="absolute inset-0 z-10 flex touch-none flex-col items-center justify-between pb-8 pt-16 select-none"
      style={{
        transform: `translateY(${-drag}px)`,
        opacity: 1 - drag / 260,
        transition: dragging ? "none" : "transform 0.25s ease, opacity 0.25s ease",
        cursor: "grab",
      }}
      onPointerDown={(e) => {
        startY.current = e.clientY;
        setDragging(true);
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (dragging) setDrag(Math.max(0, startY.current - e.clientY));
      }}
      onPointerUp={() => {
        if (drag > UNLOCK_AT) {
          playSfx("click");
          onUnlock();
        } else setDrag(0);
        setDragging(false);
      }}
    >
      <div className="text-center">
        <p className="text-6xl font-extralight text-white/95">{now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }).replace(/\s?[AP]M/i, "")}</p>
        <p className="mt-1 text-sm text-white/70">{now.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })}</p>
      </div>
      <div className="flex animate-bounce flex-col items-center text-white/80">
        <TbChevronUp size={22} />
        <p className="text-xs tracking-wide">swipe up to unlock</p>
      </div>
    </div>
  );
};

/**
 * The phone UI, opened by pressing E while holding the phone. An iPhone-style frame with a lock
 * screen, then a home screen of apps: Mail (contact Brody), Lights (room mood) and Weeny Jump.
 */
const PhonePanel = ({ onClose }: { onClose: () => void }) => {
  const [screen, setScreen] = useState<Screen>("lock");
  const now = useClock();
  const open = (id: Screen) => {
    playSfx("click");
    setScreen(id);
  };
  return (
    <div className="pointer-events-auto absolute inset-0 z-20 flex items-center justify-center bg-black/40 p-3 backdrop-blur-[2px]" onClick={onClose}>
      <div className="flex flex-col items-center gap-2" onClick={(e) => e.stopPropagation()}>
        {/* the phone */}
        <div
          className="relative flex h-[min(76dvh,620px)] w-auto aspect-[9/19] flex-col overflow-hidden rounded-[2.4rem] border-[5px] border-[#4a4e58] shadow-2xl shadow-black/60"
          style={{ background: WALLPAPER }}
        >
          {/* notch */}
          <div className="absolute left-1/2 top-1.5 z-30 h-[18px] w-[38%] -translate-x-1/2 rounded-full bg-black" />
          {/* status bar */}
          <div className="z-20 flex items-center justify-between px-5 pt-2 text-[11px] font-medium text-white/90">
            <span>{now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }).replace(/\s?[AP]M/i, "")}</span>
            <span className="flex items-center gap-1">
              <TbWifi size={13} />
              <span className="inline-block h-[9px] w-[18px] rounded-[3px] border border-white/70 p-[1.5px]">
                <span className="block h-full w-[80%] rounded-[1px] bg-white/90" />
              </span>
            </span>
          </div>

          {screen === "lock" && <LockScreen now={now} onUnlock={() => setScreen("home")} />}

          {screen === "home" && (
            <div className="grid flex-1 grid-cols-3 content-start gap-x-2 gap-y-4 px-4 pt-10">
              {APPS.map((a) => (
                <button key={a.id} onClick={() => open(a.id)} className="group flex flex-col items-center gap-1">
                  <span
                    className="flex h-14 w-14 items-center justify-center rounded-2xl text-white shadow-lg shadow-black/40 transition group-hover:scale-105 group-active:scale-95"
                    style={{ background: a.bg }}
                  >
                    <a.icon size={30} />
                  </span>
                  <span className="text-[11px] leading-tight text-white/90">{a.label}</span>
                </button>
              ))}
            </div>
          )}

          {screen === "mail" && (
            <div className="flex flex-1 flex-col overflow-y-auto pt-1">
              <AppHeader title="Mail" onBack={() => open("home")} />
              <MailApp />
            </div>
          )}
          {screen === "lights" && (
            <div className="flex flex-1 flex-col overflow-y-auto pt-1">
              <AppHeader title="Lights" onBack={() => open("home")} />
              <LightsApp />
            </div>
          )}
          {screen === "weeny" && (
            <div className="relative flex flex-1 flex-col pt-1">
              <AppHeader title="Weeny Jump" onBack={() => open("home")} />
              <div className="min-h-0 flex-1">
                <WeenyJump />
              </div>
            </div>
          )}

          {/* home indicator */}
          {screen !== "lock" && <div className="pointer-events-none absolute bottom-1.5 left-1/2 z-30 h-1 w-24 -translate-x-1/2 rounded-full bg-white/60" />}
        </div>
        <p className="text-xs text-gray-300">
          click outside <span className="hidden md:inline">or press <kbd className="rounded border border-white/20 bg-white/10 px-1">E</kbd></span> to put the phone down
        </p>
      </div>
    </div>
  );
};

export default PhonePanel;
