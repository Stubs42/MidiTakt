// A keyboard played by hand (the Keys module): one canvas for the module's whole life, put into every drawing of its Track anew. A touch's events go to the element it
// went down on; a Track drawn anew made a new canvas, and the fingers on the old one were lost to the page, their lift too.
// The canvas, its listeners and its fingers (src/web/keyholds.ts) stay; a drawing tells it how to read a place (`hit`) and what to do with a change.

import { h } from "./dom.ts";
import { repaintOnResize } from "./widgets/base.ts";
import { gesture } from "./gesture.ts";
import { KeyHolds, onLetGo, type HeldKey, type KeyChange } from "./keyholds.ts";

/** What the drawing of the keyboard on the screen now does for it. */
export interface KeyboardView {
  /** the key at a place (px in the canvas) and the velocity it plays with */
  hit(x: number, y: number): HeldKey | null;
  /** a press on a key that latches (or lets a latch go) instead of holding it: true */
  latchPress(k: HeldKey, shift: boolean): boolean;
  /** set the keys held by hand that changed, and draw */
  apply(changes: KeyChange[]): void;
  showTip(x: number, y: number, ev: PointerEvent): void;
  hideTip(): void;
  menu(ev: MouseEvent): void;
  paint(): void;
}

export interface Keyboard {
  cv: HTMLCanvasElement;
  holds: KeyHolds;
  /** the drawing on the screen now (the last one made) */
  view: KeyboardView | null;
}

const keyboards = new Map<string, Keyboard>();

/** The keyboard of `key` (Track id / module id / display), made once. */
export function keyboardOf(key: string): Keyboard {
  const known = keyboards.get(key);
  if (known) return known;
  const cv = h("canvas", { class: "hd-tape kb-keys", data: { taps: "plain" } }) as HTMLCanvasElement;
  const kb: Keyboard = { cv, holds: new KeyHolds(), view: null };
  keyboards.set(key, kb);
  const at = (x: number, y: number): { x: number; y: number } => {
    const r = cv.getBoundingClientRect();
    return { x: x - r.left, y: y - r.top };
  };

  // Fingers: every touch event lists the fingers on the keyboard now (`targetTouches`); the keys under them are what is held. A finger that goes down to latch a key,
  // as the second finger of a pinch (src/web/gesture.ts) or on no key holds nothing. The keyboard claims its touches (touchstart default-prevented): Safari's own
  // gestures took fingers away from the page without a word.
  const onTouch = (ev: TouchEvent): void => {
    const v = kb.view;
    if (ev.type === "touchstart") ev.preventDefault();
    if (!v) return;
    const fresh = ev.type === "touchstart" ? new Set(Array.from(ev.changedTouches, (t) => t.identifier)) : null;
    const now = Array.from(ev.targetTouches, (t) => {
      const p = at(t.clientX, t.clientY);
      let key = v.hit(p.x, p.y);
      if (key && fresh?.has(t.identifier) && (gesture.pinching || v.latchPress(key, false))) key = null;
      return { id: t.identifier, key };
    });
    v.apply(kb.holds.hold("touch", now));
  };
  for (const t of ["touchstart", "touchmove", "touchend", "touchcancel"]) cv.addEventListener(t, onTouch as EventListener, { passive: false });

  // The mouse (and a pen): its one key while it is down, captured; moving over the keys plays them one after the other.
  let mouseId: number | null = null;
  cv.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0) return;
    // the keyboard is the display's: the Track does not pan under it
    ev.stopPropagation();
    ev.preventDefault();
    const v = kb.view;
    // (fingers are the touch events')
    if (!v || ev.pointerType === "touch") return;
    const p = at(ev.clientX, ev.clientY);
    const k = v.hit(p.x, p.y);
    if (!k || v.latchPress(k, ev.shiftKey)) return;
    mouseId = ev.pointerId;
    try {
      cv.setPointerCapture(ev.pointerId);
    } catch {
      // a pointer that is not active (a test): the key is played without the capture
    }
    v.apply(kb.holds.hold("mouse", [{ id: ev.pointerId, key: k }]));
  });
  const mouseUp = (ev: PointerEvent): void => {
    if (ev.pointerId !== mouseId) return;
    mouseId = null;
    kb.view?.apply(kb.holds.hold("mouse", []));
  };
  cv.addEventListener("pointerup", mouseUp);
  cv.addEventListener("pointercancel", mouseUp);
  cv.addEventListener("pointerleave", () => kb.view?.hideTip());
  cv.addEventListener("pointermove", (ev) => {
    const v = kb.view;
    if (!v) return;
    const p = at(ev.clientX, ev.clientY);
    v.showTip(p.x, p.y, ev);
    if (ev.pointerId !== mouseId) return;
    const k = v.hit(p.x, p.y);
    if (k) v.apply(kb.holds.hold("mouse", [{ id: ev.pointerId, key: k }]));
  });
  cv.addEventListener("contextmenu", (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    kb.view?.menu(ev);
  });
  repaintOnResize(cv, () => kb.view?.paint());
  // Panic lets go of every key held by hand (src/web/keyholds.ts letGoAll); the keyboard is the module's, also while its Track is folded
  onLetGo({ isConnected: true }, () => kb.view?.apply(kb.holds.clear()));
  return kb;
}
