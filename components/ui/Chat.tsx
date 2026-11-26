import { useCallback, useEffect, useRef, useState } from "react";
import { TbMessage, TbSend } from "react-icons/tb";
import { blip } from "../../lib/audio";
import { netEnabled, pruneChatLog, sendChat, useChatLog, usePeers } from "../../lib/net";
import { CHAT_MAX } from "../../lib/netShared";
import { useQuality } from "../../lib/quality";
import { controls, getUi, setUi, useUi } from "../../lib/world";

/**
 * Room chat: a short log in the corner and a composer (Enter on desktop, the bubble button on touch).
 * Lines also float over the speaker's ship. Nothing is stored anywhere — the relay only passes it on.
 */
const Chat = () => {
  const { panel } = useUi();
  const { isTouch } = useQuality();
  const log = useChatLog();
  const peers = usePeers();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [keyboard, setKeyboard] = useState(0);
  const field = useRef<HTMLInputElement>(null);

  const start = useCallback(() => {
    controls.typing = true;
    setOpen(true);
    setUi({ chat: true });
    document.exitPointerLock?.();
  }, []);

  const close = useCallback(() => {
    setOpen(false);
    setText("");
    controls.typing = false;
    setUi({ chat: false });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Enter" && e.code !== "NumpadEnter") return;
      const ui = getUi();
      if (open || controls.typing || ui.panel) return;
      e.preventDefault();
      start();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, start]);

  useEffect(() => {
    if (open) field.current?.focus();
  }, [open]);

  // lines age out on their own; tick only while there's something to age
  useEffect(() => {
    if (!log.length) return;
    const id = setInterval(pruneChatLog, 5000);
    return () => clearInterval(id);
  }, [log.length]);

  // keep the composer above the on-screen keyboard
  useEffect(() => {
    const vv = typeof window !== "undefined" ? window.visualViewport : null;
    if (!open || !vv) return;
    const measure = () => setKeyboard(Math.max(0, window.innerHeight - vv.height - vv.offsetTop));
    measure();
    vv.addEventListener("resize", measure);
    return () => {
      vv.removeEventListener("resize", measure);
      setKeyboard(0);
    };
  }, [open]);

  if (!netEnabled()) return null;

  const submit = () => {
    if (sendChat(text)) blip("hover");
    close();
  };

  return (
    <div className="pointer-events-none absolute inset-0 z-20">
      {/* log */}
      {log.length > 0 && !panel && (
        <ul
          className={`absolute right-4 flex max-w-[min(360px,70vw)] flex-col items-end gap-1 text-right md:right-8 ${isTouch ? "top-[calc(max(1rem,env(safe-area-inset-top))+6.25rem)]" : "bottom-14"}`}
        >
          {log.map((l) => (
            <li key={l.key} className="anim-rise text-[13px] leading-snug text-gray-300 [text-shadow:0_1px_8px_rgba(0,0,0,0.9)]">
              <span className={`font-display text-[11px] font-bold tracking-[0.12em] uppercase ${l.self ? "text-accent" : "text-gray-400"}`}>{l.name}</span>{" "}
              {l.text}
            </li>
          ))}
        </ul>
      )}

      {/* touch opener */}
      {isTouch && !open && !panel && (
        <button
          className="icon-btn pointer-events-auto absolute top-[calc(max(1rem,env(safe-area-inset-top))+3.25rem)] right-4"
          aria-label="Chat"
          onClick={start}
        >
          <TbMessage size={18} />
        </button>
      )}

      {open && (
        <div className="absolute inset-x-0 flex justify-center px-4" style={{ bottom: keyboard + (isTouch ? 16 : 96) }}>
          <form
            className="glass anim-pop pointer-events-auto flex w-full max-w-md items-center gap-2 rounded-full py-1.5 pr-1.5 pl-4"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <TbMessage size={16} className="shrink-0 text-accent" />
            <input
              type="text"
              ref={field}
              value={text}
              maxLength={CHAT_MAX}
              placeholder={peers.length ? "say something…" : "nobody else is here yet…"}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Escape") close();
              }}
              onKeyUp={(e) => e.stopPropagation()}
              onChange={(e) => setText(e.target.value)}
              onBlur={isTouch ? undefined : close}
              className="w-full bg-transparent text-sm text-white outline-none placeholder:text-gray-500"
            />
            <span className="shrink-0 text-[10px] text-gray-500 tabular-nums">{CHAT_MAX - text.length}</span>
            <button
              type="submit"
              className="flex size-8 shrink-0 items-center justify-center rounded-full bg-white text-black transition-colors hover:bg-accent-soft"
              onMouseDown={(e) => e.preventDefault()}
              aria-label="Send"
            >
              <TbSend size={15} />
            </button>
          </form>
        </div>
      )}
    </div>
  );
};

export default Chat;
