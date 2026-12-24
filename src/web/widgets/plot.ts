// A line curve in a black box like the display: a line through points (x in the units of the domain, y 0..1 from the bottom). One fine
// grey line stands in the middle (x = 0), across the whole height of the box. Colours and widths are in
// theme.ts, with room kept free round the drawing so that no stroke is cut off at the edge. The Quantizer shows its bell curve with it.

import { cell, u } from "./base.ts";
import type { Cell } from "./base.ts";
import { theme } from "./theme.ts";
import { h } from "../dom.ts";

export interface PlotView {
  id: string;
  /** how far the drawing reaches to each side of the middle (x = 0), in the units of x */
  half: number;
  /** the width and height in units of the zoom (`u`) */
  cols: number;
  rows: number;
  /** room to the left, right and above the drawing, in units of the zoom (`u`), on top of the margin: the curve keeps the same distance from the frame on these three sides (the bottom stays anchored) */
  pad?: number;
  /** the colour and width of the line, when not the theme's (a module's own display: the bright line of the Curve) */
  colour?: string;
  width?: number;
  /** a gap between the drawing and the frame, all round, in units of u, on top of the margin: the curve does not touch the frame (the Curve) */
  gap?: number;
  /** false: no line in the middle */
  centre?: boolean;
  /** a scope: faint dividing lines (set by the view), a cursor, and lines in the bright colour of the module (no middle line) */
  scope?: boolean;
  title?: string;
  data?: Record<string, string | number>;
}

/** A mark: a dot. On the middle line and green; if `offset` is set (not 0) it is red and stands that far (x) from the middle instead. */
export interface PlotMark {
  offset?: number;
}

export interface PlotCell extends Cell {
  /** the line through these points (x, y) is drawn; no points: no line */
  setPoints(points: readonly (readonly [number, number])[]): void;
  /** the marks, oldest first: only the latest few are shown, stacked from the bottom (a dot each: green in the middle, red where a note was moved to) */
  setMarks(marks: readonly PlotMark[]): void;
  /** a scope: the lines drawn now (each a run of points) and the older ones of the last sweep, which are fainter */
  setSegments(now: readonly (readonly (readonly [number, number])[])[], old: readonly (readonly (readonly [number, number])[])[]): void;
  /** a scope: the dividing lines at these places (0..1 of the width) */
  setDividers(at: readonly number[]): void;
  /** a scope: the cursor at x (in the units of x), or none */
  setCursor(x: number | null): void;
}

const NS = "http://www.w3.org/2000/svg";

function svgEl(name: string, attrs: Record<string, string>): SVGElement {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}

