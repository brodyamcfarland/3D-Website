import { useEffect, useMemo } from "react";
import { CanvasTexture, SRGBColorSpace } from "three";
import { loadStats, trackVisit, useStats } from "../lib/stats";
import { SiteStats } from "../lib/statsShared";

/**
 * "Room Stats" print: every counter the site keeps, site-wide and yours.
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
  { label: "Outfit changes", site: c("outfitChanges"), mine: "outfitChanges" },
  { label: "Cosmetics unlocked", site: c("unlocks"), mine: "unlocks" },
  { label: "Hall of Famers", site: (s) => s.hallOfFamers },

  { section: "Chat" },
  { label: "Messages sent", site: c("chats"), mine: "chats" },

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

const SANS = "'Helvetica Neue', Helvetica, Arial, sans-serif";
const ACCENT = "#4ec2e2"; // the "you" column, same cyan as the HUD
const RULE = "#2b2b33";
const ROW_H = 33;
const xLabel = 92;
const xSite = CW - 260;
const xMine = CW - 92;

/** Letter-spaced run of text, left-aligned from x. Returns its width — ctx.letterSpacing isn't
 *  supported everywhere, and the tracking is what keeps the headings from reading as shouting. */
const tracked = (ctx: CanvasRenderingContext2D, text: string, x: number, y: number, px: number) => {
  let cx = x;
  for (const ch of text) {
    ctx.fillText(ch, cx, y);
    cx += ctx.measureText(ch).width + px;
  }
  return cx - px - x;
};

const draw = (ctx: CanvasRenderingContext2D, site: SiteStats, mine: Record<string, number>, loaded: boolean) => {
  const bg = ctx.createLinearGradient(0, 0, 0, CH);
  bg.addColorStop(0, "#15151a");
  bg.addColorStop(1, "#0c0c0f");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, CW, CH);
  ctx.strokeStyle = RULE;
  ctx.lineWidth = 2;
  ctx.strokeRect(36, 36, CW - 72, CH - 72);

  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.fillStyle = "#ffffff";
  ctx.font = `900 74px ${SANS}`;
  tracked(ctx, "ROOM STATS", xLabel, 150, 7);
  ctx.fillStyle = "#ff5a5f";
  ctx.fillRect(xLabel, 174, 128, 5);

  // column headings
  ctx.font = `700 20px ${SANS}`;
  ctx.textAlign = "right";
  ctx.fillStyle = "#7d7d88";
  ctx.fillText("ALL", xSite, 172);
  ctx.fillStyle = loaded ? ACCENT : "#3d5c66"; // dim until the first load lands
  ctx.fillText("YOU", xMine, 172);
  ctx.fillStyle = RULE;
  ctx.fillRect(xLabel, 202, CW - xLabel - 92, 2);

  let y = 258;
  let band = 0;
  for (const row of ROWS) {
    if ("section" in row) {
      y += 24;
      ctx.textAlign = "left";
      ctx.font = `900 20px ${SANS}`;
      ctx.fillStyle = "#6c6c78";
      const w = tracked(ctx, row.section.toUpperCase(), xLabel, y, 4);
      // hairline running from the heading out to the margin
      ctx.fillStyle = "#26262e";
      ctx.fillRect(xLabel + w + 18, y - 7, CW - 92 - (xLabel + w + 18), 2);
      y += 36;
      band = 0;
      continue;
    }
    // faint banding instead of dotted leaders — the eye tracks the row without the clutter
    if (band++ % 2 === 0) {
      ctx.fillStyle = "rgba(255,255,255,0.022)";
      ctx.fillRect(xLabel - 18, y - 23, CW - xLabel - 92 + 36, ROW_H);
    }
    ctx.textAlign = "left";
    ctx.fillStyle = "#d6d6dd";
    ctx.font = `400 27px ${SANS}`;
    ctx.fillText(row.label, xLabel, y);
    ctx.textAlign = "right";
    ctx.fillStyle = "#ffffff";
    ctx.font = `700 29px ${SANS}`;
    ctx.fillText(fmt(row.site(site)), xSite, y);
    const m = row.mine ? mine[row.mine] ?? 0 : null;
    ctx.font = `700 25px ${SANS}`;
    ctx.fillStyle = m ? ACCENT : "#3a3a44"; // a zero stays quiet
    ctx.fillText(m === null ? "·" : fmt(m), xMine, y);
    y += ROW_H;
  }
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
