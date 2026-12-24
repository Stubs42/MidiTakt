// The keys a keyboard holds by hand (the Keys module). A touch screen: at every touch event the keys under the fingers on the keyboard now, as the event lists them
// (`targetTouches`); the mouse: its one key. Single fingers are not followed through their own events: with three or four fingers the iPad stopped sending those for
// some of them, their lift too, and keys hung — what the screen lists now is what is held. Several sources (the fingers on a keyboard drawn before and
// after a redraw, the mouse) hold together: a key is down while any of them holds it.

export interface HeldKey {
  note: number;
  vel: number;
}

/** what to set in the keyboard's table: [note, velocity], 0 to let go */
export type KeyChange = [number, number];

export class KeyHolds {
  /** source → finger (touch identifier, pointer id) → its key */
  private by = new Map<unknown, Map<number, HeldKey>>();
  /** what was set in the table: note → velocity */
  private applied = new Map<number, number>();

  /** The fingers of `source` now, each with the key under it (null: not known now, it keeps the key it held); one not listed is up. Returns what changes. */
  hold(source: unknown, now: readonly { id: number; key: HeldKey | null }[]): KeyChange[] {
    const before = this.by.get(source) ?? new Map<number, HeldKey>();
    const next = new Map<number, HeldKey>();
    for (const f of now) {
      const key = f.key ?? before.get(f.id);
      if (key) next.set(f.id, key);
    }
    if (next.size) this.by.set(source, next);
    else this.by.delete(source);
    return this.apply();
  }

  /** let go of everything (Panic) */
  clear(): KeyChange[] {
    this.by.clear();
    return this.apply();
  }

  /** the keys held now */
  get size(): number {
    return this.applied.size;
  }

  private apply(): KeyChange[] {
    const want = new Map<number, number>();
    for (const fingers of this.by.values()) for (const k of fingers.values()) want.set(k.note, Math.max(want.get(k.note) ?? 0, k.vel));
    const changes: KeyChange[] = [];
    for (const note of this.applied.keys()) if (!want.has(note)) changes.push([note, 0]);
    for (const [note, vel] of want) if (this.applied.get(note) !== vel) changes.push([note, vel]);
    this.applied = want;
    return changes;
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
