// turing: the core of the module, no browser and no strip. Lanes with loops, the replacement of steps by free random draws (never repeatable), the memory
// slots and the edit actions. The model is OrangeLine's MORPHEUS; the live path, the pages and the Gate module are built on this.

/** The most lanes a module can have (a constant: more may follow). */
export const LANES_MAX = 64;
/** The longest loop of a lane. */
export const STEPS_MAX = 128;
/** The number of memory slots. */
export const SLOTS = 16;
/** The largest value of a step (14 bit). */
export const VALUE_MAX = 16383;

/** One lane: its loop (STEPS_MAX values, only the first `length` are played), the length and the position of its head. */
export interface TuringLane {
  steps: number[];
  length: number;
  head: number;
  /** the step locks of a Sequence lane: 1 = the step plays its own value, 0 = the master's; missing: no step is locked */
  locks?: number[];
}

/**
 * A Sequencer's loop settings as a memory slot keeps them: the module's `length`, `from`, `to` and `play`, and each lane's `length`, `loop`
 * (0 main, 1 lane) and loop steps (`from`, `to`), as the knobs and lane tables hold them (a knob's own value: a cable on it still drives it).
 */
export interface SlotSettings {
  length: number;
  from: number;
  to: number;
  play: number;
  /** the module's `length` button, the length mode of the main lanes (0 fixed, 1 dynamic; absent in settings saved by an older version: fixed) */
  lengthMode?: number;
  /** each lane: its length (0 main), its loop (0 main, 1 lane) and loop steps, its own length mode (`mode`, as `lengthMode`), and whether it has step locks (`locks`, 0 or 1;
   * absent in settings stored by an older version: the lane keeps its own) */
  lanes: { length: number; loop: number; from: number; to: number; mode?: number; locks?: number }[];
}

export const copySettings = (s: SlotSettings): SlotSettings => ({ ...s, lanes: s.lanes.map((l) => ({ ...l })) });

/** The same settings (null: none on either side counts as the same). */
export function sameSettings(a: SlotSettings | null | undefined, b: SlotSettings | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  if (a.length !== b.length || a.from !== b.from || a.to !== b.to || a.play !== b.play || (a.lengthMode ?? 0) !== (b.lengthMode ?? 0) || a.lanes.length !== b.lanes.length) return false;
  return a.lanes.every((l, i) => { const o = b.lanes[i]; return l.length === o.length && l.loop === o.loop && l.from === o.from && l.to === o.to && (l.mode ?? 0) === (o.mode ?? 0) && (l.locks === undefined || o.locks === undefined || l.locks === o.locks); });
}

export interface TuringState {
  lanes: TuringLane[];
  /** the memory slots: for each slot the loops of the lanes it was stored with, or null for a slot nobody stored into (it holds zeros, like a cleared loop) */
  memory: (number[][] | null)[];
  /** for each slot whether it holds anything but the low values inside the loops: worked out when the slot is stored (the only way into the memory), not at every display */
  filled: boolean[];
  /** the slot that is the source of the replacements (a Sequencer: the slot its editor shows) */
  active: number;
  /** a Sequencer: the slot that plays (saved, so a restart plays it again; null: not known yet, the editor's slot) */
  playing?: number | null;
  /** for each slot the step locks of its lanes, or null: none locked */
  memLocks: (number[][] | null)[];
  /** for each slot the masters' own values of its lanes, or null: the slot holds none (a Turing, an empty slot) */
  memMasters: (number[] | null)[];
  /** the masters the last load brought: the page puts them into the `master n` knobs; null after a load of a slot without masters */
  loadedMasters?: number[] | null;
  /** a Sequencer: each slot's loop settings, or null (stored without them: the knobs play) */
  memSettings: (SlotSettings | null)[];
  /** a Sequencer: the loop settings of a fresh one (its knobs as made): a slot whose settings differ from them is marked; not saved */
  defaultSettings?: SlotSettings | null;
  /** a Sequencer: the settings the editor holds, as far as the engine knows: a load's (or a show's), until the knobs change (null: the knobs'); not saved */
  editorSettings?: SlotSettings | null;
  /** how many times a load or a show handed the editor a slot's settings (the page puts them into the knobs); the last one was playback (follow: no undo step) */
  settingsTaken?: number;
  settingsByPlayback?: boolean;
  /** the slot of that load was one nobody stored into (its lanes have no step locks) */
  takenEmpty?: boolean;
  /** the number of steps since the last reset */
  tick: number;
  /** a reset was the last thing: the first step after it plays the head where it is, without moving it (as in MORPHEUS) */
  justReset: boolean;
}

