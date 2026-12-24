// The fingers (or the mouse) that hold something down, by pointer id: a key of the Keys module while it is played. They belong to the module, not to one drawing of it:
// a Track drawn anew while a key is held (a short tap of a second finger on a slot) hands them to the new keyboard, which hears their lift. A first
// finger down again means no finger is on the screen, so anything still held was let go unheard and is given back to let go — the same rule as the pinch.

export class Fingers<T> {
  private held = new Map<number, T>();

  /** a pointer down; `primary`: the first finger on an empty screen (or the mouse). Returns what pointers still held whose lift was never heard: let them go. */
  down(primary: boolean): T[] {
    if (!primary) return [];
    const lost = [...this.held.values()];
    this.held.clear();
    return lost;
  }

  set(id: number, value: T): void {
    this.held.set(id, value);
  }

  get(id: number): T | undefined {
    return this.held.get(id);
  }

  /** a pointer up (or cancelled): what it held, once */
  up(id: number): T | undefined {
    const v = this.held.get(id);
    this.held.delete(id);
    return v;
  }

  get size(): number {
    return this.held.size;
  }
}
