// The loops of the Turing, Sequence and Sequencer modules (stage 3 part D): their state, their step, their memory and the commands of the page. Each module keeps them in its runtime
// (`LoopRuntime`, the host of the functions here), and its node steps them and writes what they put out.

import { CUE_LEGATO, CUE_RESTART, PLAY_NOW, SlotCue } from "../slotcue.ts";
import type { SlotChange } from "../slotcue.ts";
import { lockedStep, snapDown } from "./ops.ts";
import { SIGNAL_HALF } from "../../platform/signal.ts";
import type { Signal } from "../../platform/signal.ts";
import { SLOTS, STEPS_MAX, VALUE_MAX, copySettings, sameSettings, createState, clearLane as turingClear, load as turingLoad, slotMarked, randomizeLane as turingRandomize, recall as turingRecall, reset as turingReset, setLaneCount, setLength, editLaneClipboard, writeSelectedSteps, planStepSlide, applyStepSlide, shift as turingShift, shiftSteps as turingShiftSteps, rampSteps as turingRamp, reverseSteps as turingReverse, shuffleSteps as turingShuffle, euclidSteps as turingEuclid, randomizeSteps as turingRandomizeSteps, clearSteps as turingClearSteps, step as turingStep, store as turingStore, setTape as turingSetTape, setSlotLane as turingSetSlotLane, valueAt, fullLocks as turingFullLocks } from "./core.ts";
import type { TuringCommand } from "../../web/turingbridge.ts";
import type { SlotSettings, TuringState } from "./core.ts";
import { playingOf, turingSavedOf } from "./saved.ts";
import type { TuringSaved } from "../../ui/project.ts";
import { divide } from "../div/core.ts";
import type { DivState } from "../div/core.ts";
import { handleOf } from "../../engine/stream.ts";
import type { LiveContext, LiveNode, LiveTrigger, NodeCommand, StageRuntime } from "../../platform/live.ts";
import { Rise, triggerLevel } from "../../platform/rise.ts";
import { SIGNAL_MAX } from "../../platform/signal.ts";
import { divPhase } from "../div/core.ts";
import type { Handle } from "../../engine/stream.ts";

/** The modules a loop function looks at (one: the module of the runtime that runs it). */
export interface LoopRoute {
  turings?: readonly LiveTuring[];
}

/** What the loops use of whoever runs them: the runtime of their module (`LoopRuntime`). */
export interface LoopHost {
  turings: Map<string, TuringRuntime>;
  turingHolds: Map<string, { rnd: boolean; clr: boolean; rec: boolean }>;
  turingTaps: Map<string, { rnd: boolean; clr: boolean; rec: boolean }>;
  turingOnce: Map<string, number[]>;
  turingRev: number;
  turingViewRev: number;
  route: LoopRoute | null;
  stream: { read(h: Handle): Signal | undefined };
  now(): number;
  context(): LiveContext;
  invalidate(): void;
  listen(route: LoopRoute, listener: string, t: LiveTrigger | null | undefined): boolean;
  pulse(key: string): void;
}

/**
 * A Turing module of the strip: the settings its runtime needs to step its lanes. The knobs and the external sources are read when a step
 * happens; the loops are kept by its runtime (LoopRuntime).
 */
export interface LiveTuring {
  id: string;
  /** a Sequence: it never steps; `all` and `group n` are the tapes of the lanes one after the other (there is no step whose values they could be) */
  stepless?: boolean;
  lanes: number;
  /** Slot identifiers in lane order. */
  laneIds?: number[];
  /** where the lanes stand: for `all` (index 0) and each `group g`, for each place (voice - 1) the lane there, or -1 */
  places?: number[][];
  /** the step of the values of each lane (`snap`; 1: as they are) */
  snapSteps?: number[];
  /** the lanes of `all` and of each group in the order of their voices (what a Sequence puts one after the other) */
  ordered?: number[][];
  /** the module steps on every `div`-th event of its `step` input (1..128) */
  div(ctx: LiveContext): number;
  /** the probability that a step is replaced, and that a replacement is random (0..1) */
  mutate(ctx: LiveContext): number;
  balance(ctx: LiveContext): number;
  /** how long (ms) a step that reads the input waits after its clock tick */
  delay(ctx: LiveContext): number;
  /** for each lane: the range of its random values */
  low: number[];
  high: number[];
  /** for each lane: the length of its loop, whether it is locked, whether it is selected for the edit actions */
  length(ctx: LiveContext): number[];
  locked: boolean[];
  /** for each lane: whether it is gated (a high step is a new gate: the output is low for a millisecond first) */
  gated: boolean[];
  edit: boolean[];
  /** the lanes `clear` reaches (default: `edit`): a Sequencer's condition lanes whose edit is on too, though nothing records or randomizes into them */
  clears?: boolean[];
  /** the external source is the source of the replacements (instead of the memory slot); its button takes a cable */
  extOn(ctx: LiveContext): boolean;
  /** the external value of each lane (14 bit), null where the slot is not connected */
  ext(ctx: LiveContext): (number | null)[];
  resetOn: LiveTrigger | null;
  /** the step number on `pos` (null: not connected; undefined: connected, nothing on it), and a rise on `set pos` (the heads go to `pos`) */
  pos?(ctx: LiveContext): number | null | undefined;
  setPosOn?: LiveTrigger | null;
  /** a rise on `recall` / `load`: the selected memory slot is recalled / loaded (as the buttons of the page do) */
  recallOn: LiveTrigger | null;
  loadOn: LiveTrigger | null;
  /** the number on `mem`, 1..16 (null: the slot is not connected): it selects the memory slot */
  mem(ctx: LiveContext): number | null;
  /** what a change of the number on `mem` does besides selecting the slot: 0 nothing, 1 recall, 2 load */
  memChange: number;
  /** the events of this evaluation that its `step` input carries (null: nothing connected: it stands still) */
  step?(ctx: LiveContext): number | null;
  /** a Turing: follow (off: the tape that plays is apart from the editor, `TuringRuntime.run`) and freeze (the step events are ignored); none: on, not frozen */
  follow?(ctx: LiveContext): boolean;
  frozen?(ctx: LiveContext): boolean;
  /** a Turing: the cue point of a cue on `mem` (`cue at`, the steps of `cue steps`, the sync inputs) and its pass (the steps of the main loop) */
  cue?: { at(ctx: LiveContext): number; every(ctx: LiveContext): number; sync(ctx: LiveContext, n: number): Signal | null; span(ctx: LiveContext): number };
  /** step locks of a Sequence: for each lane whether they are on, whether a change of a step locks it, the masters' own values (the knobs), and the masters as they play
   * (the knob with what its cable makes of it; `own` puts another value in place of a knob's, a slot that was just loaded) */
  stepLocks?: boolean[];
  autoLock?: boolean[];
  masterValues?: number[];
  masters?(ctx: LiveContext, own?: readonly (number | undefined)[] | null): number[];
  /** a Sequencer: follow and `write through` are on (an edit of the tape goes into the slot that plays too); a module without it never writes through */
  writeThrough?(ctx: LiveContext): boolean;
  /** the loop settings of the editor (its knobs and lane tables), stored with a slot (a Turing's and a Sequence's too) */
  settings?: SlotSettings;
  /**
   * A Turing, a Sequence: the lanes play the loop settings of the slot they were loaded from, not only the module's (a Sequencer's node plays its own). The
   * lengths of the lanes and the main length with settings `s`: a lane on `main` follows the `length` knob with the settings' value as its own (its cable drives it).
   */
  slotLengths?(ctx: LiveContext, s: SlotSettings): { lanes: number[]; main: number };
}

/** The commands that are no edit of the loops (nothing to write through). */
const NOT_EDITS = new Set(["select", "store", "recall", "load", "show", "removeLane", "moveLane", "slotLane", "slotSettings"]);

/** A step of a Turing module that was planned at its clock tick and happens when it is due (a step that reads the input waits). */
interface PlannedStep {
  due: number;
  /** the input of each lane when the step was planned: a step that reads the input does not wait for its time when the input changes (the note has arrived) */
  extAt: (number | null)[];
  reads: boolean;
  /** the input of a note that came early (in the second half of the step before): the recorded lanes take it instead of the input of now */
  override: (number | null)[] | null;
  /** the draws of chance, in the order the step uses them */
  draws: number[];
  mutate: number;
  balance: number;
  /** the source button when the step was planned (its cable may change before it is applied): planned and applied agree */
  extOn: boolean;
  rnd: boolean[];
  clr: boolean[];
  rec: boolean[];
  /** a step that `pos` says: the heads arrive at this step number (each lane round its own length) instead of moving on by one */
  at?: number;
}

/** The heads on the first step, as the step that plays now (a slot that lands with a cue restart). */
function headsOnFirst(state: TuringState): void {
  for (const lane of state.lanes) lane.head = 0;
  state.tick = 1;
  state.justReset = false;
}

/** Put the heads one step before step `at` (each lane round its own length), so that the step that follows arrives at `at`. */
function headsBefore(state: TuringState, at: number): void {
  for (const lane of state.lanes) {
    const n = Math.max(1, lane.length);
    lane.head = (((at - 1) % n) + n) % n;
  }
  state.justReset = false;
}

/**
 * A copy of a Turing state for the probe that tells whether a step reads its input: only the lanes are copied (and only the steps inside their loops — a probe writes a
 * step), the memory slots are read and never written by a step, so they are shared. (A `structuredClone` of the whole state copied every memory slot, 16 loops of 128 steps,
 * for every step that was planned.)
 */
