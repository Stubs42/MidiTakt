// Shift on a touch screen: a tap, and right away a finger down again on the same spot — that finger holds Shift until it comes up (moving a Track, selecting the modules a
// drag passes, all that Shift + drag does with a mouse). One place for the whole page: the events of that finger say `shiftKey` before anything else sees them, so the code
// that reads Shift needs nothing of its own. A quick full double tap is a Shift tap; the double click still comes as before. Keys that are played say `data-taps="plain"`:
// their taps stay taps.

/** a tap: down and up within this, moving no more than SLOP */
const TAP_MS = 300;
/** the second finger: down within this after the tap came up, no farther than NEAR from it */
const AGAIN_MS = 350;
const SLOP = 10;
const NEAR = 30;

/** what marks an area whose taps stay plain taps: keys that are played, where quick taps one after the other are music, not a Shift */
export const PLAIN_TAPS = '[data-taps="plain"]';

export class TouchShift {
  /** the kind of a pointer as `down` takes it: a finger on a place of plain taps is none of its business */
  static kindOf(pointerType: string, plain: boolean): string {
    return plain ? "plain" : pointerType;
  }

  private touch: { id: number; x: number; y: number; t: number; moved: boolean } | null = null;
  private tap: { x: number; y: number; t: number } | null = null;
  private held: number | null = null;
  private click = false;

  down(id: number, x: number, y: number, t: number, kind: string): void {
    this.click = false;
    if (kind !== "touch") {
      this.touch = null;
      this.tap = null;
      return;
    }
    if (this.touch !== null) {
      // a second finger at once: a pinch, no tap
      this.touch = null;
      this.tap = null;
      return;
    }
    const tap = this.tap;
    this.tap = null;
    if (tap && t - tap.t <= AGAIN_MS && Math.hypot(x - tap.x, y - tap.y) <= NEAR) {
      this.held = id;
      this.touch = null;
      return;
    }
    this.touch = { id, x, y, t, moved: false };
  }

  move(id: number, x: number, y: number): void {
    const p = this.touch;
    if (p && p.id === id && Math.hypot(x - p.x, y - p.y) > SLOP) p.moved = true;
  }

  up(id: number, t: number): void {
    if (id === this.held) {
      this.held = null;
      this.click = true;
      return;
    }
    const p = this.touch;
    if (!p || p.id !== id) return;
    this.touch = null;
    this.tap = !p.moved && t - p.t <= TAP_MS ? { x: p.x, y: p.y, t } : null;
  }

  /** the finger `id` holds Shift */
  shifted(id: number): boolean {
    return id === this.held;
  }

  /** a click now comes from a Shift finger that just came up: true once */
  clickShifted(): boolean {
    const c = this.click;
    this.click = false;
    return c;
  }
}

/** Listen on the whole page, before anything else does (on the window, capturing). */
export function installTouchShift(win: Window): void {
  const s = new TouchShift();
  const shift = (ev: Event): void => void Object.defineProperty(ev, "shiftKey", { value: true });
  const opts = { capture: true, passive: true };
  win.addEventListener("pointerdown", (e) => {
    const plain = e.target instanceof Element && e.target.closest(PLAIN_TAPS) !== null;
    s.down(e.pointerId, e.clientX, e.clientY, e.timeStamp, TouchShift.kindOf(e.pointerType, plain));
    if (s.shifted(e.pointerId)) shift(e);
  }, opts);
  win.addEventListener("pointermove", (e) => {
    s.move(e.pointerId, e.clientX, e.clientY);
    if (s.shifted(e.pointerId)) shift(e);
  }, opts);
  const end = (e: PointerEvent): void => {
    if (s.shifted(e.pointerId)) shift(e);
    s.up(e.pointerId, e.timeStamp);
  };
  win.addEventListener("pointerup", end, opts);
  win.addEventListener("pointercancel", end, opts);
  win.addEventListener("click", (e) => { if (s.clickShifted()) shift(e); }, opts);
}