/** What happened to a step on a clock: nothing, replaced from the source (a different value, or the same one) or by a random value. */
export type StepEvent = "none" | "source" | "same" | "random";

export const newLane = (length = 16): TuringLane => ({ steps: new Array<number>(STEPS_MAX).fill(0), length, head: 0 });

export function createState(laneCount: number): TuringState {
  return {
    lanes: Array.from({ length: Math.max(0, Math.min(LANES_MAX, laneCount)) }, () => newLane()),
    memory: new Array(SLOTS).fill(null),
    filled: new Array<boolean>(SLOTS).fill(false),
    active: 0,
    memLocks: new Array(SLOTS).fill(null),
    memMasters: new Array(SLOTS).fill(null),
    memSettings: new Array(SLOTS).fill(null),
    tick: 0,
    justReset: true,
  };
}

/** The lanes of the state follow the number of lanes the module has: new lanes are empty, lanes that go are dropped. */
export function setLaneCount(state: TuringState, count: number): void {
  const n = Math.max(0, Math.min(LANES_MAX, Math.round(count)));
  while (state.lanes.length < n) state.lanes.push(newLane());
  state.lanes.length = n;
}

export function setLength(state: TuringState, lane: number, length: number): void {
  const l = state.lanes[lane];
  if (!l) return;
  l.length = Math.max(1, Math.min(STEPS_MAX, Math.round(length)));
  l.head %= l.length;
}

export interface StepEdit {
  at: number;
  length: number;
  action: "insert" | "delete";
  /** insert: the step the new one copies (it lies in the loop; without it the step before the new place) */
  from?: number;
  /** insert: the length stays, the last step drops out */
  fixed?: true;
}

/** Edit the active loop, keeping each step's value and lock together. Returns its new length on success. */
export function editStep(tape: Pick<TuringLane, "steps" | "locks">, edit: StepEdit, low: number): number | null {
  const { at, length, action, fixed } = edit;
  const insert = action === "insert";
  const from = edit.from ?? Math.max(0, at - 1);
  const next = insert && fixed ? length : length + (insert ? 1 : -1);
  if (!Number.isInteger(length) || length < 1 || length > STEPS_MAX ||
      !Number.isInteger(at) || at < 0 || at > length || (at === length && (!insert || fixed)) || next < 1 || next > STEPS_MAX ||
      (insert && (!Number.isInteger(from) || from < 0 || from >= length))) return null;

  const move = (values: number[], empty: number): void => {
    if (insert) {
      const inserted = values[from];
      values.copyWithin(at + 1, at, next - 1);
      values[at] = inserted;
    } else {
      values.copyWithin(at, at + 1, length);
      values[length - 1] = empty;
    }
  };
  move(tape.steps, low);
  if (tape.locks) {
    move(tape.locks, 0);
    if (!tape.locks.some((x) => x > 0)) tape.locks = undefined;
  }
  return next;
}

export type ClipboardCell = readonly [offset: number, value: number, locked: number];
export type LaneClipboardEdit =
  | { kind: "delete"; steps: readonly number[] }
  // (insert: the new step at `at` is a copy of step `from`; record: the engine writes the lane's input into it where one is connected)
  | { kind: "insert"; at: number; from: number; record?: true }
  | { kind: "paste"; at: number; cells: readonly ClipboardCell[]; insert?: true };

/** The length a lane has after a delete or a paste (null: the edit does not fit: a step outside the lane, nothing left, more than the most steps); a fixed lane keeps its length, a dynamic one grows or shrinks. */
export function clipboardEditLength(length: number, fixed: boolean, edit: LaneClipboardEdit): number | null {
  if (!Number.isInteger(length) || length < 1 || length > STEPS_MAX) return null;
  if (edit.kind === "delete") {
    const steps = new Set(edit.steps);
    if (!steps.size || [...steps].some((at) => !Number.isInteger(at) || at < 0 || at >= length)) return null;
    const next = fixed ? length : length - steps.size;
    return next >= 1 ? next : null;
  }
  // (an insert may stand after the last step of a lane that grows: it appends)
  if (edit.kind === "insert") return !Number.isInteger(edit.at) || edit.at < 0 || edit.at > length || (edit.at === length && fixed) ||
    !Number.isInteger(edit.from) || edit.from < 0 || edit.from >= length ? null : fixed ? length : length < STEPS_MAX ? length + 1 : null;
  if (!Number.isInteger(edit.at) || edit.at < 0 || edit.at >= length) return null;
  if (!edit.cells.length || edit.cells.some(([offset, value]) => !Number.isInteger(offset) || offset < 0 || offset >= STEPS_MAX || !Number.isFinite(value))) return null;
  if (!edit.insert) return length;
  const span = Math.max(...edit.cells.map(([offset]) => offset)) + 1;
  return fixed ? (edit.at + span <= length ? length : null) : (length + span <= STEPS_MAX ? length + span : null);
}

