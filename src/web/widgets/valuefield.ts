// A small number field that is dragged like a knob (up and down; Shift for fine steps, Ctrl+Shift for finer ones) and typed in by a tap:
// a tap without a drag lets you type the number (Enter or leaving the field commits, Escape cancels).
// Used where a knob would be too tall, like the weights of the Scale module. A field that is a knob is the same draggable, connectable
// value as a knob, drawn as a field: with the scale key held a drag changes the scale of its input, shown as a thin bar under the number in the colour of
// its source (from the middle: to the right border at +100 %, to the left border at ±200 %), and while its cable is a number it shows what it comes to.

import { h } from "../dom.ts";
import { isHeld } from "../keys.ts";
import { doubleTap, forgetTap } from "./base.ts";
import { scaleText } from "./knob.ts";
import { theme } from "./theme.ts";

export interface ValueFieldView {
  id: string;
  value: number;
  min: number;
  max: number;
  /** how the value is shown (default: the number and its unit) and what a tap puts in the field to be edited (default: the number) */
  toText?(value: number): string;
  toEdit?(value: number): string;
  title: string;
  data?: Record<string, string | number>;
  /** a name above the field (without it the field stands alone) */
  label?: string;
  /** the name is on the left of the field */
  labelLeft?: boolean;
  /** the value the field stands on for a value (`snap`) */
  snapValue?: (value: number) => number;
  /** values for one pixel of dragging: normal, and with Shift held (Ctrl+Shift: a quarter of that). Default: 0.6 and 0.1 */
  step?: number;
  fine?: number;
  /** the field is a knob with a cable: the colour of what gives it its input (the number shows it) */
  colour?: string;
  /** a field that is a knob: the scale of its input (-1 .. 1), and what its value, its input (0..1) and the scale come to */
  scale?: number;
  out?: (value: number, norm: number, scale: number) => number;
  /** the field shows what it comes to while its cable gives something (its own value is only what it adds) */
  showResult?: boolean;
  sample?: (norm: number, scale: number) => number | null;
  /** false: the value does not apply (its cable alone is: dimmed); the scale of the input can still be changed */
  active?: boolean;
  /** locked to its cable: it shows what the cable makes, and a drag or a tap does not change it (the scale key still sets the scale of its input) */
  fixed?: boolean;
  /** the field only shows a number (the pitch that comes out): it is not dragged or typed into */
  readOnly?: boolean;
}

export interface ValueFieldHandlers {
  /** while the field is dragged: the page keeps the value without a redraw (it would disturb the drag) */
  change(value: number): void;
  /** the drag is over: the page may redraw */
  release(): void;
  /** typed text is final: the page checks it */
  commit(text: string): void;
  /** a double click: back to the default */
  reset?(): void;
  /** the right mouse button, or a long press */
  open?(): void;
  /** the scale of the input while it is dragged (the scale key held), and a double tap with the key held: back to 0 */
  changeScale?(scale: number): void;
  resetScale?(): void;
}

export interface ValueField {
  el: HTMLElement;
  input: HTMLInputElement;
  setLive(text: string | null, drawn?: boolean): void;
  /** the input of a field that is a knob, 0..1 (null: none): the number shows what it comes to */
  setInput(norm: number | null): void;
  /** the value changed elsewhere (a Crossfader morphs it): drawn in place; nothing while the field is dragged or typed in */
  setValue(v: number): void;
}

/** Values for one pixel of dragging, and with Shift held. */
const STEP = 0.6;
const FINE = 0.1;

