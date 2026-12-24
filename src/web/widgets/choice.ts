// The choice: a label and the current option in a box (look and numbers in theme.ts). A tap steps
// to the next option, the right mouse button lists them; the keyboard works through the commands.

import { areaSize, cell, u } from "./base.ts";
import type { Cell } from "./base.ts";
import { theme } from "./theme.ts";

const SVG = "http://www.w3.org/2000/svg";

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

export interface ChoiceView {
  id: string;
  label: string;
  options: string[];
  value: number;
  /** the cursor is on this choice */
  selected: boolean;
  /** false: the choice does not apply at the moment and is dimmed */
  active: boolean;
  title?: string;
  data?: Record<string, string | number>;
}

export interface ChoiceHandlers {
  /** a tap: the next option */
  next(): void;
  /** the right mouse button: the list of options */
  open(): void;
}

const shorten = (s: string, max: number): string => (max > 0 && s.length > max ? `${s.slice(0, max - 1)}…` : s);

export function choiceWidget(view: ChoiceView, on: ChoiceHandlers): Cell {
  const t = theme.choice;
  const c = cell(t.cols, t.rows, `choice${view.selected ? " sel" : ""}${view.active ? "" : " off"}`, { choice: view.id, ...view.data });
  c.el.title = view.title ?? `${view.label}: ${view.options[view.value] ?? ""}`;
  c.el.style.setProperty("--k-dimmed", String(t.dimmedOpacity));

  const { w, h: ah } = areaSize(t.cols, t.rows);
  const s = svg("svg", { class: "w-svg", viewBox: `0 0 ${w} ${ah}`, width: "100%", height: "100%" });
  s.style.width = u(w);
  s.style.height = u(ah);
  const lab = t.label;
  const labelRow = lab.size + lab.padding * 2;
  const label = svg("text", { x: w / 2, y: lab.padding + lab.size / 2, "text-anchor": "middle", "dominant-baseline": "central", "font-size": lab.size, "font-weight": lab.weight, fill: lab.colour });
  label.style.fontFamily = lab.font;
  label.textContent = view.label;
  const b = t.box;
  const top = labelRow + b.padding;
  s.append(label);
  s.append(svg("rect", { x: b.strokeWidth / 2, y: top, width: w - b.strokeWidth, height: b.height, rx: b.radius, fill: b.fill, stroke: b.stroke, "stroke-width": b.strokeWidth }));
  const value = svg("text", { class: "w-val", x: w / 2, y: top + b.height / 2, "text-anchor": "middle", "dominant-baseline": "central", "font-size": b.size, "font-weight": b.weight, fill: b.colour });
  value.style.fontFamily = b.font;
  value.textContent = shorten(view.options[view.value] ?? "", b.maxChars);
  s.append(value);
  c.area.append(s);

  c.el.addEventListener("click", () => on.next());
  c.el.addEventListener("contextmenu", (ev) => {
    ev.preventDefault();
    on.open();
  });
  return c;
}
