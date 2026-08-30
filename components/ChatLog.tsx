import { useEffect, useState } from "react";
import { useChatOpen } from "./ChatComposer";
import { netEnabled, pruneChatLog, useChatLog } from "../lib/net";
import { CHAT_LOG_MS } from "../lib/netShared";
import { useQuality } from "../lib/quality";

/** Wall-clock time a line was said: "16:32". 24-hour so it is always four characters wide and never
 *  wraps the line, and deliberately not timeAgo() — a five-minute log has no room for "3 minutes ago". */
const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });

/** What is left of a line's five minutes, counting down: "4:12". */
const countdown = (left: number) => {
  const s = Math.max(0, Math.ceil(left / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** The last 20s of a line's life are spent fading, so nothing ever blinks out mid-read. */
const FADE_MS = 20_000;

/** A line counts as live conversation for this long after it lands; past it the whole box dims back
 *  down to DIM. Matches the bubble life over the speaker's head, so the two fade together. */
const ACTIVE_MS = 8000;
/** Resting opacity. The log is still there to read, but it stops competing with the room. */
const DIM = 0.2;

/**
 * Corner chat log, Counter-Strike style: no panel, no scrollback, just the last few things said in
 * the room over whatever happens to be behind them. Lines age out after CHAT_LOG_MS (5 minutes) and
 * nothing is stored anywhere — reload and the conversation is gone.
 *
 * Bottom right on desktop, where the corner is empty and the eye already goes for game chat. Top
 * right on touch, because the bottom of a phone screen is the joystick and the action buttons.
 */
const ChatLog = () => {
  const { isTouch } = useQuality();
  const lines = useChatLog();
  const open = useChatOpen();
  const [now, setNow] = useState(() => Date.now());

  // One ticker, and only while there is something on screen. It expires old lines and drives the
  // fade below — the store has no timer of its own, so an empty log costs nothing at all.
  useEffect(() => {
    if (!lines.length) return;
    const t = setInterval(() => {
      pruneChatLog();
      setNow(Date.now());
    }, 1000);
    return () => clearInterval(t);
  }, [lines.length]);

  if (!netEnabled() || !lines.length) return null;

  // Bright while the conversation is happening — someone just spoke, or you are typing — and dim
  // the rest of the time so five minutes of history never sits over the room at full strength.
  const active = open || now - lines[lines.length - 1].at < ACTIVE_MS;

  return (
    <div
      className={`pointer-events-none absolute z-10 flex max-w-[45vw] flex-col items-end gap-0.5 rounded-lg border border-white/15 px-2 py-1.5 text-right transition-opacity duration-500 ${
        isTouch ? "right-3 top-[4.5rem] w-56" : "bottom-4 right-4 w-72"
      }`}
      style={{ opacity: active ? 1 : DIM }}
    >
      {lines.map((l) => {
        const left = l.at + CHAT_LOG_MS - now;
        return (
          <p
            key={l.key}
            // no card, no blur: the shadow is what keeps it readable against a bright wall
            className="w-full break-words text-[11px] leading-snug [text-shadow:0_1px_3px_rgba(0,0,0,0.95)] md:text-xs"
            style={{ opacity: left < FADE_MS ? Math.max(0, left / FADE_MS) : 1 }}
          >
            <span className={`font-semibold ${l.self ? "text-[#ff8a3d]" : "text-[#4ec2e2]"}`}>{l.name}</span>
            <span className="text-white/90"> {l.text}</span>
            <span className="ml-1.5 text-[9px] tabular-nums text-white/40 md:text-[10px]">{clock(l.at)}</span>
            <span className="ml-1 text-[9px] tabular-nums text-white/25 md:text-[10px]">{countdown(left)}</span>
          </p>
        );
      })}
    </div>
  );
};

export default ChatLog;
