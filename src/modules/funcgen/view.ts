// funcgen: the display. It shows the curve of the points (or the wave) with the level that runs through it as a dot, and while the shape is *points* it is the editor of the points. The
// curve always fills the width: the first point is at the left, the last one at the right (the knob `length` says how long that is). Drag a point (its level, and its place between its neighbours); drag the
// last point to the side to make the curve longer or shorter (the other points stay where they are in time). The right mouse button gives the menus: on a point (remove, set sustain point, clear sustain),
// anywhere else on the curve (add a point here). A double click adds a point, or removes the one it is on. (Web code.)

import { cell } from "../../web/widgets/base.ts";
import { theme } from "../../web/widgets/theme.ts";
import { h } from "../../web/dom.ts";
import type { ModuleDisplay, PopupItem, RowHost } from "../../web/moduleviews.ts";
import type { Chain, Module } from "../types.ts";
import { LEVEL_MAX, POSITION_MAX, segmentLevel, unwarpTime, warpPlace, waveLevel } from "./core.ts";
import type { FuncgenViewState } from "./live.ts";
import { addPoint, gridStep, snapStep, movePoint, normalizeLevels, pointsOf, removePoint, roomForPoint, isStepPoint, setLength, setStepPoint, setSustain, sustainOf } from "./points.ts";
import { DISPLAY_COLS, DISPLAY_ROWS } from "./definition.ts";
import { isSlow, setFuncSlow } from "./ops.ts";

/** A knob is being dragged: the curve (or the wave) follows it at once. */
export function funcgenPreview(m: Module, displays: ModuleDisplay[]): void {
  for (const d of displays) d.funcgenKnobs?.(m);
}

export function funcgenActivity(state: unknown, displays: ModuleDisplay[]): void {
  const st = state as FuncgenViewState | undefined;
  if (!st) return;
  for (const d of displays) d.funcgen?.(st);
}

/** The space round the curve (px), the size of the handles and how near the pointer has to be to take one (px). */
const PAD = 9;
const POINT_R = 4.5;
const GRAB = 9;

