import { useCallback, useEffect, useRef, useState } from "react";
import { TbMessage } from "react-icons/tb";
import { input } from "../lib/input";
import { netEnabled, sendChat, usePeers } from "../lib/net";
import { getViewing, player } from "../lib/player";
import { CHAT_MAX } from "../lib/netShared";
import { useQuality } from "../lib/quality";
import { playChatter } from "../lib/sfx";

/** Lets the HUD's chat button open the composer without lifting its state up into Hud. */
const openers = new Set<() => void>();
export const requestChat = () => openers.forEach((o) => o());

/**
 * Room chat. Enter opens it, Enter sends, Escape cancels — the message appears as a bubble over your
 * avatar for everyone else, and nothing is stored anywhere.
 *
 * While the field has focus `player.typing` is set, which is what stops WASD from walking you across
 * the room as you type (see Player.tsx — a flag rather than stopPropagation, because WeenyJump
 * listens in the capture phase and would otherwise still see the keys).
 */
const ChatComposer = () => {
  const { isTouch } = useQuality();
  const peers = usePeers();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [echo, setEcho] = useState<string | null>(null);
  const fieldRef = useRef<HTMLInputElement>(null);

  const close = useCallback(() => {
    setOpen(false);
    setText("");
    player.typing = false;
    if (!isTouch) document.querySelector("canvas")?.requestPointerLock?.();
  }, [isTouch]);

  const start = useCallback(() => {
    // freeze whatever the keys were doing at the moment focus moved to the field
    input.forward = 0;
    input.right = 0;
    input.sprint = false;
    input.crouch = false;
    player.typing = true;
    setOpen(true);
    document.exitPointerLock?.(); // a pointer-locked page can't reliably type into an input
  }, []);

  // Enter opens the composer. Bound on window because the page is usually pointer-locked, so there
  // is nothing focusable to hang a handler off.
  useEffect(() => {
    if (!netEnabled()) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Enter" && e.code !== "NumpadEnter") return;
      if (open || player.typing || !player.started || player.deskMode || getViewing()) return;
      e.preventDefault();
      start();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, start]);

  useEffect(() => {
    if (open) fieldRef.current?.focus();
  }, [open]);

  useEffect(() => {
    openers.add(start);
    return () => {
      openers.delete(start);
    };
  }, [start]);

  // never leave movement disabled if this unmounts while focused
  useEffect(
    () => () => {
      player.typing = false;
    },
    [],
  );

  const submit = () => {
    const sent = sendChat(text);
    if (sent) {
      // your own message doesn't come back from the room (the relay skips the sender) and you're in
      // first person anyway, so echo it here instead of floating a bubble you'd never see
      setEcho(sent);
      playChatter(sent, 0);
      setTimeout(() => setEcho(null), 2200);
    }
    close();
  };

  if (!netEnabled()) return null;

  const alone = peers.length === 0;

  return (
    <>
      {(open || echo) && (
        <div className="pointer-events-none absolute inset-x-0 bottom-28 z-20 flex justify-center px-4">
          {open ? (
            <div className="pointer-events-auto flex w-full max-w-md items-center gap-2 rounded-2xl border border-white/10 bg-black/70 px-3 py-2 shadow-lg shadow-black/40 backdrop-blur-md">
              <TbMessage size={16} className="shrink-0 text-[#4ec2e2]" />
              <input
                ref={fieldRef}
                value={text}
                maxLength={CHAT_MAX}
                placeholder={alone ? "nobody else is here yet…" : "say something…"}
                // stop these reaching the window listeners as well as the player.typing flag
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === "Enter") submit();
                  else if (e.key === "Escape") close();
                }}
                onKeyUp={(e) => e.stopPropagation()}
                onChange={(e) => setText(e.target.value)}
                onBlur={close}
                className="w-full bg-transparent text-sm text-white outline-none placeholder:text-gray-500"
              />
              <span className="shrink-0 text-[10px] tabular-nums text-gray-500">{CHAT_MAX - text.length}</span>
            </div>
          ) : (
            <div className="rounded-2xl border border-white/10 bg-black/50 px-3 py-1.5 text-xs text-gray-300 backdrop-blur-md">{echo}</div>
          )}
        </div>
      )}
    </>
  );
};

export default ChatComposer;