/** Change the active tape and its locks together. The hidden tail stays available outside the affected positions. */
export function editLaneClipboard(tape: Pick<TuringLane, "steps" | "locks">, length: number, fixed: boolean, edit: LaneClipboardEdit, low: number): number | null {
  const next = clipboardEditLength(length, fixed, edit);
  if (next === null) return null;
  if (edit.kind === "insert") return editStep(tape, { at: edit.at, from: edit.from, length, action: "insert", ...(fixed ? { fixed: true } : {}) }, low);

  if (edit.kind === "delete") {
    const removed = new Set(edit.steps);
    const indices = Array.from({ length }, (_x, at) => at);
    const kept = indices.filter((at) => !removed.has(at));
    const order = fixed ? [...kept, ...indices.filter((at) => removed.has(at))] : kept;
    const pack = (values: number[], fill: number): void => {
      const packed = order.map((at) => values[at]);
      for (let at = 0; at < length; at++) values[at] = packed[at] ?? fill;
    };
    pack(tape.steps, low);
    if (tape.locks) pack(tape.locks, 0);
  } else {
    const { at, cells } = edit;
    if (edit.insert) {
      const span = Math.max(...cells.map(([offset]) => offset)) + 1;
      tape.steps.copyWithin(at + span, at, next - span);
      tape.steps.fill(low, at, at + span);
      tape.locks?.copyWithin(at + span, at, next - span);
      tape.locks?.fill(0, at, at + span);
    }
    for (const [offset, value, locked] of cells) {
      const dest = at + offset;
      if (dest >= next) continue;
      tape.steps[dest] = clampValue(value);
      if (locked) (tape.locks ??= fullLocks([]))[dest] = 1;
      else if (tape.locks) tape.locks[dest] = 0;
    }
  }
  return next;
}

/** Where the loop markers of the main lanes go when a dynamic edit adds or takes steps (`from` and `to` count from 1, `to` 0 is the end, which stays so): a step added before the
 * loop moves both on, one in the loop (from its first step to its last) moves `to` (an insert counts where the step it copies stands); a step taken out before or in the loop pulls them back, and the loop keeps a step. */
export function shiftLoopMarkers(from: number, to: number, edit: LaneClipboardEdit): { from: number; to: number } {
  const first = from - 1;
  const lastStep = to - 1;
  if (edit.kind === "delete") {
    const steps = [...new Set(edit.steps)];
    const nextFirst = first - steps.filter((at) => at < first).length;
    if (to === 0) return { from: nextFirst + 1, to };
    const nextLast = lastStep - steps.filter((at) => at <= lastStep).length;
    return { from: nextFirst + 1, to: Math.max(nextFirst, nextLast) + 1 };
  }
  const count = edit.kind === "insert" ? 1 : edit.insert && edit.cells.length ? Math.max(...edit.cells.map(([offset]) => offset)) + 1 : 0;
  if (!count) return { from, to };
  // (an insert goes with the clicked step it copies: insert after the loop's last step grows the loop, insert after the step before it does not; a paste insert goes by its place)
  const place = edit.kind === "insert" ? edit.from : edit.at;
  if (place < first) return { from: from + count, to: to === 0 ? to : to + count };
  return { from, to: to !== 0 && place <= lastStep ? to + count : to };
}

interface StepSlide {
  /** The source of each output position in the active loop. */
  sources: number[];
  /** Destination for each selected step, in its original order. */
  steps: number[];
}

