// head: the menu of its step knob (the step counts in sixteenth or in 32nd notes, as in the Turing module and the Arp), the + slot for a lane, and the display: the tape of every lane as a row of bars
// across the width of the module, the markers of the loop range and the head, one bar through all rows. The loop markers can be dragged. A tape lane is drawn as the lane of a Turing module is (the
// format, the range, bars from the bottom or the middle, the drum bar), by default as the Turing lane it reads and as the user says; pointing at a step shows its value; the right mouse button on a lane
// gives its menu; lanes in view and scrolling are those of the Turing module (all lanes to begin with). (Web code.)

import { LINE, placeLabels } from "../../ui/steplabel.ts";
import { numberedSlotIds } from "../slots.ts";
import { cell, repaintOnResize } from "../../web/widgets/base.ts";
import { theme } from "../../web/widgets/theme.ts";
import { h } from "../../web/dom.ts";
import { modeOf, resolve, setChoice } from "../../ui/chain.ts";
import type { MenuItem, ModuleDisplay, PopupItem, RowHost, RowView } from "../../web/moduleviews.ts";
import type { Module } from "../types.ts";
import { scaleHit } from "../drums/tables.ts";
import type { HeadViewState } from "./live.ts";
import { loopRange } from "./core.ts";
import { HEAD_LANES_MAX, addHeadLaneLike, duplicateHeadLane, laneCountOf, moveLoopMarker, removeHeadLane, setHeadGated, setHeadLaneTable } from "./ops.ts";
import { FORMATS, OVERLAYS, STYLES, VALUE_MAX, labelText, laneShow, normOf, valueText } from "./lanes.ts";
import type { LaneShow } from "./lanes.ts";
import { drawStepLine } from "../../ui/laneline.ts";
import { drawGotoOutline, drawLoopMarker, drawPhaseLine, gotoClick, gotoModeOf, markerBand, markerReach, markerTri, menuChoiceItems, takesGoto } from "./playview.ts";
import type { LineStep } from "../../ui/laneline.ts";

/** The + slot adds a lane; the menu of a lane removes it (the last lane stays). */
export const headRows: RowView = {
  addMenuLabel: "add lane",
  addTitle: "add a lane (a tape input and a value output)",
  add(host, mi, m) {
    const c = host.chain();
    // (the new lane takes the settings of the last one)
    const next = addHeadLaneLike(c, m.id);
    host.cursorToLast(mi, next);
    host.apply(next, next === c ? `a Head has at most ${HEAD_LANES_MAX} lanes` : "lane added");
  },
  menu(host, mi, m, slot) {
    const lane = /^tape (\d+)$/.exec(slot);
    if (!lane) return [];
    const i = numberedSlotIds(m, "tape").indexOf(Number(lane[1]));
    const gated = (m.tables?.gated?.[i] ?? 0) > 0;
    return [{ label: "gated: every step with a high value is a new gate", key: "gated: every step with a high value is a new gate", value: gated ? "on" : "off", enabled: true, run: () => {
      host.closePopup();
      host.apply(setHeadGated(host.chain(), m.id, i, !gated), "");
    } }, { label: "remove this lane", key: "remove this lane", enabled: laneCountOf(m) > 1, run: () => {
      const c = host.chain();
      host.closePopup();
      host.cursorAfterRemove(mi);
      host.apply(removeHeadLane(c, m.id, i), "lane removed");
    } }];
  },
};

