// Live MIDI through a Track's strip. Two cases:
//  - a MIDI in module directly followed by a MIDI out module passes everything on its channel through
//    untouched (raw bytes);
//  - with pitch modules (Quantizer, Transposer) between them the notes become steady gate levels
//    (MIDI in: high while a key is down), the modules map the pitch level, and MIDI out turns the level
//    back into notes: note-on on the rise, note-off for the remembered pitch on the fall.

import { Rise, triggerLevel } from "./rise.ts";
import { isSysEx } from "./sysex.ts";
import { noteName } from "../ui/edit.ts";
import { SIGNAL_MAX, ticksOf, to7 } from "./signal.ts";
import type { Signal } from "./signal.ts";
import { Stream, handleOf, keyOf } from "../engine/stream.ts";
import type { Handle } from "../engine/stream.ts";
import type { BusReader } from "../engine/buses.ts";

export interface HeldKnobView {
  base: number;
  value: number;
  sample: number | null;
}

/** What a module can read besides its pitch: controllers, published names, and module values. */
export interface LiveContext {
  /** The effective knob values and the chain bases the engine read. */
  heldKnobs?: Record<string, HeldKnobView>;
  /** the state a stage keeps over time (the Quantizer's counter and draws), by module id; made on first use and kept by the live path of the Track */
  runtime?: <T extends StageRuntime>(id: string, make: () => T) => T;
  /** the signals that modules of the strip make by themselves (a Random's value), by the handle of `module.output`: lists of 14 bit values */
  stream?: Stream;
  /** the values that other Tracks publish (a Random's value), by published name (its handle), read where they are made (PASSES step 5, stage 1) */
  buses?: BusReader;
  /** the time in ms the live path works with (the clock of the page) */
  now?: number;
  /** the time (ms) the last step of the timer gave (`tick`): what a module that moves by the time of the timer (a fade) counts with in a timed evaluation */
  tickMs?: number;
  /** the time (ms) of the timer step before this evaluation (in a timed one the step before it, else the latest), also when the Track rested then (PASSES step 4, `Elapsed`) */
  stepBefore?: number;
  /** the stored lanes of a module (by its id) for its own node: a module kind with lanes and a node (the Sequencer) plays them */
}

/** What a module's node may read of the module's own stored lanes: the working lanes and the memory slots (read only), and how many loads of a slot there were (by the page, `mem` or `load`). */

/** A page's command to a module's node (the engine's `nodeCommand`; no undo step): a goto of a head, a queue of a slot to play, or one only the module knows (`own`: its runtime reads `cmd`). */
export type NodeCommand = { op: "goto"; pos: number | null; at?: "now" | "cue" } | { op: "queue"; slot: number | null; at: "loopEnd" | "now" | "legato" } | { op: "own"; cmd: unknown };


/** What a module with a state over time offers the live path: a reset (the counter), and to forget everything. */
export interface StageRuntime {
  /** what the page may show of the state (the Quantizer: the notes it is working on); read by the timer of the page */
  view?(): unknown;
  /** Next event deadline on the engine clock, if a full evaluation can deliver work. */
  nextDeadline?(): number | undefined;
  /** quiet steps: the first moment after `t` (the last evaluation) at which the module needs an evaluation by the time alone; undefined: none */
  dueAfter?(t: number): number | undefined;
  /** back to the beginning (the start of the sequencer); a module with nothing that counts has nothing to do */
  reset?(): void;
  /** forget everything (panic, another route) */
  up(): void;
  /** the button of the module was pressed by hand */
  press?(): void;
  /** the button of the module is held by hand (true) or let go (false): the Repeat repeats while it is held */
  hold?(on: boolean): void;
  /** a page's command (`nodeCommand`): a goto, a queue, or the module's own */
  command?(cmd: NodeCommand): void;
  /** what the module keeps over a reload: any JSON, stored on its entry in the file; undefined: nothing */
  save?(): unknown;
  /** the data `save` gave, after a load; data that is not valid is ignored (the module starts as new) */
  load?(data: unknown): void;
  /** goes up when what `save` gives changed (a controller value came in, a loop was edited or stepped): the page saves then, the host sends it again */
  savedRev?: number;
  /** a message for the listener it was made for (`LiveListener`): a channel message on its channel, a system message of its port (`atMs`: when it came, if known); true: a key went down
   * (the evaluation it causes plays at once) */
  midi?(bytes: readonly number[], listener: LiveListener, atMs?: number): boolean;
  /** the pass over the Tracks is over: what came in it is gone; true: there was something */
  endFrame?(): boolean;
}

/** A module that takes MIDI from a port: its device (empty: none), its channel (1..16), and the runtime the messages go to. */
export interface LiveListener {
  id: string;
  device: string;
  channel: number;
  make(): StageRuntime;
}

/**
 * One voice of the note bus: the pitch, the gate and the velocity that belong together at one index. `key` is the key of MIDI in that the voice began with (the note
 * at the start of the chain: what a module that remembers a decision for a note keeps it for).
 */
export interface LiveVoice {
  key: number;
  pitch: number;
  gate: boolean;
  velocity: number;
  /** the pan of the voice (7 bit): MIDI out sends it as CC 10 before the note-on when it is not what it sent last (the voice has a pan only while the input `pan` of MIDI out is connected) */
  pan?: number;
  /** the pressure of the voice (7 bit): there while the input `aftertouch` of MIDI out is connected */
  pressure?: number;
}

/**
 * A module that works on signals: in every evaluation, in the order of the strip, it reads the cables its inputs are connected to (`liveSlot`) and writes the lists of
 * values of its outputs (`write`). Nothing else: the number and the order of the values are the contract of the modules that share a bus.
 */
export interface LiveNode {
  id: string;
  /** the outputs that are events: they are gone when the pass over the Tracks is over (`endFrame`), so an evaluation that something else causes (a knob that is dragged) does not count them again */
  events?: string[];
  /** Discard pending work for inputs that are absent or rewired in this node. */
  syncRuntime?(runtime: StageRuntime): void;
  /** A local-only evaluation updates one Track. Tracks below it cannot read events from this pass. */
  eval(ctx: LiveContext, write: Write, localOnly?: boolean, timed?: boolean): void;
}

/**
 * How a node puts a value on an output: `write(out, signal)`. `write.buffer(out, from)` is the controlled first write (stage 2a): a list of the output's own to fill, a copy of `from`
 * (its input, for a module that changes a bus), never the list that output published last; the module changes it in place and passes it to `write`. A module that makes a new list
 * each time can go on doing so.
 */
export type Write = ((out: string, signal: Signal) => void) & { buffer(out: string, from?: Signal | null): number[] };

/** Where a CC row of MIDI out reads its value: a controller of the Track's own channel, or a value that modules make. */

/**
 * What triggers something (a fade, a reset): a note-on of the Track's own MIDI in on one pitch (none: any
 * pitch); or the trigger output of another module (a Random at the end of its cycle): `module` and `out` say which.
 */
/** A trigger input: the cable it watches for a rise (`key`: `module.output`, or a name a Track above publishes). */
export interface LiveTrigger {
  key: string;
}

/** What became of a note that came into the Drums module (the page shows it on the channel): played, or why it was dropped. */
export interface DrumHit {
  /** the channel of the module (0..15), -1 for a pitch that has none */
  channel: number;
  /** the velocity that came in and the velocity that goes out (null: nothing goes out) */
  velocity: number;
  out: number | null;
  why: "played" | "heat" | "curve" | "zero" | "unknown";
  /** the numbers behind the decision, as text */
  detail: string;
  /** when (ms, the clock of the live path) */
  at: number;
}



/** A Random module of the strip: its value changes in cycles of `cycle` MIDI clock ticks (24 to a quarter note); the knobs are read when it needs them. */
/** A CC input row of MIDI out: it sends controller `cc` with the 7 high bits of what its slot reads (`read`: its cable, with the slot's scaling,; `key`: what the cable comes
 * from, `module.output` or a published name, null: not connected); the raw controller of that number no longer passes through. */