export function valueFieldWidget(view: ValueFieldView, on: ValueFieldHandlers): ValueField {
  let value = view.value;
  let scale = view.scale ?? 0;
  let input_: number | null = null;
  const connected = view.colour !== undefined && view.out !== undefined;
  const shown = (v: number): string => (view.toText ? view.toText(v) : String(v));
  const edited = (v: number): string => (view.toEdit ? view.toEdit(v) : String(v));
  const result = (): number => (connected && input_ !== null ? view.out!(value, input_, scale) : value);
  /** what a cable makes of the field, as it shows it: whole numbers, two places on a small range */
  const tidy = (v: number): number => (Math.abs(view.max - view.min) > 16 ? Math.round(v) : +v.toFixed(2));
  const input = h("input", { class: "vf-input", attrs: { type: "text", inputmode: "numeric", readonly: "", value: shown(value), spellcheck: "false" } }) as HTMLInputElement;
  if (view.colour && !view.sample) input.style.color = view.colour;
  // the scale of the input: a thin bar under the number, from the middle
  const bar = connected && !view.sample ? h("span", { class: "vf-scale" }) : null;
  if (bar && view.colour) bar.style.background = view.colour;
  const dots = view.sample ? h("span", { class: "vf-dots" }, h("i", { class: "source" }), h("i", { class: "value" })) : null;
  const sourceDot = dots?.firstElementChild as HTMLElement | undefined;
  const valueDot = dots?.lastElementChild as HTMLElement | undefined;
  const box = h("span", { class: "vf-box" }, input, bar, dots);
  const name = view.label ? h("span", { class: "vf-name", text: view.label }) : null;
  const el = h("div", { class: `w-cell button vfield${name ? " labelled" : ""}${name && view.labelLeft ? " left" : ""}${connected ? " linked" : ""}${view.active === false ? " off" : ""}${view.readOnly ? " locked" : ""}`, title: view.title, data: { ...(view.data ?? {}), field: view.id } }, ...(name ? [name, box] : [box]));
  const clamp = (v: number) => Math.max(view.min, Math.min(view.max, v));

  const drawScale = (): void => {
    if (!bar) return;
    // right of the middle up to the right border for +100 %, left of it up to the left border for ±200 % (a bipolar swing)
    const w = Math.min(50, Math.abs(scale) * 50);
    bar.style.left = scale >= 0 ? "50%" : `${50 - w}%`;
    bar.style.width = `${w}%`;
  };
  drawScale();

  let typing = false;
  /** the field is dragged */
  let held = false;
  let cancelled = false;
  let scaling = false;
  let liveText: string | null = null;
  /** the number in the field: what the page says, else what the value comes to (with a cable that is a number) or the value */
  const draw = (): void => {
    if (sourceDot && valueDot) {
      const at = (v: number) => `${(clamp(v) - view.min) * 100 / (view.max - view.min || 1)}%`;
      const sample = input_ === null ? null : view.sample?.(input_, scale) ?? null;
      sourceDot.hidden = sample === null;
      if (sample !== null) {
        sourceDot.style.left = at(sample);
        sourceDot.style.background = view.colour ?? "";
      }
      valueDot.style.left = at(value);
    }
    if (typing) return;
    // red: what a cable makes of it lies past the range it shows (it may, up to the limits of the module)
    const eff = result();
    el.classList.toggle("past", !!view.showResult && input_ !== null && (eff < view.min || eff > view.max));
    input.value = scaling ? scaleText(scale) : liveText ?? shown(view.showResult ? tidy(eff) : value);
  };
  const finishTyping = () => {
    if (!typing) return;
    typing = false;
    input.readOnly = true;
    if (cancelled) draw();
    else if (input.value.trim() !== edited(value)) on.commit(input.value);
    else draw();
    cancelled = false;
  };
  input.addEventListener("keydown", (ev) => {
    if (!typing) return;
    if (ev.key === "Enter") input.blur();
    else if (ev.key === "Escape") {
      cancelled = true;
      input.blur();
    }
  });
  input.addEventListener("blur", finishTyping);

  input.addEventListener("pointerdown", (ev) => {
    if (typing || view.readOnly) return; // the browser does the editing; a field that only shows a number is not dragged
    if (ev.pointerType === "mouse" && ev.button !== 0) return;
    const withScale = connected && !!on.changeScale && isHeld(theme.knob.scaleKey);
    // a field that does not apply only takes the scale of its input
    if ((view.active === false || view.fixed) && !withScale) return;
    ev.preventDefault();
    held = true;
    const y0 = ev.clientY;
    const v0 = value;
    const s0 = scale;
    let moved = false;
    scaling = withScale;
    draw();
    const move = (e: PointerEvent) => {
      const dy = y0 - e.clientY;
      if (!moved && Math.abs(dy) < 3) return;
      moved = true;
      if (scaling) {
        // the scale spans -1 .. 1, as on a knob
        let s = Math.max(-1, Math.min(1, s0 + (dy / (e.shiftKey ? theme.knob.dragPxFine : theme.knob.dragPx)) * 2));
        s = Math.round(s * 100) / 100;
        if (Math.abs(s) < theme.knob.scale.snap) s = 0;
        if (s !== scale) {
          scale = s;
          drawScale();
          draw();
          on.changeScale?.(s);
        }
        return;
      }
      const fine = view.fine ?? FINE;
      const v = clamp(Math.round(v0 + dy * (e.shiftKey && e.ctrlKey ? fine / 4 : e.shiftKey ? fine : view.step ?? STEP)));
      if (v !== value) {
        value = view.snapValue ? view.snapValue(v) : v;
        draw();
        on.change(value);
      }
    };
    const up = () => {
      held = false;
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", up);
      const wasScaling = scaling;
      scaling = false;
      draw();
      if (moved) {
        forgetTap();
        on.release();
        return;
      }
      // a double tap with the scale key held: the scale back to 0
      if (wasScaling) {
        if (doubleTap(`${view.data?.m ?? ""}:${view.id}:scale`)) {
          scale = 0;
          drawScale();
          on.changeScale?.(0);
          on.resetScale?.();
        }
        return;
      }
      // a tap: type the number (without its unit)
      typing = true;
      input.readOnly = false;
      input.value = edited(value);
      input.focus();
      input.select();
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", up);
  });
  // a double click is the default again (the first tap of it has opened the field for typing: that is over)
  input.addEventListener("dblclick", () => {
    if (!on.reset || isHeld(theme.knob.scaleKey)) return;
    cancelled = true;
    input.blur();
    on.reset();
  });
  el.addEventListener("contextmenu", (ev) => {
    if (!on.open) return;
    ev.preventDefault();
    on.open();
  });
  // what the page shows instead of the value (the seed that was drawn: a seed of 0 is random)
  let liveDrawn = false;
  const setLive = (text: string | null, drawn = false): void => {
    if (text === liveText && drawn === liveDrawn) return;
    liveText = text;
    liveDrawn = drawn;
    el.classList.toggle("live", text !== null);
    // a number that was drawn is shown in italics: it is not a number that was typed in
    el.classList.toggle("drawn", text !== null && drawn);
    draw();
  };
  const setInput = (norm: number | null): void => {
    if (norm === input_) return;
    input_ = norm;
    if (view.showResult || view.sample) draw();
  };
  const setValue = (v: number): void => {
    if (held || typing || v === value) return;
    value = v;
    draw();
  };
  if (view.sample) draw();
  return { el, input, setLive, setInput, setValue };
}