function laneCopy(state: TuringState): TuringState {
  return { ...state, lanes: state.lanes.map((l) => ({ steps: l.steps.slice(0, l.length), length: l.length, head: l.head })) };
}

/** A copy of the lanes of a state (their steps, locks, lengths and heads) with the same memory: the tape that plays apart from the editor (follow off). */
function laneTwin(state: TuringState): TuringState {
  return { ...state, lanes: state.lanes.map((l) => ({ ...l, steps: l.steps.slice(), ...(l.locks ? { locks: l.locks.slice() } : {}) })) };
}

/** One memory for the tape that plays and the editor: a store into a slot is heard when the slot is recalled or loaded (what the editor's commands may have put in place of a list). */
function shareMemory(run: TuringState, editor: TuringState): void {
  run.memory = editor.memory;
  run.filled = editor.filled;
  run.memLocks = editor.memLocks;
  run.memMasters = editor.memMasters;
  run.memSettings = editor.memSettings;
}

/**
 * Follow (a Turing). Going off, the tape that plays is taken apart from the editor (a copy that steps on); going on, the editor takes it back (it shows what plays,
 * its offline edits are gone: they were stored or dropped). Off, the editor's memory is the tape's.
 */
export function followTuring(host: LoopHost, rt: TuringRuntime, follow: boolean): void {
  if (!follow) {
    if (!rt.run) rt.run = laneTwin(rt.state);
    else shareMemory(rt.run, rt.state);
    return;
  }
  if (!rt.run) return;
  const run = rt.run;
  rt.run = undefined;
  rt.state.lanes = laneTwin(run).lanes;
  // (the loop settings that played: the page puts them into the module, as playback)
  if (run.editorSettings && run.editorSettings !== rt.state.editorSettings) {
    rt.state.editorSettings = copySettings(run.editorSettings);
    rt.state.settingsTaken = (rt.state.settingsTaken ?? 0) + 1;
    rt.state.settingsByPlayback = true;
    rt.state.takenEmpty = false;
  }
  rt.state.active = run.active;
  rt.state.tick = run.tick;
  rt.state.justReset = run.justReset;
  rt.viewStale = true;
  host.turingRev++;
}

/** What the runtime of a loop module keeps of its loops. */
export interface TuringRuntime {
  state: TuringState;
  phase: number;
  /** the number on `pos` the heads were last put at (null: none yet: the first one only places them) */
  lastPos: number | null;
  inputRef?: (number | null)[];
  low?: number[];
  /** the steps that were planned and wait for their time */
  queue: PlannedStep[];
  /** for each gated lane: until when (ms) its output is pulled low after a step with a high value */
  dipUntil: number[];
  /** for each lane and step: how the step was when it was last visited with the input as source: 1 it equalled the input when it was visited, 0 it differed, -1 not visited yet (the page colours the step by it) */
  marks: number[][];
  /** steps that wait for the input to be marked (a step that does not read the input is played at once, its colour needs the note that arrives a little later) */
  markQueue: { due: number; heads: number[]; extAt: (number | null)[] }[];
  /** how the module divides its `step` input: the events since its last step; and the length of its own step as it measures it (the time between its last steps, smoothed: it judges a note that is recorded by it) */
  div: DivState;
  stepMs: number;
  /** the time of the last step of the module */
  stepAt: number | null;
  /** the input at the end of the evaluation before (to see what arrived), and the input of a note that came early for the next step */
  liveExt: (number | null)[];
  pending: (number | null)[] | null;
  /** what the page shows is built again only when it is stale (after a step, a mark, a command, a load) and kept until then: the lengths and the low values the view was built with, and the view */
  viewStale: boolean;
  /** the memory slot that is selected (by a click on the page, or by the number on `mem`); null: the active one. And the slot that `mem` had at the evaluation before (null: not connected, or not seen yet) */
  selected: number | null;
  memSeen: number | null;
  shape: string;
  /** counts the changes of the shape (the lanes, their lengths, their low values): the values that are read from the lanes are made again */
  shapeRev: number;
  view?: ReturnType<typeof turingView>;
  /** the tape of each lane as the cable `tape n` carries it (the list is kept while the loop does not change: it is not made again at every evaluation) */
  tapes: Signal[];
  /** step locks: the masters as they played at the last evaluation; the masters of a slot just loaded, played until the page has put them into the knobs; how many loads there were */
  masterNow?: number[];
  lockedTapes?: Signal[];
  masterOverride?: (number | undefined)[] | null;
  loads?: number;
  /** how many times a slot was loaded into the lanes (every load, with masters or not): a node of the module sees a load by it (`lanesOf`) */
  slotLoads: number;
  /** follow off (a Turing): the tape that plays, stepped apart from the editor (`state`); its memory is the editor's. Undefined: the editor plays */
  run?: TuringState;
  /** a Turing's cue (the Sequencer's switch): the slot that waits for the cue point */
  cue?: SlotCue;
  /** the slot the lanes that play were loaded from last (undefined: none yet, the active one) */
  loaded?: number;
  /** the slot `mem` asked for in this evaluation, asked of the cue after the steps */
  cueAsk?: number;
  /** the slot the page asked for (the slot menu, shift-click, the Sequencer's `queue`): how it plays is the page's, not `slot change`'s */
  pageAsk?: { slot: number; mode: SlotChange };
  /** the module's loop settings as last seen (`slotLengths`): a change of them is an edit, the editor plays them from then on */
  chainSettings?: SlotSettings;
  /** the main length that plays (`slotLengths`): the pass of a cue */
  mainLength?: number;
  /** the slot that waits was asked by the page (it waits whatever `slot change` says), and whether it lands on its first step (a cue restart) */
  cueByPage?: boolean;
  cueRestart?: boolean;
}

export function turingRuntime(host: LoopHost, tn: LiveTuring): TuringRuntime {
  let rt = host.turings.get(tn.id);
  if (!rt) {
    rt = { state: createState(tn.lanes), phase: Number.POSITIVE_INFINITY, lastPos: null, queue: [], dipUntil: [], marks: [], markQueue: [], div: { skip: 0 }, stepMs: 0, stepAt: null, liveExt: [], pending: null, viewStale: true, selected: null, memSeen: null, shape: "", shapeRev: 0, tapes: [], slotLoads: 0 };
    host.turings.set(tn.id, rt);
  }
  setLaneCount(rt.state, tn.lanes);
  // the low value of each lane: what a slot nobody stored into holds, and what the mark of a slot is compared with
  rt.low = tn.low.slice();
  applyLengths(host, tn, rt);
  // the number of lanes, their lengths and their low values change what the page shows
  const shape = `${rt.state.lanes.length}|${rt.state.lanes.map((l) => l.length).join(",")}|${rt.low.join(",")}`;
  if (shape !== rt.shape) {
    rt.shape = shape;
    rt.viewStale = true;
    rt.shapeRev++;
  }
  return rt;
}

/**
 * The lengths of the lanes (`tn.length`). A Turing or a Sequence (`slotLengths`) plays the loop settings its lanes were loaded with (`editorSettings`: a slot's), the
 * module's without; a change of the module's settings is an edit of the editor's (not of a tape that plays apart from it, follow off).
 */
function applyLengths(host: LoopHost, tn: LiveTuring, rt: TuringRuntime): void {
  const ctx = host.context();
  if (!tn.slotLengths || !tn.settings) {
    tn.length(ctx).forEach((len, i) => setLength(rt.state, i, len));
    return;
  }
  // (the editor is the state outside a step; inside a step with follow off the state is the tape that plays)
  const editor = rt.state !== rt.run;
  if (editor && !sameSettings(rt.chainSettings, tn.settings)) {
    if (rt.chainSettings) rt.state.editorSettings = copySettings(tn.settings);
    rt.chainSettings = copySettings(tn.settings);
  }
  const { lanes, main } = tn.slotLengths(ctx, rt.state.editorSettings ?? tn.settings);
  lanes.forEach((len, i) => setLength(rt.state, i, len));
  rt.mainLength = main;
}

/** The slot the lanes that play were loaded from last (what a cue switches from): a store or a recall makes another slot active, not the one that plays. */
const loadedOf = (rt: TuringRuntime): number => rt.loaded ?? rt.state.active;

/** A slot into the lanes that play (a load on `mem`, a rise on `load`, a cue that lands): its loops, locks and masters. */
function loadInto(host: LoopHost, tn: LiveTuring, rt: TuringRuntime, slot: number): void {
  const before = rt.state.editorSettings;
  turingLoad(rt.state, slot, tn.low);
  // (a slot stored without loop settings, in an older version: the lengths stay as they are)
  if (tn.slotLengths && !rt.state.editorSettings && before) rt.state.editorSettings = copySettings(before);
  applyLengths(host, tn, rt);
  rt.slotLoads++;
  rt.loaded = slot;
  // `landed` (the Sequencer's): an event when a slot lands (the Heads that play the tapes take it as their reset)
  host.pulse(`${tn.id}.landed`);
  loadedMasters(host, rt);
  rt.state.lanes.forEach((_l, i) => { if (rt.marks[i]) rt.marks[i].fill(-1); });
  host.turingRev++;
}

/**
 * The memory slot from outside: the number on `mem` (1..16) selects the slot; when it changes the module recalls or loads the slot as its setting says (`memChange`; the first value it sees only selects); a rise on `recall` or `load`
 * recalls or loads the selected slot, as the buttons of the page do.
 */
