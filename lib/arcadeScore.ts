import { useSyncExternalStore } from "react";
import { CanvasTexture, SRGBColorSpace } from "three";
import { getClientId } from "./clientId";

/**
 * Arcade leaderboards — parkour, the bow range, surf.
 *
 * A separate module from lib/score.ts on purpose. That one owns a single 512x288 canvas drawn as
 * two columns for the dresser TV; sharing it would mean one style, one size and one redraw cadence
 * for two boards that are meant to look nothing alike.
 *
 * Nothing in lib/ imports a component, which is what keeps this acyclic: the marquee is bedroom
 * geometry showing arcade data, and the arcade posts to it, so both room chunks import this and
 * neither imports the other.
 */

export type ArcadeGame = "parkour" | "range" | "surf";
export const ARCADE_GAMES: ArcadeGame[] = ["parkour", "range", "surf"];

/** Parkour and surf are best-TIME boards: lower wins, and the server sorts them ascending. The
 *  range is a best-SCORE board like the hoops one. Getting this backwards would silently crown
 *  whoever was slowest, so it lives in one place that both the client and the API read. */
export const LOWER_IS_BETTER: Record<ArcadeGame, boolean> = { parkour: true, range: false, surf: true };

export const GAME_LABEL: Record<ArcadeGame, string> = { parkour: "PARKOUR", range: "RANGE", surf: "SURF" };

export interface ArcadeRow {
  name: string;
  /** milliseconds for a time board, points for a score board */
  value: number;
}

/** Times are stored in ms so the ZSET can sort them; they are only ever shown as seconds. */
export const fmtValue = (game: ArcadeGame, v: number) => (LOWER_IS_BETTER[game] ? `${(v / 1000).toFixed(2)}s` : String(Math.round(v)));

type Boards = Record<ArcadeGame, ArcadeRow[]>;
const EMPTY_BOARDS: Boards = { parkour: [], range: [], surf: [] };

let boards: Boards = EMPTY_BOARDS;
let mine: Partial<Record<ArcadeGame, number>> = {};
let loaded = false;

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export const useArcadeBoards = () => useSyncExternalStore(subscribe, () => boards, () => EMPTY_BOARDS);
export const getArcadeBoards = () => boards;
export const getArcadeMine = () => mine;
export const arcadeLoaded = () => loaded;

let lastLoad = 0;
export const loadArcadeScores = async () => {
  if (Date.now() - lastLoad < 5000) return; // don't spam the API
  lastLoad = Date.now();
  try {
    const res = await fetch(`/api/scores?board=arcade&clientId=${getClientId()}`, { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as { boards?: Partial<Boards>; mine?: Partial<Record<ArcadeGame, number>> };
    boards = { ...EMPTY_BOARDS, ...(data.boards ?? {}) };
    mine = data.mine ?? {};
    loaded = true;
    emit();
  } catch {
    /* offline / storage not configured — the marquee just shows its empty state */
  }
};

/**
 * Post a run. Time boards keep the lowest and score boards the highest, both server-side, so an
 * optimistic local write is safe: the server's answer replaces it either way.
 */
export const recordArcadeScore = (game: ArcadeGame, value: number) => {
  if (!Number.isFinite(value) || value <= 0) return;
  const best = mine[game];
  const better = best === undefined || (LOWER_IS_BETTER[game] ? value < best : value > best);
  if (better) {
    mine = { ...mine, [game]: value };
    emit();
  }
  void fetch("/api/scores", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ clientId: getClientId(), board: "arcade", game, score: Math.round(value) }),
  })
    .then(async (res) => {
      if (!res.ok) return;
      const data = (await res.json()) as { best?: number };
      if (typeof data.best === "number") mine = { ...mine, [game]: data.best };
      lastLoad = 0;
      emit();
      void loadArcadeScores();
    })
    .catch(() => {
      /* offline: the local best still shows */
    });
};

// ---------- the marquee texture ----------
// 640 x 360 rather than the TV's 512 x 288, so it is a different asset with different type metrics
// and there is no chance of the two boards quietly converging on the same look.
const CW = 640;
const CH = 360;
const canvas = typeof document !== "undefined" ? document.createElement("canvas") : null;
if (canvas) {
  canvas.width = CW;
  canvas.height = CH;
}
export const arcadeTexture = canvas ? new CanvasTexture(canvas) : null;
if (arcadeTexture) arcadeTexture.colorSpace = SRGBColorSpace;

