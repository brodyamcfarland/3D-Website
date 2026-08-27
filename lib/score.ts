import { useSyncExternalStore } from "react";
import { CanvasTexture, SRGBColorSpace } from "three";
import { getClientId } from "./clientId";
import { checkRank } from "./unlocks";

/** Leaderboard store (server ZSETs; see pages/api/scores.ts): basketball points and Weeny Jump bests.
 *  Both boards render side by side onto a canvas texture shown on the room's TV (Room.tsx). */

export interface ScoreRow {
  name: string;
  points: number;
}

let top: ScoreRow[] = [];
let weenyTop: ScoreRow[] = [];
let myPoints: number | null = null;
let myWeenyBest: number | null = null;
const listeners = new Set<() => void>();

// ---------- TV scoreboard texture (16:9, mapped onto the TV screen plane) ----------
const scoreCanvas = typeof document !== "undefined" ? document.createElement("canvas") : null;
if (scoreCanvas) {
  scoreCanvas.width = 512;
  scoreCanvas.height = 288;
}
export const scoreTexture = scoreCanvas ? new CanvasTexture(scoreCanvas) : null;
if (scoreTexture) scoreTexture.colorSpace = SRGBColorSpace;

/** One half of the TV: title + up to 7 rows + the viewer's own total in the footer. */
const drawBoard = (
  ctx: CanvasRenderingContext2D,
  x0: number,
  colW: number,
  H: number,
  title: string,
  accent: string,
  rows: ScoreRow[],
  mine: number | null,
  mineLabel: string,
  empty: string,
) => {
  ctx.fillStyle = accent;
  ctx.font = "800 21px Arial, sans-serif";
  ctx.textAlign = "left";
  ctx.fillText(title, x0 + 50, 32);
  if (rows.length === 0) {
    ctx.textAlign = "center";
    ctx.fillStyle = "#5b6674";
    ctx.font = "600 14px Arial, sans-serif";
    ctx.fillText(empty, x0 + colW / 2, H / 2 + 14, colW - 20);
  } else {
    rows.slice(0, 7).forEach((r, i) => {
      const y = 72 + i * 26;
      ctx.textAlign = "left";
      ctx.fillStyle = i === 0 ? "#ffd166" : "#8b95a3";
      ctx.font = "800 16px Arial, sans-serif";
      ctx.fillText(String(i + 1), x0 + 18, y);
      ctx.fillStyle = i === 0 ? "#ffffff" : "#d7dde5";
      ctx.font = `${i === 0 ? 800 : 600} 16px Arial, sans-serif`;
      ctx.fillText(r.name, x0 + 42, y, colW - 110);
      ctx.textAlign = "right";
      ctx.fillStyle = accent;
      ctx.font = "800 16px Arial, sans-serif";
      ctx.fillText(String(r.points), x0 + colW - 18, y);
    });
  }
  if (mine !== null && mine > 0) {
    ctx.textAlign = "right";
    ctx.font = "700 13px Arial, sans-serif";
    ctx.fillStyle = "#9aa2ad";
    ctx.fillText(`YOU: ${mine}${mineLabel}`, x0 + colW - 18, H - 10);
  }
};

