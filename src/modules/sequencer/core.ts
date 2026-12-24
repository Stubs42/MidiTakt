// sequencer: which slot plays, when a switch lands, and the lead and tail around a switch (pure).
//
// In every evaluation the node calls `moveSwitch` with what the head did, then `request` when the slot number on `mem` changes or a load comes (a `load` event, or a load on the page
// without a `mem` cable), then `edgeCells` for the cells of the step the head is on (`stepEdges` is the two without a request between). A switch that lands at a loop end plays the lead of the new slot over the last advances of the old pass (when the new slot was pending before they began)
// and the tail of the old slot over the first advances of the new slot's first pass (when the old pass was whole). Both only while the head plays the whole sequence. A cell at the
// lane's low value is empty and lets the loop through; any other value wins over the loop on that step. Where a lead and a tail meet, the lead wins (it comes later).

/**
 * `on slot change`: a change on `mem` only names the slot of the next load (0); plays it now, legato (1); cues it to land at the cue point (the loop end
 * or a sync input) and start on its first step (2), or keep the head's position (3). The numbers are those of a saved project (immediate 1, loop end 2).
 */
export const IGNORE = 0;
export const PLAY_NOW = 1;
export const CUE_RESTART = 2;
export const CUE_LEGATO = 3;
export const IMMEDIATE = PLAY_NOW;
export const LOOP_END = CUE_RESTART;
export type SlotChange = typeof IGNORE | typeof PLAY_NOW | typeof CUE_RESTART | typeof CUE_LEGATO;

/** One lane of one sequence: its lead and tail cells (16), their lengths (lane settings), its take flags and its low value (an empty cell). */
export interface LaneEdges {
  lead: readonly number[];
  tail: readonly number[];
  leadLen: number;
  tailLen: number;
  takeLead: boolean;
  takeTail: boolean;
  low: number;
}

/** What the head did in this evaluation. `index` is the advance of the pass the head is on (0: the first step of the pass), `span` the advances of a pass. */
export interface EdgeStep {
  index: number;
  span: number;
  /** the head advanced; it advanced into a new pass; a reset; a `set pos` (onto the start of the range, or elsewhere) */
  moved: boolean;
  passStart: boolean;
  reset: boolean;
  jumped: boolean;
  jumpedToStart: boolean;
  /** the range is the whole sequence (`from` 1, `to` the end) */
  wholeRange: boolean;
  /** the cue point is not the loop end (a sync input, the `cue steps` grid, the `left` input): it comes now; the advances until it comes (null: not
   * known yet, a sync not seen twice) */
  cue?: { rose: boolean; left: number | null };
  /** for each lane: a legato switch at the cue point lands it on its first step (only those lanes play the lead of a cue legato) */
  landsOnFirst?: readonly boolean[];
}

/** Where the switch stands. */
export interface SwitchState {
  /** the slot that plays; the slot that will land at the end of the pass (null: none) */
  playing: number;
  pending: number | null;
  /** the pass going on was played from its start without a jump; the pass that ended last was whole and over the whole range */
  whole: boolean;
  endedWhole: boolean;
  /** the head is on the first step of a pass and has not advanced since (a switch now counts as on the 1); a slot landed on this 1 already */
  onOne: boolean;
  landedOnOne: boolean;
  /** the slot whose tail plays in this pass (the slot that was left at its start); null: none */
  tailFrom: number | null;
  /** for each lane the slot whose lead it plays (it began while that slot was pending) */
  leadOf: (number | null)[];
  /** the pending slot keeps the head's position when it lands at a sync (cue legato) */
  pendingLegato: boolean;
  /** a slot landed at a sync in this evaluation and starts on its first step (the node restarts its head) */
  restart: boolean;
  /** the 1 of this evaluation is the cue point (a cue asked now lands at once) */
  cueOne?: boolean;
  /** the cue point is not the loop end (a cue restart of the playing slot restarts it there) */
  cueing?: boolean;
  /** counts the slots that landed, the slot that plays landing again too (the node takes the slot's copy onto its tape then) */
  lands?: number;
}

export const newSwitch = (playing: number): SwitchState => ({ playing, pending: null, whole: true, endedWhole: false, onOne: false, landedOnOne: false, tailFrom: null, leadOf: [], pendingLegato: false, restart: false });

/** A switch lands now: the new slot plays; on the 1 the tail of the pass that ended plays (once per 1: a second switch on the same 1 keeps it). */
function land(s: SwitchState, slot: number, onOne: boolean): void {
  if (onOne) {
    if (!s.landedOnOne) s.tailFrom = s.endedWhole ? s.playing : null;
    s.landedOnOne = true;
  } else {
    s.tailFrom = null;
    s.whole = false;
  }
  s.playing = slot;
  s.pending = null;
  s.pendingLegato = false;
  s.leadOf = [];
  s.lands = (s.lands ?? 0) + 1;
}

