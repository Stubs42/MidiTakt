// head: the movement of one head over a loop, shared by the Head and the Sequencer. It reads what drives it (its step events divided by `div`, a reset, `pos` and
// `set pos`, the loop range and the way it moves) and moves the head; the caller reads its tapes at the position and writes the outputs. The first evaluation puts the head on its start
// without events; the first step after a start or a reset only confirms it.

import { draw } from "../../core/hash.ts";
import type { Signal } from "../../platform/signal.ts";
import { SIGNAL_HALF, ticksOf } from "../../platform/signal.ts";
import { DIV_MAX, divide, divPhase } from "../div/core.ts";
import type { DivState } from "../div/core.ts";
import { advanceHead, loopRange, newHead, positionAfter, readTape, type HeadSettings, type HeadState } from "./core.ts";

/** What drives the head in one evaluation: the length of the master tape, the knobs and choices as they are now, and the cables (null: not connected). */
export interface HeadInputs {
  len: number;
  from: number;
  to: number;
  direction: number;
  play: number;
  stride: number;
  ends: number;
  weights: readonly number[];
  /** the seed of the random direction (0: free) and what its draws belong to (the module) */
  seed: number;
  hashKey: string;
  div: number;
  /** the events of `step` are divided by it before `div` (a Sequencer's `pre div`; `div` is the whole division, `pre div` times the knob): a goto on the next event lands on the
   * next of these steps. 1 when omitted */
  prediv?: number;
  step: Signal | null;
  reset: Signal | null;
  pos: Signal | null;
  setPos: Signal | null;
  /** freeze: the step events do not move the head, but `div` and the pass go on counting: each step the head would make starts the held step again (a step event, no
   * advance), and the pass ends where it would; reset and `set pos` still act */
  hold?: boolean;
  /** goto (the Sequencer): a target the head lands on in time, instead of a step: the next step (while held: the next event of `step`), or the step that would start a pass.
   * `event` (at the next step): it lands on the next event of `step`, not on the head's next step after the div; the div counts on from it (a song's step lasts bars) */
  land?: { pos: number; at: "step" | "pass"; event?: boolean } | null;
  /** the Sequencer and the Head: a change of the loop range does not move the head; it goes into the new range at its next step (from outside it: to `from`, backward to `to`) */
  rangeOnStep?: boolean;
}

/** What the head did in one evaluation. */
export interface HeadOutcome {
  pos: number;
  lo: number;
  hi: number;
  /** the events of the module: a step (an advance, a reset, a jump, a new number of `pos` alone) and the start of a pass */
  step: boolean;
  loop: boolean;
  /** how many advances the head made (its own steps on the step events); frozen: how many steps it would have made (it held its step instead) */
  advances: number;
  held: number;
  /** a rise of the reset sent it to the start; a `set pos` sent it somewhere; `pos` alone drives it (it never advances by itself) */
  reset: boolean;
  jumped: boolean;
  posOnly: boolean;
  /** the target of `land` was reached in this evaluation (the caller forgets it), and how */
  landed: "step" | "pass" | null;
}

/** One head over time. */
/**
 * The `step` output of a Head and a Sequencer: a step event when the head stepped. Frozen it stands, so the steps it holds send none; a goto that lands while
 * frozen moves it and sends one. (Inside, a held step still starts its step again: `step` of the result.)
 */
export const stepOut = (o: { step: boolean; held: number; advances: number; landed: "step" | "pass" | null }): boolean => o.step && (o.held === 0 || o.advances > 0 || o.landed !== null);