/** Slide the selected steps around the loop, moving each neighboring step into the gap it fills. */
export function planStepSlide(length: number, selection: readonly number[], direction: -1 | 1, distance = 1): StepSlide {
  if (!Number.isInteger(length) || length < 1 || length > STEPS_MAX || (direction !== -1 && direction !== 1)) {
    return { sources: [], steps: [] };
  }
  const steps = [...new Set(selection.filter((at) => Number.isInteger(at) && at >= 0 && at < length))].sort((a, b) => a - b);
  if (length === 1 || !steps.length || !Number.isInteger(distance) || distance < 1 || distance >= length) return { sources: [], steps };

  const wrap = (at: number): number => (at + length) % length;
  let sources = Array.from({ length }, (_x, at) => at);
  let positions = steps;
  for (let count = 0; count < distance; count++) {
    const selected = new Set(positions);
    const next = sources.slice();
    for (const at of positions) {
      next[wrap(at + direction)] = sources[at];
      // Only the trailing step of a block leaves a gap. Follow its block around the seam to find the neighbor.
      if (!selected.has(wrap(at - direction))) {
        let neighbor = wrap(at + direction);
        while (selected.has(neighbor)) neighbor = wrap(neighbor + direction);
        next[at] = sources[neighbor];
      }
    }
    sources = next;
    positions = positions.map((at) => wrap(at + direction));
  }
  return { sources, steps: positions };
}

/** Move the steps and their locks as planned by planStepSlide: step `at` takes the value that was at `slide.sources[at]` (selected steps slid round the loop). Changes the tape in place. */
export function applyStepSlide(tape: Pick<TuringLane, "steps" | "locks">, slide: StepSlide): void {
  const move = (values: number[]): void => {
    const moved = slide.sources.map((at) => values[at]);
    moved.forEach((value, at) => { values[at] = value; });
  };
  move(tape.steps);
  if (tape.locks) move(tape.locks);
}

export type StepValue = [at: number, value: number];
export type StepWriteMode = "all" | "locked" | "auto";

/** Write values to steps of a tape in place: `all` writes every step, `locked` only the locked ones, `auto` writes and locks. Steps outside the length and values that are no numbers are left out. */
export function writeSelectedSteps(tape: Pick<TuringLane, "steps" | "locks">, length: number, values: readonly StepValue[], mode: StepWriteMode): void {
  for (const [at, value] of values) {
    if (!Number.isInteger(at) || at < 0 || at >= length || !Number.isFinite(value)) continue;
    if (mode === "locked" && !tape.locks?.[at]) continue;
    tape.steps[at] = clampValue(value);
    if (mode === "auto") (tape.locks ??= fullLocks([]))[at] = 1;
  }
}

interface RubberBand {
  span: number;
  curve: number;
  /** 0 = cut, 1 = wrap the selection, 2 = anchor just outside the selection. */
  boundary: number;
}

/** Calculate each new value from the original tape so a drag never compounds its own changes. */
export function rubberBandSteps(tape: readonly number[], steps: readonly number[], at: number, value: number, options: RubberBand): StepValue[] {
  const { span, curve, boundary } = options;
  if (curve === -100) return [[at, value]];
  const first = steps[0];
  const last = steps[steps.length - 1];
  const delta = value - tape[at];
  const values: StepValue[] = [];
  for (const step of steps) {
    if (step === at) {
      values.push([step, value]);
      continue;
    }
    const offset = Math.abs(step - at);
    const distance = boundary === 1 ? Math.min(offset, last - first + 1 - offset) : offset;
    if (distance > span) continue;
    const reach = boundary === 2 ? Math.min(span, step < at ? at - first + 1 : last - at + 1) : span;
    const falloff = Math.max(0, 1 - distance / reach);
    const weight = curve < 0 ? falloff ** (100 / (100 + curve)) : falloff;
    const shifted = tape[step] + delta * weight;
    const pull = Math.max(0, curve / 100);
    values.push([step, clampValue(shifted + (value - shifted) * pull)]);
  }
  return values;
}

/** A reset: every head goes back to 0 and the count of steps starts again. The loops stay. */
export function reset(state: TuringState): void {
  for (const l of state.lanes) l.head = 0;
  state.tick = 0;
  state.justReset = true;
}

/** What the module is told on every step. */
export interface StepInput {
  /** the probability that a step is replaced, 0..1 */
  mutate: number;
  /** the probability that a replacement is random, 0..1 (otherwise it comes from the source) */
  balance: number;
  /** the range of a random value: the same for all lanes, or one for each lane */
  low: number | number[];
  high: number | number[];
  /** the source of chance (0..1): always Math.random in the module, a fixed one in the tests. Turing is never repeatable by itself. */
  random?: () => number;
  /** a locked lane is not changed by the replacements of chance (the edit actions and a load still change it) */
  locked: boolean[];
  /** a Turing: a locked step of a lane is kept, nothing automatic writes over it (chance, randomize, clear, record); a Sequence's locks mean its own value instead of the master's */
  keepLocked?: boolean;
  /** the external source of each lane (a value, or null: not connected) and whether it is the source instead of the memory slot */
  ext: (number | null)[];
  extOn: boolean;
  /** the edit actions that are on while the step happens, for each lane (already limited to the lanes that are selected): randomize, clear, record */
  rnd: boolean[];
  clr: boolean[];
  rec: boolean[];
}