/** A rise on `load`: the slot lands at once, the slot that plays too, whatever `slot change` says; the head keeps its place (a Sequencer
 * that wants it on the first step sends `reset` too). */
export function loadNow(s: SwitchState, slot: number): void {
  land(s, slot, s.onOne);
}

/**
 * A slot is asked for: by `mem` (`kind` "mem") or by a load. Returns "now" when it plays from now on, "pending" when it lands at the end of the pass, "ignored" when nothing changes (a `mem`
 * change while changes are ignored only names the slot of the next load; asking for the slot that plays takes back a pending one).
 */
export function request(s: SwitchState, slot: number, mode: SlotChange, kind: "mem" | "load"): "now" | "pending" | "ignored" {
  if (kind === "mem" && mode === IGNORE) return "ignored";
  // a cue restart of the slot that plays, at a cue point that is not the loop end: it starts again there (a song realigns a pattern it repeats)
  // (a `mem` change only: the page cueing the slot that plays takes the waiting one back, as always)
  if (slot === s.playing && mode === CUE_RESTART && s.cueing === true && kind === "mem") {
    if (s.onOne && s.cueOne === true) {
      s.restart = true;
      s.pending = null;
      s.leadOf = [];
      s.lands = (s.lands ?? 0) + 1;
      return "now";
    }
    s.pending = slot;
    s.pendingLegato = false;
    // (a lead of another slot that began stops: the slot that plays starts again)
    s.leadOf = [];
    return "pending";
  }
  if (slot === s.playing) {
    if (s.pending !== null) {
      s.pending = null;
      s.leadOf = [];
      return "ignored";
    }
    // (the page cueing the slot that plays, nothing waiting: it lands again, so what was stored into it since plays)
    if (kind === "mem") return "ignored";
  }
  // (play now is legato; on the 1 of a pass, or on the step a sync rose, a cue lands at once: restart there unless cue legato)
  if (mode === PLAY_NOW || s.onOne) {
    const restart = s.onOne && s.cueOne === true && mode !== CUE_LEGATO && mode !== PLAY_NOW;
    land(s, slot, s.onOne && (s.cueOne !== true || restart));
    if (restart) s.restart = true;
    return "now";
  }
  s.pendingLegato = mode === CUE_LEGATO;
  if (s.pending !== slot) {
    s.pending = slot;
    // a lead that has begun belongs to the slot that was pending: at a cue point with a countdown the new slot's lead takes over at the same point, at the loop end it stops
    s.leadOf = s.cueing === true ? s.leadOf.map((x) => (x === null || x === undefined ? x : slot)) : [];
  }
  return "pending";
}

/** Merge a lead or tail cell into the loop's value: a cell wins, null lets the loop through. */
export const mergeCell = (loop: number, cell: number | null): number => (cell === null ? loop : cell);

/** The cell of a lane at `at`, or null where it is empty (the lane's low value) or past the length. */
const cellOf = (cells: readonly number[], len: number, at: number, low: number): number | null => {
  if (at < 0 || at >= len || at >= cells.length) return null;
  const v = cells[at];
  return v === undefined || v === low ? null : v;
};

/** A restart of the transport: the slot that plays and the pending one stay; a lead or tail that was going on, and the pass before, are forgotten (no lead or tail at a start). */
export function restartSwitch(s: SwitchState): void {
  s.tailFrom = null;
  s.leadOf = [];
  s.whole = true;
  s.endedWhole = false;
  s.onOne = true;
  s.landedOnOne = false;
}

/** One evaluation: what the head did and the requests of it (a request between the two parts sees where the head is now), with the cells that win on its step. */
export function stepEdges(s: SwitchState, ev: EdgeStep, edgesOf: (slot: number) => readonly LaneEdges[]): { landed: number | null; cells: (number | null)[] } {
  const landed = moveSwitch(s, ev);
  return { landed, cells: edgeCells(s, ev, edgesOf).cells };
}

