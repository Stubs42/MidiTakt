// The button: a wide cell the user can press (look and numbers in theme.ts). It is lit while its state is on
// and wears the colour of what is assigned to it. A press does what the module says (a Fader toggles); the
// right mouse button, or a long press on a touch screen, opens its menu, where an input is assigned (a held button: a long press on its name, base.ts menuOfHeld).

import { cell, menuOfHeld, onNameOf, u } from "./base.ts";
import type { Cell } from "./base.ts";
import { theme } from "./theme.ts";
import { h } from "../dom.ts";

export interface ButtonView {
  /** what the button is called in its module (the input it stands for) */
  id: string;
  /** the width in units of the zoom, when it is not the usual one of a button (a button with a long text) */
  cols?: number;
  /** the height in units of the zoom, when it is not the usual one of a button (the two buttons of a Mix channel: as tall as their box, so a column can pack them) */
  rows?: number;
  /** the name of the button, above it */
  label: string;
  /** what is in the box: the key of the connection, or the state; empty: nothing */
  text?: string;
  /** a line drawing in the box instead of the text (`ramp-down`, `ramp-up`, `triangle`) */
  icon?: string;
  /** a text of 9 or 10 characters is drawn smaller, to fit the box (the mode of a Progress) */
  fit?: boolean;
  /** the state is on: the button is lit */
  lit: boolean;
  /** the colour of the module that provides the input assigned to the button, or null when nothing is */
  colour: string | null;
  /** this is the input that is being connected right now */
  active: boolean;
  /** the button does not apply now: it is dimmed and a tap or the menu does nothing */
  off?: boolean;
  /** drawn dimmed like `off`, but it still reacts to the mouse (a setting that has no meaning at the moment) */
  dimmed?: boolean;
  /** the fill of the box, the fill while it is lit, and the colour of its stroke (and of the stroke while it is lit): a module that gives the button a colour of its own (a Mix column's shade); unset: the theme's */
  fill?: string;
  litFill?: string;
  stroke?: string;
  litStroke?: string;
  title?: string;
  data?: Record<string, string | number>;
}

export interface ButtonHandlers {
  /** a tap */
  press(): void;
  /** a button that is held (a gate) says when it goes down and up instead of being tapped */
  down?(): void;
  up?(): void;
  /** a tap acts when the pointer goes down, not when it comes up (a toggle) */
  pressOnDown?: boolean;
  /** the right mouse button or a long press: the menu */
  open(): void;
}

export interface ButtonCell extends Cell {
  setLit(on: boolean): void;
}

/** The line drawings of a button (the points of a line in a box of 10 x 4: flat, so there is room above and below it in the button): a ramp that falls, a ramp that rises, and a triangle that is open at the bottom (up to the middle and down again). */
export const ICONS: Record<string, string> = {
  "ramp-down": "0.5,0.5 9.5,3.5",
  "ramp-up": "0.5,3.5 9.5,0.5",
  triangle: "0.5,3.5 5,0.5 9.5,3.5",
};

export function buttonWidget(view: ButtonView, on: ButtonHandlers): ButtonCell {
  const t = theme.button;
  const c = cell(view.cols ?? t.cols, view.rows ?? t.rows, `button${view.lit ? " lit" : ""}${view.colour ? " linked" : ""}${view.active ? " active" : ""}${view.off || view.dimmed ? " off" : ""}${view.dimmed ? " dimmed" : ""}`, { slot: view.id, ...view.data });
  if (view.title) c.el.title = view.title;
  const name = h("span", { class: "b-name", text: view.label });
  name.style.fontSize = u(t.name.size);
  name.style.fontWeight = t.name.weight;
  name.style.color = t.name.colour;
  name.style.paddingBottom = u(t.name.gap);
  const box = h("div", { class: "b-box" });
  if (view.colour) {
    const dot = h("span", { class: "b-dot" });
    dot.style.width = u(t.dot);
    dot.style.height = u(t.dot);
    dot.style.background = view.colour;
    box.append(dot);
  }
  const label = h("span", { class: "b-label", text: view.icon ? "" : view.text ?? "" });
  const chars = [...(view.text ?? "")].length;
  label.style.fontSize = u(view.fit && chars > 8 ? (t.label.size * 8) / Math.min(10, chars) : t.label.size);
  label.style.fontWeight = t.label.weight;
  label.style.color = t.label.colour;
  box.append(label);
  // a line drawing: a third of the width of the button, a line as thick as the lines of a display (2 pixels, whatever the zoom)
  const lines = view.icon ? ICONS[view.icon] : undefined;
  if (lines) {
    const ns = "http://www.w3.org/2000/svg";
    const icon = document.createElementNS(ns, "svg");
    icon.setAttribute("viewBox", "0 0 10 4");
    icon.setAttribute("class", "b-icon");
    icon.style.width = u(((view.cols ?? t.cols) / 3));
    icon.style.height = u(((view.cols ?? t.cols) / 3) * 0.4);
    const path = document.createElementNS(ns, "polyline");
    path.setAttribute("points", lines);
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "2");
    path.setAttribute("vector-effect", "non-scaling-stroke");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    icon.append(path);
    label.append(icon);
  }
  box.style.height = u(t.box.height);
  box.style.borderRadius = u(t.box.radius);
  box.style.border = `${u(t.box.strokeWidth)} solid ${view.stroke ?? view.colour ?? t.box.stroke}`;
  box.style.setProperty("--b-fill", view.fill ?? t.box.fill);
  box.style.setProperty("--b-lit", view.litFill ?? t.box.litFill);
  box.style.setProperty("--b-lit-stroke", view.litStroke ?? t.box.litStroke);
  if (view.label === "") c.area.append(box);
  else c.area.append(name, box);
  c.area.classList.add("b-area");
  if (on.down && on.up) {
    const { down, up } = on;
    let held = false;
    // the release is listened for on the whole page while the button is held: the Track may be drawn again under the hand (a Crossfader that morphs a knob of it), and the release then goes to the new
    // button, which did not see the press: the old one must still let go, or the button would stay held in the engine
    const ends = ["pointerup", "pointercancel"] as const;
    const release = (): void => {
      if (!held) return;
      held = false;
      for (const t of ends) document.removeEventListener(t, release);
      c.el.classList.remove("pressed");
      up();
    };
    const shownName = view.label === "" ? null : name;
    c.el.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0 || held || onNameOf(shownName, ev)) return;
      held = true;
      for (const t of ends) document.addEventListener(t, release);
      c.el.classList.add("pressed");
      down();
    });
    c.el.addEventListener("pointerleave", release);
  } else if (on.pressOnDown) {
    c.el.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0) return;
      c.el.classList.add("pressed");
      on.press();
    });
    for (const t of ["pointerup", "pointercancel", "pointerleave"]) c.el.addEventListener(t, () => c.el.classList.remove("pressed"));
  } else {
    c.el.addEventListener("click", () => {
      // a button that does not apply does not react at all: no flash
      if (view.off) return;
      c.el.classList.add("pressed");
      window.setTimeout(() => c.el.classList.remove("pressed"), 120);
      on.press();
    });
  }
  if (on.down && on.up) menuOfHeld(c.el, view.label === "" ? null : name, on.open);
  else {
    c.el.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      on.open();
    });
  }
  return Object.assign(c, { setLit: (lit: boolean) => c.el.classList.toggle("lit", lit) });
}