const clampValue = (v: number): number => Math.max(0, Math.min(VALUE_MAX, Math.round(v)));

/** The value of a lane at its head. */
export const valueAt = (lane: TuringLane): number => lane.steps[lane.head] ?? 0;

/**
 * One step of the clock. Every lane moves its head on (except after a reset), and every lane decides what happens to the step it
 * arrives at, as MORPHEUS does: an edit action first (also on a locked lane) (record the external source, clear it to `low`, randomize it); otherwise, in a lane that is not locked, with the probability
 * `mutate` the step is replaced, by a random value between `low` and `high` with the probability `balance`, else by the source (the external value of
 * the lane, or the value of the active memory slot at the same place). Every decision is a draw from the base, the key, the count of steps and the lane.
 * Returns the value of each lane's step and what happened to it.
 */
export function step(state: TuringState, inp: StepInput): { cv: number[]; events: StepEvent[] } {
  const advance = !state.justReset;
  state.justReset = false;
  const cv: number[] = [];
  const events: StepEvent[] = [];
  const rand = inp.random ?? Math.random;
  state.lanes.forEach((lane, i) => {
    if (advance) lane.head = (lane.head + 1) % lane.length;
    let event: StepEvent = "none";
    const a = Array.isArray(inp.low) ? inp.low[i] : inp.low;
    const b = Array.isArray(inp.high) ? inp.high[i] : inp.high;
    const low = Math.min(a, b);
    const high = Math.max(a, b);
    {
      const at = lane.head;
      const randomValue = (): number => clampValue(low + rand() * (high - low));
      const ext = inp.ext[i];
      // a kept step: left as it is
      const kept = !!inp.keepLocked && (lane.locks?.[at] ?? 0) > 0;
      // the edit actions work on a locked lane too (they are the user's hand); the lock only stops the replacements by chance
      // recording reads the input whatever the source and the lock say: the lanes that are recorded run with 0 % lock, 0 % random and the input as source
      if (kept) {
        // (nothing)
      } else if (inp.rec[i] && ext !== null && ext !== undefined) {
        lane.steps[at] = clampValue(ext);
        event = "source";
      } else if (inp.clr[i]) {
        lane.steps[at] = clampValue(low);
      } else if (inp.rnd[i]) {
        lane.steps[at] = randomValue();
        event = "random";
      } else if (!inp.locked[i] && rand() < inp.mutate) {
        if (rand() < inp.balance) {
          lane.steps[at] = randomValue();
          event = "random";
        } else {
          const before = lane.steps[at];
          const slot = state.memory[state.active];
          // with the input as source a lane whose input is not connected still draws from the active memory slot
          if (inp.extOn && ext !== null && ext !== undefined) lane.steps[at] = clampValue(ext);
          // a slot nobody stored into holds the low value of the lane, like a cleared loop
          else lane.steps[at] = slot?.[i]?.[at] ?? clampValue(low);
          event = lane.steps[at] === before ? "same" : "source";
        }
      }
    }
    cv.push(valueAt(lane));
    events.push(event);
  });
  state.tick++;
  return { cv, events };
}

/** Shift the loop of a lane one step left or right (the first value goes round to the end, or the last to the start). */
export function shift(state: TuringState, lane: number, direction: 1 | -1): void {
  const l = state.lanes[lane];
  if (!l) return;
  const part = l.steps.slice(0, l.length);
  const moved = direction > 0 ? [part[part.length - 1], ...part.slice(0, -1)] : [...part.slice(1), part[0]];
  for (let i = 0; i < l.length; i++) l.steps[i] = moved[i];
}

/** Store the loops of all lanes in a slot, which becomes the active one; `low` (the low value of each lane) tells whether the slot holds anything. */
export function store(state: TuringState, slot: number, low: number | number[] = 0, masters?: readonly number[], settings?: SlotSettings): void {
  if (slot < 0 || slot >= SLOTS) return;
  state.memory[slot] = state.lanes.map((l) => l.steps.slice());
  // the step locks and the masters' own values go with the steps
  state.memLocks[slot] = hasLocks(state.lanes) ? state.lanes.map((l) => l.locks?.slice() ?? new Array<number>(STEPS_MAX).fill(0)) : null;
  state.memMasters[slot] = masters ? masters.slice(0, state.lanes.length) : null;
  // a Sequencer's loop settings
  state.memSettings[slot] = settings ? copySettings(settings) : null;
  state.filled[slot] = slotMarked(state, slot, low);
  state.active = slot;
}

