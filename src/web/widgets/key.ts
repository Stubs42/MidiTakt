// A piano key: a button that switches something on and off, drawn as a white key (the whole width) or a black key
// (shorter and dark). The colour of the module lights it. Scale (one key for each pitch, played by hand: src/web/keyboard.ts) and Harmony (a tap switches it).

import { h } from "../dom.ts";
import { gesture } from "../gesture.ts";

export interface KeyView {
  id: string;
  on: boolean;
  black: boolean;
  /** a white key: its body continues behind the black key above and below it */
  extend?: ("up" | "down")[];
  title: string;
  data?: Record<string, string | number>;
  /** the key is on and stays on (latched): a little stronger than a key that is only held */
  latched?: boolean;
  /** a text on the key (the name of the lowest key, C4); it takes presses of its own (`label` of the handlers) */
  label?: string;
}

export interface KeyHandlers {
  /** a tap on the key */
  press(): void;
  /** the right mouse button, or a long press */
  open?(): void;
}

const keyClass = (view: KeyView): string => {
  const ext = view.extend ?? [];
  return `w-cell button key ${view.black ? "black" : "white"}${view.on ? " on" : ""}${view.latched ? " latched" : ""}${ext.map((e) => ` ext-${e}`).join("")}`;
};

/** The key as it looks, without handlers (a key played by hand: src/web/keyboard.ts hears it). */
export function keyFace(view: KeyView): HTMLElement {
  return h("div", { class: keyClass(view), title: view.title, data: { ...(view.data ?? {}), key: view.id, taps: "plain" } },
    h("div", { class: "k-face" }, ...(view.label !== undefined ? [h("span", { class: "k-label", text: view.label })] : [])),
    ...(view.extend ?? []).map((e) => h("div", { class: `k-ext ${e}` })));
}

/** Show `view` on a key made by `keyFace`, in place: its children stay (a finger on the key is on one of them). */
export function showKeyFace(el: HTMLElement, view: KeyView): void {
  el.className = keyClass(view);
  el.title = view.title;
  for (const [k, v] of Object.entries(view.data ?? {})) el.dataset[k] = String(v);
  const label = el.querySelector<HTMLElement>(".k-label");
  if (label && view.label !== undefined) label.textContent = view.label;
  else if (view.label !== undefined) el.querySelector(".k-face")?.append(h("span", { class: "k-label", text: view.label }));
  else label?.remove();
}

/** A key that switches something with a tap (Harmony); keys played while they are held are src/web/keyboard.ts's. */
export function keyWidget(view: KeyView, on: KeyHandlers): { el: HTMLElement } {
  const el = keyFace(view);
  el.addEventListener("click", () => { if (!gesture.pinching) on.press(); });
  el.addEventListener("contextmenu", (ev) => {
    if (!on.open) return;
    ev.preventDefault();
    on.open();
  });
  return { el };
}
