import { useEffect } from "react";
import { TbChevronDown, TbChevronUp, TbDeviceGamepad2, TbKeyboard } from "react-icons/tb";
import { setHelp, toggleHelp, useDevice, type Device } from "../../lib/device";
import { useUi } from "../../lib/world";

/**
 * The keys, bottom left: just what does what, in the buttons of whatever you're holding (it
 * switches as you do, see lib/device.ts), and the flying ones while you fly. Open on a first visit;
 * collapse it to a pill (remembered) and ? opens it again. On phones it sits top left, out of the
 * way of the thumb sticks.
 */

type Row = [keys: string[], action: string];

/**
 * The keys, as tokens: `k:` a key, `pad:` a face button / bumper / trigger, `stick:` a stick and
 * its direction, `dpad:` a D-pad direction, `mouse:` the mouse, `thumb:` a touch control.
 */
const ROWS: Record<Device, { skate: Row[]; fly: Row[] }> = {
  keyboard: {
    skate: [
      [["k:W", "k:S"], "push · brake"],
      [["k:A", "k:D"], "turn"],
      [["k:Space"], "hold, let go to ollie"],
      [["k:Q", "k:E"], "flip tricks"],
      [["k:J", "k:K", "k:L", "k:I"], "grabs"],
      [["k:F"], "fly"],
      [["k:H"], "replay"],
      [["k:V"], "open what you're at"],
      [["mouse:drag"], "look around"],
      [["k:Enter"], "chat"],
    ],
    fly: [
      [["k:W", "k:A", "k:S", "k:D"], "move"],
      [["k:Space", "k:Shift"], "up · down"],
      [["mouse:drag"], "turn"],
      [["k:J"], "boost"],
      [["k:F"], "back on the board"],
      [["k:V"], "open what you're at"],
      [["k:Enter"], "chat"],
    ],
  },
  controller: {
    skate: [
      [["pad:A", "pad:B"], "push · brake"],
      [["pad:LT", "pad:RT"], "turn"],
      [["stick:R↓↑"], "ollie"],
      [["stick:L←→"], "flip tricks"],
      [["pad:LB", "pad:RB"], "grabs"],
      [["pad:Y"], "rewind"],
      [["dpad:↓"], "fly"],
      [["pad:View"], "open what you're at"],
      [["pad:☰"], "replay"],
    ],
    fly: [
      [["stick:L"], "move"],
      [["stick:R"], "turn · up · down"],
      [["pad:LB"], "boost"],
      [["pad:A"], "back on the board"],
      [["pad:View"], "open what you're at"],
    ],
  },
  touch: {
    skate: [
      [["thumb:left pad"], "push · steer"],
      [["thumb:right pad"], "pull down, flick up to ollie"],
      [["thumb:FLY"], "fly"],
      [["thumb:tap"], "open what you're at"],
      [["thumb:bubble"], "chat (top right)"],
    ],
    fly: [
      [["thumb:left pad"], "move"],
      [["thumb:right pad"], "turn · up · down"],
      [["thumb:FLY"], "back on the board"],
    ],
  },
};

/** The controller's face buttons in their usual colours. */
const FACE: Record<string, string> = { A: "#6ee7a0", B: "#f87171", X: "#60a5fa", Y: "#facc15" };

export const Glyph = ({ token }: { token: string }) => {
  const [kind, label] = token.split(/:(.*)/s);
  if (kind === "k") return <span className="kbd">{label}</span>;
  if (kind === "pad" && FACE[label])
    return (
      <span
        className="inline-flex size-6 items-center justify-center rounded-full border text-[11px] font-bold"
        style={{ color: FACE[label], borderColor: `${FACE[label]}66`, background: `${FACE[label]}14` }}
      >
        {label}
      </span>
    );
  if (kind === "pad")
    return (
      <span className="inline-flex h-6 min-w-8 items-center justify-center rounded-md border border-white/15 bg-white/6 px-1.5 text-[10px] font-bold tracking-wide text-gray-200">
        {label}
      </span>
    );
  if (kind === "stick" || kind === "dpad")
    return (
      <span className="inline-flex h-6 items-center gap-1 rounded-full border border-white/15 bg-white/6 pr-2 pl-0.5 text-[11px] text-gray-200">
        <span className="inline-flex size-5 items-center justify-center rounded-full bg-white/10 text-[10px] font-bold">
          {kind === "dpad" ? "✛" : label[0]}
        </span>
        {kind === "dpad" ? label : label.slice(1) || "stick"}
      </span>
    );
  if (kind === "mouse")
    return (
      <span className="inline-flex h-6 items-center gap-1 rounded-md border border-white/15 bg-white/6 px-1.5 text-[11px] text-gray-200">
        <svg width="10" height="14" viewBox="0 0 10 14" fill="none" aria-hidden>
          <rect x="0.75" y="0.75" width="8.5" height="12.5" rx="4.25" stroke="currentColor" strokeWidth="1.2" />
          <path d="M5 1v4" stroke="currentColor" strokeWidth="1.2" />
        </svg>
        {label}
      </span>
    );
  return (
    <span className="inline-flex h-6 items-center rounded-full border border-white/15 bg-white/6 px-2 text-[10px] font-bold tracking-wide text-gray-200 uppercase">
      {label}
    </span>
  );
};

const Controls = () => {
  const { device, help } = useDevice();
  const { flying, panel } = useUi();

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = document.activeElement;
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return;
      if (!e.repeat && (e.key === "?" || e.code === "Slash")) toggleHelp();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  if (panel) return null;
  const touch = device === "touch";
  const rows = ROWS[device][flying ? "fly" : "skate"];
  const Icon = device === "controller" ? TbDeviceGamepad2 : TbKeyboard;
  const place = touch ? "top-[calc(max(1rem,env(safe-area-inset-top))+2.75rem)] left-4" : "bottom-6 left-4 md:left-8";

  return (
    <div className={`pointer-events-auto absolute z-20 ${place}`}>
      {help ? (
        <section className="glass anim-pop w-[15.5rem] p-3" aria-label="Controls">
          <button className="flex w-full items-center justify-between gap-2 text-left" onClick={() => setHelp(false)} aria-expanded>
            <span className="eyebrow flex items-center gap-1.5">
              <Icon size={13} /> {flying ? "Flying" : "Controls"}
            </span>
            <TbChevronDown size={15} className="text-gray-500" />
          </button>
          <ul className="mt-2.5 flex flex-col gap-1.5">
            {rows.map(([keys, action]) => (
              <li key={action} className="flex items-center gap-2.5">
                <span className="flex shrink-0 items-center gap-1">
                  {keys.map((k) => (
                    <Glyph key={k} token={k} />
                  ))}
                </span>
                <span className="truncate text-[12px] text-gray-300">{action}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <button
          className="glass anim-pop flex items-center gap-2 rounded-full px-3 py-1.5 text-[11px] text-gray-300 hover:text-white"
          onClick={() => setHelp(true)}
          aria-expanded={false}
        >
          <Icon size={14} /> Controls
          {!touch && <span className="kbd ml-0.5 h-5 min-w-5 text-[10px]">?</span>}
          <TbChevronUp size={13} className="text-gray-500" />
        </button>
      )}
    </div>
  );
};

export default Controls;