/** Whether any step of these lanes is locked. */
export const hasLocks = (lanes: readonly { locks?: readonly number[] }[]): boolean => lanes.some((l) => !!l.locks?.some((x) => x > 0));

/** A whole list of locks for a lane: 0 or 1 for each of the STEPS_MAX steps. */
export const fullLocks = (locks: readonly number[]): number[] => Array.from({ length: STEPS_MAX }, (_x, k) => ((locks[k] ?? 0) > 0 ? 1 : 0));

/** A whole loop for a lane, STEPS_MAX values: the steps given, and `fill` past their end. */
export const fullSteps = (steps: readonly number[], fill: number): number[] => Array.from({ length: STEPS_MAX }, (_x, k) => clampValue(k < steps.length && Number.isFinite(steps[k]) ? steps[k] : fill));

/** Put a whole loop into the tape of a lane (an imported sequence): what is past the end of `steps` is the low value of the lane. */
export function setTape(state: TuringState, lane: number, steps: readonly number[], low = 0): void {
  const l = state.lanes[lane];
  if (l) l.steps = fullSteps(steps, low);
}

/**
 * Put a loop into one lane of a memory slot (an imported sequence or lane). A slot nobody stored into is made: its other lanes hold their low values, which is what an empty slot
 * means (`load`). `steps` null: the lane of the slot holds its low value again (a slot that the file had empty).
 */
export function setSlotLane(state: TuringState, slot: number, lane: number, steps: readonly number[] | null, low: number | number[] = 0, locks?: readonly number[] | null, master?: number | null): void {
  if (slot < 0 || slot >= SLOTS || lane < 0 || lane >= state.lanes.length) return;
  const lowOf = (i: number): number => clampValue(Array.isArray(low) ? low[i] ?? 0 : low);
  const mem = state.memory[slot] ?? state.lanes.map((_l, i) => new Array<number>(STEPS_MAX).fill(lowOf(i)));
  while (mem.length < state.lanes.length) mem.push(new Array<number>(STEPS_MAX).fill(lowOf(mem.length)));
  mem[lane] = steps === null ? new Array<number>(STEPS_MAX).fill(lowOf(lane)) : fullSteps(steps, lowOf(lane));
  state.memory[slot] = mem;
  // the step locks and the master of the lane in that slot (a lane file); left out: as they were
  if (locks !== undefined) {
    const all = state.memLocks[slot] ?? state.lanes.map(() => new Array<number>(STEPS_MAX).fill(0));
    while (all.length < state.lanes.length) all.push(new Array<number>(STEPS_MAX).fill(0));
    all[lane] = fullLocks(locks ?? []);
    state.memLocks[slot] = all.some((l) => l.some((x) => x > 0)) ? all : null;
  }
  if (master !== undefined) {
    const all = state.memMasters[slot] ?? state.lanes.map(() => Math.round(VALUE_MAX / 2));
    while (all.length < state.lanes.length) all.push(Math.round(VALUE_MAX / 2));
    all[lane] = master === null ? Math.round(VALUE_MAX / 2) : clampValue(master);
    state.memMasters[slot] = all;
  }
  state.filled[slot] = slotMarked(state, slot, low);
}

/** Recall a slot: it becomes the source of the replacements (the lanes morph towards it as the steps are replaced); the loops are not copied. */
export function recall(state: TuringState, slot: number): void {
  if (slot >= 0 && slot < SLOTS) state.active = slot;
}

/**
 * Load a slot: its loops are copied into the lanes at once, into all of them (locked ones too), and it becomes the source. A slot nobody stored into holds
 * the low value of each lane (what a clear makes, `low`: one value or one for each lane): it is loaded like any other. Returns false only for a slot that does not exist.
 */
