import { useSyncExternalStore } from "react";
import { bump } from "./stats";
import { CanvasTexture, SRGBColorSpace } from "three";
import { startLoop, stopLoop } from "./sfx";
import { completeQuest, type Quest } from "./quests";
import { BOARD_H, BOARD_W, ERASER, ERASER_SIZE, MARKER_SIZE, MARKERS, MAX_POINTS, Stroke } from "./whiteboardShared";

// ---------- board canvas + texture (module scope, client-only — hoisted from Furniture.tsx) ----------
export const boardCanvas = typeof document !== "undefined" ? document.createElement("canvas") : null;
if (boardCanvas) {
  boardCanvas.width = BOARD_W;
  boardCanvas.height = BOARD_H;
}
export const boardTexture = boardCanvas ? new CanvasTexture(boardCanvas) : null;
if (boardTexture) boardTexture.colorSpace = SRGBColorSpace;
const boardBg = typeof Image !== "undefined" ? new Image() : null;

/** Transparent ink layer: visitor strokes only. Erasers punch holes here (destination-out)
 *  without ever touching the background or the quest list on the board below. */
const inkCanvas = typeof document !== "undefined" ? document.createElement("canvas") : null;
if (inkCanvas) {
  inkCanvas.width = BOARD_W;
  inkCanvas.height = BOARD_H;
}

/** No-draw zone over the live TO-DO list (drawBoard clips all ink out of this rect).
 *  Sized for the nine quests in lib/quests.ts — grow it if quests grow. */
export const TODO_RECT = { x: 20, y: 14, w: 340, h: 340 };

let boardQuests: Quest[] = [];

// ---------- strokes state ----------
let acked: Stroke[] = []; // last server snapshot (seq-ordered)
let pending: Stroke[] = []; // drawn locally, not yet seen in a GET
let active: Stroke | null = null;
let rev = 0; // server board revision we last merged

const readLocal = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const writeLocal = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode etc. */
  }
};

