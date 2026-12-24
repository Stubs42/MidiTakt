// Keys played by hand (the Keys module's keyboard, each key of Scale): one element for the module's whole life, put into every drawing of its Track anew. A touch's
// events go to the element it went down on; a Track drawn anew made new elements, and the fingers on the old ones were lost to the page, their lift too.
// The element, its listeners and its fingers (src/web/keyholds.ts) stay; a drawing tells it how to read a place (`hit`) and what to do with a change.

import { gesture } from "./gesture.ts";
import { KeyHolds, onLetGo, type HeldKey, type KeyChange } from "./keyholds.ts";
import { repaintOnResize } from "./widgets/base.ts";

/** What the drawing on the screen now does for the element. */
export interface KeyboardView {
  /** the key at a place (px in the element) and the velocity it plays with */
  hit(x: number, y: number): HeldKey | null;
  /** a press on a key that latches (or lets a latch go) instead of holding it: true */
  latchPress(k: HeldKey, shift: boolean): boolean;
  /** set the keys held by hand that changed, and show them */
  apply(changes: KeyChange[]): void;
  menu(ev: MouseEvent): void;
  /** draw (a canvas: at its new size) */
  paint?(): void;
  /** the pointer over the element (a tip), and away */
  hover?(x: number, y: number, ev: PointerEvent): void;
  leave?(): void;
  /** a press on the text of a key (Scale: the octave handle): its own, no key is played */
  label?(ev: PointerEvent): void;
}

export interface Keyboard {
  el: HTMLElement;
  holds: KeyHolds;
  /** the drawing on the screen now (the last one made) */
  view: KeyboardView | null;
}

const keyboards = new Map<string, Keyboard>();

/** a press on the text of a key */
const onLabel = (t: EventTarget | null): boolean => !!(t as HTMLElement | null)?.closest?.(".k-label");

/** The keys of `key` (Track id / module id / display), their element made by `make` once. */
export function keyboardOf(key: string, make: () => HTMLElement): Keyboard {
  const known = keyboards.get(key);
  if (known) return known;
  const el = make();
  const kb: Keyboard = { el, holds: new KeyHolds(), view: null };
  keyboards.set(key, kb);
  const at = (x: number, y: number): { x: number; y: number } => {
    const r = el.getBoundingClientRect();
    return { x: x - r.left, y: y - r.top };
  };

  // Fingers: every touch event lists the fingers on the element now (`targetTouches`); the keys under them are what is held. A finger that goes down to latch a key,
  // as the second finger of a pinch (src/web/gesture.ts), on the text of a key or on no key holds nothing. The element claims its touches (touchstart
  // default-prevented): Safari's own gestures took fingers away from the page without a word.
  const onTouch = (ev: TouchEvent): void => {
    const v = kb.view;
    if (ev.type === "touchstart") ev.preventDefault();
    if (!v) return;
    const fresh = ev.type === "touchstart" ? new Set(Array.from(ev.changedTouches, (t) => t.identifier)) : null;
    const now = Array.from(ev.targetTouches, (t) => {
      const p = at(t.clientX, t.clientY);
      let key = v.hit(p.x, p.y);
      if (key && fresh?.has(t.identifier) && (gesture.pinching || (onLabel(t.target) && v.label) || v.latchPress(key, false))) key = null;
      return { id: t.identifier, key };
    });
    v.apply(kb.holds.hold("touch", now));
  };
  for (const t of ["touchstart", "touchmove", "touchend", "touchcancel"]) el.addEventListener(t, onTouch as EventListener, { passive: false });

  // The mouse (and a pen): its one key while it is down, captured; moving over the keys plays them one after the other.
  let mouseId: number | null = null;
  el.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0) return;
    const v = kb.view;
    if (v?.label && onLabel(ev.target)) {
      v.label(ev);
      return;
    }
    // the keys are the module's: the Track does not pan under them
    ev.stopPropagation();
    ev.preventDefault();
    // (fingers are the touch events')
    if (!v || ev.pointerType === "touch") return;
    const p = at(ev.clientX, ev.clientY);
    const k = v.hit(p.x, p.y);
    if (!k || v.latchPress(k, ev.shiftKey)) return;
    mouseId = ev.pointerId;
    try {
      el.setPointerCapture(ev.pointerId);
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
  el.addEventListener("pointerup", mouseUp);
  el.addEventListener("pointercancel", mouseUp);
  el.addEventListener("pointerleave", () => kb.view?.leave?.());
  const hover = (ev: PointerEvent): { x: number; y: number } => {
    const p = at(ev.clientX, ev.clientY);
    kb.view?.hover?.(p.x, p.y, ev);
    return p;
  };
  el.addEventListener("pointerenter", hover);
  el.addEventListener("pointermove", (ev) => {
    const v = kb.view;
    if (!v) return;
    const p = hover(ev);
    if (ev.pointerId !== mouseId) return;
    const k = v.hit(p.x, p.y);
    if (k) v.apply(kb.holds.hold("mouse", [{ id: ev.pointerId, key: k }]));
  });
  el.addEventListener("contextmenu", (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    // (a finger held on a key on a touch screen opens the menu by itself: not while a key is played)
    if (kb.holds.notes().length > 0) return;
    kb.view?.menu(ev);
  });
  repaintOnResize(el, () => kb.view?.paint?.());
  // Panic lets go of every key held by hand (src/web/keyholds.ts letGoAll); the keys are the module's, also while its Track is folded
  onLetGo({ isConnected: true }, () => kb.view?.apply(kb.holds.clear()));
  return kb;
}