export function turingMemory(host: LoopHost, route: LoopRoute, tn: LiveTuring, rt: TuringRuntime, ctx: LiveContext): boolean {
  let changed = false;
  const load = (slot: number): void => {
    loadInto(host, tn, rt, slot);
    changed = true;
  };
  const n = tn.mem(ctx);
  if (n === null) rt.memSeen = null;
  else {
    const slot = Math.max(0, Math.min(SLOTS - 1, Math.round(n) - 1));
    if (slot !== rt.memSeen) {
      const first = rt.memSeen === null;
      rt.memSeen = slot;
      // (follow off, as the Sequencer: `mem` changes what plays, the editor's selection stays)
      if (tn.follow?.(ctx) ?? true) rt.selected = slot;
      rt.viewStale = true;
      changed = true;
      // (a Turing, the first number too, as on the Sequencer and the Progress: `mem` names what plays; a Sequence's first number only selects)
      const acts = !first || !tn.stepless;
      if (acts && tn.memChange === 1) { turingRecall(rt.state, slot); host.turingRev++; changed = true; }
      else if (acts && tn.memChange >= 3 && tn.cue) {
        // cue restart, cue legato: the Sequencer's switch — the slot waits for the cue point (on the 1 of a pass it lands at once)
        // (asked after this evaluation's steps, as the Sequencer and the Progress do: a change that comes with the step off the 1 waits a pass)
        rt.cueAsk = slot;
      } else if (acts && tn.memChange === 2) load(slot);
    }
  }
  const at = rt.selected ?? rt.state.active;
  if (tn.recallOn && host.listen(route, `${tn.id}.recall`, tn.recallOn)) { turingRecall(rt.state, at); rt.viewStale = true; host.turingRev++; changed = true; }
  if (tn.loadOn && host.listen(route, `${tn.id}.load`, tn.loadOn)) { load(at); rt.viewStale = true; }
  return changed;
}

/** After a load: the slot's masters play at once and the page is told (it puts them into the knobs). */
export function loadedMasters(host: LoopHost, rt: TuringRuntime): void {
  const m = rt.state.loadedMasters;
  if (!m) return;
  rt.loads = (rt.loads ?? 0) + 1;
  rt.masterOverride = m.slice();
  host.invalidate();
}

/** The steps an edit action of a lane with step locks acts on: with auto lock off only the locked ones of them; null: all of them, as without step locks. */
export function lockedSteps(host: LoopHost, tn: LiveTuring, st: TuringState, i: number, steps: number[] | undefined): number[] | null {
  const lane = st.lanes[i];
  // a Turing: the kept steps are passed by
  if (!tn.stepless) {
    if (!lane?.locks?.some((x) => x > 0)) return null;
    return (steps ?? Array.from({ length: lane.length }, (_x, k) => k)).filter((k) => (lane.locks?.[k] ?? 0) === 0);
  }
  if (!tn.stepLocks?.[i] || tn.autoLock?.[i]) return null;
  const all = steps ?? Array.from({ length: lane.length }, (_x, k) => k);
  return all.filter((k) => (lane.locks?.[k] ?? 0) > 0);
}

/** Lock these steps of a lane. */
export function lockSteps(host: LoopHost, st: TuringState, i: number, steps: readonly number[]): void {
  const lane = st.lanes[i];
  if (!lane) return;
  const locks = lane.locks ?? new Array<number>(STEPS_MAX).fill(0);
  for (const k of steps) if (k >= 0 && k < STEPS_MAX) locks[k] = 1;
  lane.locks = locks;
}

/** A Turing module goes back to the start: the heads to 0, the count of steps from 0; the first step happens on the next clock. */
export function restartTuring(host: LoopHost, tn: LiveTuring, ctx: LiveContext): void {
  const rt = turingRuntime(host, tn);
  // with `pos` alone the heads go where it says again
  rt.lastPos = null;
  turingReset(rt.state);
  rt.phase = Number.POSITIVE_INFINITY;
  rt.div = { skip: 0 };
  rt.queue = [];
  rt.dipUntil = [];
  rt.markQueue = [];
  rt.pending = null;
  rt.stepAt = null;
  rt.stepMs = 0;
  rt.viewStale = true;
}

/** What the page shows of a Turing module: the loops, the heads, the memory slots and which one is active (undefined before its first use). */
export function turingView(host: LoopHost, id: string): { rev: number; vrev: number; rec: boolean; lanes: { steps: number[]; length: number; head: number; ref?: number[]; marks?: number[]; locks?: number[] }[]; filled: boolean[]; active: number; selected: number; playing: number; pending: number | null; left: number | null; masters?: number[]; loads?: number; loadedMasters?: number[] | null } | undefined {
  const rt = host.turings.get(id);
  if (rt && !rt.viewStale && rt.view) return rt.view;
  if (rt) rt.viewStale = false;
  // (a Sequence has no source a step could be compared with: no `ref` and no marks, its bars are in the colour of the lane)
  // a Sequence: the head is shown only in a lane that records (it marks the step just written until the next step); otherwise no step is marked
  const tn = host.route?.turings?.find((t) => t.id === id);
  const once = host.turingOnce.get(id) ?? [];
  const recording = (i: number): boolean => !!tn?.edit[i] && (!!host.turingHolds.get(id)?.rec || (once[i] ?? 0) > 0);
  return rt ? (rt.view = { rev: host.turingRev, vrev: ++host.turingViewRev, rec: !!host.turingHolds.get(id)?.rec || (host.turingOnce.get(id) ?? []).some((n) => n > 0), lanes: rt.state.lanes.map((l, i) => ({ steps: l.steps.slice(), length: l.length, head: tn?.stepless && !recording(i) ? -1 : (rt.run?.lanes[i]?.head ?? l.head), ...(l.locks ? { locks: l.locks.slice() } : {}), ...(tn?.stepless ? {} : { ref: sourceOf(host, rt, i, l.length), ...(rt.inputRef?.[i] !== null && rt.inputRef?.[i] !== undefined ? { marks: (rt.marks[i] ?? []).slice(0, l.length) } : {}) }) })), filled: rt.state.filled.slice(), active: rt.state.active, selected: rt.selected ?? rt.state.active,
    // the slot that plays: the active slot of the tape that plays (follow off: apart from the editor's)
    playing: (rt.run ?? rt.state).active,
    // the slot that waits for the cue point and the steps until it (the page counts them down on it)
    pending: rt.cue?.pending ?? null, left: rt.cue?.left ?? null, ...(tn?.stepless ? { masters: (rt.masterNow ?? tn.masterValues ?? []).slice(), loads: rt.loads ?? 0, loadedMasters: rt.state.loadedMasters?.slice() ?? null } : {}),
    // a Sequencer: the slot settings the last load or show handed the editor
    ...(tn?.settings ? { settingsTaken: rt.state.settingsTaken ?? 0, takenSettings: rt.state.editorSettings ? copySettings(rt.state.editorSettings) : null, takenByPlayback: !!rt.state.settingsByPlayback, takenEmpty: !!rt.state.takenEmpty } : {}) }) : undefined;
}

/**
 * What the tape of a lane is compared with: with the input as the source and connected, its value at every step; else the active memory slot (the one
 * last recalled, loaded or stored); a slot nobody stored into holds the low value of each lane.
 */
export function sourceOf(host: LoopHost, rt: { state: TuringState; inputRef?: (number | null)[]; low?: number[] }, lane: number, length: number): number[] {
  const ext = rt.inputRef?.[lane];
  if (ext !== null && ext !== undefined) return new Array<number>(length).fill(Math.max(0, Math.min(VALUE_MAX, Math.round(ext))));
  const slot = rt.state.memory[rt.state.active]?.[lane];
  // a slot nobody stored into holds the low value of the lane
  return slot ? slot.slice(0, length) : new Array<number>(length).fill(rt.low?.[lane] ?? 0);
}

/** The loops and memory of Turing modules, to be remembered over a reload (put back with `restoreTurings`). */
export function turingSnapshot(host: LoopHost, ids: readonly string[]): Record<string, TuringSaved> {
  const out: Record<string, TuringSaved> = {};
  for (const id of ids) {
    const rt = host.turings.get(id);
    if (!rt) continue;
    out[id] = turingSavedOf(rt.state);
  }
  return out;
}

export function restoreTurings(host: LoopHost, snap: Record<string, TuringSaved>, route: LoopRoute | null): void {
  for (const tn of route?.turings ?? []) {
    const s = snap[tn.id];
    if (!s) continue;
    const rt = turingRuntime(host, tn);
    rt.viewStale = true;
    s.lanes.forEach((steps, i) => { if (rt.state.lanes[i]) rt.state.lanes[i].steps = steps.slice(0, STEPS_MAX).concat(new Array(Math.max(0, STEPS_MAX - steps.length)).fill(0)); });
    rt.state.memory = Array.from({ length: SLOTS }, (_, i) => s.memory[i] ?? null);
    // the step locks: a snapshot without them has none locked
    rt.state.lanes.forEach((l, i) => { l.locks = s.locks?.[i] ? turingFullLocks(s.locks[i]) : undefined; });
    rt.state.memLocks = Array.from({ length: SLOTS }, (_, i) => s.memoryLocks?.[i]?.map(turingFullLocks) ?? null);
    rt.state.memMasters = Array.from({ length: SLOTS }, (_, i) => s.memoryMasters?.[i]?.slice() ?? null);
    // the loop settings of each slot (a Sequencer's)
    rt.state.memSettings = Array.from({ length: SLOTS }, (_, i) => { const x = s.memorySettings?.[i]; return x ? copySettings(x) : null; });
    rt.state.active = Math.max(0, Math.min(SLOTS - 1, s.active | 0));
    rt.state.playing = playingOf(s);
    rt.state.filled = rt.state.memory.map((_m, k) => slotMarked(rt.state, k, rt.low));
  }
  host.invalidate();
}

