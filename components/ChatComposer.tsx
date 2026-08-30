import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { TbMessage, TbSend, TbX } from "react-icons/tb";
import { input } from "../lib/input";
import { netEnabled, sendChat, usePeers } from "../lib/net";
import { getViewing, player } from "../lib/player";
import { CHAT_MAX } from "../lib/netShared";
import { useQuality } from "../lib/quality";
import { playChatter } from "../lib/sfx";

/** Lets the HUD's chat button open the composer without lifting its state up into Hud. */
const openers = new Set<() => void>();
export const requestChat = () => openers.forEach((o) => o());

// Whether the composer is up, published for the chat log — which brightens while you are typing and
// dims back down the rest of the time. A store rather than lifted state so Hud stays uninvolved.
let chatOpen = false;
const openListeners = new Set<() => void>();
const setChatOpen = (v: boolean) => {
  if (chatOpen === v) return;
  chatOpen = v;
  openListeners.forEach((l) => l());
};
const subscribeOpen = (l: () => void) => {
  openListeners.add(l);
  return () => {
    openListeners.delete(l);
  };
};
export const useChatOpen = () =>
  useSyncExternalStore(
    subscribeOpen,
    () => chatOpen,
    () => false,
  );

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
  const [keyboard, setKeyboard] = useState(0); // px of viewport hidden by the on-screen keyboard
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
    setChatOpen(open);
  }, [open]);

  // How much of the viewport the on-screen keyboard is covering. Only measured while the composer
  // is open, so there are no listeners running for the rest of the visit.
  useEffect(() => {
    const vv = typeof window !== "undefined" ? window.visualViewport : null;
    if (!open || !vv) return;
    const measure = () => setKeyboard(Math.max(0, window.innerHeight - vv.height - vv.offsetTop));
    measure();
    vv.addEventListener("resize", measure);
    vv.addEventListener("scroll", measure);
    return () => {
      vv.removeEventListener("resize", measure);
      vv.removeEventListener("scroll", measure);
      setKeyboard(0);
    };
  }, [open]);

  useEffect(() => {
    openers.add(start);
    return () => {
      openers.delete(start);
    };
  }, [start]);

  // never leave movement disabled (or the log stuck bright) if this unmounts while focused
  useEffect(
    () => () => {
      player.typing = false;
      setChatOpen(false);
    },
    [],
  );

  const submit = () => {
    // your own message doesn't come back from the room (the relay skips the sender) and you're in
    // first person anyway — sendChat puts it straight into the corner log so you can see it landed
    const sent = sendChat(text);
    if (sent) playChatter(sent, 0);
    close();
  };

  if (!netEnabled()) return null;

  const alone = peers.length === 0;

  return (
    <>
      {open && (
        <div
          className="pointer-events-none absolute inset-x-0 z-20 flex justify-center px-4"
          // Ride above the on-screen keyboard. Mobile keyboards overlay the page rather than
          // shrinking the layout viewport, so a plain `bottom-28` puts the field behind the keyboard
          // and you type blind. visualViewport is the only thing that reports the covered height.
          style={{ bottom: keyboard + (isTouch ? 16 : 112) }}
        >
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
              // On a phone, dismissing the keyboard blurs the field — closing there would bin the
              // draft, so touch keeps it open and closes through the explicit buttons instead.
              onBlur={isTouch ? undefined : close}
              className="w-full bg-transparent text-sm text-white outline-none placeholder:text-gray-500"
            />
            <span className="shrink-0 text-[10px] tabular-nums text-gray-500">{CHAT_MAX - text.length}</span>
            {isTouch && (
              <>
                {/* preventDefault keeps focus in the field, so the tap can't blur-and-close first */}
                <button
                  aria-label="Send"
                  disabled={!text.trim()}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    submit();
                  }}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#4ec2e2]/25 text-[#4ec2e2] transition active:bg-[#4ec2e2]/50 disabled:opacity-30"
                >
                  <TbSend size={16} />
                </button>
                <button
                  aria-label="Close chat"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    close();
                  }}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-gray-400 active:bg-white/10"
                >
                  <TbX size={16} />
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
};

export default ChatComposer;
