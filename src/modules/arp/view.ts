// arp: the display (Web code). It shows the cycle as a preview; with a user order (user 1 .. user 4) the button view switches it: live is the
// preview, edit the editor of the order: 16 steps, a row for every note and octave a step uses; a drag moves the note of a step one position at a time, as a knob. Over the place where a step is (its bar) the cursor is a hand and a click
// makes the step a rest; anywhere else in its column it is a cross hair and a click puts the step there (a rest becomes a note).

import { cell, repaintOnResize, u } from "../../web/widgets/base.ts";
import { theme } from "../../web/widgets/theme.ts";
import { h } from "../../web/dom.ts";
import { colourOf } from "../../ui/chain.ts";
import type { ModuleDisplay, RowHost } from "../../web/moduleviews.ts";
import type { Module } from "../types.ts";
import { ORDER_MAX, isUser as isUserOrder, userOf, userStepsUsed, userTables } from "./core.ts";
import { PAGE_WIDTH, defaultOrderTables } from "./definition.ts";
import { setArpTable } from "./ops.ts";
import { linePos, packedRows, posAt, posIndex, posName, POS_COUNT, stepPos } from "./userlines.ts";
import type { LineView, Pos } from "./userlines.ts";
import type { ArpViewState } from "./live.ts";

/** The chord the display shows before the live path said anything: the 4 notes of the preview. */
const IDLE_CHORD = [60, 64, 67, 71];
/** A drag moves the note of a step one position for every this many units (`--u`: 12 px at the zoom of 8 px) the pointer goes up or down. */
const DRAG_UNITS = 1.5;

/** How many frames a display waits to be put into the page before it gives up. */
const WAIT_FRAMES = 60;

export function arpActivity(state: unknown, displays: ModuleDisplay[]): void {
  const st = state as ArpViewState | undefined;
  if (!st) return;
  for (const d of displays) d.arp?.(st);
}

/**
 * The display of the Arp. The preview of the cycle: the notes are lines (every pitch the cycle can play, low to high; the height divided by their number + 1), the cycle from
 * left to right in as many columns as it has steps, on every step a bar on the line of its note, as wide as its gate. Idle (nothing held): a preview of 4 notes in grey; playing: the
 * bars in a darker colour of the module, the step that sounds in the bright one. Random without a seed: faint lines, the bars as they are played.
 * With a user order the button view switches it: live is the preview, edit the editor of the order: 16 steps, a row for every note and octave a step uses, a drag
 * moves the note of a step one position at a time, a click makes it a rest or a note.
 */
