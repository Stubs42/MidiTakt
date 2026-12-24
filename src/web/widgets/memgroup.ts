// The groups of a sequencer's side panel (the Turing, Progress): a framed group with a small title, rows of buttons, and the memory: 16 slots in a grid of four by four and a row of
// buttons that act on the selected slot. One look for every module that has them (the classes `tu-…` of the Turing, where they were first).

import { h } from "../dom.ts";

/** A framed group with its title on top and its rows under it. */
export function groupEl(cls: string, title: string, ...rows: HTMLElement[]): HTMLElement {
  return h("div", { class: `tu-group ${cls}` }, h("div", { class: "tu-grouptitle", text: title }), ...rows);
}

/** A row of buttons in a group: they share its width. */
export const rowEl = (...buttons: (HTMLElement | null)[]): HTMLElement => h("div", { class: "tu-row" }, ...buttons.filter((b): b is HTMLElement => b !== null));

/** A button of a group. */
export const groupBtn = (label: string, title: string, run: () => void, cls = ""): HTMLElement => h("button", { class: `tu-btn${cls ? ` ${cls}` : ""}`, text: label, title, on: { click: run } });

export interface MemoryGroup {
  el: HTMLElement;
  slots: HTMLElement[];
  /** show which slots hold something, which is active (-1: none) and which is selected; a module that plays a slot of its own (a Sequencer) also which plays, which is pending and which carry a mark */
  paint(filled: (s: number) => boolean, active: number, selected: number, plays?: { playing: number; pending: number | null; marked: (s: number) => boolean; left?: number | null }): void;
}

/** The memory: the slots (a click selects one; the right mouse button may open a menu of it), then the buttons that act on the selected slot. */
export function memoryGroup(o: { count: number; slotTitle: (s: number) => string; pick: (s: number, ev: MouseEvent) => void; slotMenu?: (s: number) => void; buttons: HTMLElement[]; extraRows?: HTMLElement[][] }): MemoryGroup {
  const mem = h("div", { class: "tu-mem" });
  const slots: HTMLElement[] = [];
  for (let s = 0; s < o.count; s++) {
    const b = h("button", { class: "tu-slot", text: String(s + 1), data: { slot: s }, title: o.slotTitle(s), on: { click: (ev: Event) => o.pick(s, ev as MouseEvent) } });
    if (o.slotMenu) {
      const menu = o.slotMenu;
      b.addEventListener("contextmenu", (ev) => {
        ev.preventDefault();
        menu(s);
      });
    }
    slots.push(b);
    mem.append(b);
  }
  const el = groupEl("tu-memgroup", "memory", mem, rowEl(...o.buttons), ...(o.extraRows ?? []).map((row) => rowEl(...row)));
  return {
    el,
    slots,
    paint: (filled, active, selected, plays) => slots.forEach((b, s) => {
      b.classList.toggle("filled", filled(s));
      b.classList.toggle("active", active === s);
      b.classList.toggle("sel", selected === s);
      b.classList.toggle("playing", plays?.playing === s);
      b.classList.toggle("pending", plays?.pending === s);
      // (a pending slot counts down the steps until it lands: −n, ? while not known)
      const text = plays && plays.pending === s && plays.left !== undefined ? (plays.left === null ? "?" : `\u2212${plays.left}`) : String(s + 1);
      if (b.textContent !== text) b.textContent = text;
      b.classList.toggle("marked", !!plays?.marked(s));
    }),
  };
}