/**
 * The commands of the page. Memory: `store` writes the loops of all lanes in a slot, `recall` makes a slot the source (nothing is copied), `load` copies
 * a slot into all lanes. Edit (only the lanes that are selected for editing, or `lane` alone): `randomize` and `clear` at once for the whole loop, `shift`
 * one step, `recordOnce` records the input for one round of the loop. `set` sets one step.
 */
export function turingCommand(host: LoopHost, route: LoopRoute | null, id: string, cmd: TuringCommand): void {
  const tn = route?.turings?.find((t) => t.id === id);
  if (!tn) return;
  host.invalidate();
  const trt = turingRuntime(host, tn);
  const st = trt.state;
  if (cmd.op === "removeLane" && (!Number.isInteger(cmd.lane) || cmd.lane < 0 || cmd.lane >= st.lanes.length || st.lanes.length <= 1)) return;
  trt.viewStale = true;
  host.turingRev++;
  // what was marked when a step was visited is no longer known for the steps that a command changes
  const unmark = (lane: number, at?: number): void => { if (trt.marks[lane]) { if (at === undefined) trt.marks[lane].fill(-1); else trt.marks[lane][at] = -1; } };
  if (cmd.op === "select") trt.selected = Math.max(0, Math.min(SLOTS - 1, Math.round(cmd.slot)));
  else if (cmd.op === "store") turingStore(st, cmd.slot, tn.low, tn.stepless ? tn.masterValues : undefined, tn.settings);
  // (recall acts on what plays: follow off, the tape apart from the editor)
  else if (cmd.op === "recall") turingRecall(trt.run ?? st, cmd.slot);
  else if (cmd.op === "load") { const before = st.editorSettings; turingLoad(st, cmd.slot, tn.low); if (tn.slotLengths && !st.editorSettings && before) st.editorSettings = copySettings(before); applyLengths(host, tn, trt); trt.slotLoads++; if (!trt.run) trt.loaded = cmd.slot; loadedMasters(host, trt); st.lanes.forEach((_l, i) => unmark(i)); }
  else if (cmd.op === "show") showSlot(host, trt, cmd.slot);
  // step locks: a step locked takes the master's value as it plays now; unlocked it keeps its value hidden and plays the master
  else if (cmd.op === "lock") {
    const lane = st.lanes[cmd.lane];
    // (several steps at once: a selection)
    for (const at of cmd.steps ?? [cmd.at]) if (lane && at >= 0 && at < STEPS_MAX) {
      if (cmd.on) {
        // (a Sequence: the step takes the master's value; a Turing keeps its value)
        if (tn.stepless && (lane.locks?.[at] ?? 0) === 0) lane.steps[at] = Math.max(0, Math.min(VALUE_MAX, Math.round(trt.masterNow?.[cmd.lane] ?? tn.masterValues?.[cmd.lane] ?? 0)));
        lockSteps(host, st, cmd.lane, [at]);
      } else if (lane.locks) {
        lane.locks[at] = 0;
        if (!lane.locks.some((x) => x > 0)) lane.locks = undefined;
      }
    }
  } else if (cmd.op === "clearLocks") {
    if (st.lanes[cmd.lane]) st.lanes[cmd.lane].locks = undefined;
  }
  else if (cmd.op === "removeLane") {
    // the lane leaves the loops and every memory slot; the lanes after it move up (the page changes the strip in the same moment)
    const remove = (lanes: unknown[] | null | undefined): void => { lanes?.splice(cmd.lane, 1); };
    remove(st.lanes);
    // (follow off: the tape that plays loses the lane too, the offline edits of the others stay unheard)
    remove(trt.run?.lanes);
    remove(st.loadedMasters);
    for (const slot of st.memory) remove(slot);
    for (const slot of st.memLocks) remove(slot);
    for (const slot of st.memMasters) remove(slot);
    for (const s of st.memSettings) remove(s?.lanes);
    remove(st.editorSettings?.lanes);
    remove(trt.low);
    st.filled = st.memory.map((_m, k) => slotMarked(st, k, trt.low));
    remove(trt.marks);
    remove(trt.inputRef);
    remove(trt.dipUntil);
    remove(trt.liveExt);
    remove(trt.pending);
    remove(trt.masterNow);
    remove(trt.masterOverride);
    remove(host.turingOnce.get(id));
    for (const plan of trt.queue) {
      remove(plan.extAt);
      remove(plan.override);
      remove(plan.rnd);
      remove(plan.clr);
      remove(plan.rec);
    }
    for (const mark of trt.markQueue) {
      remove(mark.heads);
      remove(mark.extAt);
    }
  }
  // a lane moved to another place: its loop, its marks and its loop in every memory slot go with it; the page moves its slot, settings and name in the same moment
  else if (cmd.op === "moveLane") {
    const n = st.lanes.length;
    if (cmd.from >= 0 && cmd.to >= 0 && cmd.from < n && cmd.to < n && cmd.from !== cmd.to) {
      const order = Array.from({ length: n }, (_x, i) => i);
      const [lane] = order.splice(cmd.from, 1);
      order.splice(cmd.to, 0, lane);
      const move = <T>(list: T[]): T[] => order.map((old) => list[old]);
      st.lanes = move(st.lanes);
      if (trt.run && trt.run.lanes.length === n) trt.run.lanes = move(trt.run.lanes);
      trt.marks = move(trt.marks);
      trt.dipUntil = move(trt.dipUntil);
      for (let k = 0; k < st.memory.length; k++) { const slot = st.memory[k]; if (slot) st.memory[k] = move(slot); }
      for (let k = 0; k < st.memLocks.length; k++) { const slot = st.memLocks[k]; if (slot) st.memLocks[k] = move(slot); }
      for (let k = 0; k < st.memMasters.length; k++) { const slot = st.memMasters[k]; if (slot) st.memMasters[k] = move(slot); }
      // (a Sequencer: each lane's loop settings in every slot; a slot that knows fewer lanes keeps its own)
      for (const s of new Set([...st.memSettings, st.editorSettings, trt.run?.editorSettings])) if (s && s.lanes.length === n) s.lanes = move(s.lanes);
      const once = host.turingOnce.get(id);
      if (once) host.turingOnce.set(id, move(once));
    }
  }
  // an imported sequence: the whole tape of a lane, or the loop of a lane in a memory slot
  else if (cmd.op === "tape") {
    turingSetTape(st, cmd.lane, cmd.steps, tn.low[cmd.lane] ?? 0);
    // a lane file brings its step locks; null: none locked, left out: as they were
    if (cmd.locks !== undefined && st.lanes[cmd.lane]) st.lanes[cmd.lane].locks = cmd.locks ? turingFullLocks(cmd.locks) : undefined;
    unmark(cmd.lane);
  }
  else if (cmd.op === "slotLane") {
    turingSetSlotLane(st, cmd.slot, cmd.lane, cmd.steps, tn.low, cmd.locks, cmd.master);
    // a Sequencer's editor shows its slot: a paste or import into the shown slot is seen there too (written into the slot, not over it by write through)
    const lane = st.lanes[cmd.lane];
    if (tn.writeThrough && cmd.slot === st.active && lane) {
      lane.steps = (st.memory[cmd.slot]?.[cmd.lane] ?? lane.steps).slice();
      if (cmd.locks !== undefined) lane.locks = st.memLocks[cmd.slot]?.[cmd.lane]?.slice();
      unmark(cmd.lane);
    }
  }
  else if (cmd.op === "slotSettings") {
    if (Number.isInteger(cmd.slot) && cmd.slot >= 0 && cmd.slot < SLOTS) {
      st.memSettings[cmd.slot] = cmd.settings ? copySettings(cmd.settings) : null;
      st.filled[cmd.slot] = slotMarked(st, cmd.slot, tn.low);
      // a paste into the slot the editor shows is seen there too (as its lanes): the page puts the settings into the knobs
      if (cmd.slot === st.active && cmd.settings) {
        st.editorSettings = copySettings(cmd.settings);
        st.settingsTaken = (st.settingsTaken ?? 0) + 1;
        st.settingsByPlayback = false;
      }
    }
  }
  else if (cmd.op === "editClipboard") {
    // (record,: an insert whose new step takes what the lane's input carries now; a lane without input keeps the copy of the clicked step)
    const ext = cmd.lanes.some(({ edit }) => edit.kind === "insert" && edit.record) ? tn.ext(host.context()) : [];
    for (const { lane: i, edit } of cmd.lanes) {
      const lane = st.lanes[i];
      if (lane?.length !== cmd.length) continue;
      const next = editLaneClipboard(lane, cmd.length, cmd.fixed, edit, tn.low[i] ?? 0);
      if (next === null) continue;
      const input = edit.kind === "insert" && edit.record ? ext[i] : null;
      if (input !== null && input !== undefined && edit.kind === "insert") lane.steps[edit.at] = Math.max(0, Math.min(VALUE_MAX, Math.round(input)));
      if (next !== cmd.length) setLength(st, i, next);
      unmark(i);
    }
  }
  else if (cmd.op === "moveSteps") {
    const slide = planStepSlide(cmd.length, cmd.steps, cmd.direction, cmd.distance);
    for (const i of new Set(cmd.lanes)) {
      const lane = st.lanes[i];
      if (lane?.length !== cmd.length) continue;
      applyStepSlide(lane, slide);
      unmark(i);
    }
  }
  else if (cmd.op === "setSteps") {
    const lane = st.lanes[cmd.lane];
    if (lane) {
      const mode = !tn.stepLocks?.[cmd.lane] ? "all" : tn.autoLock?.[cmd.lane] ? "auto" : "locked";
      writeSelectedSteps(lane, lane.length, cmd.values, mode);
      for (const [at] of cmd.values) if (Number.isInteger(at) && at >= 0 && at < lane.length) unmark(cmd.lane, at);
    }
  }
  else if (cmd.op === "set") {
    // a lane with step locks: an unlocked step is not edited, unless auto lock locks it
    // (a Turing's kept step is set by hand all the same)
    const only = tn.stepless ? lockedSteps(host, tn, st, cmd.lane, [cmd.at]) : null;
    if (only && only.length === 0) return;
    if (tn.stepLocks?.[cmd.lane]) lockSteps(host, st, cmd.lane, [cmd.at]);
    if (st.lanes[cmd.lane] && cmd.at >= 0 && cmd.at < STEPS_MAX) {
      st.lanes[cmd.lane].steps[cmd.at] = Math.max(0, Math.min(VALUE_MAX, Math.round(cmd.value)));
      unmark(cmd.lane, cmd.at);
    }
  } else {
    // a selection names its lane; otherwise the lanes that are selected for editing
    const lanes = st.lanes.map((_l, i) => i).filter((i) => (cmd.lane === undefined ? (cmd.op === "clear" ? (tn.clears ?? tn.edit)[i] : tn.edit[i]) : i === cmd.lane));
    const ctx = host.context();
    for (const i of lanes) {
      if (cmd.op !== "recordOnce") unmark(i);
      // a lane with step locks: shift, reverse and shuffle move all the steps (or the selected ones) with their locks, as without step locks; the lock travels inside the
      // value while they run (they only move values, never change one)
      const moves = cmd.op === "shift" || cmd.op === "reverse" || cmd.op === "shuffle";
      if (moves && (tn.stepLocks?.[i] || (!tn.stepless && st.lanes[i]?.locks?.some((x) => x > 0)))) {
        const lane = st.lanes[i];
        const locks = lane.locks ?? new Array<number>(STEPS_MAX).fill(0);
        lane.steps = lane.steps.map((v, k) => v * 2 + ((locks[k] ?? 0) > 0 ? 1 : 0));
        const steps = (cmd as { steps?: number[] }).steps;
        if (cmd.op === "shift") steps ? turingShiftSteps(st, i, steps, cmd.direction) : turingShift(st, i, cmd.direction);
        else if (cmd.op === "reverse") turingReverse(st, i, steps);
        else turingShuffle(st, i, steps);
        lane.locks = lane.steps.map((v) => v & 1);
        lane.steps = lane.steps.map((v) => v >> 1);
        if (!lane.locks.some((x) => x > 0)) lane.locks = undefined;
        continue;
      }
      // a lane with step locks: randomize, clear and ramp write values: with auto lock off only into the locked steps; with auto lock on they lock the steps they act on
      const only = cmd.op === "recordOnce" ? null : lockedSteps(host, tn, st, i, (cmd as { steps?: number[] }).steps);
      if (only && only.length === 0) continue;
      const steps = only ?? (cmd.op === "recordOnce" ? undefined : cmd.steps);
      if (!only && cmd.op !== "recordOnce" && tn.stepLocks?.[i]) lockSteps(host, st, i, steps ?? Array.from({ length: st.lanes[i].length }, (_x, k) => k));
      // with `steps` (a selection) only those steps of the lane change
      if (cmd.op === "shift") steps ? turingShiftSteps(st, i, steps, cmd.direction) : turingShift(st, i, cmd.direction);
      else if (cmd.op === "randomize") steps ? turingRandomizeSteps(st, i, steps, tn.low[i], tn.high[i]) : turingRandomize(st, i, tn.low[i], tn.high[i]);
      else if (cmd.op === "clear") steps ? turingClearSteps(st, i, steps, tn.low[i]) : turingClear(st, i, tn.low[i]);
      else if (cmd.op === "reverse") turingReverse(st, i, steps);
      else if (cmd.op === "shuffle") turingShuffle(st, i, steps);
      else if (cmd.op === "euclid") turingEuclid(st, i, steps, cmd.hits, tn.low[i], tn.high[i]);
      // up and down run from the low value of the lane to its high value, or back; interpolate keeps the first and the last step as they are
      else if (cmd.op === "ramp") cmd.kind === "up" ? turingRamp(st, i, steps, tn.low[i], tn.high[i]) : cmd.kind === "down" ? turingRamp(st, i, steps, tn.high[i], tn.low[i]) : turingRamp(st, i, steps);
      else {
        const once = host.turingOnce.get(id) ?? [];
        once[i] = st.lanes[i].length;
        host.turingOnce.set(id, once);
      }
    }
  }
  if (!NOT_EDITS.has(cmd.op)) writeThrough(host, tn, trt);
  // the loops changed: what reads them (a cable on `cv`, the page) sees the new values
  host.invalidate();
}

