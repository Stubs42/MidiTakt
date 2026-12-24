// The stream (server processing plan, stage 2): the last published value of every output, by a handle. A handle is a number for a key (`module.out`, or the key of a bus),
// the same for the life of the process, so a cable resolves its handle once (with its chain) and a read is an index into an array. A Track keeps its values in a stream of
// its own (module ids repeat across Tracks); the engine keeps the buses in another.

import type { Signal } from "../platform/signal.ts";

export type Handle = number;

const handles = new Map<string, Handle>();
const keys: string[] = [];

/** The handle of a key: the same number for the same key, never reused. */
export function handleOf(key: string): Handle {
  let h = handles.get(key);
  if (h === undefined) {
    h = keys.length;
    keys.push(key);
    handles.set(key, h);
  }
  return h;
}

/** The key a handle stands for. */
export const keyOf = (h: Handle): string => keys[h];

const sameList = (a: Signal, b: Signal): boolean => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

export class Stream {
  private values: (Signal | undefined)[] = [];
  /** two lists for each handle that writes in place (`buffer`): the one that is published and the one that is written next */
  private buffers: ([number[], number[]] | undefined)[] = [];
  /** the list each handle published last, also when its value was taken away since: `buffer` never hands it out next */
  private last: (Signal | undefined)[] = [];
  private count = 0;
  /** the handles that were given a value since the last `clearAll` (some may have none any more) */
  private held: Handle[] = [];
  private isHeld: boolean[] = [];

  /** A stream with these values (tests, a context made by hand). */
  static from(values: Record<string, Signal>): Stream {
    const s = new Stream();
    for (const [key, v] of Object.entries(values)) s.publish(handleOf(key), v);
    return s;
  }

  read(h: Handle): Signal | undefined {
    return this.values[h];
  }

  /** Put a value on the output; true when it is another value than before (the same list, or the same numbers, is no change). */
  publish(h: Handle, v: Signal): boolean {
    const old = this.values[h];
    this.values[h] = v;
    this.last[h] = v;
    if (!this.isHeld[h]) {
      this.isHeld[h] = true;
      this.held.push(h);
    }
    if (old === v || (old !== undefined && sameList(old, v))) return false;
    this.count++;
    return true;
  }

  /** The output has no value any more; true when it had one. */
  clear(h: Handle): boolean {
    if (this.values[h] === undefined) return false;
    this.values[h] = undefined;
    this.count++;
    return true;
  }

  /**
   * Whether `seen` holds the same values as this stream, handle by handle; afterwards it does, as copies in lists of its own (reused). A value that went and came back since
   * is the same: what counts is how the values are now (the quiet steps of a Track compare the end of one step with the end of the one before).
   */
  syncTo(seen: Stream): boolean {
    let same = true;
    for (const h of this.held) {
      const v = this.values[h];
      const w = seen.values[h];
      if (v === undefined) {
        if (w !== undefined) {
          same = false;
          seen.clear(h);
        }
        continue;
      }
      if (w !== undefined && sameList(v, w)) continue;
      same = false;
      seen.publish(h, seen.buffer(h, v));
    }
    for (const h of seen.held) {
      if (this.values[h] === undefined && seen.values[h] !== undefined) {
        same = false;
        seen.clear(h);
      }
    }
    return same;
  }

  /** Every value goes (the buses at the start of a pass). */
  clearAll(): void {
    for (const h of this.held) {
      this.clear(h);
      this.isHeld[h] = false;
    }
    this.held.length = 0;
  }

  /**
   * A list to write the next value of the output into (the controlled first write): a copy of `from`, never the list published last. The two lists of a handle take
   * turns, so a list that was replaced comes back no sooner than the next write of that output: a value stays as it was until then (a late read, a comparison, a
   * fresh list published in between changes nothing about it); what keeps a value longer copies it.
   */
  buffer(h: Handle, from?: Signal | null): number[] {
    let pair = this.buffers[h];
    if (!pair) this.buffers[h] = pair = [[], []];
    const buf = this.last[h] === pair[0] ? pair[1] : pair[0];
    const n = from?.length ?? 0;
    buf.length = n;
    for (let i = 0; i < n; i++) buf[i] = from![i];
    return buf;
  }

  /** How many times a value changed (or went): a step that leaves it where it was changed nothing. */
  get changes(): number {
    return this.count;
  }

  /** Every output with a value, as copies by key: for the page and the digest, never on the path of a step. */
  record(): Record<string, Signal> {
    const out: Record<string, Signal> = {};
    this.values.forEach((v, h) => {
      if (v !== undefined) out[keys[h]] = v.slice();
    });
    return out;
  }
}
