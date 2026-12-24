// One rise helper for every trigger input: the live path and the modules use it alike.

import { SIGNAL_HALF } from "./signal.ts";
import type { Signal } from "./signal.ts";
import type { LiveContext } from "./live.ts";
import { handleOf } from "../engine/stream.ts";

/** The levels a trigger input saw at its last look: `of` says whether a value went up to the half or above since then. */
export class Rise {
  private before: boolean[] | null = null;

  /**
   * True when any value of `sig` is at or above the half where it was below at the last look (a voice that was not there counts as low). The first look only notes the
   * levels: a level that is already high when a project is loaded is no rise. Nothing (`null`, `undefined`) is an empty list.
   */
  of(sig: Signal | null | undefined): boolean {
    const list = sig ?? [];
    const now = new Array<boolean>(list.length);
    for (let i = 0; i < list.length; i++) now[i] = list[i] >= SIGNAL_HALF;
    const before = this.before;
    this.before = now;
    if (before === null) return false;
    for (let i = 0; i < now.length; i++) if (now[i] && !before[i]) return true;
    return false;
  }
}

/** What a trigger input's cable carries now: the value on the stream of the Track, else on the buses (a name a Track above publishes). */
export function triggerLevel(ctx: Pick<LiveContext, "stream" | "buses">, key: string): Signal | undefined {
  const h = handleOf(key);
  return ctx.stream?.read(h) ?? ctx.buses?.read(h);
}