export interface LiveCcRow {
  cc: number;
  key: string | null;
  read: (ctx: LiveContext) => Signal | null;
  refreshOnProgram?: boolean;
  /** the least time between two of its messages (ms, 0: none; unset: CC_SPACING_MS) */
  spacing?: number;
  /** false: an event on the MIDI out's `sync` does not send a value its spacing holds back */
  sync?: boolean;
}

/** The length of a system message that goes on a `system` cable (MTC quarter frame, song position, song select, tune request, active sensing); 0: not one of them. */
export const systemLength = (status: number): number => (status === 0xf2 ? 3 : status === 0xf1 || status === 0xf3 ? 2 : status === 0xf6 || status === 0xfe ? 1 : 0);

/** What one MIDI out module sends, and where. */
export interface LiveOutput {
  outChannel: number;
  /** the output port it sends to (empty: none), by name */
  outDevice?: string;
  /** the notes it plays now: the voices on the cables of its gate, pitch and velocity inputs (null: gate or pitch is not connected: no notes) */
  notes?: (ctx: LiveContext) => LiveVoice[] | null;
  /**
   * What it sends besides the notes, each while its input is connected: the bend (14 bit), the aftertouch (a value per voice), the mod wheel, and the raw
   * controllers without a pair of their own (status, number, value; the channel becomes the one of MIDI out). Nothing passes raw.
   */
  bend?: (ctx: LiveContext) => Signal | null;
  pressure?: (ctx: LiveContext) => Signal | null;
  mod?: (ctx: LiveContext) => Signal | null;
  controllers?: (ctx: LiveContext) => Signal | null;
  /** the aftertouch goes out as poly pressure, a value per ringing note (otherwise as channel pressure: the highest of the voices that are down) */
  polyPressure?: boolean;
  /** the system messages it forwards, raw, and its clock and transport inputs (null: that one is not connected) */
  system?: (ctx: LiveContext) => Signal | null;
  beat?: (ctx: LiveContext) => { clock: Signal | null; start: Signal | null; stop: Signal | null; cont: Signal | null };
  /** its `sync` input: in an evaluation with an event on it the CC values the spacing holds back go out at once (null: not connected) */
  sync?: (ctx: LiveContext) => Signal | null;
  /** A disconnected velocity input sends `fixedVelocity` (default 100) instead of the velocity on the cable. */
  fixedVelocity?: number | null;
  /** its CC rows */
  ccRows?: LiveCcRow[];
  /** A triggered preset selection. Values are cable signals, converted to MIDI bytes at the output. */
  sysex?(ctx: LiveContext): Signal | null;
  programChange?: (ctx: LiveContext) => { count: number; program: number; msb?: number; lsb?: number } | null;
}

/** A message to send: one of a further MIDI out names its port (one of the first MIDI out does not: it goes to the route's `outDevice`). */
export type OutMessage = number[] & { device?: string; sysexPacket?: number[]; system?: true; from?: number };

/** The MIDI outs of a route: the first (the route itself), then the further ones, in the order of the strip. */
export const outputsOfRoute = (route: LiveRoute): LiveOutput[] => [route, ...(route.more ?? [])];

/** What is remembered for one MIDI out: the notes that ring and what was sent last. */
class OutState {
  /** the port of a further MIDI out, put on its messages (undefined: the first one) */
  device: string | undefined;
  /** the pitches that ring, each with the channel its note-on went to */
  ringing = new Map<number, number>();
  lastPan = new Map<number, number>();
  lastCc = new Map<number, number>();
  lastCcAt = new Map<number, number>();
  lastBend: number | undefined;
  lastPressure: number | undefined;
  /** the poly pressure sent last, by ringing pitch (a note that ends forgets it) */
  lastPoly = new Map<number, number>();
  /** the next evaluation is the first of this route */
  freshRoute = true;
  /** voices that stay silent until their gate has been low once */
  holdOff = new Set<number>();

  constructor(device: string | undefined) {
    this.device = device;
  }

  message(bytes: number[]): OutMessage {
    return this.device === undefined ? bytes : Object.assign(bytes, { device: this.device });
  }
}

/** What a MIDI in module listens to and what the MIDI out modules send; channels are 1..16. The route itself is the first MIDI out. */
export interface LiveRoute extends LiveOutput {
  /** the modules that take MIDI from a port (the MIDI ins),*/
  listens?: LiveListener[];
  /** the further MIDI out modules of the strip */
  more?: LiveOutput[];
  /** the modules of the strip that have live code, in its order (the live path evaluates them from left to right) */
  nodes?: LiveNode[];
  sysexInputs?: { module: string; read(ctx: LiveContext): Signal | null }[];
  /** the modules that work out values from their inputs (in the order of the strip: one may take what an earlier one gives) */
  heldKnobIds?: ReadonlySet<string>;
  /** the modules (ids) that read each handle: an output of the strip or a published name (PASSES step 5, stage 2) */
  readers?: ReadonlyMap<Handle, readonly string[]>;
  /** the ids of the MIDI out modules */
  outIds?: readonly string[];
  /** the cables of the event inputs, by module id: a module whose event input carries a list runs (PASSES step 5, stage 2) */
  eventReads?: ReadonlyMap<string, readonly Handle[]>;
  /** the cables of the event inputs that come from an event (not a level): a list on one makes a pass for the Track (PASSES step 5, stage 3) */
  eventWaits?: readonly Handle[];
  /** the published names (handles) the cables of the Track read: a Track sees by itself when one changed (PASSES step 5, stage 2) */
  busReads?: readonly Handle[];
}

