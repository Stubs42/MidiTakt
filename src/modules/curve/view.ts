// curve: its drawing (web code): the curve of the knob in a black box like the display, what comes in across against what comes out up — a square box, the
// shape of the velocity curve of the Drums module, in the bright colour of the module (theme.display.curve.bright). (Web code.)

import { plotWidget } from "../../web/widgets/plot.ts";
import type { ModuleDisplay } from "../../web/moduleviews.ts";
import { theme } from "../../web/widgets/theme.ts";
import type { Module } from "../types.ts";
import { CURVE_DEF, curvePoints } from "./core.ts";
import type { CurveViewState } from "./live.ts";

const knob = (m: Module): number => m.knobs.find((k) => k.id === "curve")?.value ?? CURVE_DEF;

/** The display of the curve: a square box of 2 columns of the grid (the height is the same in units, so it is as high as it is wide). */
export function curveDisplay(mi: number, m: Module, id: string): ModuleDisplay {
  const unit = theme.grid.unit;
  // as wide as two columns of the grid, and as high: a square, in which a straight line runs at 45 degrees
  const side = 2 * unit.w;
  const w = plotWidget({
    id,
    // what comes in runs from 0 to 1 across; the x of the plot runs from -1 to 1 (0 in the middle of the box)
    half: 1,
    cols: side,
    rows: side,
    // no line in the middle either: at 50 % the curve itself is the straight line
    centre: false,
    // in the bright colour of the module and 2 pixels wide, as the curve of the velocity display of the Drums module — not the dimmed line of a curve
    // that lies over a busy module (the Quantizer's bell curve): this box holds nothing but the curve, and it lies a hair inside the frame
    colour: theme.display.curve.bright.colour,
    width: theme.display.curve.bright.width,
    gap: theme.display.curve.bright.gap,
    title: `${m.title}: what comes in (across) against what comes out (up); straight at 50 %`,
    data: { m: mi },
  });
  const draw = (percent: number): void => {
    w.setPoints(curvePoints(percent).map(([x, y]) => [2 * x - 1, y] as const));
    w.el.dataset.curve = String(Math.round(percent));
  };
  draw(knob(m));
  return {
    el: w.el,
    set: () => undefined,
    curve: (percent: number) => draw(percent),
  };
}

/** A knob is being dragged: the curve follows it at once. */
export function curvePreview(m: Module, displays: ModuleDisplay[]): void {
  for (const d of displays) d.curve?.(knob(m));
}

/** What the module works with now (from the live path): the curve in use, also when a cable turns the knob. */
export function curveActivity(state: unknown, displays: ModuleDisplay[]): void {
  const st = state as CurveViewState | undefined;
  if (!st) return;
  for (const d of displays) d.curve?.(st.percent);
}