const MONO = '"Courier New", Courier, monospace';
const CYAN = "#48f0ff";
const MAGENTA = "#ff4fd8";

/** Which game the board is currently showing, and when it last turned over. */
let page = 0;
let pageAt = 0;
/** How long each game holds the screen. Long enough to read five rows without hurrying. */
const PAGE_MS = 5200;

const drawBoard = () => {
  const ctx = canvas?.getContext("2d");
  if (!ctx) return;
  const game = ARCADE_GAMES[page % ARCADE_GAMES.length];
  const rows = boards[game];
  const best = mine[game];

  ctx.fillStyle = "#050208";
  ctx.fillRect(0, 0, CW, CH);

  // pinstripe border, matching the sign over the door
  ctx.strokeStyle = MAGENTA;
  ctx.lineWidth = 4;
  ctx.strokeRect(10, 10, CW - 20, CH - 20);

  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.fillStyle = MAGENTA;
  ctx.font = `bold 40px ${MONO}`;
  ctx.fillText("ARCADE STATS", 34, 66);

  ctx.fillStyle = CYAN;
  ctx.font = `bold 30px ${MONO}`;
  ctx.fillText(GAME_LABEL[game], 34, 116);
  ctx.textAlign = "right";
  ctx.fillStyle = "#5b6674";
  ctx.font = `bold 18px ${MONO}`;
  ctx.fillText(LOWER_IS_BETTER[game] ? "BEST TIME" : "BEST SCORE", CW - 34, 116);

  ctx.fillStyle = "#241a33";
  ctx.fillRect(34, 132, CW - 68, 3);

  if (!rows.length) {
    ctx.textAlign = "center";
    ctx.fillStyle = "#5b6674";
    ctx.font = `bold 22px ${MONO}`;
    ctx.fillText(loaded ? "NO RUNS YET — BE FIRST" : "LOADING…", CW / 2, 224);
  } else {
    ctx.font = `bold 24px ${MONO}`;
    rows.slice(0, 5).forEach((r, i) => {
      const y = 178 + i * 36;
      ctx.textAlign = "left";
      ctx.fillStyle = i === 0 ? "#ffd166" : "#6c7684";
      ctx.fillText(String(i + 1), 40, y);
      ctx.fillStyle = i === 0 ? "#ffffff" : "#c3cbd6";
      ctx.fillText(r.name.slice(0, 14), 78, y);
      ctx.textAlign = "right";
      ctx.fillStyle = i === 0 ? "#ffd166" : "#c3cbd6";
      ctx.fillText(fmtValue(game, r.value), CW - 40, y);
    });
  }

  // your own line, always, even when you are nowhere near the board
  ctx.fillStyle = "#241a33";
  ctx.fillRect(34, CH - 74, CW - 68, 3);
  ctx.textAlign = "left";
  ctx.fillStyle = CYAN;
  ctx.font = `bold 22px ${MONO}`;
  ctx.fillText("YOU", 40, CH - 40);
  ctx.textAlign = "right";
  ctx.fillStyle = best === undefined ? "#5b6674" : "#ffffff";
  ctx.fillText(best === undefined ? "—" : fmtValue(game, best), CW - 40, CH - 40);

  // scanlines last, over everything, so the whole face reads as one screen
  ctx.fillStyle = "rgba(0,0,0,0.20)";
  for (let y = 0; y < CH; y += 4) ctx.fillRect(0, y, CW, 2);

  if (arcadeTexture) arcadeTexture.needsUpdate = true;
};

/**
 * Advance the rotation. Driven from the board's own useFrame rather than a timer, so it costs
 * nothing while the bedroom is unmounted and cannot leak an interval.
 */
export const tickMarquee = (now: number) => {
  if (now - pageAt < PAGE_MS) return;
  pageAt = now;
  page += 1;
  drawBoard();
};

/** Redraw without advancing — for the first paint and whenever the scores change. */
export const repaintMarquee = () => drawBoard();
