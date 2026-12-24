// sequencer: the step each lane reads, now and after k advances of the head. One function for the step that plays
// and for the steps ahead (`next n`, where a legato switch lands a lane), so the two never disagree. The Sequencer's head plays forward only.

import { laneLoopStep } from "../head/core.ts";

/** Where the head stands: its place, its range, one-shot (it holds on `hi`), fresh (its next step only confirms the start: it does not move). */
export interface HeadPlace {
  pos: number;
  lo: number;
  hi: number;
  oneShot: boolean;
  fresh: boolean;
}

/** A lane: its length, and whether it runs a loop of its own (a free lane: `from`, `to` of its lane loop, counted by `free`). */
export interface LaneAhead {
  len: number;
  free: boolean;
  from: number;
  to: number;
}

/** The head's place after k advances (forward; a one-shot holds on `hi`; a fresh head's first step does not move). */
export function headAhead(k: number, h: HeadPlace): number {
  const moves = Math.max(0, h.fresh ? k - 1 : k);
  if (moves === 0) return h.pos;
  if (h.oneShot) return Math.min(h.hi, h.pos + moves);
  const span = h.hi - h.lo + 1;
  return h.lo + ((((h.pos - h.lo + moves) % span) + span) % span);
}

/** The step each lane reads after k advances (k 0: the step it reads now). `free[i]`: a free lane's count of the head's advances now. */
export function lanesAhead(k: number, h: HeadPlace, lanes: readonly LaneAhead[], free: readonly (number | undefined)[]): number[] {
  const pos = headAhead(k, h);
  const moves = Math.max(0, h.fresh ? k - 1 : k);
  return lanes.map((l, i) => {
    if (l.len <= 0) return 0;
    if (!l.free) return ((pos % l.len) + l.len) % l.len;
    return laneLoopStep(l.len, l.from, l.to, (free[i] ?? 0) + moves);
  });
}
