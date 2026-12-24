import type { Knob } from "../../modules/types.ts";
// The rail of a fader (lifted out of the Crossfader's fader): a track a drag sets, a grip on it, thin lines across the frame at fixed values (the 0 dB mark of a Mix
// rail, at 100) and one brighter line for the ghost of a memory slot. The lines go from border to border of the frame, as the middle line of a Crossfader, and lie behind the rail
// and the grip. A drag is the module's: `drag` sets the value while it moves and says when it is let go (one undo step). A fader stands up (`axis` "v", the default, as a level's
// rail) or lies down ("h": the pan of a channel, 0 at the left, the grey middle line at its centre).
//
// A fader stands for a knob of its module (a Mix channel's level or pan), so it is worked as a knob is: a double click gives it its default back (the next one of its list, the
// module may say which), and while it is dragged a tip beside the pointer says the value (the Mix's `0` .. `127`, or `100:0` .. `0:100` for a pan).

import { cell, DOUBLE_TAP_MS, forgetTap } from "./base.ts";
import { theme } from "./theme.ts";
import { h } from "../dom.ts";
import { isHeld } from "../keys.ts";
import { scaleText } from "./knob.ts";
import { scaleMeter } from "./scale-meter.ts";
import type { Cell } from "./base.ts";

/** A line across the rail at a fixed value (drawn under the ghost's line). */
export interface FaderMark {
  at: number;
  colour: string;
  /** the thickness in pixels (1 by default) */
  width?: number;
}

export interface FaderView {
  id: string;
  min: number;
  max: number;
  value: number;
  /** the fixed marks on the rail (a Mix: the 0 dB line at 100, or the centre of a pan) */
  marks?: FaderMark[];
  /** where the line of the ghost is (a memory slot's level; null: none) */
  marker?: number | null;
  /** the grip is filled while the channel is heard */
  filled?: boolean;
  /** "v" (the default): bottom to top; "h": left to right */
  axis?: "v" | "h";
  style?: Knob["style"];
  sampleColour?: string | null;
  inputScale?: { value: number; colour: string };
  title?: string;
  data?: Record<string, string | number>;
  /** the size of the cell, in grid units (2 x 4 by default) */
  cols?: number;
  rows?: number;
  /** what a floating tip says while the rail is dragged (the value of a Mix channel: `0` .. `127`, or `100:0` .. `0:100` for a pan); without it no tip is shown */
  tip?: (value: number) => string;
}

export interface FaderCell extends Cell {
  /** move the grip (a value that came from elsewhere, without a redraw) */
  set(value: number): void;
  /** move the ghost's line, or take it away (null) */
  setMarker(value: number | null): void;
  setFilled(on: boolean): void;
  setSample(value: number | undefined): void;
  paint(): void;
}

export interface FaderHandlers {
  /** the value while it is dragged (called for every change) */
  drag(value: number, final: boolean): void;
  /** the right mouse button: the menu of the knob it stands for */
  menu(): void;
  dragScale?(scale: number, final: boolean): void;
  /** a double click: back to the default (the next one, when the knob has several); `before` is the value the rail had before the tap that began the double click */
  reset?(before: number): void;
}

/** An SVG element with these attributes. */
const svgEl = (tag: string, attrs: Record<string, string>): SVGElement => {
  const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
};

/** Pixels above and below the rail inside the cell. */
const PAD = 10;
/** The same at the ends of a pan's rail: a small cell, and the grip may stick out a little at 0 and at its top. */
const PAD_H = 5;