export const sameSignal = (a: Signal | undefined, b: Signal | undefined): boolean => {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

const isChannel = (n: number): boolean => Number.isInteger(n) && n >= 1 && n <= 16;

/**
 * The live path with state: the keys that are down (MIDI in, mono, last key wins), the note that is
 * sounding (MIDI out) and the last value of every CC row. Feed it every incoming message with the
 * current route; it returns the messages to send.
 */
/** The spacing of the CC rows switched off for all (the browser self test: it sees every message). The spacing itself is a row's (`LiveCcRow.spacing`): a fast fade or a turned knob would flood a MIDI port otherwise. */
export const ccLimit = { off: false };
/** The spacing of a CC row when nothing else is set (ms): a 5-pin MIDI cable takes this; a USB port may take less. */
export const CC_SPACING_MS = 40;


/** The step of the timer (ms): the rate of what moves every step (a fade, a curve), and the check for late leftovers (PASSES step 5, stage 3). */
export const TICK_MS = 10;
/** A module that moves every step waits this long past its step for a moment another module asked for, so the two take one pass (PASSES step 5, stage 3). */
export const STEP_SLACK_MS = TICK_MS / 4;

/** The moment of the next pass: the moment a module asked for, or the step of one that moves every step when no such moment comes within `STEP_SLACK_MS` after it. */
export function nextMoment(at: number | undefined, step: number | undefined): number | undefined {
  if (step === undefined) return at;
  return at !== undefined && at <= step + STEP_SLACK_MS ? at : step;
}

export class LivePath {
  /** the note number the notes of modules went in with (what the note modules were asked for) while one sounds */
  private routeKey = "";
  /** a note message of MIDI in came since the last evaluation */
  private noteMessage = false;
  /** what is remembered for each MIDI out of the route, by its place (made when it is first used) */
  private outStates: OutState[] = [];
  /** the event lists each MIDI out sent last (by its place and input): the same list is not sent twice, also not after a route change (they are events: each goes out once) */
  private sentEvents = new Map<string, Signal>();
  /** what a cable to a published name reads: the Track's view of the Tracks that publish it (the engine sets it; a stream in tests) */
  buses: BusReader = new Stream();
  /** the clock the rows use to keep the interval; without one nothing is held back (the unit tests) */
  private clock: (() => number) | null;
  constructor(clock: (() => number) | null = null) {
    this.clock = clock;
  }
  private heldKnobs: Record<string, HeldKnobView> = {};
  private heldKnobIds: ReadonlySet<string> | undefined;

  /** State of stages that persist across evaluations, by module id. */
  private runtimes = new Map<string, StageRuntime>();
  /** data for modules whose runtime is not made yet: handed over right after it is made */
  private pendingLoads = new Map<string, unknown>();
  /** the state of the Random modules, by module id */
  /** goes up when something a module keeps changes (a new CC value on the Track's channel, a loop): the page saves then */
  get keptRev(): number {
    let n = 0;
    for (const rt of this.runtimes.values()) n += rt.savedRev ?? 0;
    return n;
  }
  /** the levels each trigger input saw at its last look, by listener */
  private lastLevels = new Map<string, Rise>();
  /** the events of this evaluation (pulses): cleared when the Track is evaluated again */
  private pulses = new Map<string, Signal>();
  /** the note that went into the note modules of a Sample & Hold at its last value (they let go of it at the next) */
  /** what the modules that work on signals wrote in this evaluation, by `module.output` */
  private nodeOut = new Map<string, Signal>();
  /** the keys of `nodeOut` that are events (they are emptied at the end of the pass) */
  private eventKeys = new Set<string>();
  /** the outputs and pulses each module wrote (by id), and the module that wrote each (by key): a module that does not run in an evaluation keeps them (PASSES step 5, stage 2) */
  private ownKeys = new Map<string, Set<string>>();
  private writer = new Map<string, string>();
  /** the route the modules were last evaluated with: another one starts every output anew */
  private evalRoute: LiveRoute | null = null;
  /** the moment each module last ran (`now()`), by id */
  private lastRun = new Map<string, number>();
  /** how often each module ran (PASSES step 6: the page's state is built again only for a module whose count moved); a forgotten module counts on */
  private runCount = new Map<string, number>();
  /** the modules that run in the next evaluation (PASSES step 5, stage 2): marked by a change of what they read, a message, an edit; all of them on a new path or route */
  private marks = new Set<string>();
  private allMarked = true;
  /** the published names as the Track's cables read them at its last evaluation, by handle */
  private seenBus: (Signal | undefined)[] = [];
  /** what a module's outputs were before it ran (handle, value), to see what its run changed */
  private before: [Handle, Signal | undefined][] = [];
  /** what each module wrote at its last run, by handle: a run is compared with it (an event the end of the pass took away is not a change the module made) */
  private lastOut: (Signal | undefined)[] = [];
  /** how many modules the last evaluation ran; how many ran and how many were looked at, in all (the measure of stage 2) */
  ran = 0;
  runs = 0;
  seen = 0;
  private readonly sysexQueues = new Map<string, number[][]>();
  private sysexPackets = new Map<string, number[]>();
  /** the port each MIDI in got its SysEx from: a queue from another port (the device changed) is dropped */
  private sysexSources = new Map<string, string>();

  queueSysEx(module: string, messages: number[][]): boolean {
    this.marks.add(module);
    const queue = this.sysexQueues.get(module) ?? [];
    if (queue.length + messages.length > 64) return false;
    queue.push(...messages);
    this.sysexQueues.set(module, queue);
    return true;
  }

  queueMidiSysEx(module: string, port: string, bytes: number[]): boolean {
    if (this.sysexSources.get(module) !== port) this.sysexQueues.delete(module);
    this.sysexSources.set(module, port);
    return this.queueSysEx(module, [bytes]);
  }

  /** The SysEx a MIDI in queued from a port it no longer listens to (it is gone, or has another device) is dropped. */
  private syncSysExSources(route: LiveRoute): void {
    for (const [module, port] of this.sysexSources) {
      if (route.listens?.some((l) => l.id === module && l.device === port)) continue;
      this.sysexQueues.delete(module);
      this.sysexSources.delete(module);
    }
  }

  cancelSysEx(module: string, bytes: number[]): void {
    const queue = this.sysexQueues.get(module);
    if (!queue) return;
    const index = queue.indexOf(bytes);
    if (index >= 0) queue.splice(index, 1);
    if (!queue.length) this.sysexQueues.delete(module);
  }

  emittedSysEx(): Iterable<number[]> {
    return this.sysexPackets.values();
  }

  /** when the last queued SysEx packet was taken: the next one goes 10 ms later at the soonest (a device is not flooded, however many passes run; PASSES step 5, stage 3) */
  private sysexTakenAt: number | null = null;

  /** The moment the next queued SysEx packet may go (undefined: nothing queued). */
  private sysexDue(): number | undefined {
    if (this.sysexQueues.size === 0) return undefined;
    return this.sysexTakenAt === null ? -Infinity : this.sysexTakenAt + TICK_MS;
  }

  private takeSysEx(at: number): void {
    const due = this.sysexDue();
    if (due === undefined || at < due - 1e-6) return;
    this.sysexTakenAt = at;
    for (const [module, queue] of this.sysexQueues) {
      const packet = queue.shift();
      if (packet) this.sysexPackets.set(module, packet);
      if (!queue.length) this.sysexQueues.delete(module);
    }
  }

  /** the route of the last step (for the values the modules work out) */
  route: LiveRoute | null = null;
  /** the context of the values as it was last worked out: the modules read it many times in one evaluation (the knobs, the triggers, the CC rows), and it is made again only when
   * something it is made of changed (a step, a note, a knob that a route closed over, the end of the pass) */
  private ctx: LiveContext | null = null;
  /** the part of the values that comes from the state of the Track itself (the gates, the lanes); kept for a step of the timer */
  private baseValues: Record<string, Signal> | null = null;
  /** the values of the Track as the modules read them (the step layer, the pulses, the outputs), by handle */
  stream = new Stream();
  /** the node that is evaluated now, and the one `write` all nodes are given (made once: a function a step would be garbage) */
  private writing: LiveNode | null = null;
  private write: Write = Object.assign((out: string, signal: Signal): void => {
    const node = this.writing!;
    const key = `${node.id}.${out}`;
    this.own(key);
    this.nodeOut.set(key, signal);
    this.patchValue(key);
    // (an event output written empty has nothing to take away at the end of the pass)
    if (signal.length > 0 && node.events?.includes(out)) this.eventKeys.add(key);
  }, { buffer: (out: string, from?: Signal | null): number[] => this.stream.buffer(handleOf(`${this.writing!.id}.${out}`), from) });
  /** the handles the stream holds a value on since it was last composed, and the list the next composing fills; `composedIn` says which composing a handle was written in */
  private present: Handle[] = [];
  private spare: Handle[] = [];
  private composedIn: number[] = [];
  private epoch = 0;


  /**
   * The values the modules make by themselves now (a Random's value), for the knobs that are connected to them. The part that comes from the state of the Track (the SysEx the
   * modules got) is worked out once for a step of the timer and kept while only the modules in between write their own outputs: a
   * module that writes a value between two of them does not make that all be worked out again.
   */
  private values(): Stream {
    let own = this.baseValues;
    if (!own) {
      own = {};
      this.buildValues(own);
      this.baseValues = own;
    }
    // compose the stream as a set made new would be: what the last composing (or a write since) put there and this one does not is gone
    const old = this.present;
    this.present = this.spare;
    this.present.length = 0;
    this.epoch++;
    for (const key in own) this.put(handleOf(key), own[key]);
    for (const [key, v] of this.pulses) this.put(handleOf(key), v);
    for (const [key, v] of this.nodeOut) this.put(handleOf(key), v);
    for (const h of old) if (this.composedIn[h] !== this.epoch && this.stream.clear(h) && this.writing === null) this.touch(h);
    this.spare = old;
    return this.stream;
  }

  /** A value on the stream of the Track, kept in the list of what it holds. */
  private put(h: Handle, v: Signal): void {
    // (a change while a module runs is counted when it has run: it may write an output more than once)
    if (this.stream.publish(h, v) && this.writing === null) this.touch(h);
    if (this.composedIn[h] !== this.epoch) {
      this.composedIn[h] = this.epoch;
      this.present.push(h);
    }
  }



  /** The values that come from the state of the Track itself (they change when a module steps, a key comes in, the timer ticks; not when a module writes its output). */
  private buildValues(out: Record<string, Signal>): void {
    // the SysEx a module got (a MIDI in from its device, a device module from its queue)
    for (const [module, packet] of this.sysexPackets) out[`${module}.sysex`] = packet;
  }

  /** What the knobs and the stages may look at (the page asks for it to show what the knobs are given). */
  liveContext(): LiveContext {
    return this.context();
  }

  context(): LiveContext {
    const known = this.ctx;
    if (known) {
      return known;
    }
    const ctx: LiveContext = { buses: this.buses, runtime: <T extends StageRuntime>(id: string, make: () => T): T => this.runtime(id, make), now: this.now(), ...(this.lastTick !== null ? { tickMs: this.lastTick } : {}), ...(this.stepBefore !== null ? { stepBefore: this.stepBefore } : {}), heldKnobs: this.heldKnobs };
    ctx.stream = this.stream;
    this.values();
    this.ctx = ctx;
    return ctx;
  }

  /** What the values are made of changed (a module stepped, a key came in, the pass is over): the next read works them out again, and keeps them until the next change. */
  invalidate(): void {
    this.ctx = null;
    this.baseValues = null;
  }

  /** A module wrote its output, or an event is on (a pulse): what comes from the state of the Track stays; only the set of values is made again. */
  private invalidateValues(): void {
    this.ctx = null;
  }

  /**
   * A module wrote an output, or a pulse came: the set of values that is there takes it (an output before a pulse on the same cable, as a set made new has it).
   * The values of the step stay; nothing is made new.
   */
  private patchValue(key: string): void {
    if (!this.ctx) return;
    this.put(handleOf(key), this.nodeOut.get(key) ?? this.pulses.get(key)!);
  }

  /** The cable a trigger input listens to, as the name of its signal: `module.output`, the `gate` of the MIDI in for its keys, or the name of a bus. */
  private cableOf(t: LiveTrigger | null | undefined): string | undefined {
    return t?.key;
  }

  /**
   * A trigger input: the rise of the value on its cable, noticed at the moment its module is evaluated (the strip is evaluated from left to right, so the cable
   * has what the modules before it put on it in this evaluation). An event is a pulse, a value that is high for one evaluation, which is a rise like any other.
   */
  listen(route: LiveRoute, listener: string, t: LiveTrigger | null | undefined): boolean {
    const key = this.cableOf(t);
    return key !== undefined && this.rose(listener, key, this.context());
  }

  /** An event: a pulse on the cable `module.output`, high for this evaluation (a Random's trigger, a step of a Turing module). */
  pulse(key: string): void {
    this.own(key);
    this.pulses.set(key, [SIGNAL_MAX]);
    this.patchValue(key);
  }

  /** The pass over the Tracks is over for this Track: what came in it (the ticks of a Clock, the messages of a MIDI in) is gone. */
  endFrame(): void {
    let state = this.sysexPackets.size > 0;
    for (const rt of this.runtimes.values()) if (rt.endFrame?.()) state = true;
    this.sysexPackets.clear();
    const events = this.eventKeys.size > 0 || this.pulses.size > 0;
    // the events of this pass are over: what reads the values again (the Tracks below, through a Publish row) must not see them a second time
    for (const key of this.eventKeys) this.nodeOut.set(key, []);
    this.eventKeys.clear();
    this.pulses.clear();
    if (state) this.invalidate();
    else if (events) this.invalidateValues();
  }

  /** The rise of a cable at this evaluation: a value that is high now (50 % or more) and was not high at the evaluation before, at the same place in the list. */
  private rose(id: string, key: string | undefined, ctx: LiveContext): boolean {
    if (key === undefined) return false;
    let rise = this.lastLevels.get(id);
    if (!rise) this.lastLevels.set(id, (rise = new Rise()));
    return rise.of(triggerLevel(ctx, key));
  }

  /** The time in milliseconds the modules are timed with: the clock of the page, or (without one) the time the steps of the timer add up to. */
  private fakeMs = 0;
  now(): number {
    return this.clock ? this.clock() : this.lastTick !== null ? this.lastTick : this.fakeMs;
  }

  /**
   * One evaluation of the Track's modules, from left to right (the order of the strip): each one looks at what is on its input cables now, which the modules before it have
   * put there in this evaluation, and puts its own values and pulses on its outputs. An event is a pulse (high for this evaluation); a trigger input is the rise of the value on
   * its cable. `dt` is the time that passed since the last step of the timer (ms).
   */
  private evaluate(route: LiveRoute, dt: number, localOnly = false, timed = false, runs: (node: LiveNode, at: number) => boolean = () => true): number {
    // without a clock of its own (the unit tests) time is what the steps of the timer add up to
    if (!this.clock) this.fakeMs += dt;
    this.route = route;
    this.syncSysExSources(route);
    if (timed) this.takeSysEx(this.lastTick ?? this.now());
    if (route !== this.evalRoute) {
      // another route: every output starts anew, and its modules all run
      this.evalRoute = route;
      this.allMarked = true;
      this.nodeOut.clear();
      this.pulses.clear();
      this.ownKeys.clear();
      this.writer.clear();
      this.lastOut.length = 0;
      for (const k in this.heldKnobs) delete this.heldKnobs[k];
    }
    // (a pulse no module made goes with the evaluation)
    for (const key of this.pulses.keys()) if (!this.writer.has(key)) this.pulses.delete(key);
    if (route.heldKnobIds !== this.heldKnobIds) {
      for (const id of this.heldKnobIds ?? []) if (!route.heldKnobIds?.has(id)) this.runtimes.delete(id);
      this.heldKnobIds = route.heldKnobIds;
    }
    this.invalidate();
    const at = this.now();
    let ran = 0;
    // (the values composed before the first module runs: what changed since the last evaluation, an event that went at the end of the pass, marks its readers now; the published
    // names the same: what another Track wrote, or what a late name holds now)
    this.context();
    for (const h of route.busReads ?? []) {
      const v = this.buses.read(h);
      if (sameSignal(v, this.seenBus[h])) continue;
      this.seenBus[h] = v?.slice();
      this.markReaders(h);
    }
    for (const node of route.nodes ?? []) {
      if (!runs(node, at)) continue;
      // what it wrote last goes before it runs, from its values as well (an evaluation started without them; a module that reads its own output sees nothing there)
      const before = this.before;
      before.length = 0;
      for (const key of this.ownKeys.get(node.id) ?? []) {
        const h = handleOf(key);
        before.push([h, this.lastOut[h]]);
      }
      this.dropOutputs(node.id);
      this.writing = node;
      try {
        for (const [h] of before) this.stream.clear(h);
        node.eval(this.context(), this.write, localOnly, timed);
        // (its mark goes when it ran: a module that failed runs again at the next evaluation)
        this.marks.delete(node.id);
      } finally {
        this.writing = null;
      }
      // what its run changed marks its readers (those after it run in this evaluation) and itself (it runs once more, as a Track did after a step that changed something)
      for (const [h, v] of before) {
        const now = this.stream.read(h);
        if (!sameSignal(v, now)) this.touch(h, true);
        this.lastOut[h] = now?.slice();
      }
      for (const key of this.ownKeys.get(node.id) ?? []) {
        const h = handleOf(key);
        if (before.some(([b]) => b === h)) continue;
        const now = this.stream.read(h);
        if (now !== undefined) this.touch(h, true);
        this.lastOut[h] = now?.slice();
      }
      this.lastRun.set(node.id, at);
      this.runCount.set(node.id, (this.runCount.get(node.id) ?? 0) + 1);
      ran++;
    }
    this.allMarked = false;
    this.lastPass = at;
    this.ran = ran;
    this.runs += ran;
    this.seen += route.nodes?.length ?? 0;
    return ran;
  }

  /** A handle's value changed: its readers are marked; `byRun`: the module that wrote it changed it in its run, and runs once more too. */
  private touch(h: Handle, byRun = false): void {
    this.markReaders(h);
    if (!byRun) return;
    const w = this.writer.get(keyOf(h));
    if (w !== undefined) this.marks.add(w);
  }

  /** Module `id` runs in the next evaluation. */
  mark(id: string): void {
    this.marks.add(id);
  }

  /** Every module runs in the next evaluation. */
  markAll(): void {
    this.allMarked = true;
  }

  /** The modules that read handle `h` (an output of the Track, a published name) run in the next evaluation. */
  markReaders(h: Handle): void {
    for (const id of this.route?.readers?.get(h) ?? []) this.marks.add(id);
  }

  /** Whether module `node` must run at `now` by the time alone: its deadline or the moment it asked for (from its last run) has come. */
  private due(node: LiveNode, now: number): boolean {
    const rt = this.runtimes.get(node.id);
    if (!rt) return false;
    if (rt.nextDeadline) {
      node.syncRuntime?.(rt);
      const d = rt.nextDeadline();
      if (d !== undefined && d <= now) return true;
    }
    const after = rt.dueAfter?.(this.lastRun.get(node.id) ?? -Infinity);
    return after !== undefined && after <= now;
  }

  /** The modules that run in an evaluation: the marked ones and the due ones (all on a new route, and on a route made by hand without its readers). */
  private runsNow = (node: LiveNode, at: number): boolean => this.allMarked || !this.route?.readers || this.marks.has(node.id) || this.eventsOn(node.id) || this.due(node, at);

  /** Whether an event input of module `id` carries a list now (what an event input counts in every evaluation it is in). */
  private eventsOn(id: string): boolean {
    for (const h of this.route?.eventReads?.get(id) ?? []) {
      const v = this.stream.read(h) ?? this.buses.read(h);
      if (v !== undefined && v.length > 0) return true;
    }
    return false;
  }

  /** Whether the MIDI outs have something to do: a module ran, one of their cables changed (their mark), a held CC value is due, a key came in. */
  private outDue(ran: number, nowMs: number | null): boolean {
    let marked = false;
    for (const id of this.route?.outIds ?? []) if (this.marks.delete(id) || this.eventsOn(id)) marked = true;
    // (a route made by hand, without the index of its readers, runs everything every time)
    return ran > 0 || marked || !this.route?.readers || this.noteMessage || (this.ccDue !== undefined && nowMs !== null && this.ccDue <= nowMs);
  }

  /** A key a module writes (an output, a pulse): it is the module's until it runs again. */
  private own(key: string): void {
    const id = this.writing?.id;
    if (id === undefined) return;
    this.writer.set(key, id);
    let keys = this.ownKeys.get(id);
    if (!keys) this.ownKeys.set(id, (keys = new Set()));
    keys.add(key);
  }

  /** A module runs: what it wrote in its last run goes (it writes it again, or it is gone), and its held knobs with it. */
  private dropOutputs(id: string): void {
    const keys = this.ownKeys.get(id);
    if (keys) {
      for (const key of keys) {
        this.nodeOut.delete(key);
        this.pulses.delete(key);
      }
      keys.clear();
    }
    const prefix = `${id}.`;
    for (const k in this.heldKnobs) if (k.startsWith(prefix)) delete this.heldKnobs[k];
  }








  /** The count of the changes of what module `id` keeps (0: it keeps nothing, or it was not made yet). */
  savedRevOf(id: string): number {
    return this.runtimes.get(id)?.savedRev ?? 0;
  }


  private runtime<T extends StageRuntime>(id: string, make: () => T): T {
    let rt = this.runtimes.get(id) as T | undefined;
    if (!rt) {
      rt = make();
      this.runtimes.set(id, rt);
      if (this.pendingLoads.has(id)) {
        const data = this.pendingLoads.get(id);
        this.pendingLoads.delete(id);
        rt.load?.(data);
      }
      // a button that was held before its module was first evaluated (a Crossfader presses it as a project is loaded)
      if ((this.holds.get(id)?.size ?? 0) > 0) rt.hold?.(true);
      // the presses of its button before it was first evaluated (the page pressed it at once)
      for (let n = this.earlyPresses.get(id) ?? 0; n > 0; n--) rt.press?.();
      this.earlyPresses.delete(id);
      // the commands of the page before it was first evaluated (an edit of the loops as a project is loaded)
      for (const cmd of this.earlyCommands.get(id) ?? []) rt.command?.(cmd);
      this.earlyCommands.delete(id);
    }
    return rt;
  }
  private lastTick: number | null = null;
  /** the timer step before the evaluation that runs (see `LiveContext.stepBefore`): the Track's previous pass, timed or not, in a timed pass at most one step before it (PASSES step 5, stage 3) */
  private stepBefore: number | null = null;
  /** the moment of the Track's last pass, timed or not */
  private lastPass: number | null = null;

  /** the pitch that is sounding now (after the modules), for the status line */
  get soundingPitch(): number | null {
    let last: number | null = null;
    for (const pitch of this.outStates[0]?.ringing.keys() ?? []) last = pitch;
    return last;
  }

  /**
   * A message arrives for this Track: what it does to the state of the Track (the keys that are down, the controllers, a message that passes through). Nothing is evaluated: the page
   * evaluates all Tracks from the top, once, and every Track takes the message at its place in that order (`evaluateAll` of the page).
   */
  /** A message of `port` (none: every listener of the route whose channel fits takes it; the unit tests) goes to the modules that listen to it (`atMs`: when it came). */
  input(route: LiveRoute | null, bytes: ArrayLike<number>, port?: string, atMs?: number): number[][] {
    return this.process(route, bytes, port, atMs);
  }

  handle(route: LiveRoute | null, bytes: ArrayLike<number>, port?: string): number[][] {
    const out = this.process(route, bytes, port);
    // every message is an evaluation of the Track: the modules see what came in (an evaluation without time: the latest step is the one before it, as in `frame`)
    this.stepBefore = this.stepBeforeAt(this.now());
    const ran = route ? this.evaluate(route, 0, false, false, this.runsNow) : 0;
    const nowMs = this.clock ? this.clock() : null;
    if (this.outDue(ran, nowMs) || !route) out.push(...this.update(route, nowMs));
    return out;
  }

  /** the presses of a module's button that came before its runtime was made, by module id */
  private earlyPresses = new Map<string, number>();

  /** Press the button of a module; a module that was not evaluated yet gets the press when it is. */
  press(id: string): void {
    this.marks.add(id);
    const rt = this.runtimes.get(id);
    if (rt) rt.press?.();
    else this.earlyPresses.set(id, (this.earlyPresses.get(id) ?? 0) + 1);
  }

  /** the commands for modules whose runtime is not made yet, by module id: handed over right after it is made */
  private earlyCommands = new Map<string, NodeCommand[]>();

  /** A page's command to the node of module `id` (a goto, a queue, its own): its runtime takes it; a module not evaluated yet gets it when it is. */
  nodeCommand(id: string, cmd: NodeCommand): void {
    this.marks.add(id);
    const rt = this.runtimes.get(id);
    if (rt) rt.command?.(cmd);
    else {
      const list = this.earlyCommands.get(id) ?? [];
      list.push(cmd);
      this.earlyCommands.set(id, list);
    }
    this.invalidate();
  }


  /** the moment a CC value that a MIDI out held back (its spacing) gets its turn */
  private ccDue: number | undefined;

  /**
   * The first moment the Track needs an evaluation by the time alone — an open gate's end or a gate that opens again, a gated dip's end, a step waiting for its delay or a
   * recording, a module's own deadline, a held CC value; each module's from its last run (as `due`). At or before now: it is due. Undefined: nothing waits.
   */
  dueAt(route: LiveRoute): number | undefined {
    const { at, step } = this.dueMoments(route);
    return nextMoment(at, step);
  }

  /** The moments the modules asked for (`at`: the earliest; a deadline, a `dueAfter`, a held CC value) and the step of those that move every step (`step`), apart: the engine takes them together over all Tracks (`nextMoment`). */
  dueMoments(route: LiveRoute): { at: number | undefined; step: number | undefined } {
    // (another route than the one that ran: what its modules waited for is gone, as `nextDeadline` says)
    if (this.routeIdentity(route) !== this.routeKey) return { at: this.nextDeadline(route), step: undefined };
    let at: number | undefined;
    let moves = false;
    const add = (x: number | undefined): void => { if (x !== undefined && (at === undefined || x < at)) at = x; };
    add(this.ccDue);
    // (a queued SysEx packet: one a timed pass, 10 ms apart at the soonest)
    add(this.sysexDue());
    for (const node of route.nodes ?? []) {
      const runtime = this.runtimes.get(node.id);
      if (!runtime) continue;
      if (runtime.nextDeadline) {
        node.syncRuntime?.(runtime);
        add(runtime.nextDeadline());
      }
      const after = runtime.dueAfter?.(this.lastRun.get(node.id) ?? -Infinity);
      if (after === -Infinity) moves = true;
      else add(after);
    }
    // (a module that moves every step: 10 ms after the last timed pass, PASSES step 5, stage 3)
    return { at, step: moves ? (this.lastTick ?? -Infinity) + TICK_MS : undefined };
  }

  /** Whether the Track needs a pass at `now`: a module is marked, one is due by its time (`dueAt`), or what it reads from the Tracks above changed; else a pass leaves it alone. */
  pending(route: LiveRoute | null, now: number): boolean {
    if (this.allMarked || this.marks.size > 0) return true;
    if (!route) return false;
    // (another route runs all its modules; a published name it reads changed, or an event is on a cable it reads, in this pass: a Track above wrote it)
    if (route !== this.evalRoute) return true;
    // (also an event that went: a trigger sees its cable low again, or the next one would be no rise)
    for (const h of route.busReads ?? []) if (!sameSignal(this.buses.read(h), this.seenBus[h])) return true;
    for (const h of route.eventWaits ?? []) if ((this.stream.read(h) ?? this.buses.read(h))?.length) return true;
    const due = this.dueAt(route);
    return due !== undefined && due <= now;
  }

  nextDeadline(route: LiveRoute | null): number | undefined {
    if (!route || this.routeIdentity(route) !== this.routeKey) {
      for (const runtime of this.runtimes.values()) if (runtime.nextDeadline) runtime.up();
      return undefined;
    }
    let earliest: number | undefined;
    for (const node of route.nodes ?? []) {
      const runtime = this.runtimes.get(node.id);
      if (!runtime?.nextDeadline) continue;
      node.syncRuntime?.(runtime);
      const next = runtime.nextDeadline();
      if (next !== undefined && (earliest === undefined || next < earliest)) earliest = next;
    }
    return earliest;
  }

  /** How often module `id` ran in this path (0: never). */
  runsOf(id: string): number {
    return this.runCount.get(id) ?? 0;
  }

  /** What a stage or a Random shows of its state now (see StageRuntime.view), or undefined. */
  stageView(id: string): unknown {
    return this.runtimes.get(id)?.view?.();
  }

  /** The start of the sequencer (MIDI start): what counts, counts from the beginning (the Quantizer's counter, the Randoms' cycles). */
  restart(route: LiveRoute | null = null): void {
    this.allMarked = true;
    this.invalidate();
    for (const rt of this.runtimes.values()) rt.reset?.();
    this.invalidate();
  }

  /** A module starts over (initialize): what the live path kept of it is forgotten, the next evaluation makes it new. */
  forgetModule(id: string): void {
    this.marks.add(id);
    this.runtimes.delete(id);
    this.pendingLoads.delete(id);
    this.holds.delete(id);
    this.earlyPresses.delete(id);
    this.earlyCommands.delete(id);
    this.invalidate();
  }

  /**
   * What the modules keep over a reload, by module id: only those with something to keep. `ids`: only these modules.
   */
  saves(ids?: readonly string[]): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    const wanted = (id: string): boolean => !ids || ids.includes(id);
    for (const [id, data] of this.pendingLoads) if (wanted(id)) out[id] = data;
    for (const [id, rt] of this.runtimes) {
      if (!wanted(id)) continue;
      const data = rt.save?.();
      if (data !== undefined) out[id] = data;
    }
    return out;
  }

  /** Hand the modules what they kept: a module that runs gets it at once, one not made yet when it is made. */
  load(saves: Record<string, unknown>): void {
    for (const [id, data] of Object.entries(saves)) {
      if (data === undefined || data === null) continue;
      this.marks.add(id);
      const rt = this.runtimes.get(id);
      if (rt) rt.load?.(data);
      else this.pendingLoads.set(id, data);
    }
    this.invalidate();
  }

  /**
   * What holds each button that is held, by module: the hand (`hand`), and each Crossfader whose leading scene has the push of the button on. A button is high while any of them holds it; one that
   * lets go does not release the others.
   */
  private holds = new Map<string, Set<string>>();

  /** The button of a module that is held is held (true) or let go (false) by `source`: high as long as any source holds it. */
  hold(id: string, on: boolean, source = "hand"): void {
    this.marks.add(id);
    const set = this.holds.get(id) ?? new Set<string>();
    if (on) set.add(source);
    else set.delete(source);
    if (set.size > 0) this.holds.set(id, set);
    else this.holds.delete(id);
    const level = set.size > 0;
    this.runtimes.get(id)?.hold?.(level);
  }

  /**
   * The timer: a timed evaluation, in which what moves by time moves by the time that passed, and the CC rows whose value changed are sent. A pause of more than a second (a
   * throttled timer) counts as one second.
   */
  /**
   * The step before a pass at `at` (`LiveContext.stepBefore`): the Track's previous pass, at most one step of 10 ms before it. A module that rested counts at most one step of its
   * rest (the Track may have had no pass for long, PASSES step 5, stage 3), in a timed pass and in one without time (a message, an edit); one that moves counts all its time.
   */
  private stepBeforeAt(at: number): number | null {
    const before = this.lastPass ?? this.lastTick;
    return before === null ? null : Math.max(before, at - TICK_MS);
  }

  tick(route: LiveRoute | null, nowMs: number): number[][] {
    // another route releases what sounds before the modules are evaluated (it forgets what they decided)
    const released = this.changeRoute(route);
    if (this.route !== route) this.invalidate();
    this.route = route;
    const dt = this.lastTick === null ? 0 : Math.max(0, Math.min(1000, nowMs - this.lastTick));
    this.stepBefore = this.stepBeforeAt(nowMs);
    this.lastTick = nowMs;
    // the Randoms and the Turing modules move by the ticks of the Clock module they are connected to (in the evaluation a tick arrives, `frame`), never by the time of
    // the computer: a note and a step are on the same grid whatever the timing of the page. Without a running clock they stand still. The timer moves the gates (in ms), and an
    // internal Clock makes its ticks in this evaluation (a timed one).
    const ran = route ? this.evaluate(route, dt, false, true, this.runsNow) : 0;
    if (!route || released.length > 0 || this.outDue(ran, nowMs)) return [...released, ...this.update(route, nowMs, true)];
    this.ran = ran;
    return released;
  }

  /** An evaluation without time: something that the Track reads changed (a tick of a clock in a Track above, a published value). The sequencers that have a clock connected go on by its ticks. */
  frame(route: LiveRoute | null, nowMs: number | null = null, localOnly = false): number[][] {
    if (!route) return this.update(null, nowMs);
    const released = this.changeRoute(route);
    this.route = route;
    this.stepBefore = this.stepBeforeAt(this.now());
    const ran = this.evaluate(route, 0, localOnly, false, this.runsNow);
    const at = nowMs ?? (this.clock ? this.clock() : null);
    if (released.length > 0 || this.outDue(ran, at)) return [...released, ...this.update(route, at, !localOnly)];
    return released;
  }






  /**
   * The CC rows of MIDI out: send the ones whose source has a value that differs from the last one sent.
   * Called after every message of the Track's input and after every message of the Control track.
   */
  update(route: LiveRoute | null, nowMs: number | null = this.clock ? this.clock() : null, sendSysEx = false): number[][] {
    // another route (another MIDI in, a Clock module that came or went): the values that come from it are made again
    if (this.route !== route) this.invalidate();
    this.route = route;
    // another route (or none), or another output device: whatever sounds is released, and the rows send their values again
    const out: number[][] = this.changeRoute(route);
    if (!route) return out;
    // every MIDI out plays what is on the cables of its gate, pitch and velocity, then its CC rows
    const caused = this.noteMessage;
    this.noteMessage = false;
    this.ccDue = undefined;
    outputsOfRoute(route).forEach((o, i) => {
      const st = this.outState(o, i);
      out.push(...this.sendSystem(o, st, i));
      const voices = isChannel(o.outChannel) && o.notes ? o.notes(this.context()) : null;
      out.push(...this.sendControls(o, st, i, voices));
      if (o.programChange && isChannel(o.outChannel)) {
        const selection = o.programChange(this.context());
        if (selection) {
          const ch = o.outChannel - 1;
          const { count, program, msb, lsb } = selection;
          // Reassert controls owned by the preset picker after its tone has been sent.
          for (const row of o.ccRows ?? []) if (row.refreshOnProgram) {
            st.lastCc.delete(row.cc);
            st.lastCcAt.delete(row.cc);
          }
          for (let i = 0; i < count; i++) {
            if (msb !== undefined) out.push(st.message([0xb0 | ch, 0, to7(msb)]));
            if (lsb !== undefined) out.push(st.message([0xb0 | ch, 32, to7(lsb)]));
            out.push(st.message([0xc0 | ch, to7(program)]));
          }
        }
      }
      // the CC rows before the notes: a note that comes with a new value of a controller sounds with it
      // (a value the spacing holds back goes out before a note-on: the note sounds with it)
      const notes = this.playNotes(o, st, caused, voices);
      out.push(...this.sendCcRows(o, st, nowMs, notes.some((m) => (m[0] & 0xf0) === 0x90 && m[2] > 0)));
      out.push(...notes);
      out.push(...this.sendPolyPressure(o, st, voices));
      const packet = sendSysEx ? o.sysex?.(this.context()) : null;
      if (isSysEx(packet)) out.push(Object.assign(st.message([...packet]), { sysexPacket: packet }));
    });
    return out;
  }

  /** The CC rows of a MIDI out: each whose cable has a value that differs from the one sent last, not more often than its spacing (an event on `sync`, for a row that syncs, and a note-on (`noteOn`) send a held value at once). */
  private sendCcRows(o: LiveOutput, st: OutState, nowMs: number | null, noteOn: boolean): number[][] {
    const out: number[][] = [];
    if (!o.ccRows || !isChannel(o.outChannel)) return out;
    const sync = (ticksOf(o.sync?.(this.context()) ?? null) ?? 0) > 0;
    for (const row of o.ccRows) {
      // what is on the cable of the row, as any slot reads it (nothing on it: nothing is sent)
      if (!row.key) continue;
      const on = row.read(this.context());
      const v = on && on.length > 0 ? to7(on[0]) : undefined;
      if (v === undefined || st.lastCc.get(row.cc) === v) continue;
      // not more often than the interval: the values in between are skipped, and the latest one goes out with the next step of the timer (or the next event on `sync`)
      const last = st.lastCcAt.get(row.cc);
      const spacing = ccLimit.off ? 0 : row.spacing ?? CC_SPACING_MS;
      if (!noteOn && !(sync && row.sync !== false) && nowMs !== null && last !== undefined && nowMs - last < spacing) {
        // (its turn: the Track is worked out then, also when nothing else moves in it)
        if (this.ccDue === undefined || last + spacing < this.ccDue) this.ccDue = last + spacing;
        continue;
      }
      st.lastCc.set(row.cc, v);
      if (nowMs !== null) st.lastCcAt.set(row.cc, nowMs);
      out.push(st.message([0xb0 | (o.outChannel - 1), row.cc, v]));
    }
    return out;
  }

  private outState(o: LiveOutput, i: number): OutState {
    return (this.outStates[i] ??= new OutState(i === 0 ? undefined : o.outDevice ?? ""));
  }

  private routeIdentity(route: LiveRoute | null): string {
    if (!route) return "";
    const outs = outputsOfRoute(route).map((o) => `${o.outChannel}@${o.outDevice ?? ""}:${o.notes ? "notes" : "nonotes"}`).join(",");
    return outs;
  }

  /** A route that differs from the last one (channels, device, notes or not, modules or not) releases what sounds first, so nothing hangs. */
  private changeRoute(route: LiveRoute | null): number[][] {
    const key = this.routeIdentity(route);
    if (key === this.routeKey) return [];
    this.routeKey = key;
    return this.releaseAll();
  }

  private process(route: LiveRoute | null, bytes: ArrayLike<number>, port?: string, atMs?: number): number[][] {
    this.invalidate();
    const out: number[][] = this.changeRoute(route);
    if (!route) return out;
    if (!bytes.length || bytes[0] < 0x80 || bytes[0] === 0xf0 || bytes[0] === 0xf7 || bytes[0] === 0xff) return out;
    // a system message has no channel: every MIDI in on the port takes it; reset (FF) is nobody's, SysEx has its own way
    const system = bytes[0] >= 0xf0;
    const channel = (bytes[0] & 0x0f) + 1;
    const message = Array.from(bytes);
    for (const l of route.listens ?? []) {
      if ((!system && l.channel !== channel) || (port !== undefined && (l.device === "" || l.device !== port))) continue;
      // a note-on is an event as well: it may toggle something, whether the note itself passes or not
      this.marks.add(l.id);
      if (this.runtime(l.id, l.make).midi?.(message, l, atMs)) this.noteMessage = true;
    }
    // nothing passes raw: MIDI out sends what its cables carry, in the evaluation that follows (`handle`)
    return out;
  }

  /** MIDI out: the voices on the cables of its inputs are the notes (nothing is played when its gate or pitch input is not connected). */
  private playNotes(o: LiveOutput, st: OutState, caused: boolean, voices: LiveVoice[] | null): OutMessage[] {
    if (!isChannel(o.outChannel)) return [];
    if (voices) {
      if (st.freshRoute) {
        st.freshRoute = false;
        // the first evaluation of a new route that no key caused (the page was loaded, the route changed): what is high now was not played yet and stays silent until it was low once
        if (!caused) voices.forEach((v, i) => { if (v.gate) st.holdOff.add(i); });
      }
      if (st.holdOff.size > 0) voices.forEach((v, i) => { if (st.holdOff.has(i)) { if (v.gate) v.gate = false; else st.holdOff.delete(i); } });
    }
    return voices ? this.playVoices(o, st, voices) : this.stopSounding(st);
  }

  /**
   * MIDI out for the voices of the bus. It remembers no voices, only the notes that ring (by pitch). A voice with a gate and a velocity above 0 is a note that is wanted; a voice without a gate, or with the velocity
   * 0, is not there for MIDI out. A wanted pitch that rings already goes on (nothing is sent: the pitch and the velocity of a gate that is up are its note-on, a change of them is not looked at, except that a pitch that
   * changes is another pitch); a wanted pitch that does not ring gets its note-on; a ringing pitch that is not wanted any more (its gate fell, its voice is gone, its pitch changed) gets its note-off, and the note-offs go
   * first. Two voices with the same pitch are one note (the last counts for its velocity and pan). To play a note again it has to be gone for a moment.
   */
  private playVoices(o: LiveOutput, st: OutState, voices: LiveVoice[]): OutMessage[] {
    const out: OutMessage[] = [];
    const ch = o.outChannel - 1;
    // the pan of a voice goes first, as CC 10 on the channel (only when it is not the pan that was sent last: a controller is per channel, not per note)
    const panFirst = (v: LiveVoice): void => {
      if (v.pan === undefined || st.lastPan.get(ch) === v.pan) return;
      st.lastPan.set(ch, v.pan);
      out.push(st.message([0xb0 | ch, 10, v.pan]));
    };
    const wanted = new Map<number, { voice: LiveVoice; vel: number }>();
    for (const v of voices) {
      const vel = o.fixedVelocity != null ? o.fixedVelocity : v.velocity;
      // (a pitch that is wanted by several voices is one note; the last of them gives its velocity and pan when the note begins: the echo of a note)
      if (v.gate && vel > 0) wanted.set(v.pitch, { voice: v, vel });
    }
    for (const [pitch, channel] of [...st.ringing]) {
      if (wanted.has(pitch)) continue;
      st.ringing.delete(pitch);
      st.lastPoly.delete(pitch);
      out.push(st.message([0x80 | channel, pitch, 0]));
    }
    for (const [pitch, w] of wanted) {
      if (st.ringing.has(pitch)) continue;
      panFirst(w.voice);
      st.ringing.set(pitch, ch);
      out.push(st.message([0x90 | ch, pitch, w.vel]));
    }
    return out;
  }

  /** Every note that rings ends: the note-offs of the pitches, on the channels their note-ons went to. */
  private stopSounding(st: OutState): OutMessage[] {
    const offs = [...st.ringing].map(([pitch, channel]) => st.message([0x80 | channel, pitch, 0]));
    st.ringing.clear();
    st.lastPoly.clear();
    return offs;
  }

  /**
   * MIDI out, before its notes: the controllers on its `controllers` cable (each once, in order, on its channel; not the ones a CC row or a pair of its own sends),
   * then the mod wheel, the bend and the channel pressure, each when it differs from what was sent last (the pressure: from 0). The channel pressure is the highest of the voices that are down
   * (no voice down: the highest value on the cable).
   */
  private sendControls(o: LiveOutput, st: OutState, at: number, voices: LiveVoice[] | null): OutMessage[] {
    if (!isChannel(o.outChannel)) return [];
    const out: OutMessage[] = [];
    const ch = o.outChannel - 1;
    const ctx = this.context();
    const rowOf = (cc: number): boolean => !!o.ccRows?.some((r) => r.cc === cc);
    const list = o.controllers?.(ctx) ?? null;
    if (this.fresh(`${at}.controllers`, list)) {
      for (let k = 0; k + 2 < list.length; k += 3) {
        const [status, n, v] = [list[k], list[k + 1], list[k + 2]];
        // malformed bytes are dropped
        if ((status & 0xf0) !== 0xb0 || n < 0 || n > 127 || v < 0 || v > 127 || !Number.isInteger(n) || !Number.isInteger(v)) continue;
        if (rowOf(n) || n === 1 || n === 0 || n === 32) continue;
        out.push(st.message([0xb0 | ch, n, v]));
      }
    }
    const mod = o.mod?.(ctx);
    if (mod && mod.length > 0 && !rowOf(1)) {
      const v = to7(mod[0]);
      if (st.lastCc.get(1) !== v) {
        st.lastCc.set(1, v);
        out.push(st.message([0xb0 | ch, 1, v]));
      }
    }
    const bend = o.bend?.(ctx);
    if (bend && bend.length > 0) {
      const v = Math.max(0, Math.min(16383, Math.round(bend[0])));
      if (st.lastBend !== v) {
        st.lastBend = v;
        out.push(st.message([0xe0 | ch, v & 127, v >> 7]));
      }
    }
    const pressure = o.polyPressure ? null : o.pressure?.(ctx);
    if (pressure && pressure.length > 0) {
      const at = (i: number): number => to7(pressure[i] ?? pressure[pressure.length - 1]);
      const down = (voices ?? []).flatMap((v, i) => (v.gate ? [at(i)] : []));
      const v = down.length > 0 ? Math.max(...down) : Math.max(...pressure.map((x) => to7(x)));
      // a synth's pressure starts at 0: nothing is sent for it
      if ((st.lastPressure ?? 0) !== v) {
        st.lastPressure = v;
        out.push(st.message([0xd0 | ch, v]));
      }
    }
    return out;
  }

  /** Whether an event list is new for this MIDI out input (not empty, not the one it sent last); it is remembered as sent. */
  private fresh(key: string, list: Signal | null | undefined): list is Signal {
    if (!list || list.length === 0 || this.sentEvents.get(key) === list) return false;
    this.sentEvents.set(key, list);
    return true;
  }

  /**
   * MIDI out, first of all: start (FA) or continue (FB), one clock (F8) for each value on `clock`, stop (FC), then the system messages on `system`, whole. They are marked
   * `system`: the engine gives a port those of one MIDI out in a pass.
   */
  private sendSystem(o: LiveOutput, st: OutState, at: number): OutMessage[] {
    if (!o.beat && !o.system) return [];
    const out: OutMessage[] = [];
    const mark = (bytes: number[]): OutMessage => Object.assign(st.message(bytes), { system: true as const, from: at });
    const ctx = this.context();
    const b = o.beat?.(ctx);
    if (b) {
      const start = this.fresh(`${at}.start`, b.start);
      const cont = this.fresh(`${at}.continue`, b.cont);
      if (start) out.push(mark([0xfa]));
      else if (cont) out.push(mark([0xfb]));
      if (this.fresh(`${at}.clock`, b.clock)) for (let k = 0; k < b.clock.length; k++) out.push(mark([0xf8]));
      if (this.fresh(`${at}.stop`, b.stop)) out.push(mark([0xfc]));
    }
    const sys = o.system?.(ctx);
    if (this.fresh(`${at}.system`, sys)) {
      for (let k = 0; k < sys.length; ) {
        const s = sys[k];
        const length = systemLength(s);
        // (what is not a whole system message is dropped, byte by byte)
        const message = length > 0 ? sys.slice(k, k + length) : [];
        if (message.length === length && length > 0 && message.slice(1).every((x) => Number.isInteger(x) && x >= 0 && x <= 0x7f)) {
          out.push(mark(message));
          k += length;
        } else k++;
      }
    }
    return out;
  }

  /** MIDI out, after its notes: with poly pressure, each ringing note gets the pressure of its voice when it differs from what that note was sent last (a note starts at 0). */
  private sendPolyPressure(o: LiveOutput, st: OutState, voices: LiveVoice[] | null): OutMessage[] {
    if (!o.polyPressure || !voices || !isChannel(o.outChannel)) return [];
    const out: OutMessage[] = [];
    const of = new Map<number, number>();
    for (const v of voices) if (v.gate && v.pressure !== undefined) of.set(v.pitch, v.pressure);
    for (const [pitch, channel] of st.ringing) {
      const p = of.get(pitch);
      if (p === undefined || (st.lastPoly.get(pitch) ?? 0) === p) continue;
      st.lastPoly.set(pitch, p);
      out.push(st.message([0xa0 | channel, pitch, p]));
    }
    return out;
  }

  /** Forget what a CC row sent last, so its next update sends the value again (a controller must be sent to be learned). */
  forgetCc(cc: number): void {
    for (const id of this.route?.outIds ?? []) this.marks.add(id);
    for (const st of this.outStates) {
      st?.lastCc.delete(cc);
      st?.lastCcAt.delete(cc);
    }
  }

  /**
   * Release the sounding note (stop, panic, another route) and forget what the CC rows sent. A gate that is still high now (a module that holds a gate long, a key that is held) does not
   * start the note again at once: like on a new route, it stays silent until it has been low once.
   */
  releaseAll(): OutMessage[] {
    this.allMarked = true;
    for (const rt of this.runtimes.values()) rt.up();
    this.heldKnobs = {};
    this.invalidate();
    // what each MIDI out remembered goes with its notes
    const offs = this.outStates.flatMap((st) => (st ? this.stopSounding(st) : []));
    this.outStates = [];
    return offs;
  }
}

