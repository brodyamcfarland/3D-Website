import { useEffect, useMemo } from "react";
import { CanvasTexture, SRGBColorSpace } from "three";
import { loadStats, trackVisit, useStats } from "../lib/stats";
import { SiteStats } from "../lib/statsShared";

/**
 * "By the numbers" poster: every stat the site tracks, for everyone ever and for you.
 * Framed print in wall-local space (child of a <Wall>). Redraws its canvas whenever the stats store changes.
 */
/** tall print: nearly baseboard-to-crown (the wall is 60 high) */
const POSTER_H = 46;
const CW = 1024;
const CH = 2048;
const POSTER_W = (POSTER_H * CW) / CH; // ≈ 24.5, keeps the canvas pixels square

type Row = { label: string; site: (s: SiteStats) => number; mine?: string } | { section: string };

const c = (key: string) => (s: SiteStats) => s.counters[key] ?? 0;

const ROWS: Row[] = [
  { section: "Visitors" },
  { label: "Unique visitors", site: (s) => s.visitors },
  { label: "Visits", site: c("visits"), mine: "visits" },
  { label: "Characters created", site: (s) => s.characters },
  { label: "Hall of Famers", site: (s) => s.hallOfFamers },

  { section: "The Button" },
  { label: "Dave yo's pressed", site: (s) => s.easyPresses },
  { label: "People who pressed it", site: (s) => s.easyPeople },

  { section: "Hoops" },
  { label: "Shots taken", site: c("shots"), mine: "shots" },
  { label: "Baskets made", site: (s) => s.baskets },
  { label: "Hoopers on the board", site: (s) => s.hoopers },

  { section: "Whiteboard" },
  { label: "Strokes drawn, all time", site: c("strokes"), mine: "strokes" },
  { label: "Strokes on the board now", site: (s) => s.boardStrokes },

  { section: "The Phone" },
  { label: "Phones thrown", site: c("phoneThrows"), mine: "phoneThrows" },
  { label: "Email buttons pressed", site: c("emailClicks"), mine: "emailClicks" },
  { label: "Addresses copied", site: c("emailCopies"), mine: "emailCopies" },
  { label: "Weeny Jump runs", site: c("weenyGames"), mine: "weenyGames" },

  { section: "Quests" },
  { label: "Quests completed", site: c("quests"), mine: "quests" },
  { label: "Grab a drink", site: c("quest:drink"), mine: "quest:drink" },
  { label: "Pet Aria", site: c("quest:pet"), mine: "quest:pet" },
  { label: "Set the vibe", site: c("quest:vibe"), mine: "quest:vibe" },
  { label: "Draw on the whiteboard", site: c("quest:draw"), mine: "quest:draw" },
  { label: "Pull the fan chain", site: c("quest:fan"), mine: "quest:fan" },
  { label: "Make a basket", site: c("quest:basket"), mine: "quest:basket" },
  { label: "Raise the desk", site: c("quest:desk"), mine: "quest:desk" },
  { label: "Check the Hall of Fame", site: c("quest:hof"), mine: "quest:hof" },
  { label: "Go to sleep", site: c("quest:sleep"), mine: "quest:sleep" },

  { section: "Around the room" },
  { label: "Drinks drunk", site: c("drinks"), mine: "drinks" },
  { label: "Aria pets", site: c("pets"), mine: "pets" },
  { label: "Fan chain pulls", site: c("fanPulls"), mine: "fanPulls" },
  { label: "Desk lifts", site: c("deskLifts"), mine: "deskLifts" },
  { label: "Naps taken", site: c("sleeps"), mine: "sleeps" },
  { label: "Fridge opens", site: c("fridgeOpens"), mine: "fridgeOpens" },
  { label: "Closet opens", site: c("closetOpens"), mine: "closetOpens" },
  { label: "Vibe changes", site: c("moodSwitches"), mine: "moodSwitches" },
  { label: "Jumps", site: c("jumps"), mine: "jumps" },
];

/** flag a canvas texture for re-upload (kept outside the component so the hooks linter is happy) */
const touch = (t: CanvasTexture) => {
  t.needsUpdate = true;
};

const fmt = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n.toLocaleString());