/**
 * A slot into the editor without a load counted (a Sequencer's `show`, its follow and its dropped red edits). The page's show puts the slot's masters into the knobs (the click is an
 * edit); the node's (`playback`: follow, dropped red edits) does not: the page would make that a step of the history.
 */
export function showSlot(host: LoopHost, rt: TuringRuntime, slot: number, playback = false): void {
  if (!Number.isInteger(slot) || slot < 0 || slot >= SLOTS) return;
  turingLoad(rt.state, slot, rt.low ?? []);
  rt.state.settingsByPlayback = playback;
  if (!playback) loadedMasters(host, rt);
  rt.state.lanes.forEach((_l, i) => { if (rt.marks[i]) rt.marks[i].fill(-1); });
  rt.viewStale = true;
  host.turingRev++;
  host.invalidate();
}

/**
 * Write through (a Sequencer): after an edit the editor goes into the slot that plays when it holds it (follow on) and `write through` is on; else the edits stay in the edit buffer until
 * stored. Inside the command, so the history's "after" holds it.
 */
export function writeThrough(host: LoopHost, tn: LiveTuring, rt: TuringRuntime): void {
  const playing = rt.state.playing;
  if (!tn.writeThrough || playing === null || playing === undefined) return;
  const st = rt.state;
  if (st.active === playing && tn.writeThrough(host.context())) turingStore(st, st.active, tn.low, tn.stepless ? tn.masterValues : undefined, tn.settings);
}

/** The edit actions of a Turing module that are held down now (randomize, clear, record), set by the page while a button is pressed. */
export function holdTuring(host: LoopHost, id: string, action: "rnd" | "clr" | "rec", on: boolean): void {
  const h = host.turingHolds.get(id) ?? { rnd: false, clr: false, rec: false };
  h[action] = on;
  host.turingHolds.set(id, h);
  const rtHold = host.turings.get(id);
  if (rtHold) rtHold.viewStale = true;
  if (on) {
    const t = host.turingTaps.get(id) ?? { rnd: false, clr: false, rec: false };
    t[action] = true;
    host.turingTaps.set(id, t);
  }
}

/** The tape of a lane: the first `length` steps of its loop as a list. The same list is given again while the loop stays as it is. */
export function tapeOf(host: LoopHost, rt: TuringRuntime, i: number, step = 1): Signal {
  const lane = rt.state.lanes[i];
  const n = lane.length;
  // (a lane with `snap`, what it puts out is rounded down to a number it shows)
  const old = rt.tapes[i];
  if (old && old.length === n) {
    let same = true;
    for (let k = 0; k < n && same; k++) if (old[k] !== snapDown(lane.steps[k], step)) same = false;
    if (same) return old;
  }
  const next = lane.steps.slice(0, n).map((v) => snapDown(v, step));
  rt.tapes[i] = next;
  return next;
}

/**
 * A Turing module: the rise of its reset puts the heads back; every time a step of the module is over (the clock) the step is planned: the draws of chance are made, and a probe on a copy
 * of the loops tells whether the step reads the input. A step that reads the input waits `delay` ms (the notes of a sequencer arrive a little after its clock tick), every other step
 * happens at once. A step that happens steps the lanes, reads the input then, and gives a pulse on `step`.
 */
