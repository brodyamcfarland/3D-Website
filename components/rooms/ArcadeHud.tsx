import { useEffect, useRef } from "react";
import { elapsed, points, roundLeft, useRun } from "../../lib/arcadeRun";
import { fmtValue, LOWER_IS_BETTER } from "../../lib/arcadeScore";

/**
 * The arcade's own HUD layer: a clock, a score, and what happened when the run ended.
 *
 * The live numbers are written straight into DOM nodes from a requestAnimationFrame loop rather
 * than held in React state. A running timer in state re-renders the overlay sixty times a second,
 * and on a phone that shows up as dropped frames in the very game the timer is measuring. Only the
 * run's state — idle, running, done, failed — goes through React, and that changes twice a minute.
 *
 * rAF rather than useFrame: this is a DOM overlay outside the Canvas, so there is no R3F render
 * loop here to hook into.
 *
 * Lives in the arcade's chunk, mounted through RoomDef.Hud, so the bedroom never downloads it.
 */
const ArcadeHud = () => {
  const run = useRun();
  const clock = useRef<HTMLSpanElement>(null);
  const score = useRef<HTMLSpanElement>(null);

  const race = run.game ? LOWER_IS_BETTER[run.game] : true;

  useEffect(() => {
    if (run.state !== "running") return;
    let raf = 0;
    const tick = () => {
      // a race counts up from zero; a round counts down to nothing
      if (clock.current) clock.current.textContent = ((race ? elapsed() : roundLeft()) / 1000).toFixed(race ? 2 : 1);
      if (score.current) score.current.textContent = String(points());
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [run.state, race]);

  if (run.state === "idle" || !run.game) return null;

  const card = "rounded-2xl border border-white/10 bg-black/70 shadow-lg shadow-black/40 backdrop-blur-md";

  return (
    <div className="pointer-events-none absolute left-1/2 top-20 z-20 -translate-x-1/2 text-center md:top-24">
      {run.state === "running" && (
        <div className={`flex items-center gap-5 px-5 py-2 ${card}`}>
          <p className="font-mono text-3xl font-bold tabular-nums tracking-tight text-[#48f0ff] md:text-4xl">
            <span ref={clock}>0.00</span>
            <span className="text-lg text-[#48f0ff]/60 md:text-xl">s</span>
          </p>
          {!race && (
            <p className="border-l border-white/15 pl-5 font-mono text-3xl font-bold tabular-nums text-[#7cff6a] md:text-4xl">
              <span ref={score}>0</span>
            </p>
          )}
        </div>
      )}

      {run.state === "done" && run.result !== null && (
        <div className={`border-[#7cff6a]/50 px-6 py-3 ${card}`}>
          <p className="text-xs uppercase tracking-widest text-[#7cff6a]">{run.beatBest ? "New personal best" : race ? "Finished" : "Round over"}</p>
          <p className="font-mono text-3xl font-bold tabular-nums text-white md:text-4xl">{fmtValue(run.game, run.result)}</p>
          <p className="mt-1 text-xs text-gray-400">{race ? "Back to the pad to go again" : "Press the green button to go again"}</p>
        </div>
      )}

      {run.state === "failed" && (
        <div className={`border-[#ff5a1e]/50 px-6 py-3 ${card}`}>
          <p className="text-lg font-bold tracking-wide text-[#ff5a1e]">Wiped out</p>
          <p className="mt-0.5 text-xs text-gray-400">Back to the pad to try again</p>
        </div>
      )}
    </div>
  );
};

export default ArcadeHud;
