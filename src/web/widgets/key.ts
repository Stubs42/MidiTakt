// A piano key: a button that switches something on and off, drawn as a white key (the whole width) or a black key
// (shorter and dark). The colour of the module lights it. Used by the Scale module, one key for each pitch.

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
  /** the pointer goes down and up on the key (a key that is played while it is held): with `down` the key does not have the tap */
  down?(ev: PointerEvent): void;
  up?(ev: PointerEvent): void;
  /** the pointer goes down on the text of the key */
  label?(ev: PointerEvent): void;
  /** the right mouse button, or a long press */
  open?(): void;
}

export function keyWidget(view: KeyView, on: KeyHandlers): { el: HTMLElement } {
  const ext = view.extend ?? [];
  const el = h("div", { class: `w-cell button key ${view.black ? "black" : "white"}${view.on ? " on" : ""}${view.latched ? " latched" : ""}${ext.map((e) => ` ext-${e}`).join("")}`, title: view.title, data: { ...(view.data ?? {}), key: view.id, taps: "plain" } },
    h("div", { class: "k-face" }, ...(view.label !== undefined ? [h("span", { class: "k-label", text: view.label })] : [])),
    ...ext.map((e) => h("div", { class: `k-ext ${e}` })));
  if (on.down) {
    // a key that is played claims its touches (Safari's own gestures with three fingers took fingers away from the page: src/modules/keys/view.ts)
    el.addEventListener("touchstart", (ev) => ev.preventDefault(), { passive: false });
    el.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0) return;
      // (a press on the text of the key is the text's)
      if ((ev.target as HTMLElement | null)?.closest?.(".k-label") && on.label) return;
      // a second finger of a pinch (the first one was elsewhere) is no key (src/web/gesture.ts)
      if (gesture.pinching) return;
      on.down!(ev);
      // the lift of this finger is heard on the whole page: a Track drawn anew while the key is held (a short tap of a second finger on a slot) takes this key away,
      // and its lift would go nowhere
      const id = ev.pointerId;
      const doc = el.ownerDocument;
      const end = (e: Event): void => {
        if ((e as PointerEvent).pointerId !== id) return;
        doc.removeEventListener("pointerup", end, true);
        doc.removeEventListener("pointercancel", end, true);
        on.up?.(e as PointerEvent);
      };
      doc.addEventListener("pointerup", end, true);
      doc.addEventListener("pointercancel", end, true);
    });
  } else el.addEventListener("click", () => { if (!gesture.pinching) on.press(); });
  if (on.label) {
    const label = el.querySelector(".k-label");
    label?.addEventListener("pointerdown", (ev) => {
      if ((ev as PointerEvent).button !== 0) return;
      on.label!(ev as PointerEvent);
    });
  }
  el.addEventListener("contextmenu", (ev) => {
    if (!on.open) return;
    ev.preventDefault();
    on.open();
  });
  return { el };
}
