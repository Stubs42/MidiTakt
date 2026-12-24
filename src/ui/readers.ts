// readers: what reads an output across the Tracks of a project (the Heads on Tracks below that play a published tape are drawn on the Sequence). The rule which
// Publish row a cable to a published name reads (`publishersFor`) is the engine's (it reads its sources through it), so the page finds the same reader the engine plays.

import { lateBusKey, wiringOf } from "./chain.ts";
import type { Chain } from "../modules/types.ts";

/** A Publish row that a cable to a published name can read: its Track (the place in the list) and the key of the value it publishes. */
export interface PublishSource {
  track: number;
  key: string;
}

/**
 * Where a cable of Track `reader` to the published name `bus` reads (PASSES step 5, stage 1), in the order the engine tries them (the first with a value): a name from the Tracks above,
 * nearest first; a late name (`lateBusKey`) from all Tracks, bottom first, the reader's own included; in a Track its Publish rows last first. A name may be published once on time and
 * once late: a late read takes the late rows, an on-time read the on-time ones; the other only when there is none of its kind.
 */
export function publishersFor(chains: readonly Chain[], reader: number, bus: string): PublishSource[] {
  const prefix = lateBusKey("");
  const late = bus.startsWith(prefix);
  const name = late ? bus.slice(prefix.length) : bus;
  if (reader < 0 || reader >= chains.length) return [];
  const order = late ? chains.map((_c, i) => i).reverse() : chains.slice(0, reader).map((_c, i) => i).reverse();
  const same: PublishSource[] = [];
  const other: PublishSource[] = [];
  for (const t of order) {
    const rows = wiringOf(chains[t]).publishes();
    for (let i = rows.length - 1; i >= 0; i--) {
      const p = rows[i];
      if (p.name === name) (p.late === late ? same : other).push({ track: t, key: p.key });
    }
  }
  return same.length > 0 ? same : other;
}

/** An input slot that reads an output: its Track, its module and the slot. */
export interface ProjectReader {
  track: number;
  module: string;
  slot: string;
}

/** The input slots of all Tracks whose cable comes to output `out` of module `moduleId` of Track `track`: directly in its strip, or through a published name (the first Publish row it reads). */
export function readersAcross(chains: readonly Chain[], track: number, moduleId: string, out: string): ProjectReader[] {
  const key = `${moduleId}.${out}`;
  const found: ProjectReader[] = [];
  chains.forEach((c, t) => {
    const w = wiringOf(c);
    c.modules.forEach((m, mi) => {
      for (const s of m.inputs) {
        const cable = w.input(mi, s.name);
        if (!cable) continue;
        const hit = cable.key !== undefined ? t === track && cable.key === key : cable.bus !== undefined && ((p) => !!p && p.track === track && p.key === key)(publishersFor(chains, t, cable.bus)[0]);
        if (hit) found.push({ track: t, module: m.id, slot: s.name });
      }
    });
  });
  return found;
}