export class HeadPlayer {
  st: HeadState = newHead();
  /** how the head divides its `step` input (the events since its last step) */
  div: DivState = { skip: 0 };
  /** the head is on its start and has not stepped yet: the first step after a start or a reset only confirms it (the values of the start were given at once), the next one moves */
  fresh = true;
  /** the reset input was high at the evaluation before */
  resetHigh = false;
  /** the `set pos` input was high at the evaluation before; the number on `pos` that placed the head last (null: none yet) */
  setHigh = false;
  lastPos: number | null = null;
  /** the head has been put on its start (the first evaluation) */
  started = false;
  /** the head was held at the evaluation before (on the way out its pass follows the head again) */
  wasHeld = false;
  /** the advances since the start or the last reset: the place in the pass for the draws of the random direction, and what the head follows when the loop range or the direction is changed */
  count = 0;
  /** the settings the head was moved with (to see a change) */
  sig = "";
  /** a gated lane: the time (ms) until which its value is held low after a step, so that the step is a new gate (by the lane's number) */
  dipUntil: number[] = [];

  /** Forget everything (panic, another route). */
  up(): void {
    this.dipUntil = [];
    this.st = newHead();
    this.div = { skip: 0 };
    this.fresh = true;
    this.resetHigh = false;
    this.setHigh = false;
    this.lastPos = null;
    this.started = false;
    this.count = 0;
    this.wasHeld = false;
  }

  /**
   * A Sequencer slot that lands at a pass start with a loop of its own: the head starts the pass on the new loop's first step (the step it
   * made now), and the new loop is the one it moves with (no change of the loop to follow at the next evaluation).
   */
  startPass(len: number, from: number, to: number, play: number): { lo: number; hi: number } {
    const [lo, hi] = loopRange(len, from, to);
    this.st = newHead(lo);
    this.count = 0;
    const sig = this.sig.split("|");
    if (sig.length === 6) this.sig = [sig[0], String(play), sig[2], sig[3], String(lo), String(hi)].join("|");
    return { lo, hi };
  }

  /**
   * How far the head is through its step: the events of its `step` input counted towards the next step, as a share of `div` (0 at the step, (div - 1) / div just
   * before the next); 0 with a div of 1 (every event is a step).
   */
  /**
   * The head's own steps in `events` events of `step` (every `div`-th). A goto on the next event (`onEvent`) lands on the next `pre div` step: the events before it count on, at it the
   * div starts again (that event is the step the goto lands on).
   */
  private ownSteps(events: number, inp: HeadInputs, onEvent: boolean): number {
    const n = Math.round(inp.div);
    if (!onEvent) return divide(this.div, events, n, false, DIV_MAX * DIV_MAX);
    const pre = Math.max(1, Math.round(inp.prediv ?? 1));
    let k = 0;
    while (k < events && this.div.started && (this.div.skip + 1) % pre !== 0) {
      this.div.skip++;
      k++;
    }
    return k === events ? 0 : divide(this.div, events - k, n, true, DIV_MAX * DIV_MAX);
  }

  phase(div: number): number {
    return divPhase(this.div, div, DIV_MAX * DIV_MAX);
  }