export function load(state: TuringState, slot: number, low: number | number[] = 0): boolean {
  if (slot < 0 || slot >= SLOTS) return false;
  const mem = state.memory[slot];
  const locks = state.memLocks[slot];
  state.lanes.forEach((l, i) => {
    l.steps = mem?.[i] ? mem[i].slice() : new Array<number>(STEPS_MAX).fill(clampValue(Array.isArray(low) ? low[i] ?? 0 : low));
    l.locks = locks?.[i]?.slice();
  });
  state.loadedMasters = state.memMasters[slot]?.slice() ?? null;
  // (a Sequencer: the slot's loop settings are the editor's now; none: the knobs)
  const settings = state.memSettings[slot];
  state.editorSettings = settings ? copySettings(settings) : null;
  state.settingsTaken = (state.settingsTaken ?? 0) + 1;
  // (an empty slot, nothing in it a fresh one does not hold: the page switches the lanes' step locks off)
  state.takenEmpty = !state.filled[slot];
  state.settingsByPlayback = false;
  // the slot that was loaded is the source from now on (what the tape is compared with)
  state.active = slot;
  return true;
}

/**
 * Whether a slot holds anything but the low value of each lane inside the loops (what the page marks: a clear and a store make the mark vanish; a slot nobody
 * stored into is not marked).
 */
/** What the page marks on a slot: it holds a step that is not low, or (a Sequencer) loop settings other than a fresh one's. */
export function slotMarked(state: TuringState, slot: number, low: number | number[] = 0): boolean {
  const settings = state.memSettings[slot];
  return slotHoldsSteps(state, slot, low) || (!!settings && !!state.defaultSettings && !sameSettings(settings, state.defaultSettings));
}

export function slotHoldsSteps(state: TuringState, slot: number, low: number | number[] = 0): boolean {
  const mem = state.memory[slot];
  const lowOf = (i: number): number => clampValue(Array.isArray(low) ? low[i] ?? 0 : low);
  return !!mem && mem.some((steps, i) => steps.slice(0, state.lanes[i]?.length ?? STEPS_MAX).some((v) => v !== lowOf(i)));
}

/** Randomize the whole loop of a lane at once: every step a value between `low` and `high`. */
export function randomizeLane(state: TuringState, lane: number, low: number, high: number, random: () => number = Math.random): void {
  const l = state.lanes[lane];
  if (!l) return;
  const lo = Math.min(low, high);
  const hi = Math.max(low, high);
  for (let i = 0; i < l.length; i++) l.steps[i] = clampValue(lo + random() * (hi - lo));
}

/** Clear the whole loop of a lane at once: every step becomes `low`. */
export function clearLane(state: TuringState, lane: number, low: number): void {
  const l = state.lanes[lane];
  if (!l) return;
  for (let i = 0; i < l.length; i++) l.steps[i] = clampValue(low);
}

// ---- the edit actions on a selection of steps: the steps need not be next to each other

/** The steps of a selection that lie inside the loop of a lane: sorted, each once. */
export function selectedSteps(state: TuringState, lane: number, steps: readonly number[]): number[] {
  const l = state.lanes[lane];
  if (!l) return [];
  return [...new Set(steps.filter((s) => Number.isInteger(s) && s >= 0 && s < l.length))].sort((a, b) => a - b);
}

/** Shift the values of the selected steps one place along the selection (the last goes round to the first): in a selection that is one range it is a shift inside the range. */
export function shiftSteps(state: TuringState, lane: number, steps: readonly number[], direction: 1 | -1): void {
  const l = state.lanes[lane];
  const at = selectedSteps(state, lane, steps);
  if (!l || at.length < 2) return;
  const values = at.map((s) => l.steps[s]);
  const moved = direction > 0 ? [values[values.length - 1], ...values.slice(0, -1)] : [...values.slice(1), values[0]];
  at.forEach((s, k) => { l.steps[s] = moved[k]; });
}

/** Randomize the selected steps: every one a value between `low` and `high`. */
export function randomizeSteps(state: TuringState, lane: number, steps: readonly number[], low: number, high: number, random: () => number = Math.random): void {
  const l = state.lanes[lane];
  if (!l) return;
  const lo = Math.min(low, high);
  const hi = Math.max(low, high);
  for (const s of selectedSteps(state, lane, steps)) l.steps[s] = clampValue(lo + random() * (hi - lo));
}

/** Clear the selected steps: every one becomes `low`. */
export function clearSteps(state: TuringState, lane: number, steps: readonly number[], low: number): void {
  const l = state.lanes[lane];
  if (!l) return;
  for (const s of selectedSteps(state, lane, steps)) l.steps[s] = clampValue(low);
}

// ---- fills of one lane: the steps of the target are the selected steps in order, or the whole loop

const targetSteps = (state: TuringState, lane: number, steps?: readonly number[]): number[] => {
  const l = state.lanes[lane];
  if (!l) return [];
  return steps && steps.length > 0 ? selectedSteps(state, lane, steps) : Array.from({ length: l.length }, (_x, k) => k);
};

