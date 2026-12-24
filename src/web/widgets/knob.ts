// The knob: one widget for every module (look and numbers in theme.ts). It draws a dial, the
// value on top and the label below, and turns mouse input into value changes; what a change means
// is up to the module that owns the knob.
//
// A drag anywhere in the cell changes the value. With the scale key held it changes the scale of the
// input instead (a connected knob only). A connected knob shows the effective value as a translucent
// arc on its ring and the scale as a small dial inside it. What the value comes to with its cable is the
// one rule of every knob and number field (`knobOut`): the page hands it over as `out`.

import type { Knob } from "../../modules/types.ts";
import { noteName } from "../../ui/edit.ts";
import { PC_NAMES } from "../../modules/harmony/core.ts";
import { h } from "../dom.ts";
import { isHeld } from "../keys.ts";
import { gesture } from "../gesture.ts";
import { settings } from "../settings.ts";
import { areaSize, cell, doubleTap, forgetTap, u } from "./base.ts";
import type { Cell } from "./base.ts";
import { angleDelta, angleOf, arcPath, dragValue, fractionOf, rotaryValue } from "./knobmath.ts";
import { theme } from "./theme.ts";
import { scaleMeter } from "./scale-meter.ts";
import { WHOLE_NOTE_UNITS, timeText } from "../../ui/notevalue.ts";

const SVG = "http://www.w3.org/2000/svg";

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

/** What the knob shows. */
export interface KnobView {
  id: string;
  style?: Knob["style"];
  compact?: boolean;
  /** Preserve dial and text size while removing vertical whitespace. */
  tight?: boolean;
  display?: (value: number) => string;
  /** the value the knob stands on for a value (`snap`) */
  snapValue?: (value: number) => number;
  sample?: (norm: number, scale: number) => number | null;
  label: string;
  min: number;
  max: number;
  def: number;
  /** values per pixel of a Shift drag (see Knob.fine) */
  fine?: number;
  /** the curve of the turn: logarithmic (see Knob.curve) */
  curve?: "log";
  /** what the knob's own `value`, its input `norm` (0..1) and the input scale come to */
  out?: (value: number, norm: number, scale: number) => number;
  /** the label shows what the knob comes to while its cable gives something, not the knob's own value (every connected knob, the number follows the arc) */
  showResult?: boolean;
  /** the knob's own value */
  value: number;
  /** a knob that is a square frame with a curve inside, not a dial: the shape of the curve for the value (0..1 along, 0..1 up, from the value 0 .. the largest) */
  face?: (value: number, x: number) => number;
  unit?: string;
  /** what the number is followed by, exactly as typed; in place of `unit` */
  suffix?: string;
  /** "note": the value is a MIDI note and is shown as its name (C3, F#4) */
  format?: "note" | "percent" | "pc" | "fraction";
  zeroText?: string;
  maxText?: string;
  /** the colour of the module that provides the input, or null when nothing is connected */
  colour: string | null;
  /** the scale of the input, -1 .. 1 (only used while connected) */
  scale: number;
  /** number of parameter-lock steps in the Clip: the label shows it */
  locks: number;
  /** the current step has a lock: the value is shown in the lock colour */
  lockedNow: boolean;
  /** the cursor is on this knob */
  selected: boolean;
  /** false: the knob does not apply at the moment and is dimmed */
  active: boolean;
  /** locked to its cable: it shows what the cable makes, and a drag does not move it (the scale key still sets the scale of its input) */
  fixed?: boolean;
  title?: string;
  /** extra attributes on the cell, for the page's own bookkeeping (module index, ...) */
  data?: Record<string, string | number>;
}

export interface KnobHandlers {
  /** the value while it is dragged (called for every change) */
  change(value: number): void;
  /** the scale of the input while it is dragged */
  changeScale(scale: number): void;
  /** the drag is over (`moved`) or the knob was tapped without moving (`!moved`) */
  release(moved: boolean): void;
  /** double tap: back to the default (the next one, when the knob has several) */
  reset(): void;
  /** double tap with the scale key held: the scale of the input back to 0 */
  resetScale(): void;
  /** right mouse button (or a long press on a touch screen): the menu */
  open(): void;
  /** a click on the number: type the value (the "enter value…" of the menu) */
  enter?(): void;
}

