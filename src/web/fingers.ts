// The fingers (or the mouse) that hold something down, by pointer id: a key of the Keys module while it is played. They belong to the module, not to one drawing of it:
// a Track drawn anew while a key is held (a short tap of a second finger on a slot) hands them to the new keyboard, which hears their lift. A first
// finger down again means no finger is on the screen, so anything still held was let go unheard and is given back to let go — the same rule as the pinch.

/** a finger still on the screen farther than this from where a held finger was last seen is not that finger */
const REACH = 200;

export class Fingers<T> {
  private held = new Map<number, { value: T; x: number; y: number }>();

  /** a pointer down; `primary`: the first finger on an empty screen (or the mouse). Returns what pointers still held whose lift was never heard: let them go. */
  down(primary: boolean): T[] {
    if (!primary) return [];
    const lost = [...this.held.values()].map((h) => h.value);
    this.held.clear();
    return lost;
  }

  /** what the pointer holds, and where it is (unknown: only a screen without fingers counts it as up) */
  set(id: number, value: T, x = NaN, y = NaN): void {
    this.held.set(id, { value, x, y });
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

  /** The fingers still on the screen (the touch events list them all): a held one with none near its last place came up, and iPadOS did not say so (with three
   * fingers it stops sending pointer events for some of them). Returns what they held: let it go. */
  lifted(onScreen: readonly { x: number; y: number }[]): T[] {
    // each finger on the screen is the held one nearest to it, one to one (fingers on neighbouring keys are close together); a held one nobody is came up
    const pairs: { id: number; t: number; d: number }[] = [];
    for (const [id, h] of this.held) onScreen.forEach((p, t) => {
      const d = Math.hypot(p.x - h.x, p.y - h.y);
      if (d <= REACH) pairs.push({ id, t, d });
    });
    pairs.sort((a, b) => a.d - b.d);
    const kept = new Set<number>();
    const used = new Set<number>();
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