export function stepTuring(host: LoopHost, route: LoopRoute, tn: LiveTuring): boolean {
  let ctx = host.context();
  let changed = false;
  let wasReset = false;
  if (tn.resetOn && host.listen(route, `${tn.id}.reset`, tn.resetOn)) {
    restartTuring(host, tn, ctx);
    changed = true;
    wasReset = true;
    host.pulse(`${tn.id}.landed`);
  }
  // a rise of `set pos` is a step to the number on `pos` (0 without a pos cable): the heads arrive there now and it is played as the current step; the next step goes on from it
  const jumpTo = tn.setPosOn && host.listen(route, `${tn.id}.setpos`, tn.setPosOn) ? tn.pos?.(ctx) ?? 0 : null;
  // `pos` alone: the module does not step by itself; every new number is a step that arrives at it (the first one only places the heads)
  const posOnly = !tn.setPosOn && (tn.pos?.(ctx) ?? null) !== null;
  let events = tn.step?.(ctx) ?? null;
  // freeze (a Turing; the Head's): the step events are ignored, nothing steps and no step goes out
  if (events !== null && tn.frozen?.(ctx)) events = 0;
  // (the lanes, their lengths and their low values may have changed with the knobs or cables: then what is read from them is made again)
  const revBefore = host.turings.get(tn.id)?.shapeRev;
  const rt = turingRuntime(host, tn);
  if (rt.shapeRev !== revBefore) changed = true;
  if (turingMemory(host, route, tn, rt, ctx)) changed = true;
  let posStep: number | null = jumpTo;
  if (posOnly) {
    events = null;
    const p = tn.pos?.(ctx);
    if (typeof p === "number") {
      if (rt.lastPos === null) {
        // the first number only puts the heads there (nothing is replaced when a page is loaded); the step that follows arrives at the next number
        headsBefore(rt.state, p + 1);
        rt.state.justReset = false;
        rt.viewStale = true;
        changed = true;
      } else if (p !== rt.lastPos) posStep = p;
      rt.lastPos = p;
    }
  } else rt.lastPos = null;
  // without a `step` (or while it does not step) the module stands still: nothing steps when the page is loaded, the loops stay as they were saved
  if (events !== null || posStep !== null) {
    // the first step after a start happens at once, with the first event; then every div-th event of the input is a step of the module
    let own = 0;
    if (posStep !== null) {
      // the step to the number; with `set pos` a step event of this same evaluation is that step (the module does not move on past it), the ones after it are steps of their own
      if (!Number.isFinite(rt.phase)) {
        rt.phase = 0;
        rt.div = { skip: 0 };
      }
      const more = events !== null && events > 0 ? divide(rt.div, events, tn.div(ctx), false) : 0;
      own = 1 + Math.max(0, more - 1);
    } else if (events === null) own = 0;
    else if (!Number.isFinite(rt.phase)) {
      if (events > 0) {
        turingReset(rt.state);
        changed = true;
        rt.phase = 0;
        rt.div = { skip: 0 };
        own = divide(rt.div, events, tn.div(ctx), false);
      }
    } else if (events > 0) own = divide(rt.div, events, tn.div(ctx), false);
    const held = host.turingHolds.get(tn.id) ?? { rnd: false, clr: false, rec: false };
    const tap = host.turingTaps.get(tn.id) ?? { rnd: false, clr: false, rec: false };
    const hold = { rnd: held.rnd || tap.rnd, clr: held.clr || tap.clr, rec: held.rec || tap.rec };
    let n = 0;
    while (n < own && n < 64) {
      n++;
      ctx = host.context();
      const edit = tn.edit;
      const once = host.turingOnce.get(tn.id);
      const plan: PlannedStep = {
        due: host.now(),
        extAt: [],
        reads: false,
        override: null,
        draws: [],
        mutate: tn.mutate(ctx),
        balance: tn.balance(ctx),
        extOn: tn.extOn(ctx),
        rnd: edit.map((e) => e && hold.rnd),
        clr: (tn.clears ?? edit).map((e) => e && hold.clr),
        rec: edit.map((e, i) => e && (hold.rec || (once?.[i] ?? 0) > 0)),
        ...(posStep !== null && n === 1 ? { at: posStep } : {}),
      };
      // a note that came early (in the second half of the step before) belongs to this step: the recorded lanes take it
      if (rt.pending && plan.rec.some((x) => x)) plan.override = rt.pending;
      rt.pending = null;
      // the length of the module's own step, as the time between its last steps (smoothed): it tells a note that is recorded whether it came in the first or in the second half of a step
      const stepNow = host.now();
      if (rt.stepAt !== null && stepNow > rt.stepAt && stepNow - rt.stepAt < 2000) rt.stepMs = rt.stepMs > 0 ? rt.stepMs * 0.5 + (stepNow - rt.stepAt) * 0.5 : stepNow - rt.stepAt;
      rt.stepAt = stepNow;
      // does this step read the input? A probe on a copy of the loops with the same draws tells
      const extNow = tn.ext(ctx);
      const copy = laneCopy(rt.state);
      if (plan.at !== undefined) headsBefore(copy, plan.at);
      const probe = turingStep(copy, stepInput(host, tn, plan, extFor(host, plan, extNow), () => { const v = Math.random(); plan.draws.push(v); return v; }));
      // a lane reads the input when the input is its source, or while it is recorded (then it takes the input at every step, with the settings of 0 % lock, 0 % random)
      const reads = probe.events.some((e, i) => (plan.extOn || plan.rec[i]) && (e === "source" || e === "same") && extNow[i] !== null && extNow[i] !== undefined);
      plan.extAt = extNow.slice();
      plan.reads = reads;
      // a step with a note that came early has its input already and does not wait
      if (reads && !plan.override) plan.due += tn.delay(ctx);
      rt.queue.push(plan);
      tap.rnd = tap.clr = tap.rec = false;
      if (once) for (let i = 0; i < once.length; i++) if ((once[i] ?? 0) > 0) { once[i]--; rt.viewStale = true; }
      hold.rnd = held.rnd;
      hold.clr = held.clr;
      hold.rec = held.rec;
    }
  }
  // the steps that are due happen now (in order): they read the input at this moment. A step that waits for the input happens as soon as the input has changed (the note has
  // arrived), so what comes after the Turing module in this evaluation (a Sample & Hold that the same note triggers) sees its new value; else when its time is up
  let applied = false;
  let appliedSteps = 0;
  while (rt.queue.length > 0) {
    const head = rt.queue[0];
    ctx = host.context();
    const extNow = tn.ext(ctx);
    // something arrived: a value that changed to something (a gate that falls to 0 is the end of the note before, not the arrival of a new one)
    const arrived = head.reads && extNow.some((v, i) => v !== head.extAt[i] && v !== null && v !== 0);
    if (head.due > host.now() && !arrived) break;
    const plan = rt.queue.shift() as PlannedStep;
    applied = true;
    appliedSteps++;
    rt.viewStale = true;
    const extUsed = extFor(host, plan, extNow);
    rt.inputRef = extUsed.map((e, i) => (plan.extOn || plan.rec[i] ? e : null));
    let k = 0;
    if (plan.at !== undefined) headsBefore(rt.state, plan.at);
    // the lanes with step locks: what a step writes into them is seen after it
    const guarded = tn.stepLocks ? rt.state.lanes.map((l, i) => (tn.stepLocks![i] ? l.steps.slice() : null)) : null;
    const res = turingStep(rt.state, stepInput(host, tn, plan, extUsed, () => (k < plan.draws.length ? plan.draws[k++] : Math.random())));
    if (guarded) guardStep(host, tn, rt, guarded, plan.rec, extUsed);
    if (res.events.some((e) => e !== "none" && e !== "same") || plan.clr.some((x) => x)) host.turingRev++;
    // with the input as source the tape cannot be compared with it later (there is only the input of now): a step is marked when it is visited, green if it equals the input, red if
    // not, and keeps the mark until it is visited again. A step that waited for the input is marked now; one that did not (it was played at once) when the input has arrived
    if (plan.override) {
      // the input of the note is known: the step is marked now
      rt.state.lanes.forEach((lane, i) => {
        const e = extUsed[i];
        if (e !== null && e !== undefined) (rt.marks[i] ??= new Array<number>(STEPS_MAX).fill(-1))[lane.head] = lane.steps[lane.head] === Math.max(0, Math.min(VALUE_MAX, Math.round(e))) ? 1 : 0;
      });
    } else if (plan.extOn || plan.rec.some((x) => x)) rt.markQueue.push({ due: plan.reads ? host.now() : host.now() + tn.delay(ctx), heads: rt.state.lanes.map((l) => l.head), extAt: extNow.slice() });
    // a gated lane with a high value: its output is pulled low for a millisecond (at least for this evaluation) before the value, so the step is a new gate
    rt.state.lanes.forEach((lane, i) => { if (tn.gated[i] && valueAt(lane) >= SIGNAL_HALF) rt.dipUntil[i] = host.now() + 1; });
    host.pulse(`${tn.id}.step`);
  }
  // the steps that wait for their mark: the input has arrived (a value that is not 0 and changed) or the time is up
  if (rt.markQueue.length > 0) {
    ctx = host.context();
    const extNow = tn.ext(ctx);
    rt.markQueue = rt.markQueue.filter((m) => {
      const arrived = extNow.some((v, i) => v !== m.extAt[i] && v !== null && v !== 0);
      if (m.due > host.now() && !arrived) return true;
      rt.viewStale = true;
      rt.state.lanes.forEach((lane, i) => {
        const e = extNow[i];
        if (e !== null && e !== undefined && m.heads[i] !== undefined) (rt.marks[i] ??= new Array<number>(STEPS_MAX).fill(-1))[m.heads[i]] = lane.steps[m.heads[i]] === Math.max(0, Math.min(VALUE_MAX, Math.round(e))) ? 1 : 0;
      });
      return false;
    });
  }
  // the cue (the Sequencer's switch on the main loop): a slot that waits for the cue point lands after the step that reaches it (a cue restart starts it on its first
  // step there); the sync inputs are measured at every evaluation
  // (a cue the page asked for waits whatever `slot change` says)
  const pageAsk = rt.pageAsk;
  rt.pageAsk = undefined;
  if (tn.cue && (tn.memChange >= 3 || pageAsk !== undefined || (rt.cueByPage && rt.cue?.pending !== null && rt.cue?.pending !== undefined))) {
    ctx = host.context();
    const cue = (rt.cue ??= new SlotCue());
    const span = tn.slotLengths && rt.mainLength !== undefined ? rt.mainLength : tn.cue.span(ctx);
    const was = `${cue.pending}|${cue.left}`;
    const { landed, restart } = cue.move({ playing: loadedOf(rt), index: rt.state.tick > 0 ? (rt.state.tick - 1) % span : 0, span, steps: appliedSteps, reset: wasReset,
      cueAt: tn.cue.at(ctx), every: tn.cue.every(ctx), sync: (n) => tn.cue!.sync(ctx, n), events: events ?? 0 });
    if (landed !== null) {
      loadInto(host, tn, rt, landed);
      // (a cue restart starts every lane on its first step, a lane of its own length too, also at a plain loop end)
      if (restart || rt.cueRestart) headsOnFirst(rt.state);
      rt.cueByPage = false;
      changed = true;
    }
    const ask = pageAsk ?? (rt.cueAsk !== undefined && tn.memChange >= 3 ? { slot: rt.cueAsk, mode: (tn.memChange - 1) as SlotChange } : undefined);
    if (ask) {
      // (a Sequence with nothing on `step`, no step reaches the loop end or a step of the grid, so a cue lands at once; a sync input still counts)
      const noClock = tn.stepless && (tn.step?.(ctx) ?? null) === null && tn.cue.at(ctx) < 2;
      rt.cueRestart = ask.mode === CUE_RESTART;
      const asked = cue.ask(loadedOf(rt), ask.slot, noClock && ask.mode !== PLAY_NOW ? PLAY_NOW : ask.mode);
      rt.cueByPage = pageAsk !== undefined && asked.r === "pending";
      if (asked.r === "now") {
        loadInto(host, tn, rt, ask.slot);
        if (asked.restart || rt.cueRestart) headsOnFirst(rt.state);
        changed = true;
      }
    }
    if (`${cue.pending}|${cue.left}` !== was) rt.viewStale = true;
  } else if (rt.cue && rt.cue.pending !== null) {
    // (`on slot change` left the cue: the slot that waited is dropped)
    rt.cue.clear();
    rt.viewStale = true;
  }
  rt.cueAsk = undefined;
  // recording by hand: what arrives is written to the step it is nearer to
  const recorded = recordLive(host, tn, rt, host.context(), applied);
  if (recorded) changed = true;
  // a recording, or a step while a held randomize or clear replaced, edited the loops (a plain step does not)
  const held = host.turingHolds.get(tn.id);
  if (recorded || (applied && (!!held?.rec || !!held?.rnd || !!held?.clr || (host.turingOnce.get(tn.id) ?? []).some((n) => n > 0)))) writeThrough(host, tn, rt);
  return changed || applied;
}

