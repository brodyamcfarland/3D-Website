import { useEffect, useState, useSyncExternalStore } from "react";
import { TbArrowUpRight, TbMaximize, TbPencil, TbMinimize, TbSettings, TbVolume, TbVolumeOff, TbX } from "react-icons/tb";
import { useDevice } from "../../lib/device";
import { Glyph } from "./Controls";
import { blip, setMuted, useMuted } from "../../lib/audio";
import { fullscreenSupported, toggleFullscreen } from "../../lib/fullscreen";
import { COLOR_CHOICES, GLOWS, setMe, useMe } from "../../lib/me";
import { sendSkin, startNet, stopNet, usePeers } from "../../lib/net";
import { skinFor, getMe } from "../../lib/me";
import { NAME_MAX } from "../../lib/profileShared";
import { PORTFOLIO_URL } from "../../lib/portfolio";
import { useQuality } from "../../lib/quality";
import { landmarkById, openPanel, pilot, useUi } from "../../lib/world";
import { getStance, setStance } from "../../bitboard/stance";

/** Fullscreen support is a browser-only fact: report false on the server (and while hydrating) so the
 *  markup matches, then the real answer on the client. */
const noop = () => () => {};
const useFullscreenSupported = () => useSyncExternalStore(noop, fullscreenSupported, () => false);

