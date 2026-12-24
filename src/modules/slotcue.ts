// slotcue: when a slot that a change on `mem` asks for lands (the Turing and the Progress as the Sequencer — "the more consistent
// modules that are alike behave, the more the user feels at home"). The switch is the Sequencer's (sequencer/core.ts, here without a lead and a tail). What is shared besides: the
// choices `cue at` and `cue steps`, the four `sync` inputs and their measure (the steps since the last rise and between the two before: a countdown to the next one), and for a module
// without a head of its own (`SlotCue`) its pass (the steps of its main loop), the cue point and the steps left until it (the page counts them down on the slot that waits).

import { SIGNAL_HALF } from "../platform/signal.ts";
import type { Signal } from "../platform/signal.ts";
import { mkChoice } from "./helpers.ts";
import { CUE_LEGATO, CUE_RESTART, IGNORE, PLAY_NOW, moveSwitch, newSwitch, request } from "./sequencer/core.ts";
import type { SlotChange, SwitchState } from "./sequencer/core.ts";

/** The steps `cue steps` offers (a cue point every so many steps of the pass, counted from its start). */
export const CUE_STEPS = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128];

/** The sync inputs: events the user patches (a bar, a phrase); `cue at` names the one a cue lands on. */
export const syncInputs = () => [1, 2, 3, 4].map((n) => ({ name: `sync ${n}`, type: "event" as const, conn: "none" as const }));

/** `cue at`: the loop end, every `cue steps` steps, or the next rise of a sync input (the names of the inputs are shown). */
export const cueAtChoice = () => ({ ...mkChoice("cueat", "cue at", ["loop end", "steps", "sync 1", "sync 2", "sync 3", "sync 4"]), optionSlots: [null, null, "sync 1", "sync 2", "sync 3", "sync 4"] });

/** `cue steps`: how many steps apart the cue points are with `cue at` steps (in the menu). */
export const cueStepsChoice = () => ({ ...mkChoice("cuesteps", "cue steps", CUE_STEPS.map(String)), value: CUE_STEPS.indexOf(16), when: { choice: "cueat", values: [1] }, menu: true });

/** The steps of a `cue steps` choice. */
export const cueStepsOf = (choice: number): number => CUE_STEPS[Math.round(choice)] ?? 16;

/** What a sync input says in one evaluation: it rose now; the steps until its next rise (null: not known yet, not seen twice); the same in events of `step`. */
export interface SyncNow {
  rose: boolean;
  left: number | null;
  events: number | null;
}

/** The four sync inputs, measured all the time: a rise now, the steps since the last rise and between the two before (the next rise is expected as many steps after the last). */
export class SyncMeter {
  high: boolean[] = [false, false, false, false];
  count: (number | null)[] = [null, null, null, null];
  period: (number | null)[] = [null, null, null, null];
  /** the same in events of `step` (a sync can come more often than the module's steps) */
  events: (number | null)[] = [null, null, null, null];
  eventPeriod: (number | null)[] = [null, null, null, null];

  /** A start: nothing measured. */
  clear(): void {
    this.high = [false, false, false, false];
    this.count = [null, null, null, null];
    this.period = [null, null, null, null];
    this.events = [null, null, null, null];
    this.eventPeriod = [null, null, null, null];
  }

  /** Whether sync `k` (0..3) rises in `cable` now (read before `measure`). */
  risesNow(k: number, cable: Signal | null): boolean {
    return !!cable && cable.some((v) => v >= SIGNAL_HALF) && !this.high[k];
  }

