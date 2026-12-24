// What a module's cable to a published name reads (PASSES step 5, stage 1): no copy of the published values in a store of their own, but a view for each Track that looks up once
// which Track publishes the name, and at which handle, and reads that Track's values there. The engine works out the sources (it knows the order of the Tracks) and resets the
// views when the Tracks or their chains change.

import type { Signal } from "../platform/signal.ts";
import { handleOf, keyOf, type Handle, type Stream } from "./stream.ts";

/** What reads a published name by its handle (a Track's view; a `Stream` in tests and in the page). */
export interface BusReader {
  read(h: Handle): Signal | undefined;
}

/** Where one candidate value of a name lives: a stream (looked up at each read: a Track's values may be replaced) and the handle on it. */
export interface BusSource {
  from(): Stream;
  h: Handle;
}

/** A reader that reads nothing (a Track the engine does not have). */
export const NO_BUSES: BusReader = { read: () => undefined };

export class BusView implements BusReader {
  private sources: (readonly BusSource[] | undefined)[] = [];
  private readonly resolve: (key: string) => readonly BusSource[];

  /** `resolve`: the sources of a name (its key), the first with a value wins */
  constructor(resolve: (key: string) => readonly BusSource[]) {
    this.resolve = resolve;
  }

  read(h: Handle): Signal | undefined {
    let list = this.sources[h];
    if (!list) this.sources[h] = list = this.resolve(keyOf(h));
    for (const s of list) {
      const v = s.from().read(s.h);
      if (v !== undefined) return v;
    }
    return undefined;
  }

  /** The Tracks or their chains changed: every name is looked up again at its next read. */
  reset(): void {
    this.sources = [];
  }

  /** Copies of the values of these names that have one (the digest, tests). */
  record(keys: Iterable<string>): Record<string, Signal> {
    const out: Record<string, Signal> = {};
    for (const k of keys) {
      const v = this.read(handleOf(k));
      if (v !== undefined) out[k] = v.slice();
    }
    return out;
  }
}
