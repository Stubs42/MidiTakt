// The fingers (or the mouse) that hold something down, by pointer id: a key of the Keys module while it is played. They belong to the module, not to one drawing of it:
// a Track drawn anew while a key is held (a short tap of a second finger on a slot) hands them to the new keyboard, which hears their lift. A first
// finger down again means no finger is on the screen, so anything still held was let go unheard and is given back to let go — the same rule as the pinch.

/** a finger still on the screen farther than this from where a held finger was last seen is not that finger */
const REACH = 200;

export class Fingers<T> {
  /** what each pointer holds, where it was last, and the touch it is (its identifier in the touch events, once known) */
  private held = new Map<number, { value: T; x: number; y: number; touch?: number }>();

  /** a pointer down; `primary`: the first finger on an empty screen (or the mouse). Returns what pointers still held whose lift was never heard: let them go. */
  down(primary: boolean): T[] {
    if (!primary) return [];
    const lost = [...this.held.values()].map((h) => h.value);
    this.held.clear();
    return lost;
  }

  /** what the pointer holds, and where it is (unknown: only a screen without fingers counts it as up) */
  set(id: number, value: T, x = NaN, y = NaN): void {
    // (a finger that slides onto another key is the same touch)
    this.held.set(id, { value, x, y, touch: this.held.get(id)?.touch });
  }

  /** where a held pointer is now */
  at(id: number, x: number, y: number): void {
    const h = this.held.get(id);
    if (h) {
      h.x = x;
      h.y = y;
    }
  }

  get(id: number): T | undefined {
    return this.held.get(id)?.value;
  }

  /** Touches that came down (a touchstart, after their pointer events): each is the nearest held pointer that has no touch yet. */
  touched(changed: readonly { id: number; x: number; y: number }[]): void {
    for (const t of changed) {
      let best: { h: { x: number; y: number; touch?: number }; d: number } | null = null;
      for (const h of this.held.values()) {
        if (h.touch !== undefined) continue;
        const d = Math.hypot(t.x - h.x, t.y - h.y);
        if (d <= REACH && (!best || d < best.d)) best = { h, d };
      }
      if (best) best.h.touch = t.id;
    }
  }

  /** The fingers still on the screen (every touch event lists them all): with three fingers iPadOS stops sending pointer events for some of them, their lift
   * included, and even their touch events — but the events of the other fingers still list who is on the screen. A held pointer whose
   * touch is not in the list came up; one whose touch is not known is the nearest finger left, one to one. Returns what those that came up held: let it go. */
  lifted(onScreen: readonly { id: number; x: number; y: number }[]): T[] {
    const ids = new Set(onScreen.map((t) => t.id));
    const kept = new Set<number>();
    const used = new Set<number>();
    for (const [id, h] of this.held) {
      if (h.touch === undefined || !ids.has(h.touch)) continue;
      kept.add(id);
      used.add(h.touch);
    }
    // (fingers on neighbouring keys are close together: each finger left is the nearest unknown one, not every one within reach)
    const pairs: { id: number; t: number; d: number }[] = [];
    for (const [id, h] of this.held) {
      if (h.touch !== undefined) continue;
      for (const p of onScreen) {
        if (used.has(p.id)) continue;
        const d = Math.hypot(p.x - h.x, p.y - h.y);
        if (d <= REACH) pairs.push({ id, t: p.id, d });
      }
    }
    pairs.sort((a, b) => a.d - b.d);
    for (const p of pairs) {
      if (kept.has(p.id) || used.has(p.t)) continue;
      kept.add(p.id);
      used.add(p.t);
    }
    const gone: T[] = [];
    for (const [id, h] of this.held) {
      if (kept.has(id)) continue;
      this.held.delete(id);
      gone.push(h.value);
    }
    return gone;
  }

  /** a pointer up (or cancelled): what it held, once */
  up(id: number): T | undefined {
    const v = this.held.get(id)?.value;
    this.held.delete(id);
    return v;
  }

  get size(): number {
    return this.held.size;
  }
}

/** What keyboards on the page do to let go of every key a finger or the mouse holds (Panic: a note the touch lost hung on, Panic did not end it). */
const letGos: { el: { isConnected: boolean }; fn: () => void }[] = [];

/** `fn` lets go of every key held by hand on the keyboard `el`, while `el` is on the page. */
export function onLetGo(el: { isConnected: boolean }, fn: () => void): void {
  letGos.push({ el, fn });
}

/** Let go of every key held by hand on the page (a keyboard drawn anew since is forgotten). */
export function letGoAll(): void {
  for (let i = letGos.length - 1; i >= 0; i--) if (!letGos[i].el.isConnected) letGos.splice(i, 1);
  for (const l of [...letGos]) l.fn();
}
