import { useEffect, useRef } from "react";
import { recordWeenyScore } from "../lib/score";
import { playSfx } from "../lib/sfx";
import { bump } from "../lib/stats";

/**
 * Weeny Jump — a doodle-jump clone starring a wiener dog, playable inside the phone.
 * Fixed 320x520 logical canvas scaled by CSS; all state lives in refs (no re-renders).
 * Desktop: arrows / A-D. Touch: hold the left or right half of the screen.
 */

const W = 320;
const H = 520;
const G = 1500; // px/s^2
const JUMP_V = 640;
const SPRING_V = 1040;
const MOVE = 2200; // horizontal accel
const MAX_VX = 270;
const DOG_W = 44;
const DOG_H = 24;
const PLAT_W = 58;
const PLAT_H = 12;
const BEST_KEY = "weenyjump:best";

interface Plat {
  x: number;
  y: number;
  spring: boolean;
}

const drawDog = (ctx: CanvasRenderingContext2D, dir: number, vy: number) => {
  ctx.save();
  ctx.scale(dir, 1);
  ctx.rotate(Math.max(-0.18, Math.min(0.18, -vy / 4000)) * dir);
  const body = "#b5651d";
  const dark = "#8a4a12";
  // tail
  ctx.strokeStyle = dark;
  ctx.lineWidth = 4;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(-DOG_W / 2 + 2, -4);
  ctx.quadraticCurveTo(-DOG_W / 2 - 8, -14, -DOG_W / 2 - 4, -16);
  ctx.stroke();
  // legs
  ctx.fillStyle = dark;
  for (const lx of [-14, -6, 6, 13]) ctx.fillRect(lx, 6, 5, 8);
  // sausage body
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.roundRect(-DOG_W / 2, -8, DOG_W, 16, 8);
  ctx.fill();
  // head
  ctx.beginPath();
  ctx.arc(DOG_W / 2 - 2, -8, 9, 0, Math.PI * 2);
  ctx.fill();
  // snout + nose
  ctx.fillStyle = "#c97a33";
  ctx.beginPath();
  ctx.roundRect(DOG_W / 2 + 3, -8, 10, 7, 3);
  ctx.fill();
  ctx.fillStyle = "#26160c";
  ctx.beginPath();
  ctx.arc(DOG_W / 2 + 13, -5.5, 2.4, 0, Math.PI * 2);
  ctx.fill();
  // floppy ear
  ctx.fillStyle = "#6f3a0e";
  ctx.beginPath();
  ctx.roundRect(DOG_W / 2 - 8, -13, 7, 14, 3.5);
  ctx.fill();
  // eye
  ctx.fillStyle = "#1b1008";
  ctx.beginPath();
  ctx.arc(DOG_W / 2, -11, 1.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
};

const WeenyJump = () => {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = canvas.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;

    let best = 0;
    try {
      best = Number(localStorage.getItem(BEST_KEY)) || 0;
    } catch {
      /* private mode */
    }

    const s = {
      phase: "ready" as "ready" | "play" | "dead",
      x: W / 2,
      y: H - 60,
      vx: 0,
      vy: 0,
      dir: 1,
      cam: 0, // world y of the canvas top
      score: 0,
      plats: [] as Plat[],
      left: false,
      right: false,
      topY: 0, // highest platform generated so far
    };

    const spawnRow = (y: number) => s.plats.push({ x: 10 + Math.random() * (W - PLAT_W - 20), y, spring: Math.random() < 0.08 });

    const reset = () => {
      s.plats = [{ x: W / 2 - PLAT_W / 2, y: H - 30, spring: false }];
      s.topY = H - 30;
      while (s.topY > -H) {
        s.topY -= 48 + Math.random() * 26;
        spawnRow(s.topY);
      }
      s.x = W / 2;
      s.y = H - 30 - DOG_H / 2;
      s.vx = 0;
      s.vy = -JUMP_V;
      s.cam = 0;
      s.score = 0;
    };

    const start = () => {
      reset();
      s.phase = "play";
      bump("weenyGames");
    };

    // input
    const key = (e: KeyboardEvent, down: boolean) => {
      if (["ArrowLeft", "KeyA"].includes(e.code)) s.left = down;
      if (["ArrowRight", "KeyD"].includes(e.code)) s.right = down;
      if (down && ["Space", "Enter"].includes(e.code) && s.phase !== "play") start();
      if (["ArrowLeft", "ArrowRight", "Space"].includes(e.code)) e.stopPropagation();
    };
    const kd = (e: KeyboardEvent) => key(e, true);
    const ku = (e: KeyboardEvent) => key(e, false);
    const point = (e: PointerEvent, down: boolean) => {
      e.preventDefault();
      if (down && s.phase !== "play") {
        start();
        return;
      }
      const r = cv.getBoundingClientRect();
      const lx = ((e.clientX - r.left) / r.width) * W;
      s.left = down && lx < W / 2;
      s.right = down && lx >= W / 2;
    };
    const pd = (e: PointerEvent) => point(e, true);
    const pu = (e: PointerEvent) => point(e, false);
    window.addEventListener("keydown", kd, true); // capture: keep arrows from also steering the player
    window.addEventListener("keyup", ku, true);
    cv.addEventListener("pointerdown", pd);
    cv.addEventListener("pointerup", pu);
    cv.addEventListener("pointercancel", pu);

    let raf = 0;
    let last = performance.now();
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.033, (now - last) / 1000);
      last = now;

      if (s.phase === "play") {
        const steer = (s.right ? 1 : 0) - (s.left ? 1 : 0);
        s.vx += steer * MOVE * dt;
        if (!steer) s.vx *= Math.exp(-6 * dt);
        s.vx = Math.max(-MAX_VX, Math.min(MAX_VX, s.vx));
        if (steer) s.dir = steer;
        s.vy += G * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        if (s.x < -DOG_W / 2) s.x += W + DOG_W; // wrap
        if (s.x > W + DOG_W / 2) s.x -= W + DOG_W;
        // land only while falling, feet near the platform top
        if (s.vy > 0)
          for (const p of s.plats) {
            const feet = s.y + DOG_H / 2;
            if (s.x > p.x - 6 && s.x < p.x + PLAT_W + 6 && feet > p.y && feet < p.y + PLAT_H + s.vy * dt + 2) {
              s.vy = -(p.spring ? SPRING_V : JUMP_V);
              playSfx("bounce", { volume: p.spring ? 0.3 : 0.14, rate: p.spring ? 2 : 1.6 });
              break;
            }
          }
        // camera follows upward only
        const target = s.y - H * 0.42;
        if (target < s.cam) s.cam = target;
        s.score = Math.max(s.score, Math.round(-s.cam / 10));
        // recycle platforms
        s.plats = s.plats.filter((p) => p.y < s.cam + H + 30);
        while (s.topY > s.cam - 60) {
          s.topY -= 48 + Math.random() * 26;
          spawnRow(s.topY);
        }
        if (s.y > s.cam + H + 40) {
          s.phase = "dead";
          playSfx("fart", { volume: 0.3, rate: 1.2 });
          recordWeenyScore(s.score); // Top Weenies board on the TV (server keeps the max)
          if (s.score > best) {
            best = s.score;
            try {
              localStorage.setItem(BEST_KEY, String(best));
            } catch {
              /* ignore */
            }
          }
        }
      }

      // ---------- draw ----------
      const skyShift = Math.min(1, -s.cam / 6000); // fades toward space as you climb
      ctx.fillStyle = `rgb(${Math.round(146 - 130 * skyShift)}, ${Math.round(196 - 170 * skyShift)}, ${Math.round(230 - 180 * skyShift)})`;
      ctx.fillRect(0, 0, W, H);
      // drifting clouds (parallax on camera)
      ctx.fillStyle = "rgba(255,255,255,0.5)";
      for (let i = 0; i < 5; i++) {
        const cy = (((i * 977 + s.cam * 0.4) % (H + 80)) + H + 80) % (H + 80);
        ctx.beginPath();
        ctx.ellipse(((i * 137) % W) + 20, H - cy, 34, 12, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      for (const p of s.plats) {
        const py = p.y - s.cam;
        // hot-dog bun plank
        ctx.fillStyle = "#e0a04c";
        ctx.beginPath();
        ctx.roundRect(p.x, py, PLAT_W, PLAT_H, 6);
        ctx.fill();
        ctx.fillStyle = "#f6cf8a";
        ctx.beginPath();
        ctx.roundRect(p.x + 3, py + 2, PLAT_W - 6, 4, 3);
        ctx.fill();
        if (p.spring) {
          ctx.fillStyle = "#e11d48";
          ctx.beginPath();
          ctx.roundRect(p.x + PLAT_W / 2 - 7, py - 7, 14, 7, 3);
          ctx.fill();
        }
      }
      ctx.save();
      ctx.translate(s.x, s.y - s.cam);
      drawDog(ctx, s.dir, s.vy);
      ctx.restore();
      // score
      ctx.fillStyle = "rgba(0,0,0,0.55)";
      ctx.font = "700 20px 'Segoe UI', system-ui, sans-serif";
      ctx.textAlign = "left";
      if (s.phase !== "ready") ctx.fillText(String(s.score), 12, 28);

      if (s.phase !== "play") {
        ctx.fillStyle = "rgba(10,12,24,0.55)";
        ctx.fillRect(0, 0, W, H);
        ctx.textAlign = "center";
        ctx.fillStyle = "#fff";
        ctx.font = "800 34px 'Segoe UI', system-ui, sans-serif";
        ctx.fillText("Weeny Jump", W / 2, H / 2 - 70);
        ctx.save();
        ctx.translate(W / 2, H / 2 - 20);
        ctx.scale(1.4, 1.4);
        drawDog(ctx, 1, 0);
        ctx.restore();
        ctx.font = "600 17px 'Segoe UI', system-ui, sans-serif";
        if (s.phase === "dead") ctx.fillText(`score ${s.score} · best ${best}`, W / 2, H / 2 + 30);
        else if (best) ctx.fillText(`best ${best}`, W / 2, H / 2 + 30);
        ctx.fillStyle = "rgba(255,255,255,0.75)";
        ctx.font = "500 15px 'Segoe UI', system-ui, sans-serif";
        ctx.fillText("tap or press space to play", W / 2, H / 2 + 60);
        ctx.fillText("hold a side (or ← →) to steer", W / 2, H / 2 + 84);
      }
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", kd, true);
      window.removeEventListener("keyup", ku, true);
      cv.removeEventListener("pointerdown", pd);
      cv.removeEventListener("pointerup", pu);
      cv.removeEventListener("pointercancel", pu);
    };
  }, []);

  return <canvas ref={canvas} width={W} height={H} className="h-full w-full touch-none select-none" />;
};

export default WeenyJump;