  /** Move the head for one evaluation. */
  play(inp: HeadInputs): HeadOutcome {
    const len = inp.len;
    const [lo, hi] = loopRange(len, inp.from, inp.to);
    const s: HeadSettings = { weights: [...inp.weights], direction: inp.direction, play: inp.play, stride: Math.max(1, Math.round(inp.stride)), ends: inp.ends, lo, hi };
    let step = false;
    let loop = false;
    let advances = 0;
    let held = 0;
    let reset = false;
    const seed = Math.round(inp.seed);
    const span = hi - lo + 1;
    // the draws of the direction random: seed 0 is free (never the same twice); another seed draws by the place in the pass, so every pass has the same positions
    const drawAt = (k: number): number => draw(seed, inp.hashKey, ((k % span) + span) % span, 0) / 4294967296;
    const random = (): number => (seed === 0 ? Math.random() : drawAt(this.count));
    // a change of the loop range, the direction or the stride puts the head where it would be now, the number of steps after its reset (not just at the nearest end of the range);
    // the free random cannot be made again: the head is moved into the range. The seed is not part of it: it is read when a step happens, so a seed that changes (from a Random or a lane)
    // never makes a step of its own
    const sig = `${s.direction}|${s.play}|${s.stride}|${s.ends}|${lo}|${hi}`;
    // (the Sequencer's markers: only the range changed, the head stays; its next step goes on from where it is, or to `from` from outside the range)
    const rangeOnly = this.sig.split("|").slice(0, 4).join("|") === sig.split("|").slice(0, 4).join("|");
    // where a head placed by hand stands in its pass (the advances since the pass started): forward and backward a pass starts on `from`, as after a reset (backward: from, to,
    // to - 1, …, so `to` is one advance in); bounce and random have no such place (the count goes on, cut to the pass). Outside the range: one advance before its entry (forward the
    // entry at `from` starts a pass, backward the entry at `to` is the first advance of one); one rule for a goto and a moved range
    const hasPlace = s.direction === 0 || s.direction === 1;
    const placeAt = (pos: number): number => (s.direction === 0 ? pos - lo : (span - (pos - lo)) % span);
    const placeInPass = (pos: number): number =>
      !hasPlace ? (pos < lo || pos > hi ? span - 1 : this.st.passAdvances % span) : pos < lo || pos > hi ? (placeAt(s.direction === 1 ? hi : lo) + span - 1) % span : placeAt(pos);
    if (this.started && sig !== this.sig && len > 0 && inp.rangeOnStep && rangeOnly) this.st.passAdvances = placeInPass(this.st.pos);
    else if (this.started && sig !== this.sig && len > 0) {
      const placed = positionAfter(this.count, s, seed === 0 ? null : drawAt);
      if (placed) this.st = placed;
      else this.st.pos = Math.max(lo, Math.min(hi, this.st.pos));
    }
    this.sig = sig;
    // the first evaluation puts the head on its start, without events
    const firstLook = !this.started;
    if (!this.started) {
      this.st = newHead(lo);
      this.div = { skip: 0 };
      this.fresh = true;
      this.count = 0;
      this.started = true;
    }
    // a rise of the reset: the start of the loop, its values now, the events (a reset that is already high when the module looks for the first time is no rise)
    const high = !!inp.reset && inp.reset.some((v) => v >= SIGNAL_HALF);
    if (high && !this.resetHigh && !firstLook) {
      this.st = newHead(lo);
      this.div = { skip: 0 };
      this.fresh = true;
      this.count = 0;
      step = true;
      loop = true;
      reset = true;
    }
    this.resetHigh = high;
    // `pos` and `set pos`: a step number, 0 is `from`, round the loop range
    const posNum = inp.pos && inp.pos.length > 0 && Number.isFinite(inp.pos[0]) ? Math.round(inp.pos[0]) : null;
    const placeOf = (p: number): number => lo + (((p % span) + span) % span);
    const posOnly = inp.pos !== null && inp.setPos === null;
    // a rise of `set pos` is the current step, at `pos` (at `from` without a pos cable): the head is there now; the next step goes on from it in the order of the head
    let jumped = false;
    if (inp.setPos !== null) {
      const setNow = inp.setPos.some((v) => v >= SIGNAL_HALF);
      if (setNow && !this.setHigh && !firstLook && len > 0) {
        const p = posNum ?? 0;
        this.st = newHead(placeOf(p));
        this.fresh = false;
        this.count = ((p % span) + span) % span;
        step = true;
        loop = this.st.pos === lo;
        jumped = true;
      }
      this.setHigh = setNow;
    } else this.setHigh = false;
    if (posOnly) {
      // `pos` alone: the head is where the number says (it does not step by itself); a new number is a step (its events), the first one only places it
      if (posNum !== null && len > 0) {
        this.st.pos = placeOf(posNum);
        if (this.lastPos !== null && posNum !== this.lastPos) {
          step = true;
          if (this.st.pos === lo) loop = true;
        }
        this.lastPos = posNum;
      }
    } else this.lastPos = null;
    // the head steps on every div-th event of its `step` input (without events it stands still); the first of its steps after a start or a reset only confirms the start
    const events = posOnly ? null : ticksOf(inp.step);
    let landed: "step" | "pass" | null = null;
    // a reset drops a waiting goto, also with a step in the same evaluation (review)
    const land = reset ? null : inp.land ?? null;
    // goto lands as a `set pos` does: that event is the step, the head does not move past it
    const landHere = (at: "step" | "pass"): void => {
      const target = placeOf(land!.pos - lo);
      // (unlike `set pos`, the pass goes on as if played from its start: forward it ends where the head wraps to `from`, so a goto to the last step ends the pass at the next step;
      // bounce and random have no place: a landing at the pass end starts a pass, one at the next step goes on counting)
      const inPass = at === "pass" && !hasPlace ? 0 : placeInPass(target);
      this.st = newHead(target);
      this.st.passAdvances = inPass;
      this.fresh = false;
      this.count = this.st.pos - lo;
      step = true;
      loop = at === "pass" || (hasPlace && inPass === 0);
      if (at === "step") jumped = true;
      landed = at;
    };
    // (freeze off: the pass counted on while the head stood; it follows the head again from its place)
    if (this.wasHeld && !inp.hold && hasPlace && len > 0 && !reset && !jumped) this.st.passAdvances = placeInPass(this.st.pos);
    this.wasHeld = !!inp.hold;
    // (a goto on the next event: the div starts again there, so that event is a step and the next ones count from it)
    const onEvent = !!land && land.at === "step" && !!land.event && !jumped;
    if (inp.hold) {
      // frozen: the div counts on; a step the head would make starts the held step again and counts in the pass (no advance); a goto lands on such a step and the head
      // stays there
      if (events !== null && events > 0 && len > 0) {
        const own = this.ownSteps(events, inp, onEvent) - (jumped ? 1 : 0);
        for (let n = 0; n < own && n < 64; n++) {
          // (a goto for the pass end lands on the step that would end the pass)
          if (land && landed === null && (land.at === "step" || (!this.fresh && this.st.passAdvances + 1 >= span))) {
            landHere(land.at);
            break;
          }
          if (this.fresh) {
            this.fresh = false;
            continue;
          }
          held++;
          step = true;
          if (++this.st.passAdvances >= span) {
            this.st.passAdvances = 0;
            loop = true;
          }
        }
      }
    } else if (events !== null && events > 0 && len > 0) {
      // (a step event in the evaluation of a `set pos` is that step: the head does not move on past the place it was sent to)
      const own = this.ownSteps(events, inp, onEvent) - (jumped ? 1 : 0);
      for (let n = 0; n < own && n < 64; n++) {
        if (land && landed === null) {
          if (land.at === "step") {
            landHere("step");
            break;
          }
          // at the pass end: a step that would start a pass lands instead (tried on a copy)
          if (!this.fresh && advanceHead({ ...this.st }, s, () => 0).pass) {
            landHere("pass");
            break;
          }
        }
        if (this.fresh) {
          this.fresh = false;
          continue;
        }
        const r = advanceHead(this.st, s, random);
        this.count++;
        advances++;
        if (r.moved) step = true;
        if (r.pass) loop = true;
      }
    }
    return { pos: this.st.pos, lo, hi, step, loop, advances, held, reset, jumped, posOnly, landed };
  }

  /**
   * The value a lane gives at the head (`number`: the lane's number, for its dip). A gated lane: a step (or a reset) with a high value pulls the output low for a millisecond before the
   * value, so every such step is a new gate (as in the Turing module). Null: the tape is empty.
   */
  laneValue(number: number, value: number | null, step: boolean, gated: boolean, now: number): number | null {
    if (value === null) return null;
    if (step && gated && value >= SIGNAL_HALF) this.dipUntil[number] = now + 1;
    return now < (this.dipUntil[number] ?? 0) ? 0 : value;
  }
}

export { readTape };
