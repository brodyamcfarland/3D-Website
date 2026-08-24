import { useEffect, useRef } from "react";
import { TbArrowBackUp, TbChalkboard, TbEraser, TbX } from "react-icons/tb";
import {
  adminClear,
  beginStroke,
  boardCanvas,
  endStroke,
  extendStroke,
  loadBoard,
  pickColor,
  setToolSize,
  startPolling,
  stopPolling,
  subscribeRepaint,
  TODO_RECT,
  undoLast,
  useTool,
} from "../lib/whiteboard";
import { useQuality } from "../lib/quality";
import { BOARD_H, BOARD_W, ERASER, ERASER_SIZES, MARKER_SIZES, MARKERS } from "../lib/whiteboardShared";

const pct = (v: number, total: number) => `${(v / total) * 100}%`;

/** Fullscreen drawing overlay: the whiteboard drawing surface with a marker tray. */
const WhiteboardPanel = ({ onClose }: { onClose: () => void }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawingId = useRef<number | null>(null);
  const tool = useTool();
  const { isTouch } = useQuality();

  // mirror the shared board canvas (the same pixels the 3D texture shows) into the panel
  useEffect(() => {
    const mirror = () => {
      const ctx = canvasRef.current?.getContext("2d");
      if (ctx && boardCanvas) ctx.drawImage(boardCanvas, 0, 0);
    };
    mirror();
    return subscribeRepaint(mirror);
  }, []);

  useEffect(() => {
    void loadBoard();
    startPolling();
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyZ") {
        e.preventDefault();
        undoLast();
      } else if (e.ctrlKey && e.shiftKey && e.code === "Backspace") {
        // hidden admin wipe
        const key = window.prompt("admin key");
        if (key) void adminClear(key);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      stopPolling();
      endStroke(); // flush a stroke cut off by closing
    };
  }, []);

  const toBoard = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * BOARD_W, y: ((e.clientY - r.top) / r.height) * BOARD_H };
  };
  const release = (pointerId: number) => {
    if (drawingId.current !== pointerId) return;
    drawingId.current = null;
    endStroke();
  };

  return (
    <div className="pointer-events-auto absolute inset-0 z-20 flex items-center justify-center bg-black/40 p-3 backdrop-blur-[2px] md:p-4" onClick={onClose}>
      <div
        className="w-full overflow-hidden rounded-2xl border border-white/10 bg-black/70 shadow-lg shadow-black/40 backdrop-blur-md"
        style={{ maxWidth: "min(94vw, calc(74dvh * 1.7067))" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/10 bg-black/80 px-4 py-2.5 md:px-5">
          <h2 className="flex items-center gap-2 text-lg font-semibold tracking-wide text-white">
            <TbChalkboard className="text-[#4ec2e2]" /> Whiteboard
            <span className="hidden text-xs font-normal text-gray-400 sm:inline">shared with every visitor</span>
          </h2>
          <button onClick={onClose} className="flex items-center gap-1 rounded-xl px-3 py-2 text-sm text-gray-200 hover:bg-white/10">
            <TbX size={18} /> Close
            {!isTouch && <kbd className="ml-1 hidden rounded border border-white/20 bg-white/10 px-1.5 text-xs md:inline">E</kbd>}
          </button>
        </div>
        <div className="relative">
          <canvas
            ref={canvasRef}
            width={BOARD_W}
            height={BOARD_H}
            className="block w-full touch-none select-none bg-white"
            style={{ cursor: "crosshair" }}
            onPointerDown={(e) => {
              if (drawingId.current !== null) return; // one finger/pointer at a time
              drawingId.current = e.pointerId;
              e.currentTarget.setPointerCapture(e.pointerId);
              const { x, y } = toBoard(e);
              beginStroke(x, y);
            }}
            onPointerMove={(e) => {
              if (drawingId.current === e.pointerId) {
                const { x, y } = toBoard(e);
                extendStroke(x, y);
              }
            }}
            onPointerUp={(e) => release(e.pointerId)}
            onPointerCancel={(e) => release(e.pointerId)}
            onLostPointerCapture={(e) => release(e.pointerId)}
          />
          {/* protected quest-list area — the store clips all ink out of this rect */}
          <div
            className="pointer-events-none absolute rounded-md border-2 border-dashed border-sky-600/40"
            style={{ left: pct(TODO_RECT.x, BOARD_W), top: pct(TODO_RECT.y, BOARD_H), width: pct(TODO_RECT.w, BOARD_W), height: pct(TODO_RECT.h, BOARD_H) }}
          >
            <span className="absolute bottom-1 right-1.5 text-[10px] uppercase tracking-wider text-sky-700/60">no drawing</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-white/10 bg-black/80 px-3 py-2.5 md:px-5">
          {MARKERS.map((m) => (
            <button
              key={m.id}
              aria-label={`${m.id} marker`}
              title={`${m.id} marker`}
              onClick={() => pickColor(m.color)}
              className={`h-8 w-8 rounded-full border-2 transition ${tool.color === m.color ? "scale-110 border-white" : "border-white/20 hover:border-white/50"}`}
              style={{ backgroundColor: m.color }}
            />
          ))}
          <button
            aria-label="Eraser"
            title="Eraser"
            onClick={() => pickColor(ERASER)}
            className={`flex h-8 w-8 items-center justify-center rounded-full border-2 bg-white/10 text-gray-200 transition ${
              tool.color === ERASER ? "scale-110 border-white" : "border-white/20 hover:border-white/50"
            }`}
          >
            <TbEraser size={16} />
          </button>
          <span className="mx-1 h-6 w-px bg-white/10" />
          {/* width: a dot per size, drawn to scale for the current tool */}
          {(tool.color === ERASER ? ERASER_SIZES : MARKER_SIZES).map((size) => (
            <button
              key={size}
              aria-label={`${tool.color === ERASER ? "eraser" : "marker"} width ${size}`}
              title={`width ${size}`}
              onClick={() => setToolSize(size)}
              className={`flex h-8 w-8 items-center justify-center rounded-full border-2 transition ${
                tool.size === size ? "border-white bg-white/15" : "border-white/20 hover:border-white/50"
              }`}
            >
              <span
                className="block rounded-full"
                style={{
                  width: Math.round(4 + (size / 40) * 18),
                  height: Math.round(4 + (size / 40) * 18),
                  backgroundColor: tool.color === ERASER ? "#e5e7eb" : tool.color,
                }}
              />
            </button>
          ))}
          <span className="mx-1 h-6 w-px bg-white/10" />
          <button
            aria-label="Undo my last stroke"
            title="Undo my last stroke (Ctrl+Z)"
            onClick={() => undoLast()}
            className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-white/20 bg-white/10 text-gray-200 transition hover:border-white/50"
          >
            <TbArrowBackUp size={16} />
          </button>
          <span className="ml-auto hidden text-xs text-gray-500 sm:inline">drag to draw · saves for everyone</span>
        </div>
      </div>
    </div>
  );
};

export default WhiteboardPanel;