export function plotWidget(view: PlotView): PlotCell {
  const t = theme.display;
  const c = cell(view.cols, view.rows, "display plot", { display: view.id, ...(view.data ?? {}) });
  if (view.title) c.el.title = view.title;
  const box = h("div", { class: "d-box" });
  box.style.border = `${u(t.box.strokeWidth)} solid ${t.box.stroke}`;
  box.style.borderRadius = u(t.box.radius);
  box.style.background = t.box.fill;
  const inner = h("div", { class: "d-in" });
  // a scope fills the whole box: its lines reach the frame on every side
  inner.style.inset = "0";
  // the drawing area keeps a margin to the clipping edge of the box, so a stroke at the edge is whole
  const svg = svgEl("svg", { viewBox: `${-view.half} 0 ${2 * view.half} 100`, preserveAspectRatio: "none", class: "plot-svg" });
  // (an svg does not stretch between its insets: it gets its size and place explicitly)
  // the drawing area keeps a margin to the clipping edge of the box, so a stroke at the edge is whole: half of the line's width at least, and a gap when
  // the display asks for one (the Curve: its line lies a hair inside the frame)
  const lineWidth = view.width ?? t.curve.width;
  const margin = u(Math.max(t.curve.margin, lineWidth / 2) + (view.gap ?? 0));
  // a scope has no margin at the sides: its cursor and dividing lines are measured on the same width
  const padU = view.pad ? ` + ${view.pad} * var(--u)` : "";
  const side = view.scope ? "0px" : `calc(${margin}${padU})`;
  const sv = (svg as unknown as HTMLElement).style;
  sv.left = side;
  const top = `calc(${margin}${padU})`;
  sv.top = top;
  sv.width = `calc(100% - 2 * ${side})`;
  sv.height = `calc(100% - ${top} - ${margin})`;
  const stroke = (e: SVGElement, colour: string, width: number, opacity = 1): void => {
    const st = (e as unknown as HTMLElement).style;
    st.stroke = colour;
    st.strokeWidth = u(width);
    if (opacity !== 1) st.opacity = String(opacity);
  };
  const line = svgEl("path", { d: "", class: "plot-line" });
  stroke(line, view.colour ?? (view.scope ? t.curve.scope.colour : t.curve.colour), lineWidth);
  const oldLine = svgEl("path", { d: "", class: "plot-old" });
  stroke(oldLine, t.curve.scope.colour, t.curve.width, t.curve.scope.old);
  svg.append(oldLine, line);
  inner.append(svg);
  // the marks (the held notes) lie over the drawing area, on the same margin
  const marks = h("div", { class: "plot-marks" });
  marks.style.left = side;
  marks.style.top = top;
  marks.style.width = `calc(100% - 2 * ${side})`;
  marks.style.height = `calc(100% - ${top} - ${margin})`;
  inner.append(marks);
  // the line in the middle spans the whole height of the box (not only the drawing area)
  const centre = h("div", { class: "plot-centre" });
  centre.style.background = t.curve.centre.colour;
  centre.style.width = u(t.curve.centre.width);
  centre.style.opacity = String(t.curve.centre.opacity);
  box.append(inner);
  if (view.centre !== false && !view.scope) box.append(centre);
  // a scope: faint lines between its parts and a cursor, over the whole height like the middle line
  let cursor: HTMLElement | null = null;
  let dividers: HTMLElement | null = null;
  if (view.scope) {
    dividers = h("div", { class: "plot-dividers" });
    inner.append(dividers);
    cursor = h("div", { class: "plot-cursor" });
    cursor.style.background = t.curve.scope.cursor.colour;
    cursor.style.width = u(t.curve.scope.cursor.width);
    cursor.style.display = "none";
    inner.append(cursor);
  }
  c.area.append(box);

  const setPoints = (points: readonly (readonly [number, number])[]): void => {
    const d = points.map(([x, y], i) => `${i === 0 ? "M" : "L"} ${+x.toFixed(3)} ${+(100 - Math.max(0, Math.min(1, y)) * 100).toFixed(3)}`).join(" ");
    line.setAttribute("d", d);
  };
  const pathOf = (runs: readonly (readonly (readonly [number, number])[])[]): string =>
    runs.map((pts) => pts.map(([x, y], i) => `${i === 0 ? "M" : "L"} ${+x.toFixed(3)} ${+(100 - Math.max(0, Math.min(1, y)) * 100).toFixed(3)}`).join(" ")).join(" ");
  const setSegments: PlotCell["setSegments"] = (now, old) => {
    line.setAttribute("d", pathOf(now));
    oldLine.setAttribute("d", pathOf(old));
  };
  let shownDividers = "";
  const setDividers = (at: readonly number[]): void => {
    if (!dividers) return;
    const key = at.map((x) => x.toFixed(4)).join(",");
    if (key === shownDividers) return;
    shownDividers = key;
    dividers.replaceChildren();
    const d = t.curve.scope.dividers;
    for (const f of at) {
      const div = h("div", { class: "plot-divider" });
      div.style.left = `${f * 100}%`;
      div.style.background = d.colour;
      div.style.width = u(d.width);
      div.style.opacity = String(d.opacity);
      dividers.append(div);
    }
  };
  const setCursor = (x: number | null): void => {
    if (!cursor) return;
    cursor.style.display = x === null ? "none" : "";
    if (x !== null) cursor.style.left = `${((x + view.half) / (2 * view.half)) * 100}%`;
  };
  let shownMarks = "";
  const setMarks = (all: readonly PlotMark[]): void => {
    const list = all.slice(-t.curve.note.max);
    // nothing to redraw while the same notes are shown
    const key = list.map((m) => (m.offset ? String(m.offset) : ".")).join("|");
    if (key === shownMarks) return;
    shownMarks = key;
    marks.replaceChildren();
    list.forEach((m, i) => {
      // stacked from the bottom: the oldest note is the lowest
      const top = 100 - (14 + ((100 - 28) / Math.max(1, t.curve.note.max - 1)) * i);
      const dot = h("div", { class: m.offset ? "plot-dot moved" : "plot-dot" });
      dot.style.top = `${top}%`;
      dot.style.width = dot.style.height = u(t.curve.note.size);
      if (m.offset) {
        const x = Math.max(-view.half, Math.min(view.half, m.offset));
        dot.style.left = `${50 + (x / (2 * view.half)) * 100}%`;
        dot.style.background = t.curve.note.moved;
      } else {
        dot.style.background = t.curve.note.colour;
      }
      marks.append(dot);
    });
  };
  return Object.assign(c, { setPoints, setMarks, setSegments, setCursor, setDividers });
}
