import { useRef, useState } from "react";
import { TbArrowUp, TbBallBasketball, TbBow, TbCrosshair, TbGlassFull, TbHandFinger, TbDeviceMobile, TbRefresh, TbX } from "react-icons/tb";
import { useHudActions, type ActionKind } from "../lib/action";
import { beginCharge, input, queueInteract, queueRecall, releaseThrow } from "../lib/input";
import { player } from "../lib/player";

const RADIUS = 44; // joystick travel in px

/** Left-thumb joystick that writes into the shared input state. */
const Joystick = () => {
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const origin = useRef<{ id: number; x: number; y: number } | null>(null);

  const update = (dx: number, dy: number) => {
    const len = Math.hypot(dx, dy);
    const k = len > RADIUS ? RADIUS / len : 1;
    const x = dx * k,
      y = dy * k;
    setKnob({ x, y });
    input.right = x / RADIUS;
    input.forward = -y / RADIUS;
    // no shift key on a phone: the joystick always runs
    input.sprint = len > 0;
  };

  return (
    <div
      className="pointer-events-auto relative h-32 w-32 touch-none rounded-full border border-white/15 bg-black/70 backdrop-blur-md"
      onPointerDown={(e) => {
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        origin.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
        update(0, 0);
      }}
      onPointerMove={(e) => {
        const o = origin.current;
        if (!o || o.id !== e.pointerId) return;
        update(e.clientX - o.x, e.clientY - o.y);
      }}
      onPointerUp={(e) => {
        if (origin.current?.id !== e.pointerId) return;
        origin.current = null;
        update(0, 0);
      }}
      onPointerCancel={() => {
        origin.current = null;
        update(0, 0);
      }}
    >
      <div
        className="absolute left-1/2 top-1/2 h-14 w-14 rounded-full bg-white/40"
        style={{ transform: `translate(calc(-50% + ${knob.x}px), calc(-50% + ${knob.y}px))` }}
      />
    </div>
  );
};

const ICONS: Record<ActionKind, typeof TbHandFinger> = {
  close: TbX,
  desk: TbX,
  use: TbHandFinger,
  drink: TbGlassFull,
  phone: TbDeviceMobile,
  recall: TbRefresh,
};

const round = "flex touch-none items-center justify-center rounded-full border backdrop-blur-md";

/**
 * What the big button is holding right now. A basketball sitting on the button while you are aiming
 * a bow reads as a bug, and on a phone this button is the ONLY thing naming the fire control — there
 * is no key to look up and no weapon in the corner of the screen the way a desktop player has.
 *
 * Read straight off player rather than threaded through HudActions, because the two always change
 * together: chargeable is set and cleared by exactly the code that flips throwable, so every
 * transition here arrives with a re-render already on its way. Nothing goes "draw" to "instant"
 * without passing through null and turning the button off in between.
 */
const heldFire = () =>
  player.chargeable === "draw"
    ? { Icon: TbBow, label: "Shoot" }
    : player.chargeable === "instant"
      ? { Icon: TbCrosshair, label: "Fire" }
      : { Icon: TbBallBasketball, label: "Throw" };

/**
 * On-screen controls for phones: joystick to move, jump, and — instead of a fixed row of buttons that are
 * mostly wrong at any given moment — one context button that becomes whatever the player is standing next
 * to, plus a throw button that only exists while something is in hand.
 */
const TouchControls = () => {
  const { action, throwable } = useHudActions();
  const Icon = action ? ICONS[action.kind] : TbHandFinger;
  const fire = heldFire();

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex items-end justify-between p-5 pb-[max(2rem,env(safe-area-inset-bottom))]">
      <Joystick />
      <div className="flex flex-col items-end gap-3">
        {action && (
          <button
            aria-label={action.label}
            className={`${round} pointer-events-auto h-14 gap-2 border-white/15 bg-black/70 px-4 active:bg-white/30`}
            // recall is the one context action that isn't an "E" press — it calls the ball home instead
            onPointerDown={(e) => {
              e.stopPropagation();
              if (action.kind === "recall") queueRecall();
              else queueInteract();
            }}
          >
            <Icon size={20} />
            <span className="text-xs font-semibold uppercase tracking-wide">{action.label}</span>
          </button>
        )}
        <div className="flex items-end gap-3">
          <button
            aria-label="Jump"
            className={`${round} pointer-events-auto h-14 w-14 border-white/15 bg-black/70 active:bg-white/30`}
            onPointerDown={(e) => {
              e.stopPropagation();
              input.jump = true;
              input.jumpHeld = true; // held = full arc, and it keeps hopping while the thumb stays down
            }}
            onPointerUp={() => {
              input.jumpHeld = false;
            }}
            onPointerCancel={() => {
              input.jumpHeld = false;
            }}
            onPointerLeave={() => {
              input.jumpHeld = false;
            }}
          >
            <TbArrowUp size={22} />
          </button>
          {throwable && (
            <button
              aria-label={fire.label}
              className={`${round} pointer-events-auto h-20 w-20 border-[#4ec2e2]/60 bg-[#4ec2e2]/20 active:bg-[#4ec2e2]/50`}
              onPointerDown={(e) => {
                e.stopPropagation();
                e.currentTarget.setPointerCapture(e.pointerId);
                beginCharge();
              }}
              onPointerUp={() => releaseThrow()}
              onPointerCancel={() => releaseThrow()}
            >
              <fire.Icon size={34} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default TouchControls;