const draw = (ctx: CanvasRenderingContext2D, site: SiteStats, mine: Record<string, number>, loaded: boolean) => {
  // paper
  ctx.fillStyle = "#121215";
  ctx.fillRect(0, 0, CW, CH);
  // subtle border
  ctx.strokeStyle = "#e8e6e1";
  ctx.lineWidth = 6;
  ctx.strokeRect(28, 28, CW - 56, CH - 56);
  ctx.lineWidth = 2;
  ctx.strokeRect(42, 42, CW - 84, CH - 84);

  // title block
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.font = "900 92px Impact, 'Arial Black', Arial, sans-serif";
  ctx.fillText("BY THE NUMBERS", CW / 2, 140);
  ctx.font = "600 30px Georgia, 'Times New Roman', serif";
  ctx.fillStyle = "#b9b5ad";
  ctx.fillText(loaded ? "everything that has ever happened in this room" : "counting… (stats load when online)", CW / 2, 186);

  // column headings
  const xLabel = 90;
  const xSite = CW - 250;
  const xMine = CW - 90;
  ctx.font = "700 24px Arial, sans-serif";
  ctx.fillStyle = "#b9b5ad";
  ctx.textAlign = "right";
  ctx.fillText("EVERYONE", xSite, 236);
  ctx.fillStyle = "#4ec2e2";
  ctx.fillText("YOU", xMine, 236);
  ctx.fillStyle = "#e8e6e1";
  ctx.fillRect(xLabel, 248, CW - xLabel - 90, 3);

  let y = 292;
  for (const row of ROWS) {
    if ("section" in row) {
      y += 14;
      ctx.textAlign = "left";
      ctx.fillStyle = "#ff5a5f";
      ctx.font = "900 26px Arial, sans-serif";
      ctx.fillText(row.section.toUpperCase(), xLabel, y);
      ctx.fillStyle = "#33333a";
      ctx.fillRect(xLabel, y + 10, CW - xLabel - 90, 2);
      y += 44;
      continue;
    }
    ctx.textAlign = "left";
    ctx.fillStyle = "#f2f0eb";
    ctx.font = "500 30px Georgia, 'Times New Roman', serif";
    ctx.fillText(row.label, xLabel, y);
    // dotted leader
    const lw = ctx.measureText(row.label).width;
    ctx.fillStyle = "#4a4a52";
    for (let x = xLabel + lw + 16; x < xSite - 150; x += 12) ctx.fillRect(x, y - 4, 3, 3);
    ctx.textAlign = "right";
    ctx.fillStyle = "#ffffff";
    ctx.font = "800 34px Arial, sans-serif";
    ctx.fillText(fmt(row.site(site)), xSite, y);
    ctx.fillStyle = "#4ec2e2";
    ctx.font = "700 26px Arial, sans-serif";
    ctx.fillText(row.mine ? fmt(mine[row.mine] ?? 0) : "–", xMine, y);
    y += 38;
  }

  ctx.textAlign = "center";
  ctx.fillStyle = "#8f8b84";
  ctx.font = "italic 22px Georgia, 'Times New Roman', serif";
  ctx.fillText("updated live · you count too", CW / 2, CH - 68);
};

const StatsPoster = ({ x, y = 0.5 }: { x: number; y?: number }) => {
  const { site, mine, loaded } = useStats();
  const canvas = useMemo(() => {
    if (typeof document === "undefined") return null;
    const el = document.createElement("canvas");
    el.width = CW;
    el.height = CH;
    return el;
  }, []);
  const tex = useMemo(() => {
    if (!canvas) return null;
    const t = new CanvasTexture(canvas);
    t.colorSpace = SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }, [canvas]);

  useEffect(() => {
    trackVisit();
    void loadStats(true);
    const id = setInterval(() => void loadStats(), 15_000); // throttled to 1/min inside once the first load succeeds
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const ctx = canvas?.getContext("2d");
    if (!ctx || !tex) return;
    draw(ctx, site, mine, loaded);
    touch(tex);
  }, [canvas, tex, site, mine, loaded]);

  if (!tex) return null;
  return (
    <group position={[x, y, 0.6]}>
      {/* thin black frame with a paper mat */}
      <mesh position={[0, 0, -0.1]}>
        <boxGeometry args={[POSTER_W + 2.4, POSTER_H + 2.4, 0.8]} />
        <meshStandardMaterial color="#d8d4cc" roughness={0.6} />
      </mesh>
      <mesh position={[0, 0, 0.32]}>
        <planeGeometry args={[POSTER_W, POSTER_H]} />
        <meshStandardMaterial map={tex} emissive="#ffffff" emissiveMap={tex} emissiveIntensity={0.35} roughness={0.85} />
      </mesh>
    </group>
  );
};

export default StatsPoster;