/** Re-render on an interval — for readouts that track the pilot without subscribing every frame. */
const useTicker = (ms: number) => {
  const [now, set] = useState(0);
  useEffect(() => {
    const id = setInterval(() => set(performance.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
};

const Settings = ({ onClose }: { onClose: () => void }) => {
  const me = useMe();
  const [name, setName] = useState(me.name);
  const [error, setError] = useState<string | null>(null);
  const [stance, setStanceShown] = useState(getStance);

  const apply = (patch: { name?: string; color?: string }) => {
    const before = getMe();
    const err = setMe(patch);
    setError(err);
    if (err) return;
    const after = getMe();
    // a new name needs a fresh join; a new colour can ride the skin packet
    if (after.name !== before.name) {
      stopNet();
      startNet();
    } else if (after.color !== before.color) sendSkin(skinFor(after));
  };

  return (
    <div className="glass anim-pop pointer-events-auto absolute top-14 right-0 w-72 p-4">
      <div className="flex items-center justify-between">
        <p className="eyebrow">Settings</p>
        <button className="text-gray-500 hover:text-white" onClick={onClose} aria-label="Close settings">
          <TbX size={16} />
        </button>
      </div>
      <label className="mt-3 block text-xs text-gray-400" htmlFor="set-name">
        Call sign
      </label>
      <form
        className="mt-1.5 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          apply({ name });
        }}
      >
        <input id="set-name" type="text" className="field py-1.5" value={name} maxLength={NAME_MAX} onChange={(e) => setName(e.target.value)} />
        <button className="btn-ghost px-3 py-1.5" type="submit">
          Save
        </button>
      </form>
      <div className="mt-3 flex gap-2">
        {COLOR_CHOICES.map((c) => (
          <button
            key={c}
            aria-label="Beanie colour"
            aria-pressed={me.color === c}
            onClick={() => apply({ color: c })}
            className={`size-5 rounded-full border transition-all ${me.color === c ? "scale-110 border-white/80" : "border-white/10 opacity-70 hover:opacity-100"}`}
            style={{ background: GLOWS[c] }}
          />
        ))}
      </div>
      {error && <p className="mt-2 text-xs text-red-300">{error}</p>}
      <p className="mt-4 text-xs text-gray-400">Stance</p>
      <div className="mt-1.5 flex gap-2">
        {(["regular", "goofy"] as const).map((st) => (
          <button
            key={st}
            className={`btn-ghost px-3 py-1 text-xs capitalize ${stance === st ? "border-accent/60 text-white" : "text-gray-400"}`}
            onClick={() => {
              setStance(st);
              setStanceShown(st);
            }}
          >
            {st}
          </button>
        ))}
      </div>
    </div>
  );
};

/**
 * Frames a second, counted off the browser's own animation frames (the canvas draws on the same
 * beat) and shown every half second: green at 55 and up, amber from 30, red below.
 */
const Fps = () => {
  const [fps, setFps] = useState(0);
  useEffect(() => {
    let frames = 0;
    let from = performance.now();
    let id = 0;
    const tick = (now: number) => {
      frames++;
      if (now - from >= 500) {
        setFps(Math.round((frames * 1000) / (now - from)));
        frames = 0;
        from = now;
      }
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, []);
  const tone = fps >= 55 ? "bg-emerald-400" : fps >= 30 ? "bg-amber-400" : "bg-red-400";
  return (
    <span className="flex items-center gap-2 rounded-full border border-white/10 bg-ink/70 px-3 py-1.5 font-mono text-[11px] text-gray-300 tabular-nums">
      <span className={`size-1.5 rounded-full ${fps ? tone : "bg-gray-600"}`} />
      {fps ? String(fps).padStart(2, " ") : "--"} fps
    </span>
  );
};

const Speed = () => {
  useTicker(120);
  const v = Math.round(pilot.speed * 3.6);
  return (
    <div className="flex items-baseline gap-1.5 font-mono text-[11px] text-gray-500 tabular-nums">
      <span className="text-gray-200">{String(v).padStart(2, "0")}</span> km/h
      <span className="ml-2 h-1 w-14 overflow-hidden rounded-full bg-white/10">
        <span className="block h-full rounded-full bg-accent transition-[width] duration-150" style={{ width: `${Math.min(100, (v / 45) * 100)}%` }} />
      </span>
    </div>
  );
};

/** One pill button with its key (or a tap mark on phones). */
const KeyPill = ({ k, onClick, children }: { k: string; onClick: () => void; children: React.ReactNode }) => {
  const { device } = useDevice();
  return (
    <button className="glass anim-pop pointer-events-auto flex items-center gap-3 rounded-full py-2 pr-5 pl-2 hover:shadow-glow" onClick={onClick}>
      {device === "touch" ? (
        <span className="flex size-7 items-center justify-center rounded-full bg-white text-xs font-bold text-black">↵</span>
      ) : device === "controller" ? (
        <Glyph token="pad:View" />
      ) : (
        <span className="kbd">{k}</span>
      )}
      <span className="text-sm text-gray-200">{children}</span>
    </button>
  );
};

const Prompt = () => {
  const { near, panel, chat } = useUi();
  if (panel || chat) return null;
  const lm = near ? landmarkById(near) : null;
  if (!lm) return null;
  const verb = lm.kind === "exit" ? "Leave for" : lm.kind === "hero" ? "Read" : "Open";
  return (
    <KeyPill
      key={lm.id}
      k="V"
      onClick={() => {
        openPanel(lm.id);
        blip("open");
      }}
    >
      {verb} <span className="font-display font-bold text-white">{lm.kind === "hero" ? "about me" : lm.label}</span>
    </KeyPill>
  );
};

/**
 * The overlay. Pointer events are off on the container so touches fall through to the game (Bitboard's
 * thumb sticks on phones); each control opts back in.
 */
const Hud = () => {
  const { isTouch } = useQuality();
  const muted = useMuted();
  const peers = usePeers();
  const me = useMe();
  const [settings, setSettingsOpen] = useState(false);
  const [fs, setFs] = useState(false);
  const canFullscreen = useFullscreenSupported();

  useEffect(() => {
    const on = () => setFs(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);

  return (
    <div data-hud className="pointer-events-none absolute inset-0 z-20">
      {/* the frame rate, top left */}
      <div className="absolute top-[max(1rem,env(safe-area-inset-top))] left-4 md:top-6 md:left-8">
        <Fps />
      </div>

      {/* top-right controls */}
      <div className="absolute top-[max(1rem,env(safe-area-inset-top))] right-4 flex items-center gap-2 md:top-6 md:right-8">
        {peers.length > 0 && (
          <span className="animate-fade-in hidden items-center gap-2 rounded-full border border-white/10 bg-ink/70 px-3 py-1.5 text-[11px] text-gray-300 sm:flex">
            <span className="size-1.5 rounded-full bg-accent shadow-[0_0_8px_#5b9cff]" />
            {peers.length + 1} here
          </span>
        )}
        {/* who you are: click to change your name and colour */}
        <button
          className="pointer-events-auto hidden items-center gap-2 rounded-full border border-white/10 bg-ink/70 px-3 py-1.5 text-[11px] text-gray-200 transition-colors hover:border-white/30 sm:flex"
          onClick={() => setSettingsOpen(true)}
          title="Change your name"
        >
          <span className="size-2 rounded-full" style={{ background: GLOWS[me.color], boxShadow: `0 0 8px ${GLOWS[me.color]}` }} />
          {me.name}
          <TbPencil size={12} className="text-gray-500" />
        </button>
        <button className="icon-btn pointer-events-auto" aria-pressed={muted} aria-label={muted ? "Unmute" : "Mute"} onClick={() => setMuted(!muted)}>
          {muted ? <TbVolumeOff size={18} /> : <TbVolume size={18} />}
        </button>
        <button className="icon-btn pointer-events-auto" aria-pressed={settings} aria-label="Settings" onClick={() => setSettingsOpen((v) => !v)}>
          <TbSettings size={18} />
        </button>
        {canFullscreen && (
          <button className="icon-btn pointer-events-auto hidden sm:flex" aria-label="Fullscreen" onClick={toggleFullscreen}>
            {fs ? <TbMinimize size={18} /> : <TbMaximize size={18} />}
          </button>
        )}
        <a className="icon-btn pointer-events-auto" href={PORTFOLIO_URL} aria-label="2-D site">
          <TbArrowUpRight size={18} />
        </a>
        {settings && <Settings onClose={() => setSettingsOpen(false)} />}
      </div>

      <div className={`absolute inset-x-0 flex justify-center px-4 ${isTouch ? "bottom-[calc(max(1rem,env(safe-area-inset-bottom))+9.5rem)]" : "bottom-24"}`}>
        <Prompt />
      </div>

      {!isTouch && (
        <div className="absolute right-8 bottom-6 flex flex-col items-end gap-3">
          <Speed />
        </div>
      )}
    </div>
  );
};

export default Hud;