  /** One evaluation: `cable(n)` is sync n's signal (null: not patched), `steps` the module's steps in it, `eventsNow` the events on `step`. */
  measure(cable: (n: number) => Signal | null, steps: number, eventsNow: number): SyncNow[] {
    return [1, 2, 3, 4].map((n, k) => {
      const s = cable(n);
      if (s === null) {
        this.high[k] = false;
        this.count[k] = null;
        this.period[k] = null;
        this.events[k] = null;
        this.eventPeriod[k] = null;
        return { rose: false, left: null, events: null };
      }
      const high = s.some((v) => v >= SIGNAL_HALF);
      const rose = high && !this.high[k];
      this.high[k] = high;
      if (this.count[k] !== null) this.count[k]! += steps;
      if (this.events[k] !== null) this.events[k]! += eventsNow;
      if (rose) {
        if (this.count[k] !== null && this.count[k]! > 0) this.period[k] = this.count[k];
        this.count[k] = 0;
        if (this.events[k] !== null && this.events[k]! > 0) this.eventPeriod[k] = this.events[k];
        this.events[k] = 0;
      }
      return { rose, left: this.period[k] === null || this.count[k] === null ? null : this.period[k]! - this.count[k]!,
        events: this.eventPeriod[k] === null || this.events[k] === null ? null : Math.max(1, this.eventPeriod[k]! - this.events[k]!) };
    });
  }
}

/** One evaluation of a module without a head of its own, as the cue needs it. */
export interface CueMove {
  /** the slot that plays now (what the module plays: its active slot, a load by hand too) */
  playing: number;
  /** the step of the pass it is on after this evaluation (0: the first), the steps of a pass (its main loop), how many steps it made in this evaluation, and whether it was reset */
  index: number;
  span: number;
  steps: number;
  reset: boolean;
  /** `cue at` (0 loop end, 1 steps, 2..5 sync 1..4), the steps of `cue steps`, the sync inputs and the events on `step` now */
  cueAt: number;
  every: number;
  sync: (n: number) => Signal | null;
  events: number;
}

/**
 * The cue of a module without a head of its own (a Turing, a Progress): the Sequencer's switch on the module's pass. `move` once in every evaluation, after the module
 * stepped (a slot that lands is returned, and whether it starts on its first step); `ask` when the number on `mem` changes, after `move` (a change on the pass's first step counts as on
 * the 1). `pending` and `left` are what the page shows.
 */
export class SlotCue {
  private sw: SwitchState | null = null;
  readonly syncs = new SyncMeter();
  /** the steps until the cue point (null: not known), at the last `move` */
  left: number | null = null;

  get pending(): number | null {
    return this.sw?.pending ?? null;
  }

  /** A start (MIDI start, a release): nothing waits, nothing is measured. */
  clear(): void {
    this.sw = null;
    this.syncs.clear();
    this.left = null;
  }

  private switchFor(playing: number): SwitchState {
    const sw = (this.sw ??= newSwitch(playing));
    // (the module may have changed what plays without the switch: a load by hand, a recall)
    sw.playing = playing;
    return sw;
  }

  /** The module moved: a slot waiting for the cue point lands there (returned; `restart`: on its first step, not legato). */
  move(o: CueMove): { landed: number | null; restart: boolean } {
    const sw = this.switchFor(o.playing);
    const syncs = this.syncs.measure(o.sync, o.steps, o.events);
    const moved = o.steps > 0;
    let cue: { rose: boolean; left: number | null } | undefined;
    if (o.cueAt === 1) cue = { rose: moved && o.index % o.every === 0, left: Math.min(o.every - (o.index % o.every), o.span - o.index) };
    else if (o.cueAt >= 2) cue = syncs[o.cueAt - 2];
    this.left = cue ? cue.left : o.span - o.index;
    const landed = moveSwitch(sw, { index: o.index, span: o.span, moved, passStart: moved && o.index === 0, reset: o.reset, jumped: false, jumpedToStart: false, wholeRange: true, ...(cue ? { cue } : {}) });
    return { landed, restart: landed !== null && sw.restart };
  }

  /** The number on `mem` names another slot: it lands now (`now`; `restart`: on its first step), waits for the cue point, or nothing happens (ignore; the slot that plays: a waiting one is taken back). */
  ask(playing: number, slot: number, mode: SlotChange): { r: "now" | "pending" | "ignored"; restart: boolean } {
    const sw = this.switchFor(playing);
    if (mode === IGNORE) return { r: "ignored", restart: false };
    const r = request(sw, slot, mode, "mem");
    return { r, restart: r === "now" && sw.restart };
  }
}

export { CUE_LEGATO, CUE_RESTART, IGNORE, PLAY_NOW };
export type { SlotChange };