export function funcgenDisplay(mi: number, m: Module, id: string, _state: unknown, host: RowHost): ModuleDisplay {
  const unit = theme.grid.unit;
  const c = cell((m.width ?? DISPLAY_COLS) * unit.w, DISPLAY_ROWS * unit.h, "display funcgen", { display: id, m: mi });
  const cv = h("canvas", { class: "hd-tape", title: "the curve of the points (or the wave) with the level that runs through it; points: drag a point, drag the last point to the side to change the length, the right mouse button for the menus (remove a point, sustain point, add a point), a double click adds or removes a point" }) as HTMLCanvasElement;
  const anchor = h("div", { class: "fg-anchor" });
  const tip = h("div", { class: "fg-tip" });
  c.area.append(h("div", { class: "ec-frame fg-frame" }, cv, anchor, tip));
  let last: FuncgenViewState | null = null;
  // the module as it is now: a knob or a point that is dragged changes it without a redraw of the page
  let cur = m;
  const choice = (n: string): number => cur.choices?.find((x) => x.id === n)?.value ?? 0;
  const knob = (n: string): number => cur.knobs.find((k) => k.id === n)?.value ?? 0;
  const editing = (): boolean => choice("shape") === 0;

  /** The places on the display: the points and their handles (px in the display). */
  const geo = () => {
    const width = cv.clientWidth;
    const height = cv.clientHeight;
    const W = Math.max(1, width - 2 * PAD);
    const H = Math.max(1, height - 2 * PAD);
    const p = pointsOf(cur);
    // the skew bends time round the middle: a point at a place of the curve is drawn where it is in real time (`xr` is a moment in real time, 0..1)
    const skew = (cur.knobs.find((k) => k.id === "skew")?.value ?? 0) / 100;
    const x = (place: number): number => PAD + W * warpPlace(place / POSITION_MAX, skew);
    const xr = (r: number): number => PAD + W * r;
    const y = (l: number): number => PAD + H * (1 - l / LEVEL_MAX);
    return { width, height, W, H, p, x, xr, y, skew };
  };

  /** The point the pointer is on, or -1. */
  const pointAt = (px: number, py: number): number => {
    const g = geo();
    let best = -1;
    let bestD = GRAB;
    g.p.level.forEach((lv, i) => {
      const d = Math.hypot(px - g.x(g.p.time[i]), py - g.y(lv));
      if (d <= bestD) {
        best = i;
        bestD = d;
      }
    });
    return best;
  };

  const paint = (): void => {
    const g = geo();
    if (g.width < 2 || g.height < 2) return;
    const dpr = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(g.width * dpr) || cv.height !== Math.round(g.height * dpr)) {
      cv.width = Math.round(g.width * dpr);
      cv.height = Math.round(g.height * dpr);
    }
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, g.width, g.height);
    const colour = getComputedStyle(cv).getPropertyValue("--c").trim() || "#4dff6e";
    const shape = choice("shape");
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = colour;
    if (shape > 0) {
      const skew = knob("skew") / 100;
      const ph = knob("phase") / 360;
      ctx.beginPath();
      for (let k = 0; k <= 200; k++) {
        const x = PAD + (g.W * k) / 200;
        const yy = PAD + g.H * (1 - waveLevel(shape - 1, k / 200 + ph, skew));
        if (k === 0) ctx.moveTo(x, yy);
        else ctx.lineTo(x, yy);
      }
      ctx.stroke();
      if (last && !last.done) {
        ctx.fillStyle = "#fff";
        ctx.beginPath();
        ctx.arc(PAD + g.W * last.pos, PAD + g.H * (1 - last.level), 3, 0, 2 * Math.PI);
        ctx.fill();
      }
      return;
    }
    const n = g.p.level.length;
    // the grid lines for orientation: the whole height of the display (no padding), 1/16 .. 1 whole note or 0.1 .. 1 s apart, so there are 8 to 16 of them whatever the length is; one at the start, and one at the end if it is on the grid
    const length = Math.max(1, knob("length"));
    const step = gridStep(length, choice("unit"));
    ctx.strokeStyle = "rgba(255,255,255,0.08)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    // (the start is always on the grid; the end is when the length is a whole number of steps: one bar is exactly one line at the left and one at the right)
    for (let t = 0; t <= length + 1e-6; t += step) {
      // (the grid belongs to the curve: it is bent with it, and a point that snaps to a line stays on it)
      const lx = Math.round(g.x((t / length) * POSITION_MAX)) + 0.5;
      ctx.moveTo(lx, 0);
      ctx.lineTo(lx, g.height);
    }
    ctx.stroke();
    // (the sustain point is the one with the ring)
    const s = sustainOf(g.p);
    // the curve
    ctx.strokeStyle = colour;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      if (i === 0) ctx.moveTo(g.x(g.p.time[0]), g.y(g.p.level[0]));
      if (i >= n - 1) break;
      for (let k = 1; k <= 24; k++) {
        const f = k / 24;
        // (a segment is straight in real time between its two points)
        ctx.lineTo(g.x(g.p.time[i]) + (g.x(g.p.time[i + 1]) - g.x(g.p.time[i])) * f, g.y(segmentLevel(g.p.shape[i], g.p.level[i], g.p.level[i + 1], f)));
      }
    }
    ctx.stroke();
    // a dot on every point (a white ring on the sustain point, an orange one on a step point)
    for (let i = 0; i < n; i++) {
      const px = g.x(g.p.time[i]);
      const py = g.y(g.p.level[i]);
      ctx.beginPath();
      ctx.arc(px, py, POINT_R, 0, 2 * Math.PI);
      ctx.fillStyle = colour;
      ctx.fill();
      if (i === s) {
        ctx.beginPath();
        ctx.arc(px, py, POINT_R + 3, 0, 2 * Math.PI);
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      if (isStepPoint(g.p, i)) {
        ctx.beginPath();
        ctx.arc(px, py, POINT_R + (i === s ? 6 : 3), 0, 2 * Math.PI);
        ctx.strokeStyle = "#ff9f1c";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
    // (the running level is a dot while the curve runs; when it has ended or has not started the dot is gone)
    if (last && !last.done) {
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.arc(PAD + g.W * last.pos, g.y(last.level * LEVEL_MAX), 3, 0, 2 * Math.PI);
      ctx.fill();
    }
  };

  const local = (ev: MouseEvent): { x: number; y: number } => {
    const r = cv.getBoundingClientRect();
    return { x: ev.clientX - r.left, y: ev.clientY - r.top };
  };
  /** The place (permille of the length) and the level (permille) a place on the display stands for. */
  const valuesAt = (px: number, py: number): { at: number; r: number; level: number } => {
    const g = geo();
    const r = Math.max(0, Math.min(1, (px - PAD) / g.W));
    return { at: POSITION_MAX * unwarpTime(r, g.skew), r, level: LEVEL_MAX * (1 - (py - PAD) / g.H) };
  };
  const moduleOf = (chain: Chain): Module => chain.modules.find((x) => x.id === m.id) ?? cur;
  const unitText = (): string => ["/128", "ms", "/4", "s"][choice("unit")] ?? "ms";
  const showTip = (text: string, px: number, py: number): void => {
    tip.textContent = text;
    tip.style.display = "block";
    tip.style.left = `${Math.min(geo().width - 110, Math.max(0, px + 10))}px`;
    tip.style.top = `${Math.max(0, py - 22)}px`;
  };

  // dragging a point; the last one also stretches the curve
  let drag: { i: number; base: Chain; moved: boolean } | null = null;
  cv.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0 || !editing()) return;
    // the drag is the display's: the Track does not pan under it
    ev.stopPropagation();
    const { x, y } = local(ev);
    const i = pointAt(x, y);
    if (i < 0) return;
    drag = { i, base: host.chain(), moved: false };
    cv.style.cursor = "grabbing";
    try {
      cv.setPointerCapture(ev.pointerId);
    } catch {
      // a pointer that is not active (a test): the drag goes on without it
    }
  });
  cv.addEventListener("pointermove", (ev) => {
    const { x, y } = local(ev);
    if (!drag) {
      // a cross hair over the curve, a hand over a point that can be taken (moved, or its menu opened)
      if (editing()) cv.style.cursor = pointAt(x, y) >= 0 ? "grab" : "crosshair";
      return;
    }
    drag.moved = true;
    const v = valuesAt(x, y);
    const base = moduleOf(drag.base);
    const bp = pointsOf(base);
    const lengthNow = base.knobs.find((k) => k.id === "length")?.value ?? 1;
    // the places go in steps: a sixteenth note (or 10 ms) of the length, Alt for single units
    const stepSize = snapStep(lengthNow, choice("unit"), ev.altKey);
    // (a step of 0 does not snap: the point goes where the pointer is)
    const snap = (units: number): number => Math.max(0, stepSize > 0 ? Math.round(units / stepSize) * stepSize : units);
    let next: Chain;
    let text: string;
    if (drag.i === bp.level.length - 1) {
      // the last point stays at the right end: the pointer says how long the curve is (the pointer at the right end is the length it had)
      // (the length is a whole number of units)
      const wanted = Math.round(snap((lengthNow * (x - PAD)) / geo().W));
      next = movePoint(setLength(drag.base, m.id, Math.max(1, wanted)), m.id, drag.i, v.level, POSITION_MAX);
      text = `length ${moduleOf(next).knobs.find((k) => k.id === "length")?.value ?? ""} ${unitText()} · ${(Math.max(0, Math.min(LEVEL_MAX, v.level)) / 10).toFixed(1)} %`;
    } else {
      // the time goes in steps of the grid, which is bent with the curve: the place is a step of the grid
      const units = snap((v.at * lengthNow) / POSITION_MAX);
      const place = Math.round((units / lengthNow) * POSITION_MAX);
      next = movePoint(drag.base, m.id, drag.i, v.level, place);
      text = `${Math.round(((pointsOf(moduleOf(next)).time[drag.i] ?? 0) * lengthNow) / POSITION_MAX)} ${unitText()} · ${(Math.max(0, Math.min(LEVEL_MAX, v.level)) / 10).toFixed(1)} %`;
    }
    host.setSilently(next);
    cur = moduleOf(next);
    paint();
    showTip(text, x, y);
  });
  const endDrag = (): void => {
    if (!drag) return;
    const moved = drag.moved;
    drag = null;
    cv.style.cursor = "grab";
    tip.style.display = "none";
    if (moved) host.apply(host.chain(), "");
    else paint();
  };
  cv.addEventListener("pointerup", endDrag);
  cv.addEventListener("pointercancel", endDrag);

  cv.addEventListener("dblclick", (ev) => {
    if (!editing()) return;
    const { x, y } = local(ev);
    const i = pointAt(x, y);
    if (i >= 0) host.apply(removePoint(host.chain(), m.id, i), "");
    else {
      const v = valuesAt(x, y);
      if (roomForPoint(cur) && v.at > 0 && v.at < POSITION_MAX) host.apply(addPoint(host.chain(), m.id, v.at, v.level), "");
    }
  });

  // the menus
  cv.addEventListener("contextmenu", (ev) => {
    if (!editing()) return;
    ev.preventDefault();
    ev.stopPropagation();
    const { x, y } = local(ev);
    const i = pointAt(x, y);
    const fr = cv.parentElement!.getBoundingClientRect();
    anchor.style.left = `${ev.clientX - fr.left}px`;
    anchor.style.top = `${ev.clientY - fr.top}px`;
    const where = `.mod[data-id="${m.id}"] .fg-anchor`;
    const p = pointsOf(cur);
    const n = p.level.length;
    const run = (next: () => Chain): (() => void) => () => {
      host.closePopup();
      host.apply(next(), "");
    };
    // all levels scaled so that the highest point is at 100 %
    const top = Math.max(0, ...p.level);
    const normalize: PopupItem = { label: "normalize", key: "normalize", enabled: top > 0 && top < LEVEL_MAX, run: run(() => normalizeLevels(host.chain(), m.id)) };
    let items: PopupItem[];
    let title: string;
    if (i >= 0) {
      title = `point ${i + 1}`;
      const inner = i > 0 && i < n - 1;
      items = [
        { label: "remove point", key: "remove point", enabled: n > 2 && inner, run: run(() => removePoint(host.chain(), m.id, i)) },
        { label: "set sustain point", key: "set sustain point", enabled: inner && sustainOf(p) !== i, run: run(() => setSustain(host.chain(), m.id, i, "set")) },
        { label: "clear sustain", key: "clear sustain", enabled: sustainOf(p) >= 0, run: run(() => setSustain(host.chain(), m.id, i, "clear")) },
        { label: "set step point", key: "set step point", enabled: inner && !isStepPoint(p, i), run: run(() => setStepPoint(host.chain(), m.id, i, "set")) },
        { label: "clear step point", key: "clear step point", enabled: isStepPoint(p, i), run: run(() => setStepPoint(host.chain(), m.id, i, "clear")) },
        normalize,
      ];
    } else {
      const v = valuesAt(x, y);
      title = "curve";
      items = [{ label: "add point here", key: "add point here", enabled: roomForPoint(cur) && v.at > 0 && v.at < POSITION_MAX, run: run(() => addPoint(host.chain(), m.id, v.at, v.level)) }, normalize];
    }
    host.menu(mi, title, where, items);
  });

  // the points can be edited: a cross hair over the display
  if (editing()) cv.style.cursor = "crosshair";
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(paint).observe(cv);
  queueMicrotask(paint);
  return {
    el: c.el,
    set: () => undefined,
    funcgen: (st) => {
      last = st;
      if (!drag) paint();
    },
    funcgenKnobs: (mm) => {
      cur = mm;
      paint();
    },
  };
}

/** What the menu of the module offers: slow on and off (the times in seconds; synced, in quarter notes). */
export function funcgenMenu(host: RowHost, _mi: number, m: Module): PopupItem[] {
  const slow = isSlow(m);
  return [
    {
      label: "slow", key: "slow",
      value: slow ? "on" : "off",
      title: "on: the times in s, synced in quarter notes (LFOs of minutes or up to 256 bars); off: ms, 1/128 notes",
      enabled: true,
      run: () => {
        host.closePopup();
        host.apply(setFuncSlow(host.chain(), m.id, !slow), `slow ${slow ? "off" : "on"}`);
      },
    },
  ];
}

