// Touch gestures of the rack: a pinch with two fingers (or Ctrl + the wheel, which is also what a
// trackpad pinch sends) zooms the strips, around the point under the mouse or between the fingers; two fingers moved together pan, wherever they are. While two fingers are down nothing else may react to them:
// the drags of knobs, of the chain and of module headers look at `gesture.pinching`.

import { PLAIN_TAPS } from "./touchshift.ts";

export const gesture = { pinching: false };

/** Keys that are played (src/web/touchshift.ts PLAIN_TAPS): what the first finger touches decides what a second finger does. */
const onPlayedKeys = (ev: PointerEvent): boolean => ev.target instanceof Element && ev.target.closest(PLAIN_TAPS) !== null;

export interface ZoomHooks {
  /** the size of one unit in pixels now */
  get(): number;
  /** set it (the page clamps it to what fits), around the point `at` (client pixels): what is under it stays under it */
  set(u: number, at?: { x: number; y: number }): void;
  /** two fingers moved together: `dx`, `dy` is how far the point between them has moved since they came down at `at` (the content follows; `at` picks the strip that scrolls
   * sideways). The whole distance, not a step: the page sets the scroll from where it was, and the pixels it rounds to do not add up */
  pan?(dx: number, dy: number, at: { x: number; y: number }): void;
}

const dist = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);
/** how far the spread of two fingers changes (px) before they zoom: two fingers that pan never move quite together, and below this they only pan */
export const ZOOM_DEAD = 36;

/** Listen for pinch and Ctrl+wheel on the rack. A finger comes up wherever it is (on a menu over the rack, on an element redrawn meanwhile): its end is heard on the
 * whole page, `doc`; a first finger down again forgets any whose end was not heard at all, so one finger alone never pinches.
 * The first finger decides: on keys that are played (`keys`), more fingers play or do what one finger does, they never pinch; elsewhere, a second finger pinches even on
 * the keys — `pinching` is set before the keys hear the finger, and they leave it alone. */
export function installGestures(rack: HTMLElement, zoom: ZoomHooks, doc: EventTarget = document, keys: (ev: PointerEvent) => boolean = onPlayedKeys): void {
  const touches = new Map<number, { x: number; y: number }>();
  /** the first finger of these touches is on keys that are played: no pinch */
  let playing = false;
  let d0 = 0;
  let u0 = 0;
  /** the spread has left the dead zone: the fingers zoom */
  let zooming = false;
  /** where the point between the two fingers came down, and where it was at the last move */
  let start = { x: 0, y: 0 };
  let last = { x: 0, y: 0 };
  const mid = (a: { x: number; y: number }, b: { x: number; y: number }) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const end = (ev: PointerEvent) => {
    if (!touches.delete(ev.pointerId)) return;
    if (touches.size < 2 && gesture.pinching) {
      // the fingers come up one after the other: that is not a tap on whatever is under the last one
      setTimeout(() => {
        gesture.pinching = false;
      }, 120);
    }
  };
  rack.addEventListener("pointerdown", (ev) => {
    if (ev.pointerType !== "touch") return;
    if (ev.isPrimary) {
      touches.clear();
      gesture.pinching = false;
      playing = keys(ev);
    }
    touches.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (touches.size === 2 && !playing) {
      const [a, b] = [...touches.values()];
      d0 = Math.max(1, dist(a, b));
      u0 = zoom.get();
      start = mid(a, b);
      last = start;
      zooming = false;
      gesture.pinching = true;
    }
  }, true);
  rack.addEventListener("pointermove", (ev) => {
    const p = touches.get(ev.pointerId);
    if (!p) return;
    p.x = ev.clientX;
    p.y = ev.clientY;
    if (touches.size >= 2 && gesture.pinching) {
      const [a, b] = [...touches.values()];
      const m = mid(a, b);
      // spread or pinch zooms around the point between the fingers, moving them together pans (both at once, as a map; iPad pan)
      // (only a real change of the spread zooms: a zoom to the same size would still move the view a little around the point)
      const d = dist(a, b);
      if (!zooming && Math.abs(d - d0) > ZOOM_DEAD) {
        // the zoom starts from the edge of the dead zone: no jump by its width
        zooming = true;
        d0 += Math.sign(d - d0) * ZOOM_DEAD;
      }
      const u = u0 * (d / d0);
      if (zooming && Math.abs(u - zoom.get()) > zoom.get() * 0.002) zoom.set(u, m);
      if (zoom.pan && (m.x !== last.x || m.y !== last.y)) zoom.pan(m.x - start.x, m.y - start.y, start);
      last = m;
      ev.preventDefault();
    }
  }, true);
  doc.addEventListener("pointerup", end as EventListener, true);
  doc.addEventListener("pointercancel", end as EventListener, true);
  rack.addEventListener("wheel", (ev) => {
    if (!ev.ctrlKey) return;
    ev.preventDefault();
    zoom.set(zoom.get() * Math.exp(-ev.deltaY * 0.0025), { x: ev.clientX, y: ev.clientY });
  }, { passive: false, capture: true });
}