/** The input a step is given: the input of now, and for the recorded lanes the input of a note that came early, when there is one. */
export function extFor(host: LoopHost, plan: PlannedStep, ext: (number | null)[]): (number | null)[] {
  return plan.override ? ext.map((e, i) => (plan.rec[i] && plan.override![i] !== null && plan.override![i] !== undefined ? plan.override![i] : e)) : ext;
}

/**
 * Recording by hand (the lanes selected for edit while record is on): a note that arrives is written into the step it is nearer to. In the first half of a step (the tick has just
 * gone) it is written into the current step at once, the last one wins; in the second half it belongs to the next step: its input is kept and the next step takes it instead
 * of the input of its tick (the note may be over by then). A step that waits for its input takes it itself, and a note that ends is nothing that is written. The step is as long as
 * the module hears: the ticks of the step times the time of a tick.
 */
export function recordLive(host: LoopHost, tn: LiveTuring, rt: TuringRuntime, ctx: LiveContext, applied: boolean): boolean {
  const held = host.turingHolds.get(tn.id) ?? { rnd: false, clr: false, rec: false };
  const once = host.turingOnce.get(tn.id);
  const rec = tn.edit.map((e, i) => e && (held.rec || (once?.[i] ?? 0) > 0));
  const ext = tn.ext(ctx);
  const before = rt.liveExt;
  rt.liveExt = ext.slice();
  if (!rec.some((x) => x)) {
    rt.pending = null;
    return false;
  }
  // what a step that was just played, or one that waits, takes by itself
  if (applied || rt.queue.length > 0) return false;
  const arrived = ext.some((v, i) => rec[i] && v !== null && v !== 0 && v !== before[i]);
  if (!arrived) return false;
  const stepMs = rt.stepMs;
  const since = rt.stepAt === null ? 0 : host.now() - rt.stepAt;
  if (stepMs > 0 && rt.stepAt !== null && since >= stepMs / 2) {
    rt.pending = ext.slice();
    return false;
  }
  rt.viewStale = true;
  rt.state.lanes.forEach((lane, i) => {
    const e = ext[i];
    if (!rec[i] || e === null || e === undefined) return;
    lane.steps[lane.head] = Math.max(0, Math.min(VALUE_MAX, Math.round(e)));
    (rt.marks[i] ??= new Array<number>(STEPS_MAX).fill(-1))[lane.head] = 1;
    // recording locks what it writes
    if (tn.stepLocks?.[i]) lockSteps(host, rt.state, i, [lane.head]);
  });
  host.turingRev++;
  return true;
}

/**
 * After a step of a Sequence with step locks: a recorded lane locks the step it wrote; a step that the held randomize or clear changed is locked with auto lock on, and
 * keeps its value with auto lock off when it is not locked (only locked steps are edited).
 */
export function guardStep(host: LoopHost, tn: LiveTuring, rt: TuringRuntime, before: (number[] | null)[], rec: boolean[], ext: (number | null)[]): void {
  rt.state.lanes.forEach((lane, i) => {
    const was = before[i];
    if (!was) return;
    if (rec[i] && ext[i] !== null && ext[i] !== undefined) {
      lockSteps(host, rt.state, i, [lane.head]);
      return;
    }
    for (let k = 0; k < lane.length; k++) {
      if (lane.steps[k] === was[k] || (lane.locks?.[k] ?? 0) > 0) continue;
      if (tn.autoLock?.[i]) lockSteps(host, rt.state, i, [k]);
      else lane.steps[k] = was[k];
    }
  });
}

/** What a step of a Turing module is given. */
export function stepInput(host: LoopHost, tn: LiveTuring, plan: PlannedStep, ext: (number | null)[], random: () => number): Parameters<typeof turingStep>[1] {
  return { mutate: plan.mutate, balance: plan.balance, low: tn.low, high: tn.high, locked: tn.locked, ext, extOn: plan.extOn, rnd: plan.rnd, clr: plan.clr, rec: plan.rec, random, keepLocked: !tn.stepless };
}

/** The tapes of a Sequence with step locks, and its `all` and groups: the unlocked steps of a lane that has them on are its master. */
export function lockedTapes(host: LoopHost, tn: LiveTuring, ctx: LiveContext, put: (key: string, v: Signal) => void): void {
  const rt = host.turings.get(tn.id);
  if (!rt) return;
  // the masters of a slot just loaded play until the knobs say the same (the page puts them there)
  const ov = rt.masterOverride;
  if (ov) {
    const left = ov.map((v, i) => (v !== undefined && tn.masterValues?.[i] !== v ? v : undefined));
    rt.masterOverride = left.some((v) => v !== undefined) ? left : null;
  }
  const masters = tn.masters!(ctx, rt.masterOverride);
  if (!rt.masterNow || masters.some((v, i) => v !== rt.masterNow![i])) rt.viewStale = true;
  rt.masterNow = masters;
  const tapes = rt.state.lanes.map((lane, i) => {
    if (!tn.stepLocks?.[i]) return host.stream.read(handleOf(`${tn.id}.tape ${tn.laneIds?.[i] ?? i + 1}`)) ?? lane.steps.slice(0, lane.length);
    const m = masters[i] ?? 0;
    const next = lane.steps.slice(0, lane.length).map((v, k) => lockedStep(v, (lane.locks?.[k] ?? 0) > 0, m, tn.snapSteps?.[i] ?? 1));
    // the same list as before while nothing in it changed (what reads it keeps what it made of it, as for a tape without step locks)
    const old = (rt.lockedTapes ??= [])[i];
    if (old && old.length === next.length && old.every((v, k) => v === next[k])) return old;
    rt.lockedTapes[i] = next;
    return next;
  });
  tapes.forEach((t, i) => put(`${tn.id}.tape ${tn.laneIds?.[i] ?? i + 1}`, t));
  (tn.ordered ?? []).forEach((lanes, g) => {
    put(`${tn.id}.group ${g}`, lanes.flatMap((i) => tapes[i] ?? []));
  });
}

// --- the runtime of a loop module (stage 3 part D) -------------------------------------------------------------------

/** a page's own command to a loop module: a command on its loops, or an edit action held down (true) or let go */
export type LoopCommand = TuringCommand | { op: "hold"; action: "rnd" | "clr" | "rec"; on: boolean };

/** the count of the views built, over all loop modules (the page redraws a view whose count changed) */
let viewsBuilt = 0;

/**
 * The state of one Turing, Sequence or Sequencer: its loops, its memory, what is held, what waits. It is the host of the loop functions for its own module: they find the module's
 * state in its maps (the functions were the live path's until stage 3 part D).
 */
export class LoopRuntime implements StageRuntime, LoopHost {
  turings = new Map<string, TuringRuntime>();
  turingHolds = new Map<string, { rnd: boolean; clr: boolean; rec: boolean }>();
  turingTaps = new Map<string, { rnd: boolean; clr: boolean; rec: boolean }>();
  turingOnce = new Map<string, number[]>();
  /** counts every change of a loop, of the memory or of the slot that plays (the page saves the project then, the host sends the loops again) */
  turingRev = 0;
  get savedRev(): number {
    return this.turingRev;
  }
  get turingViewRev(): number {
    return viewsBuilt;
  }
  set turingViewRev(v: number) {
    viewsBuilt = v;
  }
  route: LoopRoute | null = null;
  /** the outputs of the module as they are before its step locks (what a lane without them puts on its tape) */
  private base = new Map<Handle, Signal>();
  stream = { read: (h: Handle): Signal | undefined => this.base.get(h) };
  private ctx: LiveContext | null = null;
  private settings: LiveTuring | null = null;
  private rises = new Map<string, Rise>();
  private pulsed = new Set<string>();
  /** what came before the first step (a load, a command): it is done at the start of it */
  private early: (() => void)[] = [];
  private restartDue = false;

