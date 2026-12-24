// The input slot: a dot with an icon for its type, and its name (look and numbers in theme.ts).
// Hollow and grey while nothing is connected, filled with the colour of the provider when it is.

import type { SlotType } from "../../ui/strip.ts";
import { areaSize, cell, doubleTap, u } from "./base.ts";
import type { Cell } from "./base.ts";
import { theme } from "./theme.ts";

const SVG = "http://www.w3.org/2000/svg";

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

/** The icons: a gate is a pulse, an event a spike, a pitch a note, every other value a sine wave. */
export type SlotKind = SlotType;

export interface SlotView {
  /** the name shown */
  name: string;
  /** what the slot is called in its module when that differs from the name shown (a row that was given a label) */
  id?: string;
  kind: SlotKind;
  /** the colour of the module that provides the input, or null when nothing is connected */
  colour: string | null;
  /** the colour of the name, when the output it is connected to carries a colour of its own (the lane of a Turing module): the lane stays recognisable */
  labelColour?: string | null;
  /** an output slot (drawn in the colour of its module, in connect mode) instead of an input */
  out?: boolean;
  /** the + slot at the end of the slots of a module with rows (Publish, Sequencer): a ring like the others with a plus, no name */
  add?: boolean;
  /** extra classes on the cell, for the page's own states */
  extra?: string;
  /** the cursor is on this slot */
  selected: boolean;
  /** this slot is the one being connected right now (it blinks) */
  active: boolean;
  title?: string;
  data?: Record<string, string | number>;
}

export interface SlotHandlers {
  /** a tap: puts the cursor on the slot and starts connect mode */
  tap(): void;
  /** a double tap: back to auto */
  reset(): void;
  /** the right mouse button: the menu */
  open(): void;
}

/** The icon of a kind, drawn in a 24 by 24 box. */
function icon(kind: SlotKind, stroke: number, colour: string): SVGGElement {
  const g = svg("g", { fill: "none", stroke: colour, "stroke-width": stroke, "stroke-linecap": "round", "stroke-linejoin": "round" });
  if (kind === "gate") g.append(svg("polyline", { points: "3,17 8,17 8,7 15,7 15,17 21,17" }));
  else if (kind === "event" || kind === "sysex" || kind === "midi") g.append(svg("polyline", { points: "3,18 11,18 11,5 13,5 13,18 21,18" }));
  else if (kind === "pitch") {
    g.append(svg("ellipse", { cx: 9, cy: 17.5, rx: 4, ry: 3, fill: colour, transform: "rotate(-20 9 17.5)" }));
    g.append(svg("path", { d: "M12.8 16.5 V4.5 C13.6 8 18.5 8.5 18.5 12.5" }));
  } else g.append(svg("path", { d: "M2.5 12 C5 3 9.5 3 12 12 C14.5 21 19 21 21.5 12" }));
  return g;
}

/** The plus of the + slot. */
function plus(stroke: number, colour: string): SVGGElement {
  const g = svg("g", { fill: "none", stroke: colour, "stroke-width": stroke, "stroke-linecap": "round" });
  g.append(svg("path", { d: "M12 4.5 V19.5 M4.5 12 H19.5" }));
  return g;
}

/** A small stand-alone icon of a type, for lists and buttons. */
export function slotIcon(kind: SlotKind, px = 14, colour = "currentColor"): SVGSVGElement {
  const el = svg("svg", { viewBox: "0 0 24 24", width: px, height: px, class: "w-icon" });
  el.append(icon(kind, 2.4, colour));
  return el;
}

const shorten = (s: string, max: number): string => (max > 0 && s.length > max ? `${s.slice(0, max - 1)}…` : s);

export function slotWidget(view: SlotView, on: SlotHandlers): Cell {
  const t = theme.slot;
  const connected = view.colour !== null;
  const c = cell(t.cols, t.rows, `sock ${view.out ? "out" : "in"}${view.add ? " add" : ""}${view.selected ? " sel" : ""}${connected ? " linked" : ""}${view.active ? " active" : ""}${view.extra ? ` ${view.extra}` : ""}`, { slot: view.id ?? view.name, ...view.data });
  if (view.title) c.el.title = view.title;

  const { w, h: ah } = areaSize(t.cols, t.rows);
  const lab = t.label;
  const labelRow = lab.size + lab.padding * 2;
  const dotRow = t.dot + t.dotPadding * 2;
  // the dot and, below or above it, the name; or the dot on the left and the name on its right
  let cx = w / 2;
  let cy: number;
  let labelY: number;
  if (lab.position === "right") {
    cx = t.dot / 2;
    cy = ah / 2;
    labelY = cy;
  } else if (lab.position === "above" && lab.show) {
    labelY = lab.padding + lab.size / 2;
    cy = labelRow + t.dotPadding + t.dot / 2;
  } else {
    cy = t.dotPadding + t.dot / 2;
    labelY = dotRow + lab.padding + lab.size / 2;
  }

  const s = svg("svg", { class: "w-svg", viewBox: `0 0 ${w} ${ah}`, width: "100%", height: "100%" });
  s.style.width = u(w);
  s.style.height = u(ah);
  const r = t.dot / 2 - t.ringWidth / 2;
  const dot = svg("g", { class: "w-dot" });
  const ring = svg("circle", { cx, cy, r, fill: view.colour ?? "none", stroke: view.colour ?? t.ringColour, "stroke-width": t.ringWidth });
  dot.append(ring);
  const size = t.dot * t.iconSize;
  const g = view.add ? plus((t.iconStroke * 24) / size, t.iconColour) : icon(view.kind, (t.iconStroke * 24) / size, connected ? t.iconOnFill : t.iconColour);
  g.setAttribute("transform", `translate(${cx - size / 2} ${cy - size / 2}) scale(${size / 24})`);
  dot.append(g);
  s.append(dot);

  if (lab.show && !view.add) {
    const text = svg("text", { x: lab.position === "right" ? cx + t.dot / 2 + 0.4 : cx, y: labelY, "text-anchor": lab.position === "right" ? "start" : "middle", "dominant-baseline": "central", "font-size": lab.size, "font-weight": lab.weight, fill: view.labelColour ?? lab.colour });
    text.style.fontFamily = lab.font;
    text.textContent = shorten(view.name, lab.maxChars);
    s.append(text);
  }
  c.area.append(s);

  c.el.addEventListener("click", () => {
    if (doubleTap(`slot:${view.data?.m ?? ""}:${view.id ?? view.name}`)) on.reset();
    else on.tap();
  });
  c.el.addEventListener("contextmenu", (ev) => {
    ev.preventDefault();
    on.open();
  });
  return c;
}