export function faderWidget(view: FaderView, on: FaderHandlers): FaderCell {
  const unit = theme.grid.unit;
  const c = cell((view.cols ?? 2) * unit.w, (view.rows ?? 4) * unit.h, "display fader", { display: view.id, ...view.data });
  // (an SVG, not a canvas: a canvas is a compositor layer of its own in Chrome, and a Mix has dozens of rails — the page spent most of its time sorting layers)
  const cv = svgEl("svg", { class: "fd-canvas" }) as SVGSVGElement;
  const rail = svgEl("rect", { fill: "#26262a" });
  const bar = svgEl("rect", { fill: "#a3a3ad" });
  const dialArc = svgEl("path", { fill: "none", stroke: "#55555f", "stroke-width": "2" });
  const grip = svgEl("rect", { rx: "3", ry: "3", stroke: "#101014", "stroke-width": "1" });
  const gripLine = svgEl("rect", {});
  const sampleDot = svgEl("circle", {});
  const valueDot = svgEl("circle", { fill: "#fff" });
  cv.append(rail, bar, dialArc, grip, gripLine, sampleDot, valueDot);
  // a line of the frame: from border to border, behind the rail and the grip (as the middle line of a Crossfader)
  const line = (cls: string, colour: string, height: number): HTMLElement => h("div", { class: cls, style: `background:${colour};height:${height}px` });
  const markLines = (view.marks ?? []).map((m) => ({ m, el: line("fd-mark", m.colour, m.width ?? 1) }));
  const ghostLine = line("fd-ghost", "#cfcfd8", 1);
  ghostLine.style.display = "none";
  const frame = h("div", { class: view.axis === "h" ? "fd-frame h" : "fd-frame" }, ...markLines.map((x) => x.el), ghostLine, cv);
  const meter = view.inputScale ? scaleMeter(view.inputScale.colour) : null;
  let scale = view.inputScale?.value ?? 0;
  if (meter) {
    meter.set(scale);
    frame.append(meter.el);
  }
  c.area.append(frame);
  if (view.title) c.el.title = view.title;
  const horiz = view.axis === "h";
  const clamp = (v: number): number => Math.max(view.min, Math.min(view.max, v));
  let value = clamp(view.value);
  let marker: number | null = view.marker ?? null;
  let filled = !!view.filled;
  let sample: number | undefined;

  /** Set the attributes of an SVG element (numbers rounded to a tenth of a pixel). */
  const set = (e: SVGElement, a: Record<string, number>): void => { for (const [k, v] of Object.entries(a)) e.setAttribute(k, String(Math.round(v * 10) / 10)); };

  /** Where a value stands along the rail, 0 (bottom, or the left) .. 1 (top, or the right). */
  const place = (v: number): number => (view.max === view.min ? 0 : Math.max(0, Math.min(1, (v - view.min) / (view.max - view.min))));

  const paint = (): void => {
    const w = cv.clientWidth;
    const hh = cv.clientHeight;
    if (w < 2 || hh < 2) return;
    const show = (e: SVGElement, on: boolean): void => { e.style.display = on ? "" : "none"; };
    const pad = horiz ? PAD_H : PAD;
    const span = Math.max(1, (horiz ? w : hh) - 2 * pad);
    /** along the rail: x for a pan, y for a level */
    const at = (v: number): number => (horiz ? pad + span * place(v) : pad + span * (1 - place(v)));
    // the lines of the frame sit where the rail does (its padding in the frame), across it: a row for a level, a column for a pan
    const lineAt = (v: number, thickness: number, el: HTMLElement): void => {
      if (horiz) {
        el.style.left = `${cv.getBoundingClientRect().left - frame.getBoundingClientRect().left - frame.clientLeft + at(v) - thickness / 2}px`;
        el.style.right = "auto";
        el.style.top = "0";
        el.style.bottom = "0";
        el.style.height = "auto";
        el.style.width = `${thickness}px`;
      } else {
        el.style.top = `${cv.getBoundingClientRect().top - frame.getBoundingClientRect().top - frame.clientTop + at(v) - thickness / 2}px`;
      }
      el.style.visibility = "visible";
    };
    for (const { m, el } of markLines) lineAt(m.at, m.width ?? 1, el);
    ghostLine.style.display = marker === null ? "none" : "";
    if (marker !== null) lineAt(marker, 1, ghostLine);
    const circle = (e: SVGElement, x: number, y: number, r: number, colour?: string): void => {
      set(e, { cx: x, cy: y, r });
      if (colour) e.setAttribute("fill", colour);
      show(e, true);
    };
    const dot = (e: SVGElement, along: number, colour: string, radius: number): void => circle(e, horiz ? along : w / 2, horiz ? hh / 2 : along, radius, colour);
    const withSample = sample !== undefined && !!view.sampleColour;
    if (view.style?.startsWith("dial")) {
      const start = Math.PI * 0.75;
      const sweep = Math.PI * 1.5;
      const r = Math.max(1, Math.min(w, hh) / 2 - 4);
      const pt = (a: number): string => `${w / 2 + r * Math.cos(a)} ${hh / 2 + r * Math.sin(a)}`;
      dialArc.setAttribute("d", `M ${pt(start)} A ${r} ${r} 0 1 1 ${pt(start + sweep)}`);
      for (const e of [rail, bar, grip, gripLine]) show(e, false);
      show(dialArc, true);
      const mark = (e: SVGElement, v: number, colour: string, radius: number): void => { const a = start + sweep * place(v); circle(e, w / 2 + r * Math.cos(a), hh / 2 + r * Math.sin(a), radius, colour); };
      if (withSample) mark(sampleDot, sample!, view.sampleColour!, 4);
      else show(sampleDot, false);
      mark(valueDot, value, "#fff", 2);
      return;
    }
    show(dialArc, false);
    // the rail
    set(rail, horiz ? { x: pad, y: hh / 2 - 3, width: span, height: 6 } : { x: w / 2 - 3, y: PAD, width: 6, height: span });
    show(rail, true);
    const p = at(value);
    if (view.style?.startsWith("bar") || view.style?.startsWith("line")) {
      const from = at(view.style.endsWith("centered") ? (view.min + view.max) / 2 : view.min);
      const thickness = view.style.startsWith("bar") ? 8 : 2;
      set(bar, horiz ? { x: Math.min(from, p), y: hh / 2 - thickness / 2, width: Math.abs(from - p), height: thickness } : { x: w / 2 - thickness / 2, y: Math.min(from, p), width: thickness, height: Math.abs(from - p) });
      show(bar, true);
      show(grip, false);
      show(gripLine, false);
      if (withSample) dot(sampleDot, at(sample!), view.sampleColour!, 5);
      else show(sampleDot, false);
      dot(valueDot, p, "#fff", 2.5);
      return;
    }
    show(bar, false);
    // the grip, with a line in the colour of the module: across it (a pan's is slim, so the rail of a narrow column still shows where it stands)
    const gw = horiz ? 8 : Math.max(12, w - 4);
    const gh = Math.max(12, horiz ? hh - 4 : 16);
    const gx = horiz ? Math.max(0, Math.min(w - gw, p - gw / 2)) : w / 2 - gw / 2;
    const gy = horiz ? hh / 2 - gh / 2 : Math.max(0, Math.min(hh - gh, p - gh / 2));
    set(grip, { x: gx, y: gy, width: gw, height: gh });
    grip.setAttribute("fill", c.el.classList.contains("past") ? "#ff4d4d" : filled ? "#55555f" : "#3a3a40");
    show(grip, true);
    const colour = getComputedStyle(c.el).getPropertyValue("--c").trim();
    set(gripLine, horiz ? { x: gx + gw / 2 - 1.5, y: gy + 3, width: 3, height: gh - 6 } : { x: gx + 3, y: gy + gh / 2 - 1.5, width: gw - 6, height: 3 });
    gripLine.setAttribute("fill", colour === "" ? "#8a8a92" : colour);
    show(gripLine, true);
    if (view.sampleColour) {
      if (sample !== undefined) dot(sampleDot, at(sample), view.sampleColour, 4.5);
      else show(sampleDot, false);
      dot(valueDot, p, "#fff", 2.5);
    } else {
      show(sampleDot, false);
      show(valueDot, false);
    }
  };

  const valAt = (pos: number, rect: DOMRect): number => {
    const pad = horiz ? PAD_H : PAD;
    const p = horiz ? (pos - rect.left - pad) / Math.max(1, rect.width - 2 * pad) : 1 - (pos - rect.top - pad) / Math.max(1, rect.height - 2 * pad);
    return clamp(Math.round(view.min + Math.max(0, Math.min(1, p)) * (view.max - view.min)));
  };

  cv.addEventListener("contextmenu", (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    on.menu();
  });
  // a tip of our own beside the pointer while the rail is dragged (a title does not show while the mouse is down), as the loops of a Turing show the value under the pointer
  let tip: HTMLElement | null = null;
  const showTip = (text: string, ev: PointerEvent): void => {
    if (!tip) {
      tip = h("div", { class: "fd-tip" });
      document.body.append(tip);
    }
    tip.textContent = text;
    tip.style.left = `${ev.clientX + 12}px`;
    tip.style.top = `${ev.clientY - 26}px`;
  };
  const hideTip = (): void => {
    tip?.remove();
    tip = null;
  };
  let pendingTap: number | undefined;
  cv.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0) return;
    // the rail is the display's: the Track does not pan under it, and the module is not dragged
    ev.stopPropagation();
    ev.preventDefault();
    const secondTap = pendingTap !== undefined;
    if (pendingTap !== undefined) window.clearTimeout(pendingTap);
    pendingTap = undefined;
    if (meter && on.dragScale && isHeld(theme.knob.scaleKey)) {
      const dragScale = on.dragScale;
      const start = scale;
      const origin = horiz ? ev.clientX : ev.clientY;
      let moved = false;
      showTip(scaleText(scale), ev);
      const move = (e: PointerEvent): void => {
        const delta = horiz ? e.clientX - origin : origin - e.clientY;
        if (Math.abs(delta) > 3) moved = true;
        if (!moved) return;
        const pixels = e.shiftKey ? theme.knob.dragPxFine : theme.knob.dragPx;
        const next = Math.round(Math.max(-1, Math.min(1, start + delta * 2 / pixels)) * 100) / 100;
        scale = Math.abs(next) < theme.knob.scale.snap ? 0 : next;
        meter.set(scale);
        dragScale(scale, false);
        showTip(scaleText(scale), e);
      };
      const up = (): void => {
        document.removeEventListener("pointermove", move);
        document.removeEventListener("pointerup", up);
        document.removeEventListener("pointercancel", up);
        hideTip();
        if (moved) {
          forgetTap();
          dragScale(scale, true);
        }
      };
      document.addEventListener("pointermove", move);
      document.addEventListener("pointerup", up);
      document.addEventListener("pointercancel", up);
      return;
    }
    const before = value;
    const rect = cv.getBoundingClientRect();
    const posOf = (e: PointerEvent): number => valAt(horiz ? e.clientX : e.clientY, rect);
    const clicked = posOf(ev);
    let last = value;
    let moved = false;
    const move = (e: PointerEvent): void => {
      if (e.pointerId !== ev.pointerId) return;
      if (!moved && Math.hypot(e.clientX - ev.clientX, e.clientY - ev.clientY) <= 3) return;
      moved = true;
      const v = posOf(e);
      if (v === last) return;
      last = v;
      value = v;
      paint();
      on.drag(v, false);
      if (view.tip) showTip(view.tip(v), e);
    };
    const up = (e: PointerEvent): void => {
      if (e.pointerId !== ev.pointerId) return;
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", up);
      hideTip();
      if (moved) {
        forgetTap();
        on.drag(last, true);
      } else if (e.type === "pointercancel") {
        return;
      } else if (secondTap && on.reset) {
        on.reset(before);
      } else {
        const applyTap = (): void => {
          pendingTap = undefined;
          if (!cv.isConnected) return;
          value = clicked;
          paint();
          on.drag(clicked, true);
        };
        if (on.reset) pendingTap = window.setTimeout(applyTap, DOUBLE_TAP_MS);
        else applyTap();
      }
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", up);
  });

  if (typeof ResizeObserver !== "undefined") new ResizeObserver(paint).observe(cv);
  queueMicrotask(paint);

  return Object.assign(c, {
    // (each of these draws only when what it shows changes: the page gives every rail its state 30 times a second)
    set: (v: number) => {
      // a value past the rail's range (a cable may take it there, up to the limits of the module:) is drawn at the end, red
      c.el.classList.toggle("past", v < view.min || v > view.max);
      if (clamp(v) === value) return;
      value = clamp(v);
      paint();
    },
    setMarker: (v: number | null) => {
      const next = v === null ? null : clamp(v);
      if (next === marker) return;
      marker = next;
      paint();
    },
    setSample: (v: number | undefined) => {
      if (sample === v) return;
      sample = v;
      paint();
    },
    setFilled: (on: boolean) => {
      if (on === filled) return;
      filled = on;
      paint();
    },
    paint,
  });
}