export interface KnobCell extends Cell {
  /** the input at this moment, normalised to 0..1 (null: none); moves the effective-value arc */
  setInput(norm: number | null): void;
  /** the text the page shows instead of the value (what a control says for a knob that follows it); null: the value */
  setText(text: string | null): void;
  /** the value changed elsewhere (a Crossfader morphs it): drawn in place, no redraw of the Track; nothing while the knob is dragged (the hand wins) */
  setValue(v: number): void;
}

/**
 * What the number shows while the scale is dragged. Unipolar: 0..100 % of the knob's range. Bipolar
 * (±): 0..200 %, where 100 % lets the input swing the knob by half its range either way (the natural
 * 1:1 reading of a signal around its centre, so a knob at its minimum gets only half the range from
 * the upper half of the input) and 200 % by the whole range either way.
 */
export const scaleText = (scale: number): string => (scale < 0 ? `±${Math.round(-scale * 200)}%` : scale > 0 ? `+${Math.round(scale * 100)}%` : "0%");

const shorten = (s: string, max: number): string => (max > 0 && s.length > max ? `${s.slice(0, max - 1)}…` : s);

export function knobWidget(view: KnobView, on: KnobHandlers): KnobCell {
  const t = theme.knob;
  const connected = view.colour !== null;
  const c = cell(t.cols, view.tight ? t.rows - 2 : view.compact ? t.rows / 2 : t.rows, `knob${view.selected ? " sel" : ""}${connected ? " linked" : ""}${view.active ? "" : " off"}${view.lockedNow ? " locked" : ""}`, { knob: view.id, ...view.data });
  if (view.title) c.el.title = view.title;
  c.el.style.setProperty("--k-dimmed", String(t.dimmedOpacity));

  const { w, h: fullHeight } = areaSize(t.cols, t.rows);
  const d = view.tight ? { ...t.dial, padding: 0.05 } : t.dial;
  const valueRow = view.tight ? { ...t.value, padding: 0.05 } : t.value;
  const labelRow = view.tight ? { ...t.label, padding: 0.05 } : t.label;
  const start = 90 + (360 - d.sweepDeg) / 2;
  const cx = w / 2;
  // the three rows, top to bottom: value, dial, label; the label is moved up into the free space under the dial, and the whole is centred in the cell
  const lift = t.label.lift;
  const content = valueRow.padding * 2 + valueRow.size + d.padding * 2 + d.size + labelRow.padding * 2 + labelRow.size - lift;
  const ah = view.tight ? content : fullHeight;
  const shift = Math.max(0, (ah - content) / 2);
  const dialTop = shift + valueRow.padding * 2 + valueRow.size;
  const labelTop = dialTop + d.padding * 2 + d.size - lift;
  const cy = dialTop + d.padding + d.size / 2;
  const r = d.size / 2 - Math.max(d.trackWidth, d.valueWidth, d.liveWidth) / 2;
  const lockColour = t.lock.colour;
  const style = view.style ?? "dial";
  // a dial, or a dial whose value arc grows from the middle of its sweep (`dial centered`: right above the middle, left below it)
  const linear = !style.startsWith("dial");
  const centred = style === "dial centered";
  const fader = style.startsWith("fader");
  const vertical = style.endsWith("vertical") || style.endsWith("bottom");
  const axis = (f: number): [number, number] => vertical ? [cx, cy + r - f * 2 * r] : [cx - r + f * 2 * r, cy];

  const s = svg("svg", { class: "w-svg", viewBox: `0 0 ${w} ${ah}`, width: "100%", height: "100%" });
  s.style.width = u(w);
  s.style.height = u(view.compact ? ah / 2 : ah);
  const text = (row: { padding: number; font: string; size: number; weight: string; colour: string }, top: number, colour = row.colour): SVGTextElement => {
    const el = svg("text", { x: cx, y: top + row.padding + row.size / 2, "text-anchor": "middle", "dominant-baseline": "central", "font-size": row.size, "font-weight": row.weight, fill: colour });
    el.style.fontFamily = row.font;
    return el;
  };

  // a knob with a face is a square frame with a curve inside in place of the arc: drawn like the display of a module (grey frame, dark background), the curve as thick as the lines of a display (2 pixels,
  // whatever the zoom). The arc space is not square and the label stands under it: the square is a little smaller than the dial and sits at its top, so there is space above the label
  const faceSide = d.size - 0.8;
  const faceCy = cy - 0.4;
  const faceInset = 0.2;
  const faceFrame = view.face && !linear ? svg("rect", { x: cx - faceSide / 2, y: faceCy - faceSide / 2, width: faceSide, height: faceSide, rx: 0.4, fill: "rgba(0, 0, 0, .3)", stroke: "var(--line)", "stroke-width": 2, "vector-effect": "non-scaling-stroke" }) : null;
  const facePath = view.face && !linear ? svg("path", { fill: "none", stroke: d.valueColour, "stroke-width": 2, "vector-effect": "non-scaling-stroke", "stroke-linecap": "round", "stroke-linejoin": "round" }) : null;
  if (faceFrame && facePath) s.append(faceFrame, facePath);
  else if (!linear) s.append(svg("path", { d: arcPath(cx, cy, r, start, d.sweepDeg, 1), fill: "none", stroke: d.trackColour, "stroke-width": d.trackWidth, "stroke-linecap": d.lineCap }));
  const f0 = (view.def - view.min) / ((view.max - view.min) || 1);
  if (d.defaultMark > 0 && !view.face && !linear) {
    const a = ((start + d.sweepDeg * f0) * Math.PI) / 180;
    const m = d.defaultMark / 2;
    s.append(svg("line", { x1: cx + (r - m) * Math.cos(a), y1: cy + (r - m) * Math.sin(a), x2: cx + (r + m) * Math.cos(a), y2: cy + (r + m) * Math.sin(a), stroke: d.defaultMarkColour, "stroke-width": d.defaultMarkWidth }));
  }
  const val = svg("path", { class: "k-val", fill: "none", stroke: view.lockedNow ? lockColour : d.valueColour, "stroke-width": d.valueWidth, "stroke-linecap": d.lineCap });
  if (!view.face && !linear && !view.sample) s.append(val);
  // the effective value of a connected knob, over the value arc
  const live = svg("path", { fill: "none", stroke: view.colour === null ? "none" : view.sample ? view.colour : d.liveColour || view.colour, "stroke-width": d.liveWidth, "stroke-linecap": d.lineCap, opacity: d.liveOpacity });
  s.append(live);
  const pointer = !linear && !view.sample && d.pointerLength > 0 ? svg("line", { x1: cx, y1: cy, stroke: d.pointerColour, "stroke-width": d.pointerWidth, "stroke-linecap": "round" }) : null;
  if (pointer) s.append(pointer);

  const linearTrack = svg("path", { fill: "none", stroke: d.trackColour, "stroke-width": Math.max(d.trackWidth, 0.35), "stroke-linecap": "round" });
  const linearValue = svg("path", { fill: "none", stroke: d.valueColour, "stroke-width": style.startsWith("bar") ? 1.05 : 0.35, "stroke-linecap": "round" });
  const valueDot = svg("circle", { r: 0.42, fill: "white" });
  const sampleDot = svg("circle", { r: 0.65, fill: view.colour ?? "none", stroke: "rgba(255,255,255,.65)", "stroke-width": 0.12 });
  if (linear) {
    linearTrack.setAttribute("d", `M ${axis(0).join(" ")} L ${axis(1).join(" ")}`);
    s.append(linearTrack, linearValue);
  }
  if (view.sample) s.append(sampleDot);
  const grip = fader ? svg("rect", { class: "knob-fader-grip", width: vertical ? 2.5 : 0.9, height: vertical ? 0.9 : 2.5, rx: 0.2, fill: "#ddd" }) : null;
  if (grip) s.append(grip);
  else if (view.sample || linear) s.append(valueDot);
  const mark = (el: SVGCircleElement, f: number): void => {
    const a = (start + d.sweepDeg * f) * Math.PI / 180;
    const [x, y] = linear ? axis(f) : [cx + r * Math.cos(a), cy + r * Math.sin(a)];
    el.setAttribute("cx", String(x));
    el.setAttribute("cy", String(y));
  };

  // the scale of the input: a small dial in the middle, off at the centre of its sweep
  const sc = t.scale;
  const sr = sc.size / 2 - Math.max(sc.trackWidth, sc.valueWidth) / 2;
  const sstart = 90 + (360 - sc.sweepDeg) / 2;
  const scaleColour = view.colour === null ? "none" : sc.valueColour || view.colour;
  const scaleArc = svg("path", { fill: "none", stroke: scaleColour, "stroke-width": sc.valueWidth, "stroke-linecap": sc.lineCap, opacity: sc.valueOpacity });
  const scaleTick = svg("circle", { cx, cy: cy - sr, r: sc.dotSize, fill: view.colour === null ? "none" : sc.dotColour || view.colour });
  const meter = linear && view.colour !== null ? scaleMeter(view.colour) : null;
  if (connected && !linear) {
    s.append(svg("path", { d: arcPath(cx, cy, sr, sstart, sc.sweepDeg, 1), fill: "none", stroke: sc.trackColour, "stroke-width": sc.trackWidth, "stroke-linecap": sc.lineCap }));
    s.append(scaleArc, scaleTick);
  }

  const valueText = text(valueRow, shift, view.lockedNow ? lockColour : t.value.colour);
  valueText.classList.add("w-num");
  s.append(valueText);
  const labelText = text(labelRow, labelTop, view.locks > 0 ? lockColour : t.label.colour);
  labelText.textContent = shorten(view.label, t.label.maxChars);
  s.append(labelText);
  // the place that takes the drag: the dial (or the frame of a knob with a face), not the whole cell. The value and the label around it are free: a drag there pans the Track
  // (the strip skips only `.knob-dial`, see INTERACTIVE); the menu of the knob opens anywhere on the cell
  const hitR = d.size / 2 + d.padding;
  const hit = view.face
    ? svg("rect", { class: "knob-dial", x: cx - faceSide / 2, y: faceCy - faceSide / 2, width: faceSide, height: faceSide, fill: "transparent", "pointer-events": "all" })
    : svg("circle", { class: "knob-dial", cx, cy, r: hitR, fill: "transparent", "pointer-events": "all" });
  s.append(hit);
  c.area.append(s);
  if (meter) c.area.append(meter.el);

  let value = view.value;
  let scale = view.scale;
  let input: number | null = null;
  const result = (): number => (input === null || !view.out ? value : view.out(value, input, scale));
  /** what a cable makes of the knob, as its number shows it: whole numbers, two places on a small range (span) */
  const tidy = (v: number): number => (Math.abs(view.max - view.min) > 16 ? Math.round(v) : +v.toFixed(2));

  /** red: what a cable makes of the knob lies past the range it shows (it may, up to the limits of the module): it is drawn at that end */
  const PAST = "#ff4d4d";
  const drawLive = () => {
    const eff = result();
    const past = connected && input !== null && (eff < view.min || eff > view.max);
    c.el.classList.toggle("past", past);
    valueText.setAttribute("fill", past ? PAST : view.lockedNow ? lockColour : t.value.colour);
    if (connected) live.setAttribute("stroke", past ? PAST : view.sample ? view.colour! : d.liveColour || view.colour!);
    if (view.showResult && connected && liveText === null) valueText.textContent = shown(tidy(eff));
    if (view.sample) {
      const sample = input === null ? null : view.sample(input, scale);
      sampleDot.style.display = sample === null ? "none" : "";
      if (sample !== null) {
        const f = fractionOf({ ...view, value: sample });
        mark(sampleDot, f);
        live.setAttribute("d", linear ? `M ${axis(0).join(" ")} L ${axis(f).join(" ")}` : arcPath(cx, cy, r, start, d.sweepDeg, f));
      } else live.setAttribute("d", "");
      return;
    }
    const showLive = !linear && connected && scale !== 0 && input !== null && Math.abs(eff - value) > 1e-9;
    if (!showLive) {
      live.setAttribute("d", "");
      return;
    }
    // from the knob's value to the effective value: up only for a unipolar input, either way for a bipolar one
    const range = (view.max - view.min) || 1;
    const fa = (value - view.min) / range;
    const fb = Math.max(0, Math.min(1, (eff - view.min) / range));
    live.setAttribute("d", arcPath(cx, cy, r, start + d.sweepDeg * Math.min(fa, fb), d.sweepDeg * Math.abs(fb - fa), 1));
  };
  const drawScale = () => {
    if (meter) {
      meter.set(scale);
      return;
    }
    if (!connected) return;
    const mid = sstart + t.scale.sweepDeg / 2;
    scaleArc.setAttribute("d", scale === 0 ? "" : arcPath(cx, cy, sr, scale > 0 ? mid : mid + (t.scale.sweepDeg * scale) / 2, (t.scale.sweepDeg * Math.abs(scale)) / 2, 1));
    scaleTick.setAttribute("opacity", scale === 0 ? "1" : "0");
  };
  const shown = (v: number): string => (view.display ? view.display(v) : view.zeroText !== undefined && v === 0 ? view.zeroText : view.maxText !== undefined && v >= view.max ? view.maxText : view.format === "note" ? noteName(Math.round(v)) : view.format === "pc" ? PC_NAMES[((Math.round(v) % 12) + 12) % 12] : view.format === "fraction" && WHOLE_NOTE_UNITS[view.unit ?? ""] ? timeText(v, view.unit!) : view.format === "percent" ? `${Math.round(((v - view.min) / (view.max - view.min)) * 100)} %` : view.suffix ? `${v}${view.suffix}` : `${v}${view.unit ? ` ${view.unit}` : ""}`);
  let liveText: string | null = null;
  /** the knob is in the hand (a value from elsewhere waits until it is let go) */
  let held = false;
  const draw = () => {
    if (view.face && facePath) {
      // the curve: from the left edge of the frame to the right, the top is 1
      const side = faceSide - 2 * faceInset;
      const top = faceCy - side / 2;
      const pts: string[] = [];
      // the places along: even steps, and points that come closer and closer to both ends (the same at both), so a curve that drops steeply at an edge is drawn
      // smooth. There is no point on the ends themselves: a drop right at the edge would be a vertical line there, and the curves the frames show keep 1 at the
      // note itself and 0 at the last echo (see `falloffShape`) — at +100 % the line lies flat along the top, at -100 % along the bottom, a hair inside the frame
      const near = [1e-6, 1e-5, 1e-4, 3e-4, 1e-3, 3e-3, 1e-2, 3e-2, 1e-1];
      const middle = Array.from({ length: 39 }, (_x, k) => 0.1 + ((k + 1) / 40) * 0.8);
      const places = [...near, ...middle, ...[...near].reverse().map((e) => 1 - e)];
      for (let i = 0; i < places.length; i++) {
        const x = places[i];
        const y = Math.max(0, Math.min(1, view.face(value / (Math.max(Math.abs(view.min), Math.abs(view.max)) || 1), x)));
        pts.push(`${i === 0 ? "M" : "L"}${(cx - side / 2 + x * side).toFixed(2)} ${(top + (1 - y) * side).toFixed(2)}`);
      }
      facePath.setAttribute("d", pts.join(" "));
      valueText.textContent = shown(value);
      return;
    }
    const f = fractionOf({ min: view.min, max: view.max, value, ...(view.curve ? { curve: view.curve } : {}) });
    if (linear) {
      const at = style.endsWith("centered") ? 0.5 : 0;
      linearValue.setAttribute("d", style.startsWith("fader") ? "" : `M ${axis(at).join(" ")} L ${axis(f).join(" ")}`);
    }
    if (grip) {
      const [x, y] = axis(f);
      grip.setAttribute("x", String(x - (vertical ? 1.25 : 0.45)));
      grip.setAttribute("y", String(y - (vertical ? 0.45 : 1.25)));
    } else if (view.sample || linear) mark(valueDot, f);
    val.setAttribute("d", centred
      ? arcPath(cx, cy, r, start + d.sweepDeg * Math.min(0.5, f), d.sweepDeg * Math.max(0.001, Math.abs(f - 0.5)), 1)
      : arcPath(cx, cy, r, start, d.sweepDeg, Math.max(0.001, f)));
    valueText.textContent = liveText ?? shown(view.showResult && connected ? tidy(result()) : value);
    if (pointer) {
      const a = ((start + d.sweepDeg * f) * Math.PI) / 180;
      pointer.setAttribute("x2", String(cx + d.pointerLength * Math.cos(a)));
      pointer.setAttribute("y2", String(cy + d.pointerLength * Math.sin(a)));
    }
    drawLive();
    drawScale();
  };
  draw();

  // the whole cell is the click area: a drag changes the value in place (up and down, or around the
  // dial, as the app setting says), or with the scale key held the scale of the input; a tap
  // without movement only puts the cursor on the knob
  c.el.addEventListener("pointerdown", (ev) => {
    // a knob that does not apply (dimmed: its cable alone is the value) still takes the scale of its input
    if (ev.button !== 0 || ((!view.active || view.fixed) && !(connected && isHeld(t.scaleKey)))) return;
    // a click on the number: type the value. The press goes on to the strip (a drag from there pans it); let go where it was pressed, it opens the field
    if (on.enter && ev.target === valueText) {
      const x0 = ev.clientX;
      const y0 = ev.clientY;
      const enter = on.enter;
      const up = (e: PointerEvent): void => {
        window.removeEventListener("pointerup", up, true);
        if (Math.hypot(e.clientX - x0, e.clientY - y0) <= 3) enter();
      };
      window.addEventListener("pointerup", up, true);
      return;
    }
    // only the dial takes a drag: elsewhere on the cell the pointer goes on to the strip (it pans)
    if (!(ev.target instanceof Element) || !ev.target.closest(".knob-dial")) return;
    ev.preventDefault();
    held = true;
    try {
      c.el.setPointerCapture(ev.pointerId);
    } catch {
      /* a synthetic pointer (tests) cannot be captured */
    }
    const x0 = ev.clientX;
    const y0 = ev.clientY;
    const v0 = value;
    const s0 = scale;
    const rotary = !linear && !view.compact && settings().knobMode === "rotary";
    const scaling = connected && isHeld(t.scaleKey);
    // the centre of the dial and the dead radius, in pixels
    const box = s.getBoundingClientRect();
    const pxPerU = box.width / w;
    const centre = [box.left + cx * pxPerU, box.top + cy * pxPerU];
    const dead = t.rotary.deadRadius * pxPerU;
    let moved = false;
    let acc = scaling ? s0 : v0;
    // the scale replaces the value in the display from the press on, not only once the mouse moves
    if (scaling) valueText.textContent = scaleText(s0);
    let prev: number | null = null;
    const move = (e: PointerEvent) => {
      if (gesture.pinching) return;
      if (Math.hypot(e.clientX - x0, e.clientY - y0) > 3) moved = true;
      if (!moved) return;
      // rotary: the turn since the last move, as a fraction of the sweep
      let frac = 0;
      if (rotary) {
        if (Math.hypot(e.clientX - centre[0], e.clientY - centre[1]) < dead) {
          prev = null;
          return;
        }
        const a = angleOf(centre[0], centre[1], e.clientX, e.clientY);
        const before = prev;
        prev = a;
        if (before === null) return;
        frac = angleDelta(before, a) / d.sweepDeg;
      }
      if (scaling) {
        // the scale spans -1 .. 1, twice the range of a fraction
        acc = rotary ? Math.max(-1, Math.min(1, acc + frac * 2 * t.rotary.sensitivity)) : Math.max(-1, Math.min(1, s0 + ((linear && !vertical ? e.clientX - x0 : y0 - e.clientY) / (e.shiftKey ? t.dragPxFine : t.dragPx)) * 2));
        let v = Math.round(acc * 100) / 100;
        if (Math.abs(v) < t.scale.snap) v = 0;
        scale = v;
        valueText.textContent = scaleText(scale);
        drawLive();
        drawScale();
        on.changeScale(scale);
        return;
      }
      if (rotary) acc = rotaryValue(view, acc, frac * d.sweepDeg);
      value = rotary ? Math.round(acc) : dragValue(view, v0, linear && !vertical ? e.clientX - x0 : y0 - e.clientY, e.shiftKey, e.shiftKey && e.ctrlKey);
      if (view.snapValue) value = view.snapValue(value);
      draw();
      on.change(value);
    };
    const up = () => {
      held = false;
      c.el.removeEventListener("pointermove", move);
      c.el.removeEventListener("pointerup", up);
      if (scaling) valueText.textContent = shown(value);
      if (moved) {
        forgetTap();
        on.release(true);
        return;
      }
      if (doubleTap(`${view.data?.m ?? ""}:${view.id}:${scaling ? "scale" : "value"}`)) {
        if (scaling) {
          scale = 0;
          on.changeScale(0);
          on.resetScale();
        } else on.reset();
      } else {
        on.release(false);
      }
    };
    c.el.addEventListener("pointermove", move);
    c.el.addEventListener("pointerup", up);
  });
  c.el.addEventListener("contextmenu", (ev) => {
    ev.preventDefault();
    on.open();
  });
  return {
    ...c,
    setInput(norm) {
      // the page tells every connected knob its input thirty times a second: nothing is drawn when it is what it was
      if (norm === input) return;
      input = norm;
      drawLive();
    },
    setText(text) {
      if (text === liveText) return;
      liveText = text;
      valueText.classList.toggle("drawn", text !== null);
      draw();
    },
    setValue(v) {
      if (held || v === value) return;
      value = v;
      draw();
    },
  };
}

/** A small stand-alone helper for pages that list knobs: a row of cells with the theme's gap. */
export function knobRow(...cells: Cell[]): HTMLElement {
  return h("div", { class: "w-row" }, ...cells.map((x) => x.el));
}
