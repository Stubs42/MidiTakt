// A long press with a finger opens what a right click opens: iPad browsers send no `contextmenu` of their own, so every menu of the page (they all listen for it) was out of
// reach there. One place for the whole page: a finger held still sends a `contextmenu` to what it touches; the tap of lifting it is swallowed. Where the browser sends its own
// (Android, a touch screen on a laptop), ours steps aside.

export interface Timer {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

/** how long a finger is held, and how far it may tremble, before the menu opens */
const HOLD_MS = 500;
const SLOP = 10;

export class LongPress {
  private id: number | null = null;
  private x = 0;
  private y = 0;
  private handle: unknown = null;
  private fired = false;
  private swallow = false;

  private readonly fire: (x: number, y: number) => void;
  private readonly timer: Timer;

  constructor(fire: (x: number, y: number) => void, timer: Timer) {
    this.fire = fire;
    this.timer = timer;
  }

  /** the kind of a pointer as `down` takes it: a finger that holds Shift (src/web/touchshift.ts) is none of its business */
  static kindOf(pointerType: string, shiftKey: boolean): string {
    return shiftKey ? "shift" : pointerType;
  }

  /** no finger is held */
  get idle(): boolean {
    return this.id === null;
  }

  down(id: number, x: number, y: number, kind: string): void {
    this.swallow = false;
    if (this.id !== null) return this.cancel(); // a second finger: a pinch
    if (kind !== "touch" && kind !== "pen") return;
    this.id = id;
    this.x = x;
    this.y = y;
    this.fired = false;
    this.handle = this.timer.set(() => {
      this.handle = null;
      this.fired = true;
      this.fire(this.x, this.y);
    }, HOLD_MS);
  }

  move(id: number, x: number, y: number): void {
    if (id === this.id && this.handle !== null && Math.hypot(x - this.x, y - this.y) > SLOP) this.cancel();
  }

  up(id: number): void {
    if (id !== this.id) return;
    this.swallow = this.fired;
    this.cancel();
  }

  /** the browser sent its own menu event during the hold */
  native(): void {
    if (this.handle !== null) this.cancel();
  }

  /** a click now is the lift after the menu opened: true once */
  swallowClick(): boolean {
    const s = this.swallow;
    this.swallow = false;
    return s;
  }

  private cancel(): void {
    if (this.handle !== null) this.timer.clear(this.handle);
    this.handle = null;
    this.id = null;
    this.fired = false;
  }
}

/** The menu events a long press sent (a widget held by a finger, a gate button, tells them from a right click: src/web/widgets/base.ts menuOfHeld). */
export const longPressed = new WeakSet<Event>();

/** Listen on the whole page. */
export function installLongPress(doc: Document): void {
  let target: EventTarget | null = null;
  const lp = new LongPress(
    (x, y) => {
      const ev = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 2 });
      longPressed.add(ev);
      target?.dispatchEvent(ev);
    },
    { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h as number) },
  );
  const opts = { capture: true, passive: true };
  doc.addEventListener("pointerdown", (e) => {
    if (lp.idle) target = e.target;
    lp.down(e.pointerId, e.clientX, e.clientY, LongPress.kindOf(e.pointerType, e.shiftKey));
  }, opts);
  doc.addEventListener("pointermove", (e) => lp.move(e.pointerId, e.clientX, e.clientY), opts);
  doc.addEventListener("pointerup", (e) => lp.up(e.pointerId), opts);
  doc.addEventListener("pointercancel", (e) => lp.up(e.pointerId), opts);
  doc.addEventListener("contextmenu", (e) => { if (e.isTrusted) lp.native(); }, { capture: true });
  doc.addEventListener("click", (e) => {
    if (lp.swallowClick()) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, { capture: true });
}