/** The menu of the module: what the menu of a lane offers of the module is here too: the lanes in view, the hidden lanes. */
export const headMenu = (host: RowHost, mi: number, m: Module): PopupItem[] => {
  const viewN = m.choices?.find((x) => x.id === "lanesview")?.value ?? 0;
  const showHidden = (m.choices?.find((x) => x.id === "showhidden")?.value ?? 0) === 1;
  const kids = Array.from({ length: laneCountOf(m) + 1 }, (_x, n) => ({ label: `${viewN === n ? "✓ " : "    "}${n === 0 ? "all lanes" : `${n} lane${n > 1 ? "s" : ""}`}`, key: "option", series: true, enabled: true, run: () => { host.closePopup(); host.apply(setChoice(host.chain(), m.id, "lanesview", n), ""); } }));
  return [
    { label: "lanes in view ▸", key: "lanes in view", enabled: true, sub: true, children: kids, run: () => host.menu(mi, "lanes in view", `.mod[data-id="${m.id}"]`, kids) },
    { label: "show hidden lanes", key: "show hidden lanes", value: showHidden ? "on" : "off", enabled: true, run: () => { host.closePopup(); host.apply(setChoice(host.chain(), m.id, "showhidden", showHidden ? 0 : 1), ""); } },
    // goto lands (shared with the Sequencer)
    ...menuChoiceItems(host, mi, m),
  ];
};

/** Where a Head plays on a tape it reads (the Sequence draws it): its one head, on every `tape n` (each tape wraps it round its length). */
export function headPlaysAt(state: unknown, slot: string): number | null {
  const st = state as HeadViewState | undefined;
  return st && /^tape \d+$/.test(slot) ? st.pos : null;
}

export function headActivity(state: unknown, displays: ModuleDisplay[]): void {
  const st = state as HeadViewState | undefined;
  if (!st) return;
  for (const d of displays) d.head?.(st);
}

/** A colour at 55 % of its brightness (the repetitions of a tape): worked out through a one pixel canvas, so any CSS colour works. */
const darkCache = new Map<string, string>();
function darker(colour: string): string {
  const hit = darkCache.get(colour);
  if (hit) return hit;
  let out = colour;
  try {
    const px = document.createElement("canvas");
    px.width = px.height = 1;
    const g = px.getContext("2d");
    if (g) {
      g.fillStyle = colour;
      g.fillRect(0, 0, 1, 1);
      const d = g.getImageData(0, 0, 1, 1).data;
      out = `rgb(${Math.round(d[0] * 0.55)},${Math.round(d[1] * 0.55)},${Math.round(d[2] * 0.55)})`;
    }
  } catch {
    // a canvas that cannot be read: the colour stays as it is
  }
  darkCache.set(colour, out);
  return out;
}

/** The first lane in view, by Track and module (the lanes scroll with the wheel over the display). */
const firstLane = new Map<string, number>();

/** The colours of the drum bar, as in the Turing module. */
const DRUM_VIEW = { fixed: "#ffd24a", random: "#4ad7ff", alpha: 0.2, share: 0.45 };

// the one value tooltip of the page: it goes when the pointer leaves the display
let tip: HTMLElement | null = null;
function hideTip(): void {
  tip?.remove();
  tip = null;
}
if (typeof document !== "undefined") {
  document.addEventListener("pointermove", (ev) => {
    if (tip && !(ev.target as HTMLElement | null)?.closest?.(".hd-tape")) hideTip();
  }, true);
  window.addEventListener("blur", hideTip);
  // PageUp and PageDown scroll the lanes of the display that the mouse is over (by one lane, with Shift by a page), Home and End go to the first or last lane, when there
  // are more lanes than in view: as in the Turing module
  window.addEventListener("keydown", (ev) => {
    const k = ev.key.toLowerCase();
    const edge = k === "home" || k === "end";
    if ((k !== "pageup" && k !== "pagedown" && !edge) || ev.ctrlKey || ev.metaKey || ev.altKey || !hoverHead) return;
    if (edge && ev.shiftKey) return;
    if ((ev.target as HTMLElement | null)?.closest?.("input, textarea, select")) return;
    if (!(edge ? hoverHead.edge(k === "end") : hoverHead.page(k === "pagedown" ? 1 : -1, ev.shiftKey))) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
  }, true);
}
/** The display of a Head that the mouse is over: what the page keys act on. */
let hoverHead: { page(dir: 1 | -1, whole: boolean): boolean; edge(end: boolean): boolean } | null = null;