/** Own stroke ids, newest last — persisted so undo works across visits. */
let myStrokeIds: string[] = (() => {
  try {
    const parsed: unknown = JSON.parse(readLocal("wb:mine") ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
})();

export { getClientId } from "./clientId";
import { getClientId, newId } from "./clientId";

// ---------- current tool (reactive: the panel tray highlights it) ----------
export interface Tool {
  /** hex from MARKERS, or "eraser" */
  color: string;
  size: number;
}
// the chosen width is remembered separately for markers and the eraser (and across visits)
const sizes = { marker: MARKER_SIZE, eraser: ERASER_SIZE };
try {
  const saved = typeof localStorage !== "undefined" ? (JSON.parse(localStorage.getItem("wb:sizes") ?? "null") as Partial<typeof sizes> | null) : null;
  if (saved && typeof saved.marker === "number") sizes.marker = saved.marker;
  if (saved && typeof saved.eraser === "number") sizes.eraser = saved.eraser;
} catch {
  /* ignore bad storage */
}
let tool: Tool = { color: MARKERS[0].color, size: sizes.marker };
const toolListeners = new Set<() => void>();
export const setTool = (t: Tool) => {
  tool = t;
  toolListeners.forEach((l) => l());
};
/** Pick a marker colour (or the eraser) keeping the width last chosen for that kind of tool. */
export const pickColor = (color: string) => setTool({ color, size: color === ERASER ? sizes.eraser : sizes.marker });
/** Change the current tool's width; remembered for that kind of tool. */
export const setToolSize = (size: number) => {
  sizes[tool.color === ERASER ? "eraser" : "marker"] = size;
  try {
    localStorage.setItem("wb:sizes", JSON.stringify(sizes));
  } catch {
    /* private mode */
  }
  setTool({ ...tool, size });
};
export const getTool = () => tool;
const subscribeTool = (l: () => void) => {
  toolListeners.add(l);
  return () => {
    toolListeners.delete(l);
  };
};
export const useTool = () => useSyncExternalStore(subscribeTool, getTool, getTool);

// ---------- rendering ----------
/** Highlight layer: just the aimed drawing's strokes with erasures replayed. drawBoard dims
 *  the full ink under it, so the drawing pops without painting any extra glow (no clutter,
 *  and erased areas stay erased). */
const hlCanvas = typeof document !== "undefined" ? document.createElement("canvas") : null;
if (hlCanvas) {
  hlCanvas.width = BOARD_W;
  hlCanvas.height = BOARD_H;
}
let highlightIds: ReadonlySet<string> | null = null;
const redrawHighlight = () => {
  const ctx = hlCanvas?.getContext("2d");
  if (!ctx || !hlCanvas) return;
  ctx.clearRect(0, 0, hlCanvas.width, hlCanvas.height);
  if (!highlightIds?.size) return;
  // replay in board order: session strokes draw, every eraser punches (so later wipes still apply)
  for (const s of [...acked, ...pending]) {
    if (s.color === ERASER || highlightIds.has(s.id)) strokePath(ctx, s);
  }
};
/** Set (or clear, with null) the stroke ids of the drawing being aimed at. */
export const setHighlight = (ids: ReadonlySet<string> | null) => {
  if (ids === highlightIds) return;
  highlightIds = ids;
  redrawHighlight();
  scheduleRepaint();
};

const strokePath = (ctx: CanvasRenderingContext2D, s: Stroke) => {
  ctx.save();
  ctx.globalCompositeOperation = s.color === ERASER ? "destination-out" : "source-over";
  ctx.strokeStyle = s.color === ERASER ? "#000" : s.color;
  ctx.fillStyle = ctx.strokeStyle;
  ctx.lineWidth = s.size;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  const p = s.points;
  ctx.beginPath();
  if (p.length <= 2) {
    ctx.arc(p[0], p[1], s.size / 2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
    ctx.stroke();
  }
  ctx.restore();
};

const redrawInk = () => {
  const ctx = inkCanvas?.getContext("2d");
  if (!ctx || !inkCanvas) return;
  ctx.clearRect(0, 0, inkCanvas.width, inkCanvas.height);
  for (const s of acked) strokePath(ctx, s);
  for (const s of pending) strokePath(ctx, s);
  if (active) strokePath(ctx, active);
  if (highlightIds?.size) redrawHighlight(); // keep the highlight layer in sync (e.g. poll updates)
};

/** The overlay panel mirrors the board canvas whenever it repaints. */
const repaintListeners = new Set<() => void>();
export const subscribeRepaint = (l: () => void) => {
  repaintListeners.add(l);
  return () => {
    repaintListeners.delete(l);
  };
};

const BOARD_FONT = '"Segoe UI", system-ui, -apple-system, Roboto, "Helvetica Neue", Arial, sans-serif';

/** Single repaint path: background → visitor ink (clipped off the to-do list) → quests. */
export const drawBoard = () => {
  const ctx = boardCanvas?.getContext("2d");
  if (!ctx || !boardCanvas || !boardTexture) return;
  ctx.fillStyle = "#fbfcfd";
  ctx.fillRect(0, 0, boardCanvas.width, boardCanvas.height);
  if (boardBg && boardBg.complete && boardBg.naturalWidth > 0) ctx.drawImage(boardBg, 0, 0, boardCanvas.width, boardCanvas.height);
  if (inkCanvas) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, boardCanvas.width, boardCanvas.height);
    ctx.rect(TODO_RECT.x, TODO_RECT.y, TODO_RECT.w, TODO_RECT.h);
    ctx.clip("evenodd");
    if (highlightIds?.size && hlCanvas) {
      // aiming at a drawing: everyone else's ink fades so that drawing reads clean
      ctx.globalAlpha = 0.2;
      ctx.drawImage(inkCanvas, 0, 0);
      ctx.globalAlpha = 1;
      ctx.drawImage(hlCanvas, 0, 0);
    } else {
      ctx.drawImage(inkCanvas, 0, 0);
    }
    ctx.restore();
  }
  // small live to-do list, upper-left
  // system sans everywhere: the old cursive fallback turned into a script face on phones/Macs
  ctx.font = `700 26px ${BOARD_FONT}`;
  ctx.fillStyle = "#1d4ed8";
  ctx.fillText("TO-DO:", 34, 46);
  ctx.font = `600 20px ${BOARD_FONT}`;
  boardQuests.forEach((q, i) => {
    const y = 66 + i * 32;
    ctx.strokeStyle = "#1d4ed8";
    ctx.lineWidth = 2.5;
    ctx.strokeRect(36, y, 16, 16);
    ctx.fillStyle = q.done ? "#9aa2ad" : "#1f2937";
    ctx.fillText(q.title, 64, y + 14);
    if (q.done) {
      ctx.strokeStyle = "#16a34a";
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(38, y + 8);
      ctx.lineTo(43, y + 15);
      ctx.lineTo(53, y - 2);
      ctx.stroke();
      ctx.strokeStyle = "#9aa2ad";
      ctx.lineWidth = 2;
      const w = ctx.measureText(q.title).width;
      ctx.beginPath();
      ctx.moveTo(62, y + 7);
      ctx.lineTo(66 + w, y + 7);
      ctx.stroke();
    }
  });
  boardTexture.needsUpdate = true;
  repaintListeners.forEach((l) => l());
};

if (boardBg) {
  boardBg.onload = drawBoard;
  boardBg.src = "/textures/room/whiteboard_bg.jpg";
}

export const setBoardQuests = (quests: Quest[]) => {
  boardQuests = quests;
  drawBoard();
};

/** Throttle full repaints (each one re-uploads the texture) to once per frame while drawing. */
let raf = 0;
const scheduleRepaint = () => {
  if (raf || typeof requestAnimationFrame === "undefined") return;
  raf = requestAnimationFrame(() => {
    raf = 0;
    drawBoard();
  });
};

// ---------- drawing ----------
const clampX = (x: number) => Math.round(Math.min(Math.max(x, 0), BOARD_W));
const clampY = (y: number) => Math.round(Math.min(Math.max(y, 0), BOARD_H));

export const beginStroke = (x: number, y: number) => {
  if (active) return;
  active = { id: newId(), clientId: getClientId(), color: tool.color, size: tool.size, points: [clampX(x), clampY(y)], at: Date.now() };
  startLoop("marker", tool.color === ERASER ? 0.18 : undefined); // scribble while the pen is down
  const ctx = inkCanvas?.getContext("2d");
  if (ctx) strokePath(ctx, active); // the initial dot
  scheduleRepaint();
};

export const extendStroke = (x: number, y: number) => {
  if (!active) return;
  const p = active.points;
  const px = clampX(x);
  const py = clampY(y);
  const lx = p[p.length - 2];
  const ly = p[p.length - 1];
  if (Math.hypot(px - lx, py - ly) < 2.5) return; // thin near-duplicate points
  if (p.length >= MAX_POINTS) {
    // split very long drags into a fresh stroke, seamlessly
    endStroke();
    beginStroke(px, py);
    return;
  }
  p.push(px, py);
  // draw just the new segment — a full redraw happens on endStroke
  const ctx = inkCanvas?.getContext("2d");
  if (ctx) {
    ctx.save();
    ctx.globalCompositeOperation = active.color === ERASER ? "destination-out" : "source-over";
    ctx.strokeStyle = active.color === ERASER ? "#000" : active.color;
    ctx.lineWidth = active.size;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(lx, ly);
    ctx.lineTo(px, py);
    ctx.stroke();
    ctx.restore();
  }
  scheduleRepaint();
};

const pushStroke = async (s: Stroke, retried = false): Promise<void> => {
  try {
    const res = await fetch("/api/whiteboard", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ op: "add", stroke: s }),
    });
    if (!res.ok) throw new Error(String(res.status));
    // rev is NOT advanced here: the next poll's snapshot moves this stroke pending → acked
    // together with anything other visitors drew in between.
  } catch {
    if (!retried) setTimeout(() => void pushStroke(s, true), 1500); // idempotent server-side (keyed by stroke id)
  }
};

