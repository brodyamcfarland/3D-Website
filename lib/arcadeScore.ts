import { useSyncExternalStore } from "react";
import { CanvasTexture, SRGBColorSpace } from "three";
import { getClientId } from "./clientId";
import { checkArcadeFinish } from "./unlocks";

/**
 * Arcade leaderboards — the Lava Run, the bow range, the gun range.
 *
 * A separate module from lib/score.ts on purpose. That one owns a single 512x288 canvas drawn as
 * two columns for the dresser TV; sharing it would mean one style, one size and one redraw cadence
 * for two boards that are meant to look nothing alike.
 *
 * Nothing in lib/ imports a component, which is what keeps this acyclic: the marquee is bedroom
 * geometry showing arcade data, and the arcade posts to it, so both room chunks import this and
 * neither imports the other.
 */

export type ArcadeGame = "parkour" | "range" | "guns";
export const ARCADE_GAMES: ArcadeGame[] = ["parkour", "range", "guns"];

/** The Lava Run is the only best-TIME board left: lower wins, and the server sorts it ascending. Both
 *  ranges are best-SCORE boards like the hoops one. Getting this backwards would silently crown
 *  whoever was slowest, so it lives in one place that both the client and the API read — and it is
 *  what fmtValue reads to decide between printing "42.00s" and printing "420". */
export const LOWER_IS_BETTER: Record<ArcadeGame, boolean> = { parkour: true, range: false, guns: false };

/**
 * What the board calls each game. An id IS a Redis key, so the usual move is to leave it alone and
 * change only the sign — which is why the Lava Run's board is still called "parkour".
 *
 * The gun range is the exception, and worth writing down. It replaced surf in the same arm, but surf
 * was a best-TIME board and this is a best-SCORE one, so reusing "surf" would have left old run
 * times (tens of thousands of ms) sitting in a ZSET now sorted descending as points — every surfer
 * permanently top of the gun range. A new id was cheaper than a migration.
 */
export const GAME_LABEL: Record<ArcadeGame, string> = { parkour: "LAVA RUN", range: "BOW RANGE", guns: "GUN RANGE" };

export interface ArcadeRow {
  name: string;
  /** milliseconds for a time board, points for a score board */
  value: number;
}

/** Times are stored in ms so the ZSET can sort them; they are only ever shown as seconds. */
export const fmtValue = (game: ArcadeGame, v: number) => (LOWER_IS_BETTER[game] ? `${(v / 1000).toFixed(2)}s` : String(Math.round(v)));

type Boards = Record<ArcadeGame, ArcadeRow[]>;
const EMPTY_BOARDS: Boards = { parkour: [], range: [], guns: [] };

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
      // The result is on the board now, which is the earliest point a claim would be believed: two
      // of the rewards are won by finishing a game at all, and the server re-checks that board.
      checkArcadeFinish(game);
      lastLoad = 0;
      emit();
      void loadArcadeScores();
    })
    .catch(() => {
      /* offline: the local best still shows */
    });
};

// ---------- the marquee texture ----------
// Portrait, 480 x 640. The TV is a 16:9 landscape panel; this is a tall narrow cabinet marquee, and
// the canvas has to change shape with the mesh or the type just stretches. The extra height buys a
// top eight instead of a top five.
const CW = 480;
const CH = 640;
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
/** How long each game holds the screen. Long enough to read eight rows without hurrying. */
const PAGE_MS = 6000;
/** Rows shown per game. The API returns this many. */
export const ARCADE_TOP_N = 8;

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

  // title, stacked on two lines because the face is narrow now
  ctx.textAlign = "center";
  ctx.fillStyle = MAGENTA;
  ctx.font = `bold 52px ${MONO}`;
  ctx.fillText("ARCADE", CW / 2, 78);
  ctx.font = `bold 34px ${MONO}`;
  ctx.fillText("STATS", CW / 2, 118);

  ctx.fillStyle = CYAN;
  ctx.font = `bold 34px ${MONO}`;
  ctx.fillText(GAME_LABEL[game], CW / 2, 180);
  ctx.fillStyle = "#5b6674";
  ctx.font = `bold 17px ${MONO}`;
  ctx.fillText(LOWER_IS_BETTER[game] ? "BEST TIME" : "BEST SCORE", CW / 2, 208);

  ctx.fillStyle = "#241a33";
  ctx.fillRect(30, 226, CW - 60, 3);

  if (!rows.length) {
    ctx.textAlign = "center";
    ctx.fillStyle = "#5b6674";
    ctx.font = `bold 20px ${MONO}`;
    ctx.fillText(loaded ? "NO RUNS YET" : "LOADING…", CW / 2, 400);
    if (loaded) ctx.fillText("BE FIRST", CW / 2, 430);
  } else {
    ctx.font = `bold 23px ${MONO}`;
    rows.slice(0, ARCADE_TOP_N).forEach((r, i) => {
      const y = 270 + i * 40;
      ctx.textAlign = "left";
      ctx.fillStyle = i === 0 ? "#ffd166" : "#6c7684";
      ctx.fillText(String(i + 1), 30, y);
      ctx.fillStyle = i === 0 ? "#ffffff" : "#c3cbd6";
      // 11 characters is what fits beside a value at this width without the two colliding
      ctx.fillText(r.name.slice(0, 11), 60, y);
      ctx.textAlign = "right";
      ctx.fillStyle = i === 0 ? "#ffd166" : "#c3cbd6";
      ctx.fillText(fmtValue(game, r.value), CW - 30, y);
    });
  }

  // your own line, always, even when you are nowhere on the board
  ctx.fillStyle = "#241a33";
  ctx.fillRect(30, CH - 74, CW - 60, 3);
  ctx.textAlign = "left";
  ctx.fillStyle = CYAN;
  ctx.font = `bold 24px ${MONO}`;
  ctx.fillText("YOU", 30, CH - 34);
  ctx.textAlign = "right";
  ctx.fillStyle = best === undefined ? "#5b6674" : "#ffffff";
  ctx.fillText(best === undefined ? "—" : fmtValue(game, best), CW - 30, CH - 34);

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
