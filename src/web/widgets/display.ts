// The display: a black box that shows a level as a bar growing from the bottom, with horizontal lines for
// levels (the minimum in red and the maximum in green on a Fader). The bar is moved live without a
// redraw of the strip (look and numbers in theme.ts).

import { cell, u } from "./base.ts";
import type { Cell } from "./base.ts";
import { theme } from "./theme.ts";
import { h } from "../dom.ts";

export interface DisplayLine {
  /** where the line is, 0 (bottom) .. 1 (top) */
  at: number;
  colour: string;
  title?: string;
}

export interface DisplayView {
  id: string;
  /** the level of the bar, 0..1 */
  value: number;
  lines: DisplayLine[];
  title?: string;
  /** half height, the bar grows from the left and the lines are vertical */
  horizontal?: boolean;
  data?: Record<string, string | number>;
}

export interface DisplayCell extends Cell {
  /** move the bar (and the lines) without redrawing anything else */
  set(value: number, lines?: number[]): void;
}

const frac = (x: number): string => `${Math.max(0, Math.min(1, x)) * 100}%`;

export function displayWidget(view: DisplayView): DisplayCell {
  const t = theme.display;
  const horizontal = !!view.horizontal;
  const c = cell(t.cols, horizontal ? t.rowsHorizontal : t.rows, `display${horizontal ? " horizontal" : ""}`, { display: view.id, ...view.data });
  if (view.title) c.el.title = view.title;
  const box = h("div", { class: "d-box" });
  box.style.border = `${u(t.box.strokeWidth)} solid ${t.box.stroke}`;
  box.style.borderRadius = u(t.box.radius);
  box.style.background = t.box.fill;
  const inner = h("div", { class: "d-in" });
  inner.style.inset = u(t.box.padding);
  const bar = h("div", { class: "d-bar" });
  bar.style.background = t.bar.colour;
  bar.style.opacity = String(t.bar.opacity);
  const grow = horizontal ? "width" : "height";
  bar.style[grow] = frac(view.value);
  inner.append(bar);
  // a line stands on its value with its own width inside the box: at the end (1) it must not leave the box and be clipped
  const place = (x: number): string => {
    const f = Math.max(0, Math.min(1, x));
    return `calc(${f * 100}% - ${f} * var(--u) * ${t.line.width})`;
  };
  // the lines stand over the whole width of the box (up to the frame), as thin as the frame; vertically they keep the places of the bar
  const over = h("div", { class: "d-lines" });
  over.style[horizontal ? "left" : "top"] = u(t.box.padding);
  over.style[horizontal ? "right" : "bottom"] = u(t.box.padding);
  const lines = view.lines.map((l) => {
    const el = h("div", { class: "d-line", title: l.title ?? "" });
    el.style.background = l.colour;
    el.style[horizontal ? "width" : "height"] = u(t.line.width);
    el.style[horizontal ? "left" : "bottom"] = place(l.at);
    over.append(el);
    return el;
  });
  box.append(inner, over);
  c.area.append(box);
  return Object.assign(c, {
    set: (value: number, at?: number[]) => {
      bar.style[grow] = frac(value);
      if (at) at.forEach((x, i) => lines[i] && (lines[i].style[horizontal ? "left" : "bottom"] = place(x)));
    },
  });
}