export function headDisplay(mi: number, m: Module, id: string, _state: unknown, host: RowHost): ModuleDisplay {
  const unit = theme.grid.unit;
  const c = cell(6 * unit.w, 2 * unit.h, "display head", { display: id, m: mi });
  const cv = h("canvas", { class: "hd-tape", title: "" }) as HTMLCanvasElement;
  const anchor = h("div", { class: "hd-anchor" });
  const thumb = h("div", { class: "tu-thumb" });
  const scrollbar = h("div", { class: "tu-scroll" }, thumb);
  // the frame is a box of its own with a padding of one line width, so the drawing keeps clear of it
  c.area.append(h("div", { class: "hd-frame" }, cv, anchor, scrollbar));
  const laneNames = m.inputs.filter((x) => /^tape \d+$/.test(x.name)).map((x) => x.name);
  const tables = m.tables ?? {};
  // the lanes that can be shown (the hidden ones only when asked), and how many are in view (all to begin with)
  const showHidden = (m.choices?.find((x) => x.id === "showhidden")?.value ?? 0) === 1;
  const eligible = laneNames.map((_n, k) => k).filter((k) => showHidden || !((tables.hidden?.[k] ?? 0) > 0));
  const viewN = m.choices?.find((x) => x.id === "lanesview")?.value ?? 0;
  const inView = Math.max(1, Math.min(eligible.length, viewN || eligible.length));
  const key = `${host.trackId()}\u0000${m.id}`;
  let start = Math.max(0, Math.min(Math.max(0, eligible.length - inView), firstLane.get(key) ?? 0));
  const visible = (): number[] => eligible.slice(start, start + inView);
  let last: HeadViewState | null = null;
  let stateKey = "";
  let drawnTapes: readonly (readonly number[])[] = [];
  let markerPreview: [number, number] | null = null;
  const shownSteps = (st: HeadViewState): number => Math.max(st.len, st.hi + 1, ...st.tapes.map((t) => t.length));

  const showOf = (i: number): LaneShow => laneShow(host.chain(), m, i);
  const placeThumb = (): void => {
    scrollbar.style.display = eligible.length > inView ? "" : "none";
    thumb.style.top = `${(start / Math.max(1, eligible.length)) * 100}%`;
    thumb.style.height = `${(inView / Math.max(1, eligible.length)) * 100}%`;
  };

  const paint = (): void => {
    // the inside of the frame (the border is not drawn on)
    const width = cv.clientWidth;
    const height = cv.clientHeight;
    if (width < 2 || height < 2) return;
    const dpr = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(width * dpr) || cv.height !== Math.round(height * dpr)) {
      cv.width = Math.round(width * dpr);
      cv.height = Math.round(height * dpr);
    }
    const g = cv.getContext("2d");
    if (!g) return;
    g.clearRect(0, 0, cv.width, cv.height);
    placeThumb();
    const moduleColour = getComputedStyle(c.el).getPropertyValue("--c").trim() || "#7cf";
    const st = last;
    const lanes = visible();
    const rows = Math.max(1, lanes.length);
    // a lane takes the colour of what it is connected to (the colour of a Turing lane), the module colour without a connection
    const colours = lanes.map((k) => host.outputColour(mi, laneNames[k] ?? "") ?? moduleColour);
    if (!st || st.len === 0) {
      // no tape: a line along the bottom of every row
      g.fillStyle = moduleColour;
      g.globalAlpha = 0.25;
      for (let k = 0; k < rows; k++) g.fillRect(0, Math.round(((k + 1) * cv.height) / rows) - 1, cv.width, 1);
      g.globalAlpha = 1;
      return;
    }
    // the steps that are shown: the longest tape, and when the loop range is longer the tapes again up to the end of the range
    const n = shownSteps(st);
    const w = cv.width / n;
    const rowH = cv.height / rows;
    const line = Math.max(1, Math.round(dpr));
    const goto = gotoModeOf(m);
    for (let r = 0; r < rows; r++) {
      const i = lanes[r];
      const tape = st.tapes[i] ?? [];
      const top = r * rowH;
      const colour = colours[r];
      const dark = darker(colour);
      const show = showOf(i);
      // a pitch lane: a faint line at every C (a little stronger at the middle C), behind the bars; with more than one lane in view the rows are too low for them
      if (show.fmt === 2 && rows === 1) {
        g.fillStyle = "#ffffff";
        for (let note = 0; note <= 127; note += 12) {
          const nr = normOf(show, note * 128);
          if (nr <= 0 || nr >= 1) continue;
          g.globalAlpha = note === 60 ? 0.3 : 0.16;
          g.fillRect(0, Math.round(top + (1 - nr) * rowH), cv.width, line);
        }
      }
      if (show.bipolar) {
        g.globalAlpha = 0.25;
        g.fillStyle = "#ffffff";
        g.fillRect(0, Math.round(top + rowH / 2), cv.width, 1);
      }
      // the top and the height of a bar for a value: from the bottom, or from the middle line up or down
      const bar = (v: number): { y: number; hgt: number } => {
        const nr = normOf(show, v);
        if (show.bipolar) {
          const mid = top + rowH / 2;
          const y = top + (1 - nr) * rowH;
          return { y: Math.min(mid, y), hgt: Math.max(1, Math.abs(mid - y)) };
        }
        const hgt = Math.max(1, nr * (rowH - 2));
        return { y: top + rowH - 1 - hgt, hgt };
      };
      // the line format: a horizontal line at the value of every step, joined to its neighbours on the gaps between the steps
      const steps: LineStep[] = [];
      if (tape.length > 0) {
        for (let s = 0; s < n; s++) {
          const v = tape[s % tape.length] ?? 0;
          const { y, hgt } = bar(v);
          const isHead = s === st.pos;
          // the steps of a tape are bright, a step beyond its end is a repetition of it: in the darker colour. The loop range is shown by its markers only
          const repeat = s >= tape.length;
          // goto mode: the steps that take no goto (outside the loop range) are dimmed
          const dim = goto && !takesGoto(s, st) ? 0.35 : 1;
          g.globalAlpha = (isHead ? 1 : repeat ? 0.6 : 0.55) * dim;
          g.fillStyle = isHead ? "#ffffff" : repeat ? dark : colour;
          const x0 = s * w + (w > 3 ? 0.5 : 0);
          const bw = Math.max(1, w - (w > 3 ? 1 : 0));
          if (show.style === 1) steps.push({ y: top + (1 - normOf(show, v)) * rowH, fill: isHead ? "#ffffff" : repeat ? dark : colour, alpha: isHead ? 1 : repeat ? 0.6 : 0.85 });
          else g.fillRect(x0, y, bw, hgt);
          if (show.fmt === 3 && show.style !== 1) {
            // the velocity the Drums module makes of the raw value, as a thin bar over the raw one (a fixed hit and a random hit in their own colours)
            const hit = scaleHit(Math.floor(v) >> 7);
            if (hit) {
              const ow = show.overlay === 0 ? bw : Math.max(1, bw * DRUM_VIEW.share);
              const ox = show.overlay === 2 ? x0 : show.overlay === 3 ? x0 + bw - ow : x0 + (bw - ow) / 2;
              const o = bar(hit.vel * 128);
              g.globalAlpha = DRUM_VIEW.alpha;
              g.fillStyle = hit.always ? DRUM_VIEW.fixed : DRUM_VIEW.random;
              g.fillRect(ox, o.y, ow, o.hgt);
            }
          }
        }
      }
      if (show.style === 1) drawStepLine(g, steps, w, Math.max(1, Math.round(2 * dpr)), top, rowH);
      // show values: the value of each step on its bar, as the lane modules draw it (shared: steplabel)
      if (show.values && tape.length > 0) {
        const u = (parseFloat(getComputedStyle(cv).getPropertyValue("--u")) || 8) * dpr;
        const lined = show.style === 1;
        const gap = Math.max(1, Math.round(Math.min(0.5 * u, 0.05 * rowH) + (lined ? 2 * dpr : 0)));
        const sizes = { max: Math.round(1.5 * u), min: Math.round(0.7 * u), pad: Math.max(1, Math.round(0.15 * u)), gap };
        const font = (size: number): string => `bold ${size}px sans-serif`;
        const measure = (t: string, size: number): number => {
          g.font = font(size);
          return g.measureText(t).width;
        };
        const vals = Array.from({ length: n }, (_x, s) => tape[s % tape.length] ?? 0);
        const bars = vals.map((v) => { const b = bar(v); return { top: b.y - top, hgt: b.hgt }; });
        const downs = vals.map((v) => show.bipolar && (1 - normOf(show, v)) * rowH > rowH / 2);
        const placed = placeLabels(vals.map((v) => labelText(show.fmt, v)), w, bars, rowH, downs, measure, sizes);
        g.textAlign = "center";
        g.textBaseline = "top";
        placed.forEach((p, s) => {
          if (!p) return;
          const isHead = s === st.pos;
          const repeat = s >= tape.length;
          const onBar = p.inside && !lined;
          g.font = font(p.size);
          // (on the bar dark; beside it in the bar's colour)
          g.fillStyle = onBar ? "#000000" : isHead ? "#ffffff" : repeat ? dark : colour;
          g.globalAlpha = onBar ? 0.8 : 0.9;
          p.lines.forEach((l, k) => g.fillText(l, s * w + w / 2, top + p.y + k * p.size * LINE));
        });
      }
      // a thin grey line under each row but the last
      if (r < rows - 1) {
        g.globalAlpha = 0.55;
        g.fillStyle = "#8a8f96";
        g.fillRect(0, Math.round(top + rowH) - 0.5, cv.width, 1);
      }
    }
    // the head: a faint column over the whole height (all rows), so it is seen when its bars are low
    g.globalAlpha = 0.22;
    g.fillStyle = "#ffffff";
    g.fillRect(st.pos * w, 0, Math.max(1, w), cv.height);
    // how far the head is through its step, a div above 1 (shared with the Sequencer)
    if ((st.div ?? 1) > 1) drawPhaseLine(g, st.pos, st.phase ?? 0, w, 0, cv.height, dpr);
    // the step a goto waits to land on: an outline over all rows (shared with the Sequencer)
    if (st.goto !== null && st.goto !== undefined && st.goto < n) drawGotoOutline(g, st.goto, w, 0, cv.height, dpr);
    // the loop markers: a line at the start and one at the end of the range, with a small triangle at the top
    g.globalAlpha = 0.9;
    g.fillStyle = "#ffffff";
    // (shared with the Sequencer)
    const tri = markerTri(cv.height, rows);
    const [lo, hi] = markerPreview ?? [st.lo, st.hi];
    drawLoopMarker(g, lo * w, 1, cv.height, tri, dpr);
    drawLoopMarker(g, (hi + 1) * w, -1, cv.height, tri, dpr);
    g.globalAlpha = 1;
  };

  /** The lane (0 based) and the step under a place in the display, or null. */
  const at = (ev: MouseEvent): { lane: number; step: number } | null => {
    const r = cv.getBoundingClientRect();
    const lanes = visible();
    if (lanes.length === 0 || r.width < 1 || r.height < 1) return null;
    const row = Math.max(0, Math.min(lanes.length - 1, Math.floor(((ev.clientY - r.top) / r.height) * lanes.length)));
    const st = last;
    if (!st || st.len === 0) return { lane: lanes[row], step: -1 };
    const n = shownSteps(st);
    return { lane: lanes[row], step: Math.max(0, Math.min(n - 1, Math.floor(((ev.clientX - r.left) / r.width) * n))) };
  };
  const markerAt = (ev: PointerEvent): "from" | "to" | null => {
    if (!last?.len) return null;
    const box = cv.getBoundingClientRect();
    const hit = markerReach(box.height, visible().length);
    // (in goto mode only the top band takes a marker: lower down a press on the steps beside it is a goto)
    if (box.width <= 0 || ev.clientY < box.top || ev.clientY > (gotoModeOf(m) ? box.top + markerBand(box.height) : box.bottom)) return null;
    const x = ev.clientX - box.left;
    const stepWidth = box.width / shownSteps(last);
    const from = Math.abs(x - last.lo * stepWidth);
    const to = Math.abs(x - (last.hi + 1) * stepWidth);
    if (Math.min(from, to) > hit) return null;
    const marker = from <= to ? "from" : "to";
    const knob = m.knobs.find((k) => k.id === marker);
    if (knob && modeOf(knob) === 0 && resolve(host.chain(), mi, marker, knob.conn)) return null;
    return marker;
  };
  const showTip = (ev: PointerEvent): void => {
    if (markerPreview) return;
    const marker = markerAt(ev);
    cv.style.cursor = marker ? "ew-resize" : gotoModeOf(m) ? "pointer" : scrollable ? "ns-resize" : "";
    cv.title = marker ? `Drag to set ${marker === "from" ? "From" : "To"}` : "";
    if (marker) {
      hideTip();
      return;
    }
    const p = at(ev);
    const tape = p && last ? last.tapes[p.lane] : undefined;
    if (!p || p.step < 0 || !tape || tape.length === 0) {
      hideTip();
      return;
    }
    if (!tip) {
      tip = h("div", { class: "tu-tip" });
      document.body.append(tip);
    }
    tip.textContent = valueText(showOf(p.lane).fmt, tape[p.step % tape.length] ?? 0);
    tip.style.left = `${ev.clientX + 12}px`;
    tip.style.top = `${ev.clientY - 26}px`;
  };
  hideTip();
  cv.addEventListener("pointerenter", showTip);
  cv.addEventListener("pointermove", showTip);
  cv.addEventListener("pointerleave", hideTip);

  // the lanes scroll (by whole lanes) when there are more than are in view: with the wheel over the display, with PageUp and PageDown (Shift: a page), and by dragging up or down in the display, which only
  // shows (a drag does not pan the Track then)
  const scrollable = eligible.length > inView;
  const scrollTo = (next: number): boolean => {
    const to = Math.max(0, Math.min(eligible.length - inView, next));
    if (to === start) return false;
    start = to;
    firstLane.set(key, start);
    hideTip();
    paint();
    return true;
  };
  if (scrollable) cv.style.cursor = "ns-resize";
  c.el.addEventListener("pointerenter", () => {
    hoverHead = {
      page: (dir, whole) => (scrollable ? (scrollTo(start + dir * (whole ? inView : 1)), true) : false),
      edge: (end) => (scrollable ? (scrollTo(end ? eligible.length : 0), true) : false),
    };
  });
  c.el.addEventListener("pointerleave", () => {
    hoverHead = null;
  });
  c.el.addEventListener("wheel", (ev) => {
    if (!scrollable || ev.deltaY === 0 || ev.shiftKey) return;
    ev.preventDefault();
    ev.stopPropagation();
    scrollTo(start + (ev.deltaY > 0 ? 1 : -1));
  }, { passive: false });
  const dragMarker = (ev: PointerEvent, marker: "from" | "to", st: HeadViewState): void => {
    const box = cv.getBoundingClientRect();
    const steps = shownSteps(st);
    const rangeOf = (module: Module): [number, number] => [
      module.knobs.find((k) => k.id === "from")?.value ?? 1,
      module.knobs.find((k) => k.id === "to")?.value ?? 0,
    ];
    const candidate = (e: PointerEvent) => {
      const next = moveLoopMarker(host.chain(), m.id, marker, st.lo, st.hi, steps, (e.clientX - ev.clientX) * steps / box.width);
      return next ? { next, range: rangeOf(next.modules.find((item) => item.id === m.id)!) } : null;
    };
    markerPreview = [st.lo, st.hi];
    cv.style.cursor = "ew-resize";
    const move = (e: PointerEvent): void => {
      if (e.pointerId !== ev.pointerId) return;
      if (e.pointerType === "mouse" && e.buttons === 0) {
        end(e);
        return;
      }
      const edit = candidate(e);
      markerPreview = edit ? loopRange(st.len, ...edit.range) : [st.lo, st.hi];
      paint();
    };
    const end = (e: PointerEvent): void => {
      if (e.pointerId !== ev.pointerId) return;
      cv.removeEventListener("pointermove", move);
      cv.removeEventListener("pointerup", end);
      cv.removeEventListener("pointercancel", end);
      cv.removeEventListener("lostpointercapture", end);
      markerPreview = null;
      const edit = e.type === "pointerup" || e.type === "pointermove" ? candidate(e) : null;
      if (edit) host.apply(edit.next, "");
      else {
        paint();
        showTip(e);
      }
    };
    if (ev.isTrusted) cv.setPointerCapture(ev.pointerId);
    cv.addEventListener("pointermove", move);
    cv.addEventListener("pointerup", end);
    cv.addEventListener("pointercancel", end);
    cv.addEventListener("lostpointercapture", end);
  };
  cv.addEventListener("pointerdown", (ev) => {
    const marker = markerAt(ev);
    // goto mode: a click on a step asks the head to go there (on the waiting step: takes it back); the markers can still be dragged
    if (ev.button === 0 && !markerPreview && !marker && gotoModeOf(m)) {
      ev.preventDefault();
      ev.stopPropagation();
      hideTip();
      const p = at(ev);
      const cmd = p && p.step >= 0 ? gotoClick(p.step, last) : null;
      if (cmd) host.nodeCommand(m.id, cmd);
      return;
    }
    if (ev.button !== 0 || markerPreview || (!marker && !scrollable)) return;
    // the drag is the display's: the Track does not pan under it
    ev.preventDefault();
    ev.stopPropagation();
    hideTip();
    if (marker && last) {
      dragMarker(ev, marker, last);
      return;
    }
    cv.setPointerCapture?.(ev.pointerId);
    const laneH = Math.max(8, cv.getBoundingClientRect().height / Math.max(1, inView));
    const y0 = ev.clientY;
    const s0 = start;
    const move = (e: PointerEvent): void => {
      if (e.pointerType === "mouse" && e.buttons === 0) up();
      else scrollTo(s0 + Math.round((y0 - e.clientY) / laneH));
    };
    const up = (): void => {
      cv.removeEventListener("pointermove", move);
      cv.removeEventListener("pointerup", up);
      cv.removeEventListener("pointercancel", up);
    };
    cv.addEventListener("pointermove", move);
    cv.addEventListener("pointerup", up);
    cv.addEventListener("pointercancel", up);
  });

  // the right mouse button on a lane: how its tape is shown
  cv.addEventListener("contextmenu", (ev) => {
    const p = at(ev);
    if (!p) return;
    ev.preventDefault();
    ev.stopPropagation();
    hideTip();
    const i = p.lane;
    const fr = cv.parentElement!.getBoundingClientRect();
    anchor.style.left = `${ev.clientX - fr.left}px`;
    anchor.style.top = `${ev.clientY - fr.top}px`;
    const ck = (on: boolean): string => (on ? "✓ " : "    ");
    const own = (t: string): number => tables[t]?.[i] ?? -1;
    const show = showOf(i);
    const set = (table: "fmt" | "overlay" | "fit" | "bipolar" | "style" | "hidden" | "showvalues", v: number) => () => host.apply(setHeadLaneTable(host.chain(), m.id, table, i, v), "");
    const asLane = "as lane";
    const items: MenuItem[] = [
      { label: "    draw as", key: "draw as", children: [
        { label: `${ck(own("style") < 0)}${asLane}`, key: "option", series: true, run: set("style", -1) },
        ...STYLES.map((name, st) => ({ label: `${ck(own("style") === st)}${name}`, key: "option", series: true, run: set("style", st) })),
      ] },
      // show values: as the Turing lane, or the lane's own
      { label: "    show values", key: "show values", children: [
        { label: `${ck(own("showvalues") < 0)}${asLane}`, key: "option", series: true, run: set("showvalues", -1) },
        { label: `${ck(own("showvalues") === 1)}on`, key: "option", series: true, run: set("showvalues", 1) },
        { label: `${ck(own("showvalues") === 0)}off`, key: "option", series: true, run: set("showvalues", 0) },
      ] },
      { label: "    show as", key: "show as", children: [
        { label: `${ck(own("fmt") < 0)}${asLane}`, key: "option", series: true, run: set("fmt", -1) },
        ...FORMATS.map((name, f) => ({ label: `${ck(own("fmt") === f)}${name}`, key: "option", series: true, run: set("fmt", f) })),
        ...(show.fmt === 3 ? OVERLAYS.map((name, o) => ({ label: `${ck(show.overlay === o)}velocity bar: ${name}`, key: "option", series: true, run: set("overlay", o) })) : []),
      ] },
      { label: "    scale of the bars", key: "scale of the bars", children: [
        { label: `${ck(own("fit") < 0)}${asLane}`, key: "option", series: true, run: set("fit", -1) },
        { label: `${ck(own("fit") === 1)}the range`, key: "option", series: true, run: set("fit", 1) },
        { label: `${ck(own("fit") === 0)}the whole range`, key: "option", series: true, run: set("fit", 0) },
      ] },
      { label: "    bars from", key: "bars from", children: [
        { label: `${ck(own("bipolar") < 0)}${asLane}`, key: "option", series: true, run: set("bipolar", -1) },
        { label: `${ck(own("bipolar") === 0)}the bottom (unipolar)`, key: "option", series: true, run: set("bipolar", 0) },
        { label: `${ck(own("bipolar") === 1)}the middle (bipolar)`, key: "option", series: true, run: set("bipolar", 1) },
      ] },
      { label: "    lanes in view", key: "lanes in view", children: Array.from({ length: laneNames.length + 1 }, (_x, n) => ({
        label: `${ck(viewN === n)}${n === 0 ? "all lanes" : `${n} lane${n > 1 ? "s" : ""}`}`, key: "option", series: true,
        run: () => host.apply(setChoice(host.chain(), m.id, "lanesview", n), ""),
      })) },
      { label: "    hide this lane", key: "hide this lane", enabled: eligible.length > 1 && !showHidden, run: set("hidden", 1) },
      { label: "show hidden lanes", key: "show hidden lanes", value: showHidden ? "on" : "off", run: () => host.apply(setChoice(host.chain(), m.id, "showhidden", showHidden ? 0 : 1), "") },
      // (a lane at the end with this lane's settings and cable: the same tape)
      { label: "duplicate lane", key: "duplicate lane", enabled: laneNames.length < HEAD_LANES_MAX, run: () => host.apply(duplicateHeadLane(host.chain(), m.id, i), "lane duplicated") },
    ];
    host.menu(mi, `lane ${i + 1}`, `.mod[data-id="${m.id}"] .hd-anchor`, items, undefined, undefined, "lane");
  });

  requestAnimationFrame(() => paint());
  repaintOnResize(cv, paint);
  return {
    el: c.el,
    set: () => undefined,
    head: (st) => {
      const next = `${st.pos}|${st.len}|${st.lo}|${st.hi}|${st.goto}|${st.tapes.length}|${st.phase}|${st.div}`;
      const same = st.tapes.length === drawnTapes.length && st.tapes.every((t, i) => t === drawnTapes[i]);
      if (next === stateKey && same) return;
      stateKey = next;
      drawnTapes = st.tapes;
      last = st;
      paint();
    },
  };
}