const drawScoreboard = () => {
  const ctx = scoreCanvas?.getContext("2d");
  if (!ctx || !scoreCanvas || !scoreTexture) return;
  const W = scoreCanvas.width;
  const H = scoreCanvas.height;
  const COL = W / 2;
  ctx.fillStyle = "#050b14";
  ctx.fillRect(0, 0, W, H);
  // subtle flair: court arc under the hoopers, bun planks under the weenies
  ctx.strokeStyle = "#12233c";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(COL / 2, H + 60, 130, Math.PI, 2 * Math.PI);
  ctx.stroke();
  ctx.fillStyle = "#0e1a2c";
  for (const [px, py] of [[COL + 40, H - 34], [COL + 150, H - 58], [COL + 90, H - 88]] as const) {
    ctx.beginPath();
    ctx.roundRect(px, py, 52, 10, 5);
    ctx.fill();
  }
  // header bar with a centre divider
  ctx.fillStyle = "#0b1626";
  ctx.fillRect(0, 0, W, 46);
  ctx.strokeStyle = "#12233c";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(COL, 8);
  ctx.lineTo(COL, H - 8);
  ctx.stroke();
  // basketball icon
  ctx.fillStyle = "#ff8a3d";
  ctx.beginPath();
  ctx.arc(28, 23, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#050b14";
  ctx.beginPath();
  ctx.moveTo(16, 23);
  ctx.lineTo(40, 23);
  ctx.moveTo(28, 11);
  ctx.lineTo(28, 35);
  ctx.stroke();
  // weeny icon: a lil sausage in a bun
  ctx.fillStyle = "#e0a04c";
  ctx.beginPath();
  ctx.roundRect(COL + 14, 18, 28, 11, 5);
  ctx.fill();
  ctx.fillStyle = "#c1440e";
  ctx.beginPath();
  ctx.roundRect(COL + 12, 14, 32, 7, 3.5);
  ctx.fill();
  drawBoard(ctx, 0, COL, H, "TOP HOOPERS", "#4ec2e2", top, myPoints, " PTS", "make a basket to get on the board");
  drawBoard(ctx, COL, COL, H, "TOP WEENIES", "#ff8a3d", weenyTop, myWeenyBest, "", "play Weeny Jump on the phone");
  scoreTexture.needsUpdate = true;
};
drawScoreboard(); // initial (empty) frame so the TV never shows a blank map

const emit = () => {
  drawScoreboard();
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

let lastLoad = 0;
export const loadLeaderboard = async () => {
  if (Date.now() - lastLoad < 5000) return; // don't spam the API
  lastLoad = Date.now();
  try {
    const res = await fetch(`/api/scores?clientId=${getClientId()}`, { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as { top: ScoreRow[]; me: number | null; weenyTop?: ScoreRow[]; weenyMe?: number | null };
    top = data.top ?? [];
    weenyTop = data.weenyTop ?? [];
    myPoints = data.me;
    myWeenyBest = data.weenyMe ?? null;
    emit();
  } catch {
    /* offline / storage not configured — the board just stays empty */
  }
};

/** Called on every made basket: optimistic bump, then the server-confirmed total. */
export const recordBasket = () => {
  myPoints = (myPoints ?? 0) + 2; // matches POINTS_PER_BASKET server-side
  emit();
  void fetch("/api/scores", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ clientId: getClientId() }),
  })
    .then(async (res) => {
      if (!res.ok) return;
      const data = (await res.json()) as { points: number; rank?: number | null };
      myPoints = data.points;
      checkRank("hoops", data.rank); // top 3 all-time on the hoops board earns the jersey
      lastLoad = 0;
      emit();
      void loadLeaderboard();
    })
    .catch(() => {
      /* offline: the local count still shows */
    });
};

/** Called when a Weeny Jump run ends: submit only if it beats the server-known best (the server keeps the max anyway). */
export const recordWeenyScore = (score: number) => {
  if (!Number.isInteger(score) || score < 1 || score <= (myWeenyBest ?? 0)) return;
  myWeenyBest = score; // optimistic
  emit();
  void fetch("/api/scores", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ clientId: getClientId(), game: "weeny", score }),
  })
    .then(async (res) => {
      if (!res.ok) return;
      const data = (await res.json()) as { best: number; rank?: number | null };
      myWeenyBest = data.best;
      checkRank("weeny", data.rank); // top 3 all-time on the Weeny board earns the hat
      lastLoad = 0;
      emit();
      void loadLeaderboard();
    })
    .catch(() => {
      /* offline: the local best still shows */
    });
};

export const useTopScores = () => useSyncExternalStore(subscribe, () => top, () => top);
export const useMyPoints = () => useSyncExternalStore(subscribe, () => myPoints, () => myPoints);