export function arpDisplay(mi: number, m: Module, id: string, _state: unknown, host: RowHost): ModuleDisplay {
  const unit = theme.grid.unit;
  const c = cell(PAGE_WIDTH * unit.w, 2 * unit.h, "display arp-roll", { display: id, m: mi });
  const cv = h("canvas", { class: "ar-roll" }) as HTMLCanvasElement;
  // the frame of every display (the theme's box: black, a thin line round it), the preview inside it
  const b = theme.display.box;
  const box = h("div", { class: "d-box" });
  box.style.border = `${u(b.strokeWidth)} solid ${b.stroke}`;
  box.style.borderRadius = u(b.radius);
  box.style.background = b.fill;
  // no padding: the grid reaches the frame (the box clips the canvas to its round corners)
  box.style.padding = "0";
  box.style.overflow = "hidden";
  box.append(cv);
  c.area.append(box);
  const bright = colourOf(m.hue);
  const dark = colourOf(m.hue, 32);
  const look = theme.arpPreview;
  let last: ArpViewState | null = null;
  let drawn = "";

  const mine = (): Module => host.chain().modules.find((x) => x.id === m.id) ?? m;
  const direction = (): number => mine().choices?.find((x) => x.id === "direction")?.value ?? 0;
  const isUser = (): boolean => isUserOrder(direction());
  /** The user order that is edited (1..4). */
  const user = (): number => userOf(direction());
  const tables = (): { order: number[]; octave: number[] } => {
    const t = { ...defaultOrderTables(), ...(mine().tables ?? {}) };
    const names = userTables(user());
    return { order: t[names.order], octave: t[names.octave] };
  };
  const chord = (): number[] => (last && last.chord.length > 0 ? last.chord : IDLE_CHORD);
  const gateShare = (): number => Math.max(0, Math.min(1, (mine().knobs.find((k) => k.id === "glen")?.value ?? 64) / 127));

  /** The display edits the user's order (else it shows the preview of the cycle). */
  const isEdit = (): boolean => isUser() && (mine().choices?.find((x) => x.id === "view")?.value ?? 1) === 1;
  /** The step that is dragged with the pointer locked: its bar is outlined (the cursor is hidden). */
  let marked: number | null = null;
  /** The rows of the edit view (positions, low to high) and their view, evenly spaced. */
  const rowsNow = (): number[] => {
    const { order, octave } = tables();
    return packedRows(order, octave);
  };
  const viewOf = (rows: number[]): LineView => ({ top: rows.length - 1, slots: rows.length });
  /** The row of step `i` (null: a rest). */
  const rowOfStep = (rows: number[], i: number): number | null => {
    const { order, octave } = tables();
    const p = stepPos(order, octave, i);
    return p ? rows.indexOf(posIndex(p)) : null;
  };

  /** The canvas in device pixels, sized to its place (null while it is not in the page). */
  /** how many frames the display has waited to be in the page (see paint) */
  let waits = 0;
  const surface = (): { g: CanvasRenderingContext2D; w: number; hgt: number; dpr: number } | null => {
    const r = cv.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return null;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(r.width * dpr);
    const hgt = Math.round(r.height * dpr);
    if (cv.width !== w || cv.height !== hgt) {
      cv.width = w;
      cv.height = hgt;
    }
    const g = cv.getContext("2d");
    return g ? { g, w, hgt, dpr } : null;
  };

  const nameOf = (k: number, o: number): string => posName({ k, o });
  /** The name of a pitch of the preview: the note of the chord it is, in the octave nearest to the chord. */
  const nameOfPitch = (pitch: number, ch: number[]): string => {
    let best: [number, number] | null = null;
    ch.forEach((p, k) => {
      const d = pitch - p;
      if (d % 12 !== 0) return;
      const o = d / 12;
      if (!best || Math.abs(o) < Math.abs(best[1])) best = [k, o];
    });
    return best ? nameOf(best[0], best[1]) : "";
  };

  /**
   * Draw the display: the column of the names at the left (one name for every line, low to high), a faint grid (a vertical line between the columns, a horizontal one through the middle of
   * every line across the steps) and the bars (the line, the gate as a share of the step, the colour; null: none).
   */
  const paint = (names: string[], bars: ({ line: number; gate: number; colour: string; mark?: boolean } | null)[], lines?: boolean): void => {
    const sf = surface();
    if (!sf) {
      // not in the page yet: the next frame — but only while it is on its way into the page (a display taken out by a redraw, or folded, is never in it: a loop for it would run for
      // ever, one more at every redraw, and the page would grow busier and busier). Folded or hidden: the next state draws it again.
      if (!cv.isConnected && waits++ < WAIT_FRAMES) requestAnimationFrame(draw);
      return;
    }
    waits = 0;
    const { g, w, hgt, dpr } = sf;
    g.clearRect(0, 0, w, hgt);
    if (names.length === 0 || bars.length === 0) return;
    const left = Math.round(w * look.names);
    const col = (w - left) / bars.length;
    const space = hgt / (names.length + 1);
    const y = (line: number): number => hgt - (line + 1) * space;
    const px = Math.max(1, Math.round(dpr));
    // the grid: between the columns, and through the lines (across the steps only)
    g.fillStyle = look.grid;
    for (let i = 0; i < bars.length; i++) g.fillRect(Math.round(left + i * col), 0, px, hgt);
    for (let k = 0; k < names.length; k++) g.fillRect(left, Math.round(y(k)), w - left, px);
    // random without a seed: the lines a note can be on, a little stronger
    if (lines) {
      g.fillStyle = look.line;
      for (let k = 0; k < names.length; k++) g.fillRect(left, Math.round(y(k)), w - left, px);
    }
    // the names of the lines (left out when they would be too small to read); never wider than their column: the widest one shown fits it
    const font = (px: number): string => `${Math.round(px)}px system-ui, sans-serif`;
    let size = Math.min(hgt * look.nameSize, space * 0.9);
    const ref = 100;
    g.font = font(ref);
    const widest = Math.max(1, ...names.map((n) => g.measureText(n).width));
    size = Math.min(size, Math.floor((ref * left * 0.9) / widest));
    cv.dataset.nameSize = String(Math.round(size));
    if (size >= look.nameMin) {
      g.fillStyle = look.nameColour;
      g.font = font(size);
      g.textAlign = "center";
      g.textBaseline = "middle";
      names.forEach((n, k) => g.fillText(n, left / 2, y(k)));
    }
    // the bars, on the lines
    const barH = Math.max(dpr, space * look.height);
    bars.forEach((x, i) => {
      if (!x || x.line < 0) return;
      g.fillStyle = x.colour;
      const bw = Math.max(dpr, col * x.gate - dpr);
      const bx = left + i * col + px;
      g.beginPath();
      g.roundRect(bx, y(x.line) - barH / 2, bw, barH, Math.min(barH, bw) * look.radius);
      g.fill();
      // the bar that is dragged with the pointer locked: outlined, where the cursor would be
      if (x.mark) {
        g.strokeStyle = look.dragMark;
        g.lineWidth = 1.5 * px;
        g.stroke();
      }
    });
  };

  const draw = (): void => {
    const st = last;
    const idle = !st || st.idle;
    if (isEdit()) {
      // the editor of the user's order: 16 steps, a row for every position a step uses
      const rows = rowsNow();
      const { order } = tables();
      const share = gateShare();
      // the steps the cycle plays in the bright colour of the module, the others in the dark one; the step that sounds stands out
      const used = userStepsUsed(order, Math.round(mine().knobs.find((k) => k.id === "steps")?.value ?? 0), chord().length);
      paint(rows.map((r) => posName(posAt(r))), Array.from({ length: ORDER_MAX }, (_x, i) => {
        const at = rowOfStep(rows, i);
        return at === null || at < 0 ? null : { line: at, gate: share, colour: !idle && st?.userStep === i ? look.sounding : i < used ? bright : dark, mark: marked === i };
      }));
      return;
    }
    if (!st || st.lines === 0 || st.bars.length === 0) {
      paint([], []);
      return;
    }
    const ch = chord();
    paint(st.pitches.map((p) => nameOfPitch(p, ch)), st.bars.map((x, i) => (x && x.line >= 0 ? { line: x.line, gate: x.gate, colour: st.idle ? look.idle : st.live === i ? bright : dark } : null)), st.free);
  };

  // --- the editor of the user's order -----------------------------------------------------------------------------

  /** Where a pointer is: the step (column), its height (0 top, 1 bottom) and the row under it (the nearest one). */
  const at = (ev: PointerEvent, rows: number[]): { step: number; fy: number; row: number } => {
    const r = cv.getBoundingClientRect();
    // the steps are right of the column of the names
    const left = r.width * look.names;
    const fx = (ev.clientX - r.left - left) / Math.max(1, r.width - left);
    const fy = (ev.clientY - r.top) / Math.max(1, r.height);
    const step = Math.max(0, Math.min(ORDER_MAX - 1, Math.floor(fx * ORDER_MAX)));
    const row = Math.max(0, Math.min(rows.length - 1, Math.round(linePos(viewOf(rows), fy))));
    return { step, fy, row };
  };

  /** Step `i` plays the position `p` or is a rest (null), without a redraw of the strip (a drag goes on). */
  const setStep = (i: number, p: Pos | null): void => {
    let next = setArpTable(host.chain(), m.id, "order", i, p ? p.k + 1 : 0, user());
    if (p) next = setArpTable(next, m.id, "octave", i, p.o, user());
    host.setSilently(next);
  };

  /** Is the pointer on the place where a step is (the row of its bar, in its column)? A rest has no place. */
  const onStep = (p: { step: number; row: number }, rows: number[]): boolean => rowOfStep(rows, p.step) === p.row;
  /** The cursor over the display: a hand over the place of a step (a click: a rest; a drag moves it), a cross hair elsewhere in a column (a click puts the step there); nothing special in live. */
  let dragging = false;
  const cursor = (ev: PointerEvent): void => {
    if (dragging) return;
    const rect = cv.getBoundingClientRect();
    if (!isEdit() || ev.clientX - rect.left < rect.width * look.names) {
      cv.style.cursor = "default";
      return;
    }
    const rows = rowsNow();
    cv.style.cursor = onStep(at(ev, rows), rows) ? "grab" : "crosshair";
  };
  cv.addEventListener("pointermove", cursor);

  cv.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0 || !isEdit()) return;
    // the column of the names is only to read
    const rect = cv.getBoundingClientRect();
    if (ev.clientX - rect.left < rect.width * look.names) return;
    // the drag is the display's: the Track does not pan under it
    ev.preventDefault();
    ev.stopPropagation();
    try {
      cv.setPointerCapture(ev.pointerId);
    } catch {
      /* a synthetic pointer (tests) cannot be captured */
    }
    const x0 = ev.clientX;
    const y0 = ev.clientY;
    const rows0 = rowsNow();
    const first = at(ev, rows0);
    const step = first.step;
    // pressed on the place of the step (the hand) or elsewhere in its column (the cross hair)
    const onItsPlace = onStep(first, rows0);
    const { order, octave } = tables();
    const start = stepPos(order, octave, step);
    dragging = true;
    cv.style.cursor = "grabbing";
    let moved = false;
    // the drag is relative, as a knob: one position for every DRAG_UNITS units up or down from where it was pressed; a step alone on its row keeps its place (the name of
    // its row changes), the rows pack anew when it joins a row or leaves one
    const unitPx = parseFloat(getComputedStyle(cv).getPropertyValue("--u")) || theme.unit;
    let shown = start ? posIndex(start) : -1;
    // how far the pointer went since the press. A drag of a step locks the pointer: the cursor stays where it is (on the bar while its row only changes its name; it
    // comes back there when the drag is over) and the mouse's own movement counts; without the lock (refused, or Esc) the cursor's place counts, from where the lock left it
    const locked = (): boolean => document.pointerLockElement === cv;
    let dx = 0;
    let dy = 0;
    let bx = x0;
    let by = y0;
    let wasLocked = false;
    const move = (e: PointerEvent): void => {
      if (locked()) {
        dx += e.movementX;
        dy += e.movementY;
        wasLocked = true;
      } else {
        if (wasLocked) {
          bx = e.clientX - dx;
          by = e.clientY - dy;
          wasLocked = false;
        }
        dx = e.clientX - bx;
        dy = e.clientY - by;
      }
      if (!moved && Math.hypot(dx, dy) < 3) return;
      if (!moved && start) {
        try {
          const r = cv.requestPointerLock() as unknown as Promise<void> | undefined;
          r?.catch?.(() => undefined);
        } catch {
          // no lock (an old browser): the cursor counts
        }
        marked = step;
      }
      moved = true;
      if (start) {
        const want = Math.max(0, Math.min(POS_COUNT - 1, posIndex(start) + Math.round(-dy / (DRAG_UNITS * unitPx))));
        if (want !== shown) {
          shown = want;
          setStep(step, posAt(want));
        }
      }
      draw();
    };
    const up = (): void => {
      cv.removeEventListener("pointermove", move);
      cv.removeEventListener("pointerup", up);
      cv.removeEventListener("pointercancel", up);
      // a press that never changed the position is a click, also when it shook a little (a finger): on the place of the step it becomes a rest; elsewhere in the column the step
      // goes to the row it was clicked on (a rest becomes that note)
      if (!start || shown === posIndex(start)) {
        setStep(step, onItsPlace ? null : posAt(rows0[first.row]));
      }
      if (locked()) document.exitPointerLock();
      marked = null;
      dragging = false;
      cv.style.cursor = "default";
      // the change is one step of the history
      host.apply(host.chain(), "");
    };
    cv.addEventListener("pointermove", move);
    cv.addEventListener("pointerup", up);
    cv.addEventListener("pointercancel", up);
  });
  cv.title = "the cycle as it will play; with a user order: click in a column to put the step there, click on a step to make it a rest, drag a step up or down (one note at a time; the button view: live or edit)";

  draw();
  repaintOnResize(cv, draw);
  return {
    el: c.el,
    set: () => undefined,
    arp: (st) => {
      // only a change is drawn (the state comes many times a second)
      const key = `${st.rev}|${st.live}|${st.userStep}|${st.chord.join()}`;
      if (key === drawn) return;
      drawn = key;
      last = st;
      draw();
    },
  };
}
