// A knob drawn as a button (a knob of a Knobs module): in the cell of a knob, the name under it where the name of a knob is. Half (the default): a box as high as the other buttons, centred on
// where the circle of the knob would be; full: a square in place of the circle. It is lit while the knob is on and wears the colour of what is connected to it. A push or a click button says when it
// goes down and up, a toggle acts when it goes down; the right mouse button (or a long press) opens the menu of the knob.

import { areaSize, cell, menuOfHeld, onNameOf, u } from "./base.ts";
import type { Cell } from "./base.ts";
import { theme } from "./theme.ts";
import { h } from "../dom.ts";

export interface KnobButtonView {
  id: string;
  label: string;
  /** the knob is on: the button is lit */
  lit: boolean;
  full: boolean;
  /** the colour of the module whose output is connected to the knob, or null */
  colour: string | null;
  title?: string;
  /** the key of the computer keyboard that plays it, as shown: small in its box */
  hotkey?: string;
  data?: Record<string, string | number>;
}

export interface KnobButtonHandlers {
  /** a push or a click button: down and up (the release is listened for on the whole page) */
  down?(): void;
  up?(): void;
  /** a toggle: a press, when the pointer goes down */
  press?(): void;
  open(): void;
}

export interface KnobButtonCell extends Cell {
  setLit(on: boolean): void;
}

/**
 * How far a button (half a knob cell high) is moved down so that the middle of its box is at the height of the middle of the circle of a knob whose cell begins where the button's does:
 * its name is above the box (one line of its size, then its gap), the two are centred in the area of the button. (The CSS gives the name of such a button a line height of 1.)
 */
export function onArcShift(): number {
  const b = theme.button;
  const { h: ah } = areaSize(b.cols, b.rows);
  const content = b.name.size + b.name.gap + b.box.height;
  const boxMiddle = (ah - content) / 2 + b.name.size + b.name.gap + b.box.height / 2;
  return knobGeometry().cy - boxMiddle;
}

/** The middle of the circle of a knob in its area (u from the top), and the top of its name: as `knobWidget` places them. */
function knobGeometry(): { cy: number; labelTop: number; dial: number } {
  const t = theme.knob;
  const { h: ah } = areaSize(t.cols, t.rows);
  const d = t.dial;
  const lift = t.label.lift;
  const content = t.value.padding * 2 + t.value.size + d.padding * 2 + d.size + t.label.padding * 2 + t.label.size - lift;
  const shift = Math.max(0, (ah - content) / 2);
  const dialTop = shift + t.value.padding * 2 + t.value.size;
  return { cy: dialTop + d.padding + d.size / 2, labelTop: dialTop + d.padding * 2 + d.size - lift, dial: d.size };
}

export function knobButtonWidget(view: KnobButtonView, on: KnobButtonHandlers): KnobButtonCell {
  const t = theme.knob;
  const b = theme.button;
  const c = cell(t.cols, t.rows, `knobbtn${view.full ? " full" : ""}${view.lit ? " lit" : ""}${view.colour ? " linked" : ""}`, { knob: view.id, ...view.data });
  if (view.title) c.el.title = view.title;
  const { w } = areaSize(t.cols, t.rows);
  const g = knobGeometry();
  const side = view.full ? g.dial : b.box.height;
  const width = view.full ? g.dial : w - 0.6;
  const box = h("div", { class: "kb-box" });
  box.style.left = u((w - width) / 2);
  box.style.width = u(width);
  box.style.top = u(g.cy - side / 2);
  box.style.height = u(side);
  box.style.borderRadius = u(b.box.radius);
  box.style.border = `${u(b.box.strokeWidth)} solid ${view.colour ?? b.box.stroke}`;
  box.style.setProperty("--b-fill", b.box.fill);
  box.style.setProperty("--b-lit", b.box.litFill);
  box.style.setProperty("--b-lit-stroke", b.box.litStroke);
  const name = h("div", { class: "kb-name", text: view.label });
  // (the name of a knob is lifted into the open bottom of its arc; a square has no opening: its name goes under it)
  name.style.top = u(Math.max(g.labelTop + t.label.padding, g.cy + side / 2 + 0.25));
  name.style.fontSize = u(t.label.size);
  name.style.color = t.label.colour;
  c.area.classList.add("kb-area");
  c.area.append(box, name);
  // its key, small in the middle of the box
  if (view.hotkey) {
    const key = h("div", { class: "kb-key", text: view.hotkey });
    key.style.fontSize = u(t.label.size);
    box.append(key);
  }

  const shownName = view.label === "" ? null : name;
  if (on.down && on.up) {
    const { down, up } = on;
    let held = false;
    // the release is listened for on the whole page while the button is held: the Track may be drawn again under the hand, and the old button must still let go
    const ends = ["pointerup", "pointercancel"] as const;
    const release = (): void => {
      if (!held) return;
      held = false;
      for (const x of ends) document.removeEventListener(x, release);
      c.el.classList.remove("pressed");
      up();
    };
    c.el.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0 || held || onNameOf(shownName, ev)) return;
      ev.stopPropagation();
      held = true;
      for (const x of ends) document.addEventListener(x, release);
      c.el.classList.add("pressed");
      down();
    });
  } else if (on.press) {
    const press = on.press;
    c.el.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0) return;
      ev.stopPropagation();
      c.el.classList.add("pressed");
      press();
    });
    for (const x of ["pointerup", "pointercancel", "pointerleave"]) c.el.addEventListener(x, () => c.el.classList.remove("pressed"));
  }
  if (on.down && on.up) {
    // (its name takes the finger: a long press there opens the menu)
    c.el.classList.add("held");
    menuOfHeld(c.el, shownName, on.open);
  }
  else {
    c.el.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      on.open();
    });
  }
  return { ...c, setLit: (lit: boolean) => c.el.classList.toggle("lit", lit) };
}
