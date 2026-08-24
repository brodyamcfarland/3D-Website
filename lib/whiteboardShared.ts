// Whiteboard types + validation shared by the client store and the API route.
// Server-safe: no three/DOM imports (pages/api/whiteboard.ts imports this file).

export const BOARD_W = 1024;
export const BOARD_H = 600;

/** Markers on the tray; ids double as interactable ids and prompt names. */
export const MARKERS = [
  { id: "blue", color: "#1d4ed8" },
  { id: "red", color: "#dc2626" },
  { id: "green", color: "#16a34a" },
] as const;

export const ERASER = "eraser";
/** selectable stroke widths in board px (validateStroke allows 2–40) */
export const MARKER_SIZES = [3, 5, 9, 14] as const;
export const ERASER_SIZES = [14, 26, 40] as const;
export const MARKER_SIZE = 5; // default marker width
export const ERASER_SIZE = 26; // default eraser width

export const MAX_STROKES = 600; // board cap — the server trims the oldest beyond this
export const MAX_POINTS = 4000; // flat numbers per stroke (2000 xy pairs)

export interface Stroke {
  /** client-generated (crypto.randomUUID) — makes POST retries idempotent */
  id: string;
  clientId: string;
  /** hex from MARKERS, or "eraser" */
  color: string;
  size: number;
  /** flat [x0, y0, x1, y1, ...] in BOARD_W x BOARD_H coords, rounded */
  points: number[];
  /** assigned by the server (= board rev at insert); orders rendering */
  seq?: number;
  /** ms epoch when drawn (client clock) — shown on the floating artist card */
  at?: number;
}

const ID_RE = /^[\w-]{8,40}$/;
const COLORS = new Set<string>([...MARKERS.map((m) => m.color), ERASER]);

export const validateStroke = (s: unknown): s is Stroke => {
  if (typeof s !== "object" || s === null) return false;
  const o = s as Record<string, unknown>;
  if (typeof o.id !== "string" || !ID_RE.test(o.id)) return false;
  if (typeof o.clientId !== "string" || !ID_RE.test(o.clientId)) return false;
  if (typeof o.color !== "string" || !COLORS.has(o.color)) return false;
  if (typeof o.size !== "number" || !Number.isFinite(o.size) || o.size < 2 || o.size > 40) return false;
  if (o.at !== undefined && (typeof o.at !== "number" || !Number.isFinite(o.at))) return false;
  const p = o.points;
  if (!Array.isArray(p) || p.length < 2 || p.length > MAX_POINTS || p.length % 2 !== 0) return false;
  for (let i = 0; i < p.length; i += 2) {
    const x = p[i];
    const y = p[i + 1];
    if (typeof x !== "number" || !Number.isFinite(x) || x < 0 || x > BOARD_W) return false;
    if (typeof y !== "number" || !Number.isFinite(y) || y < 0 || y > BOARD_H) return false;
  }
  return true;
};
