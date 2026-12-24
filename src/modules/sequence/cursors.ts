// cursors: where the Heads that play a Sequence's tapes are: a step cursor in each Head's colour on the lane and step it reads. A Head reads `tape n` (one lane) or
// `group g` (the tapes of the group's lanes one after the other); its position wraps round the list it reads, as `readTape` does.

import { numberedSlotIds } from "../slots.ts";
import { lanePlaces } from "../turing/ops.ts";
import type { Module } from "../types.ts";

/** A Head that reads an output: the output, where it plays on the list (any number: it wraps), its colour. */
export interface ReaderAt {
  out: string;
  pos: number;
  hue: number;
}

/** A cursor on a lane: the step and the colour. */
export interface LaneCursor {
  step: number;
  hue: number;
}

const wrap = (pos: number, n: number): number => ((Math.round(pos) % n) + n) % n;

/** For each lane of the Sequence (by its place), the cursors of the Heads on it; `lengths` are the lanes' lengths as they play. */
export function laneCursors(m: Module, lengths: readonly number[], readers: readonly ReaderAt[]): LaneCursor[][] {
  const ids = numberedSlotIds(m, "in");
  const out: LaneCursor[][] = ids.map(() => []);
  let ordered: number[][] | null = null;
  for (const r of readers) {
    const tape = /^tape (\d+)$/.exec(r.out);
    if (tape) {
      const i = ids.indexOf(Number(tape[1]));
      const n = lengths[i] ?? 0;
      if (i >= 0 && n > 0) out[i].push({ step: wrap(r.pos, n), hue: r.hue });
      continue;
    }
    const group = /^group (\d+)$/.exec(r.out);
    if (!group) continue;
    ordered ??= lanePlaces(m).ordered;
    const lanes = ordered[Number(group[1])] ?? [];
    const total = lanes.reduce((s, i) => s + (lengths[i] ?? 0), 0);
    if (total <= 0) continue;
    let p = wrap(r.pos, total);
    for (const i of lanes) {
      const n = lengths[i] ?? 0;
      if (p < n) { out[i].push({ step: p, hue: r.hue }); break; }
      p -= n;
    }
  }
  return out;
}
