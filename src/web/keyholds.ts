// The fingers of a keyboard (the Keys module) and the keys they hold. A touch screen: at every touch event the fingers on the keyboard now, as the event lists them
// (`targetTouches`); the mouse: its one key. What the screen lists now is what is held — single fingers are not followed through their own events, which the iPad stopped
// sending for some of three or four fingers.
//
// A finger holds the key it went down on, with the note that key played then; it plays another key only when it moves to another place on the keyboard, so an octave
// change under a still finger changes nothing (as on a keyboard of wood). A finger that went down holding nothing (it latched a key, it is the second finger of a pinch,
// it hit no key) holds nothing until it lifts. The table is the one truth: the notes it holds are what is sounded and what is drawn.

export interface HeldKey {
  /** the place of the key on the keyboard (from its left end: the same place in every octave) */
  pos: number;
  note: number;
  vel: number;
}

/** what to set in the keyboard's table: [note, velocity], 0 to let go */
export type KeyChange = [number, number];

export class KeyHolds {
  /** source ("touch", "mouse") → finger (touch identifier, pointer id) → its key, null: it holds none */
  private by = new Map<string, Map<number, HeldKey | null>>();
  /** what was set in the table: note → velocity */
  private applied = new Map<number, number>();

  /** The fingers of `source` now, each with the key under it (null: none, or it is not to hold one); a finger not listed is up. Returns what changes. */
  hold(source: string, now: readonly { id: number; key: HeldKey | null }[]): KeyChange[] {
    const before = this.by.get(source) ?? new Map<number, HeldKey | null>();
    const next = new Map<number, HeldKey | null>();
    for (const f of now) {
      if (!before.has(f.id)) next.set(f.id, f.key);
      else {
        const was = before.get(f.id) ?? null;
        // (a finger that holds nothing stays so; one off the keys keeps its key; on another place it plays that key)
        next.set(f.id, was && f.key && f.key.pos !== was.pos ? f.key : was);
      }
    }
    this.by.set(source, next);
    return this.apply();
  }

  /** let go of every key; the fingers still down hold nothing more (Panic) */
  clear(): KeyChange[] {
    for (const fingers of this.by.values()) for (const id of fingers.keys()) fingers.set(id, null);
    return this.apply();
  }

  /** the notes held now, low to high */
  notes(): number[] {
    return [...this.applied.keys()].sort((a, b) => a - b);
  }

  private apply(): KeyChange[] {
    const want = new Map<number, number>();
    for (const fingers of this.by.values()) for (const k of fingers.values()) if (k) want.set(k.note, Math.max(want.get(k.note) ?? 0, k.vel));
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
