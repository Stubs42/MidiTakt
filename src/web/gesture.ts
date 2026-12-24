// Touch gestures of the rack: a pinch with two fingers (or Ctrl + the wheel, which is also what a
// trackpad pinch sends) zooms the strips, around the point under the mouse or between the fingers. While two fingers are down nothing else may react to them:
// the drags of knobs, of the chain and of module headers look at `gesture.pinching`.

export const gesture = { pinching: false };

export interface ZoomHooks {
  /** the size of one unit in pixels now */
  get(): number;
  /** set it (the page clamps it to what fits), around the point `at` (client pixels): what is under it stays under it */
  set(u: number, at?: { x: number; y: number }): void;
}

const dist = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);

/** Listen for pinch and Ctrl+wheel on the rack. */
export function installGestures(rack: HTMLElement, zoom: ZoomHooks): void {
  const touches = new Map<number, { x: number; y: number }>();
  let d0 = 0;
  let u0 = 0;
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
    touches.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (touches.size === 2) {
      const [a, b] = [...touches.values()];
      d0 = Math.max(1, dist(a, b));
      u0 = zoom.get();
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
      zoom.set(u0 * (dist(a, b) / d0), { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      ev.preventDefault();
    }
  }, true);
  rack.addEventListener("pointerup", end, true);
  rack.addEventListener("pointercancel", end, true);
  rack.addEventListener("wheel", (ev) => {
    if (!ev.ctrlKey) return;
    ev.preventDefault();
    zoom.set(zoom.get() * Math.exp(-ev.deltaY * 0.0025), { x: ev.clientX, y: ev.clientY });
  }, { passive: false, capture: true });
}