  now(): number {
    return this.ctx?.now ?? 0;
  }
  context(): LiveContext {
    return this.ctx!;
  }
  /** (the node writes its outputs after its step; a command is followed by an evaluation) */
  invalidate(): void {}
  listen(_route: LoopRoute, listener: string, t: LiveTrigger | null | undefined): boolean {
    if (!t || !this.ctx) return false;
    let rise = this.rises.get(listener);
    if (!rise) this.rises.set(listener, (rise = new Rise()));
    return rise.of(triggerLevel(this.ctx, t.key));
  }
  pulse(key: string): void {
    this.pulsed.add(key);
  }

  /** the state of the module's loops (made at its first step) */
  get loops(): TuringRuntime | undefined {
    return this.settings ? this.turings.get(this.settings.id) : undefined;
  }

  /** One evaluation: the loops follow the settings, what came early is done, a start puts the heads back, and the module steps. Gives the outputs, by output name. */
  step(tn: LiveTuring, ctx: LiveContext): Map<string, Signal> {
    this.ctx = ctx;
    this.settings = tn;
    this.route = { turings: [tn] };
    turingRuntime(this, tn);
    for (const f of this.early.splice(0)) f();
    if (this.restartDue) {
      this.restartDue = false;
      restartTuring(this, tn, ctx);
    }
    this.pulsed.clear();
    // follow off (a Turing): the tape that plays steps and puts out apart from the editor; the editor is the state again for the page and its commands
    const rt = turingRuntime(this, tn);
    followTuring(this, rt, tn.follow?.(ctx) ?? true);
    // (the tape that plays apart from the editor keeps the loop settings it played with: an edit of the module's is not heard)
    if (rt.run && tn.slotLengths && tn.settings && !rt.run.editorSettings) rt.run.editorSettings = copySettings(tn.settings);
    const editor = rt.state;
    if (rt.run) rt.state = rt.run;
    try {
      stepTuring(this, this.route, tn);
      return this.outputs(tn);
    } finally {
      if (rt.state !== editor) {
        rt.run = rt.state;
        rt.state = editor;
      }
    }
  }

  /** The outputs (`mem`, `cv n`, `tape n`, `group g`, with the dips and the step locks), and `step` when it stepped. */
  private outputs(tn: LiveTuring): Map<string, Signal> {
    const out = new Map<string, Signal>();
    const tr = this.turings.get(tn.id)!;
    out.set("mem", [(tr.selected ?? tr.state.active) + 1]);
    if (tn.stepless) {
      // a Sequence: the lanes of `all` and of each group as their tapes one after the other, in the order of their voices
      const tapes = tr.state.lanes.map((_lane, i) => tapeOf(this, tr, i, tn.snapSteps?.[i]));
      (tn.ordered ?? []).forEach((lanes, g) => out.set(`group ${g}`, lanes.flatMap((i) => tapes[i] ?? [])));
      tapes.forEach((t, i) => out.set(`tape ${tn.laneIds?.[i] ?? i + 1}`, t));
    } else {
      const laneValues = tr.state.lanes.map((lane, i) => (this.now() < (tr.dipUntil[i] ?? 0) ? 0 : snapDown(valueAt(lane), tn.snapSteps?.[i] ?? 1)));
      // `all` and the groups: the value of each lane at the place of its voice, 0 where there is none
      (tn.places ?? []).forEach((places, g) => out.set(`group ${g}`, places.map((i) => (i < 0 ? 0 : (laneValues[i] ?? 0)))));
      tr.state.lanes.forEach((_lane, i) => {
        out.set(`cv ${tn.laneIds?.[i] ?? i + 1}`, [laneValues[i]]);
        out.set(`tape ${tn.laneIds?.[i] ?? i + 1}`, tapeOf(this, tr, i, tn.snapSteps?.[i]));
      });
    }
    // step locks: an unlocked step of a lane plays its master, the knob with what its cable makes of it now
    if (tn.stepless && tn.masters && tn.stepLocks?.some(Boolean)) {
      this.base.clear();
      for (const [k, v] of out) this.base.set(handleOf(`${tn.id}.${k}`), v);
      lockedTapes(this, tn, this.ctx!, (key, v) => out.set(key.slice(tn.id.length + 1), v));
    }
    for (const key of this.pulsed) out.set(key.slice(tn.id.length + 1), [SIGNAL_MAX]);
    return out;
  }

  /** MIDI start: the heads go back at the start of the next evaluation (with its settings). */
  reset(): void {
    this.restartDue = true;
  }
  /** a route change or a release keeps the loops */
  up(): void {}

  dueAfter(after: number): number | undefined {
    const rt = this.loops;
    if (!rt) return undefined;
    let due: number | undefined;
    const add = (t: number): void => {
      if (due === undefined || t < due) due = t;
    };
    for (const d of rt.dipUntil) if (d > after) add(d);
    for (const q of rt.queue) add(q.due);
    for (const q of rt.markQueue) add(q.due);
    if (rt.pending) add(-Infinity);
    return due;
  }

  /** What the page shows: the loops (built again only when stale), and for a Turing that steps by its div how far it is through its step. */
  view(): unknown {
    const tn = this.settings;
    const rt = this.loops;
    if (!tn || !rt) return undefined;
    const loops = turingView(this, tn.id);
    if (!loops || tn.stepless || !this.ctx) return loops;
    const div = tn.div(this.ctx);
    const phase = divPhase(rt.div, div);
    // (the same view while nothing changed: the page draws a new one only)
    const last = this.shown;
    if (last && last.loops === loops && last.phase === phase && last.div === div) return last.view;
    const view = { ...loops, phase, div };
    this.shown = { loops, phase, div, view };
    return view;
  }
  private shown: { loops: object; phase: number; div: number; view: object } | null = null;

  /** What the module keeps: its loops and memory as a file holds them. */
  save(): TuringSaved | undefined {
    const tn = this.settings;
    return tn ? turingSnapshot(this, [tn.id])[tn.id] : undefined;
  }
  load(data: unknown): void {
    if (typeof data !== "object" || data === null) return;
    const apply = (): void => {
      const tn = this.settings!;
      restoreTurings(this, { [tn.id]: data as TuringSaved }, this.route);
    };
    if (this.settings) apply();
    else this.early.push(apply);
  }

  /** A page's own command (`{ op: "own", cmd }`): a command on the loops, or an edit action held down or let go. Before the first step it waits for it. */
  command(c: NodeCommand): void {
    // a slot to play from the page (the slot menu, shift-click, as the Sequencer's): asked of the cue at the next evaluation
    if (c.op === "queue") {
      const slot = c.slot;
      if (slot === null) return;
      const ask = (): void => {
        const rt = this.loops;
        if (rt) rt.pageAsk = { slot: Math.max(0, Math.min(SLOTS - 1, Math.round(slot))), mode: c.at === "now" ? PLAY_NOW : c.at === "legato" ? CUE_LEGATO : CUE_RESTART };
      };
      if (this.settings) ask();
      else this.early.push(ask);
      return;
    }
    if (c.op !== "own") return;
    const cmd = c.cmd as LoopCommand;
    const run = (): void => {
      const id = this.settings!.id;
      if (cmd.op === "hold") holdTuring(this, id, cmd.action, cmd.on);
      else turingCommand(this, this.route, id, cmd);
    };
    if (this.settings) run();
    else this.early.push(run);
  }

  /** The lanes for a node of the module that plays them (the Sequencer's). */
  lanesView(): LaneStoreView | undefined {
    const rt = this.loops;
    if (!rt) return undefined;
    return { state: rt.state, loads: rt.slotLoads, setPlaying: (slot) => {
      // (a switch is saved: the engine sends the lanes on when their revision changes)
      if (rt.state.playing === slot) return;
      rt.state.playing = slot;
      this.turingRev++;
    }, show: (slot) => showSlot(this, rt, slot, true), settingsChanged: () => { this.turingRev++; rt.viewStale = true; } };
  }
}

/** The lanes of a loop module as a node that plays them sees them (the Sequencer's): the state, how many slot loads there were, and what it may do to them. */
export interface LaneStoreView {
  readonly state: TuringState;
  readonly loads: number;
  /** the node says which slot plays (write through asks for it) */
  setPlaying?(slot: number): void;
  /** the node loads a slot into the editor as playback (follow; red edits dropped): no load counted, no undo step */
  show?(slot: number): void;
  /** the node changed a slot's settings (an edit of a Sequencer's loop off the slot that plays, or with write through): the lanes are sent again */
  settingsChanged?(): void;
}

/** A loop module at its place in the strip: its runtime steps the loops and the node writes what they put out (`step` is an event). */
export function loopNode(tn: LiveTuring): LiveNode {
  return {
    id: tn.id,
    events: ["step"],
    eval: (ctx, write) => {
      const rt = ctx.runtime?.(tn.id, () => new LoopRuntime());
      if (!rt) return;
      for (const [out, v] of rt.step(tn, ctx)) write(out, v);
    },
  };
}