/** What the head did moves the switch: a pending slot lands at a pass start (returned); a reset lands it too, with the tail of a pass played from its start; a jump makes the pass not whole. */
export function moveSwitch(s: SwitchState, ev: EdgeStep): number | null {
  let landed: number | null = null;
  s.restart = false;
  s.cueOne = false;
  s.cueing = ev.cue !== undefined;
  if (ev.reset) {
    // a reset ends the pass going on as a cue point does (a song step sends `reset` and `load` together): a pass played from its start over the whole range
    // ended whole, so a slot that lands now (pending, or by a `load` after this) brings the tail of the slot it leaves. On a 1 that began already (the loop end came a step
    // before) the reset keeps that 1 as it is: its tail stays. A transport start is not a reset (restartSwitch: nothing ended).
    if (!s.onOne) {
      s.endedWhole = s.whole && ev.wholeRange;
      s.landedOnOne = false;
      s.tailFrom = null;
    }
    if (s.pending !== null) {
      landed = s.pending;
      land(s, s.pending, true);
    }
    s.pending = null;
    s.leadOf = [];
    s.whole = true;
    s.onOne = true;
  } else if (ev.jumped) {
    // a jump is no loop end: no switch; onto the start of the range a whole pass begins, elsewhere this pass is not whole
    s.tailFrom = null;
    s.leadOf = [];
    s.whole = ev.jumpedToStart;
    s.onOne = false;
  } else if (ev.moved && ev.passStart && !ev.cue) {
    s.endedWhole = s.whole && ev.wholeRange;
    s.landedOnOne = false;
    s.tailFrom = null;
    if (s.pending !== null) {
      landed = s.pending;
      land(s, s.pending, true);
    }
    s.leadOf = [];
    s.whole = true;
    s.onOne = true;
  } else if (ev.moved) {
    // (the cue point a sync: a pass start is no cue point; the pass is whole from its start. The tail of a switch before is over: it played on the pass it landed in, not on
    // every pass after it; a cue point that lands now gives its own tail below)
    if (ev.passStart) {
      s.whole = true;
      s.tailFrom = null;
    }
    s.onOne = false;
  }
  // the cue point a sync input that rose now: the pending slot lands; restart starts it on its first step with the tail of the slot it leaves, legato keeps the head where it is
  if (ev.cue?.rose && !ev.reset && !ev.jumped) {
    s.cueOne = true;
    if (s.pending !== null) {
      landed = s.pending;
      const legato = s.pendingLegato;
      if (!legato) {
        s.endedWhole = s.whole && ev.wholeRange;
        s.landedOnOne = false;
      }
      land(s, s.pending, !legato);
      s.restart = !legato;
      if (!legato) s.whole = true;
    }
    s.onOne = true;
  }
  return landed;
}

/**
 * The cells that win on the step the head is on, for each lane (null: the loop plays). A lead begins on the first step of its window for a slot that is pending then (over the whole
 * range only); the window starts on the pass's second step at the earliest (on its first a pending slot has just landed), so a lead as long as the pass plays its last cells that fit.
 * `edgesOf` gives the lanes of a slot.
 */
/** The lead or tail cell a lane is on (the slot whose cells they are, the cell): the page draws its cursor there. */
export interface EdgeAt { edge: "lead" | "tail"; slot: number; k: number }

export function edgeCells(s: SwitchState, ev: EdgeStep, edgesOf: (slot: number) => readonly LaneEdges[]): { cells: (number | null)[]; at: (EdgeAt | null)[] } {
  const playing = edgesOf(s.playing);
  // (the steps left until the cue point: the loop end's, or the sync's expected rise)
  const left = ev.cue ? ev.cue.left : ev.span - ev.index;
  if (ev.moved && s.pending !== null && ev.wholeRange && left !== null) {
    const next = edgesOf(s.pending);
    next.forEach((l, i) => {
      // (at a cue point a lead asked late plays its last cells; a cue legato only on the lanes it lands on their first step)
      // (a cue legato: only on the lanes it lands on their first step; a lead taken over from the slot pending before stops on the others)
      if (ev.cue && s.pendingLegato && ev.landsOnFirst?.[i] !== true) {
        s.leadOf[i] = null;
        return;
      }
      if (s.leadOf[i] !== undefined && s.leadOf[i] !== null) return;
      if (l.leadLen > 0 && (ev.cue ? left > 0 && left <= l.leadLen : ev.index === Math.max(1, ev.span - l.leadLen))) s.leadOf[i] = s.pending;
    });
  }
  const tail = s.tailFrom === null ? null : edgesOf(s.tailFrom);
  const at: (EdgeAt | null)[] = [];
  const cells = playing.map((own, i) => {
    const leadSlot = s.leadOf[i] ?? null;
    // (the cell the lane is on, an empty one too: the loop plays through it; a lead cell that plays wins, else the tail's, else the lead's empty one)
    let leadAt: EdgeAt | null = null;
    if (leadSlot !== null && own.takeLead) {
      const l = edgesOf(leadSlot)[i];
      const k = l && left !== null ? l.leadLen - left : -1;
      if (l && k >= 0 && k < l.leadLen) leadAt = { edge: "lead", slot: leadSlot, k };
      const c = l && left !== null ? cellOf(l.lead, l.leadLen, k, l.low) : null;
      if (c !== null) {
        at[i] = leadAt;
        return c;
      }
    }
    const t = tail?.[i];
    if (t && own.takeTail && ev.index < t.tailLen) {
      at[i] = { edge: "tail", slot: s.tailFrom!, k: ev.index };
      return cellOf(t.tail, t.tailLen, ev.index, t.low);
    }
    at[i] = leadAt;
    return null;
  });
  return { cells, at };
}