export const endStroke = () => {
  stopLoop("marker");
  if (!active) return;
  const s = active;
  if (s.color !== ERASER) completeQuest("draw"); // your first real drawing checks the quest
  active = null;
  pending.push(s);
  myStrokeIds.push(s.id);
  if (myStrokeIds.length > 50) myStrokeIds = myStrokeIds.slice(-50);
  writeLocal("wb:mine", JSON.stringify(myStrokeIds));
  redrawInk();
  scheduleRepaint();
  void pushStroke(s);
  bump("strokes");
};

/** Remove my newest stroke that still exists, locally + on the server. */
export const undoLast = () => {
  let id: string | undefined;
  while ((id = myStrokeIds.pop())) {
    if (acked.some((s) => s.id === id) || pending.some((s) => s.id === id)) break; // skip ids trimmed/cleared remotely
  }
  writeLocal("wb:mine", JSON.stringify(myStrokeIds));
  if (!id) return;
  acked = acked.filter((s) => s.id !== id);
  pending = pending.filter((s) => s.id !== id);
  redrawInk();
  scheduleRepaint();
  void fetch("/api/whiteboard", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ op: "undo", clientId: getClientId(), strokeId: id }),
  }).catch(() => {
    /* offline — the local removal still stands */
  });
};

/** Current visible strokes (server-acked + locally pending), e.g. for attribution hit-testing. */
export const getStrokes = (): Stroke[] => [...acked, ...pending];

// ---------- sync ----------
let loadInFlight = false;
/** Fetch the board if it changed since our rev; a cheap `{rev}` round-trip otherwise. */
export const loadBoard = async () => {
  if (loadInFlight) return;
  loadInFlight = true;
  try {
    const res = await fetch(`/api/whiteboard?rev=${rev}`, { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as { rev: number; strokes?: Stroke[] };
    if (typeof data.rev !== "number") return;
    if (data.strokes) {
      acked = data.strokes;
      const ackedIds = new Set(acked.map((s) => s.id));
      pending = pending.filter((s) => !ackedIds.has(s.id));
      rev = data.rev;
      redrawInk();
      scheduleRepaint();
    } else {
      rev = data.rev;
    }
  } catch {
    /* offline / storage not configured — the board stays drawable locally */
  } finally {
    loadInFlight = false;
  }
};

let pollTimer: ReturnType<typeof setInterval> | null = null;
export const startPolling = () => {
  if (pollTimer) return;
  pollTimer = setInterval(() => void loadBoard(), 4000);
};
export const stopPolling = () => {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = null;
};

/** Hidden admin wipe; returns the HTTP status (0 on network failure). */
export const adminClear = async (key: string) => {
  try {
    const res = await fetch("/api/whiteboard", { method: "DELETE", headers: { "x-wb-admin": key } });
    if (res.ok) {
      acked = [];
      pending = [];
      redrawInk();
      scheduleRepaint();
      void loadBoard();
    }
    return res.status;
  } catch {
    return 0;
  }
};
