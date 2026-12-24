// The field: a black box that looks like an entry field, with an optional label above or beside it (look
// and numbers in theme.ts). It may be typed in (a number, a name) or only offer its list of values. On a
// touch screen a tap opens the list, so the keyboard does not cover the page; with a mouse an editable
// field is typed in and the arrow opens the list.

import { cell, u } from "./base.ts";
import type { Cell } from "./base.ts";
import { theme } from "./theme.ts";
import { h } from "../dom.ts";

export interface FieldView {
  id: string;
  label: string;
  /** the value as text */
  value: string;
  /** true: the field can be typed in (the channel); false: it only offers its list (the device) */
  editable: boolean;
  /** a number field: the soft keyboard of a phone shows digits */
  numeric?: boolean;
  /** the width in grid units; omitted: the whole width of the module */
  units?: number;
  /** override of the theme: where the label is, and how it is aligned above the box */
  labelPosition?: "above" | "left";
  labelAlign?: "left" | "center" | "right";
  /** only shows a text (a status): no list, no arrow, nothing to open */
  info?: boolean;
  /** false: the field does not apply at the moment and is dimmed */
  active: boolean;
  title?: string;
  data?: Record<string, string | number>;
}

export interface FieldHandlers {
  /** typed text is final (Enter, or the field is left); the page checks it and redraws */
  commit(text: string): void;
  /** the list of values: a tap on a touch screen, a click on a field that cannot be typed in, the arrow */
  open(): void;
  menu?(): void;
  reset?(): void;
}

export interface FieldCell extends Cell {
  input: HTMLInputElement;
}

export function fieldWidget(view: FieldView, on: FieldHandlers): FieldCell {
  const t = theme.field;
  const unitW = theme.grid.unit.w;
  const c = cell(view.units !== undefined ? view.units * unitW : unitW, t.rows, `field${view.active ? "" : " off"}${view.units === undefined ? " wide" : ""}`, { field: view.id, ...view.data });
  // the whole width of the module, or a number of units: the cell is the grid's, the box draws itself in it
  if (view.units === undefined) c.el.style.width = "100%";
  c.el.title = view.title ?? `${view.label}: ${view.value}`;
  c.el.style.setProperty("--k-dimmed", String(t.dimmedOpacity));

  const position = view.labelPosition ?? t.label.position;
  const align = view.labelAlign ?? t.label.align;
  const lab = t.label;
  const b = t.box;
  const label = h("span", { class: "f-label", text: view.label });
  label.style.fontSize = u(lab.size);
  label.style.fontWeight = lab.weight;
  label.style.color = lab.colour;
  label.style.textAlign = align;
  if (position === "left") label.style.width = u(lab.leftWidth);
  else label.style.paddingBottom = u(lab.gap);

  const input = h("input", { class: "f-input", attrs: { type: "text", value: view.value, spellcheck: "false", autocomplete: "off", ...(view.numeric ? { inputmode: "numeric" } : {}), ...(view.editable ? {} : { readonly: "" }) } });
  input.style.fontSize = u(b.size);
  input.style.fontWeight = b.weight;
  input.style.fontFamily = b.font;
  input.style.color = b.colour;
  const arrow = t.arrow.show && !view.info ? h("span", { class: "f-arrow", text: "▾", title: "the list of values" }) : null;
  if (arrow) {
    arrow.style.width = u(t.arrow.width);
    arrow.style.color = t.arrow.colour;
  }
  const box = h("div", { class: "f-box" }, input, arrow);
  box.style.height = u(b.height);
  box.style.background = b.fill;
  box.style.border = `${u(b.strokeWidth)} solid ${b.stroke}`;
  box.style.borderRadius = u(b.radius);
  box.style.paddingLeft = u(b.paddingX);
  box.style.paddingRight = arrow ? "0" : u(b.paddingX);
  box.style.setProperty("--f-focus", b.focusStroke);
  c.area.classList.add("f-area", `f-${position}`);
  c.area.append(label, box);

  // a tap on a touch screen opens the list; the keyboard stays away
  let pointer = "mouse";
  box.addEventListener("pointerdown", (ev) => {
    pointer = ev.pointerType;
  });
  box.addEventListener("mousedown", (ev) => {
    if (pointer === "touch" || !view.editable) ev.preventDefault();
  });
  // the right mouse button opens the list of values (not for a status)
  box.addEventListener("contextmenu", (ev) => {
    if (view.info) return;
    ev.preventDefault();
    (on.menu ?? on.open)();
  });
  box.addEventListener("dblclick", (ev) => {
    if (!on.reset) return;
    ev.preventDefault();
    on.reset();
  });
  box.addEventListener("click", (ev) => {
    if (view.info) return;
    if (ev.target === arrow) {
      on.open();
      return;
    }
    if (!view.editable || pointer === "touch") on.open();
    else input.focus();
  });
  if (view.editable) {
    let cancelled = false;
    input.addEventListener("focus", () => input.select());
    input.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") {
        cancelled = true;
        input.value = view.value;
        input.blur();
      } else if (ev.key === "ArrowDown" && ev.altKey) on.open();
    });
    input.addEventListener("blur", () => {
      if (!cancelled && input.value !== view.value) on.commit(input.value);
      cancelled = false;
      input.value = view.value;
    });
  }
  return Object.assign(c, { input });
}
