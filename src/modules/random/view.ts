// random: its drawing. A scope of the values it makes: the width is at least 64 sixteenth notes and at least 2 cycles (see scopeWindow), drawn
// from left to right and jumping back to the left when it is full or when the Random is reset, so a repeat is seen as the same steps again.
// The line of the sweep before stays fainter to the right of the cursor until it is overwritten. (Web code.)

import { plotWidget } from "../../web/widgets/plot.ts";
import type { ModuleDisplay } from "../../web/moduleviews.ts";
import { theme } from "../../web/widgets/theme.ts";
import type { Module } from "../types.ts";
import type { TraceSeg } from "./runtime.ts";

type Pts = [number, number][];

/** The width of the scope in the units of the plot (it is drawn from -1.5 to 1.5, whatever the number of cycles in it). */
const WIDTH = 3;
/** More dividing lines than this (a cycle of one sixteenth) would only make the display grey: none are drawn. */
const MAX_DIVIDERS = 16;

/** What the live path shows of a Random: its value, where it is in its cycle, the range, and the trace of the scope. */
interface RandomView {
  value: number;
  k: number;
  phase: number;
  low: number;
  high: number;
  cycle: number;
  window: number;
  pos: number;
  cur: TraceSeg[];
  old: TraceSeg[];
}

export function randomDisplay(mi: number, m: Module, id: string): ModuleDisplay {
  const unit = theme.grid.unit;
  const w = plotWidget({
    id,
    half: WIDTH / 2,
    cols: 6 * unit.w,
    rows: 2 * unit.h,
    scope: true,
    title: `${m.title}: the values it makes (low at the bottom, high at the top), at least 64/16 or 2 cycles across; the line is drawn from left to right and starts again on the left`,
    data: { m: mi },
  });
  return {
    el: w.el,
    set: () => undefined,
    scope: (state) => {
      const v = state as RandomView | undefined;
      if (!v || !(v.window > 0)) return;
      const x = (t: number): number => (t / v.window) * WIDTH - WIDTH / 2;
      const y = (value: number): number => (v.high > v.low ? (value - v.low) / (v.high - v.low) : 0.5);
      // this sweep up to the cursor: each cycle a step, joined to the one before by a vertical edge
      const now: Pts[] = [];
      let before: number | undefined;
      const run: Pts = [];
      for (const s of v.cur) {
        if (s.to <= s.from && s !== v.cur[v.cur.length - 1]) continue;
        if (before !== undefined) run.push([x(s.from), before]);
        run.push([x(s.from), y(s.value)], [x(s.to), y(s.value)]);
        before = y(s.value);
      }
      if (run.length > 0) now.push(run);
      // what was drawn in the sweep before is still there to the right of the cursor, fainter, drawn like this sweep: the cycles are steps
      // joined by vertical edges
      const old: Pts[] = [];
      let oldRun: Pts = [];
      let oldBefore: number | undefined;
      for (const s of v.old) {
        const from = Math.max(s.from, v.pos);
        if (s.to <= from) continue;
        if (oldBefore !== undefined) oldRun.push([x(from), oldBefore]);
        oldRun.push([x(from), y(s.value)], [x(s.to), y(s.value)]);
        oldBefore = y(s.value);
      }
      if (oldRun.length > 0) old.push(oldRun);
      w.setSegments(now, old);
      w.setCursor(x(v.pos));
      // a line between the cycles, as long as there are not too many
      const n = Math.round(v.window / v.cycle);
      w.setDividers(n <= MAX_DIVIDERS ? Array.from({ length: Math.max(0, Math.ceil(v.window / v.cycle) - 1) }, (_, i) => ((i + 1) * v.cycle) / v.window) : []);
      w.el.dataset.window = String(v.window);
      w.el.dataset.steps = String(v.cur.length);
    },
  };
}

/** What the Random makes is shown by its scope. */
export function randomActivity(state: unknown, displays: ModuleDisplay[]): void {
  for (const d of displays) d.scope?.(state);
}
