import { useRef, useState } from "react";
import { TbArrowUp, TbBallBasketball, TbHandFinger, TbRefresh } from "react-icons/tb";
import { beginCharge, input, queueInteract, queueRecall, releaseThrow } from "../lib/input";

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
        style={{
          transform: `translate(calc(-50% + ${knob.x}px), calc(-50% + ${knob.y}px))`,
        }}
      />
    </div>
  );
};

/** On-screen controls for phones: joystick (move), throw and recall buttons. Drag elsewhere to look. */
const TouchControls = () => (
  <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex items-end justify-between p-5 pb-8">
    <Joystick />
    <div className="flex flex-col items-center gap-3">
      <button
        aria-label="Use"
        className="pointer-events-auto flex h-12 w-12 touch-none items-center justify-center rounded-full border border-white/15 bg-black/70 backdrop-blur-md active:bg-white/30"
        onPointerDown={(e) => {
          e.stopPropagation();
          queueInteract();
        }}
      >
        <TbHandFinger size={22} />
      </button>
      <button
        aria-label="Jump"
        className="pointer-events-auto flex h-12 w-12 touch-none items-center justify-center rounded-full border border-white/15 bg-black/70 backdrop-blur-md active:bg-white/30"
        onPointerDown={(e) => {
          e.stopPropagation();
          input.jump = true;
        }}
      >
        <TbArrowUp size={22} />
      </button>
      <button
        aria-label="Recall ball"
        className="pointer-events-auto flex h-12 w-12 touch-none items-center justify-center rounded-full border border-white/15 bg-black/70 backdrop-blur-md active:bg-white/30"
        onPointerDown={(e) => {
          e.stopPropagation();
          queueRecall();
        }}
      >
        <TbRefresh size={22} />
      </button>
      <button
        aria-label="Throw ball"
        className="pointer-events-auto flex h-20 w-20 touch-none items-center justify-center rounded-full border border-[#4ec2e2]/60 bg-[#4ec2e2]/20 backdrop-blur-md active:bg-[#4ec2e2]/50"
        onPointerDown={(e) => {
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          beginCharge();
        }}
        onPointerUp={() => releaseThrow()}
        onPointerCancel={() => releaseThrow()}
      >
        <TbBallBasketball size={34} />
      </button>
    </div>
  </div>
);

export default TouchControls;