/**
 * A ramp over the target in a straight line from `from` to `to`. Without them (interpolate) the value of the first step of the target and that of the last are kept and only the steps
 * between them change.
 */
export function rampSteps(state: TuringState, lane: number, steps?: readonly number[], from?: number, to?: number): void {
  const l = state.lanes[lane];
  const at = targetSteps(state, lane, steps);
  if (!l || at.length === 0) return;
  const first = from ?? l.steps[at[0]];
  const last = to ?? l.steps[at[at.length - 1]];
  if (from === undefined && to === undefined && at.length < 3) return;
  at.forEach((s, k) => { l.steps[s] = clampValue(at.length === 1 ? first : first + ((last - first) * k) / (at.length - 1)); });
}

// ---- functions on the target of a lane: the selected steps in order, or the whole loop

/** Reverse the order of the values along the target. */
export function reverseSteps(state: TuringState, lane: number, steps?: readonly number[]): void {
  const l = state.lanes[lane];
  const at = targetSteps(state, lane, steps);
  if (!l || at.length < 2) return;
  const values = at.map((s) => l.steps[s]).reverse();
  at.forEach((s, k) => { l.steps[s] = values[k]; });
}

/**
 * The Euclidean pattern of `hits` over the steps of the target (the loop, or the selected steps in order), from its first step: the hits as evenly spread as they can be (3 in 8:
 * x..x..x.); a hit is `high`, a rest `low`. More hits than steps: all hits; 0: all rests.
 */
export function euclidSteps(state: TuringState, lane: number, steps: readonly number[] | undefined, hits: number, low: number, high: number): void {
  const l = state.lanes[lane];
  const at = targetSteps(state, lane, steps);
  if (!l || at.length === 0) return;
  const n = at.length;
  const k = Math.max(0, Math.min(n, Math.round(hits)));
  at.forEach((s, i) => { l.steps[s] = (i * k) % n < k ? clampValue(high) : clampValue(low); });
}

/** Shuffle the values among the steps of the target (every value stays, in another place). */
export function shuffleSteps(state: TuringState, lane: number, steps?: readonly number[], random: () => number = Math.random): void {
  const l = state.lanes[lane];
  const at = targetSteps(state, lane, steps);
  if (!l || at.length < 2) return;
  const values = at.map((s) => l.steps[s]);
  for (let k = values.length - 1; k > 0; k--) {
    const j = Math.floor(random() * (k + 1));
    [values[k], values[j]] = [values[j], values[k]];
  }
  at.forEach((s, k) => { l.steps[s] = values[k]; });
}

// ---- the grid of the lane display: lines for the beats and the bars of a fixed 4/4 measure, counted from the start of the loop

/** The measure of the grid, in sixteenth notes: a beat (a quarter note) and a bar (4/4). A measure that can be set comes later. */
export const GRID_BEAT = 4;
export const GRID_BAR = 16;

/**
 * The lines of the grid over a loop of `length` steps of `stepSixteenths` sixteenth notes each: the place in steps (counted from the left edge of the loop) and whether it is a bar (else a beat). The start
 * of the loop is not a line. A step that is not a whole number of beats gets lines between its edges.
 */
export function gridLines(length: number, stepSixteenths: number): { at: number; bar: boolean }[] {
  const step = Math.max(1 / 32, stepSixteenths);
  const lines: { at: number; bar: boolean }[] = [];
  for (let t = GRID_BEAT; t < length * step - 1e-9; t += GRID_BEAT) lines.push({ at: t / step, bar: t % GRID_BAR === 0 });
  return lines;
}

/** Custom grid lines on step boundaries, with an optional accent on every nth line. */
export function laneGridLines(length: number, step: number, accent: number): { at: number; bar: boolean }[] {
  if (step <= 0) return [];
  const lines: { at: number; bar: boolean }[] = [];
  for (let line = 1; line * step < length; line++) {
    lines.push({ at: line * step, bar: accent > 0 && line % accent === 0 });
  }
  return lines;
}

/** A module whose lanes the live path keeps as a Turing's (its loops and memory are saved with the project): its lane slots say so (a Turing, a Sequence). */
export const keepsLoops = (m: { laneSlots?: { loops?: boolean } }): boolean => !!m.laneSlots?.loops;

/** A module whose lanes are edited by hand and never step by chance (a Sequence): its lane slots say so. */
export const isStepless = (m: { laneSlots?: { stepless?: boolean } }): boolean => !!m.laneSlots?.stepless;