/** A short text for a message, for the status line and the monitor ("note on 60 C4", "cc 74 = 12"). */
export function describeMessage(bytes: ArrayLike<number>): string {
  if (bytes.length === 0) return "";
  const kind = bytes[0] & 0xf0;
  const ch = (bytes[0] & 0x0f) + 1;
  const d1 = bytes[1] ?? 0;
  const d2 = bytes[2] ?? 0;
  switch (kind) {
    // a note: its number and its name (60 C4, as the knobs and fields name notes)
    case 0x90: return d2 === 0 ? `note off ${d1} ${noteName(d1)} (ch ${ch})` : `note on ${d1} ${noteName(d1)} vel ${d2} (ch ${ch})`;
    case 0x80: return `note off ${d1} ${noteName(d1)} (ch ${ch})`;
    case 0xa0: return `poly pressure ${d1} = ${d2} (ch ${ch})`;
    case 0xb0: return `cc ${d1} = ${d2} (ch ${ch})`;
    case 0xc0: return `program ${d1} (ch ${ch})`;
    case 0xd0: return `channel pressure ${d1} (ch ${ch})`;
    case 0xe0: return `pitch bend ${(d2 << 7) | d1} (ch ${ch})`;
    default: return `0x${bytes[0].toString(16)}`;
  }
}
