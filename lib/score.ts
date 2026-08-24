import { useSyncExternalStore } from "react";
import { CanvasTexture, SRGBColorSpace } from "three";
import { getClientId } from "./clientId";

/** Basketball leaderboard store (server ZSET; see pages/api/scores.ts).
 *  The scoreboard renders onto a canvas texture shown on the room's TV (Room.tsx). */

export interface ScoreRow {
  name: string;
  points: number;
}

let top: ScoreRow[] = [];
let myPoints: number | null = null;
const listeners = new Set<() => void>();

// ---------- TV scoreboard texture (16:9, mapped onto the TV screen plane) ----------
const scoreCanvas = typeof document !== "undefined" ? document.createElement("canvas") : null;
if (scoreCanvas) {
  scoreCanvas.width = 512;
  scoreCanvas.height = 288;
}
export const scoreTexture = scoreCanvas ? new CanvasTexture(scoreCanvas) : null;
if (scoreTexture) scoreTexture.colorSpace = SRGBColorSpace;

const drawScoreboard = () => {
  const ctx = scoreCanvas?.getContext("2d");
  if (!ctx || !scoreCanvas || !scoreTexture) return;
  const W = scoreCanvas.width;
  const H = scoreCanvas.height;
  // screen background + subtle court-line flair
  ctx.fillStyle = "#050b14";
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "#12233c";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(W / 2, H + 60, 150, Math.PI, 2 * Math.PI);
  ctx.stroke();
  // header bar
  ctx.fillStyle = "#0b1626";
  ctx.fillRect(0, 0, W, 46);
  ctx.fillStyle = "#ff8a3d";
  ctx.beginPath();
  ctx.arc(30, 23, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#050b14";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(18, 23);
  ctx.lineTo(42, 23);
  ctx.moveTo(30, 11);
  ctx.lineTo(30, 35);
  ctx.stroke();
  ctx.fillStyle = "#4ec2e2";
  ctx.font = '800 24px Arial, sans-serif';
  ctx.textAlign = "left";
  ctx.fillText("TOP HOOPERS", 52, 32);
  if (myPoints !== null && myPoints > 0) {
    ctx.textAlign = "right";
    ctx.font = '700 16px Arial, sans-serif';
    ctx.fillStyle = "#9aa2ad";
    ctx.fillText(`YOU: ${myPoints} PTS`, W - 16, 30);
  }
  // rows
  if (top.length === 0) {
    ctx.textAlign = "center";
    ctx.fillStyle = "#5b6674";
    ctx.font = '600 20px Arial, sans-serif';
    ctx.fillText("make a basket to get on the board", W / 2, H / 2 + 20);
  } else {
    const rows = top.slice(0, 8);
    rows.forEach((r, i) => {
      const y = 76 + i * 27;
      ctx.textAlign = "left";
      ctx.fillStyle = i === 0 ? "#ffd166" : "#8b95a3";
      ctx.font = '800 18px Arial, sans-serif';
      ctx.fillText(String(i + 1), 24, y);
      ctx.fillStyle = i === 0 ? "#ffffff" : "#d7dde5";
      ctx.font = `${i === 0 ? 800 : 600} 18px Arial, sans-serif`;
      ctx.fillText(r.name, 52, y, 330);
      ctx.textAlign = "right";
      ctx.fillStyle = "#ff8a3d";
      ctx.font = '800 18px Arial, sans-serif';
      ctx.fillText(String(r.points), W - 24, y);
    });
  }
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
    const data = (await res.json()) as { top: ScoreRow[]; me: number | null };
    top = data.top ?? [];
    myPoints = data.me;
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
      const data = (await res.json()) as { points: number };
      myPoints = data.points;
      lastLoad = 0;
      emit();
      void loadLeaderboard();
    })
    .catch(() => {
      /* offline: the local count still shows */
    });
};

export const useTopScores = () => useSyncExternalStore(subscribe, () => top, () => top);
export const useMyPoints = () => useSyncExternalStore(subscribe, () => myPoints, () => myPoints);
