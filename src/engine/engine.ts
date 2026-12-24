// The engine: what turns MIDI and time into MIDI for all Tracks, without the page (no DOM). It holds for each Track its chain and its live path, evaluates the Tracks from the top,
// delivers the messages that come in, answers a learn, and sends what the Tracks make to the ports. The page tells it what changed (the chains, the order of the Tracks,
// the commands of the modules) and reads what it shows from it (the views of the modules, the clock, the values for the probes). In the page it runs on the thread of the
// page; in the engine frame on a thread of its own, so a slow drawing of the page never holds up the MIDI.

import { isSysEx } from "../platform/sysex.ts";
import { LivePath, describeMessage, nextMoment, outputsOfRoute, sameSignal, type OutMessage } from "../platform/live.ts";
import type { LiveContext, LiveRoute, NodeCommand } from "../platform/live.ts";
import type { Signal } from "../platform/signal.ts";
import { Stream, handleOf } from "./stream.ts";
import { BusView, NO_BUSES, type BusReader, type BusSource } from "./buses.ts";
import { lateBusKey, liveRouteOf, wiringOf } from "../ui/strip.ts";
import { publishersFor } from "../ui/readers.ts";
import type { Chain } from "../ui/strip.ts";
import { isSysExDevice } from "../modules/types.ts";

/** Where the engine sends: a port by name; false when it could not (the port is not there). */
export interface EnginePorts {
  sendTo(port: string, bytes: number[]): boolean;
}

/** What the engine tells the page. */
export interface EngineEvents {
  /** a message went out of a Track to a port, or could not (`ok` false, `why` says why); `quiet`: not worth a light (a note-off for a note that is not on: the monitor only) */
  sent(track: string, port: string, bytes: number[], ok: boolean, why: string, quiet: boolean): void;
  /** a Track took a message in (its MIDI in light); `outs`: what it made of it at once */
  received(track: string, bytes: number[], outs: number[][], port: string): void;
  /** a learn was answered: the controller or the key (the message is not played) */
  learned(n: number): void;
  /** a fault in a Track (told once while it repeats) */
  error(track: string, text: string): void;
  /** a message of the clock or the transport was taken by a Clock module */
  clock(bytes: number[]): void;
  /** modules of this Track ran (a timed pass, or the 10 ms check after a press, an edit, a message): the page shows its displays now, in the page variant */
  evaluated?(track: string): void;
  sysexInput?(track: string, module: string, bytes: number[]): void;
  /** the time (ms) an evaluation of a Track took */
  cost?(track: string, ms: number): void;
}

/** What a Track is when it comes to the engine: its id, its chain and what it was doing (a reload, a project that is opened). */
export interface EngineTrack {
  /** what the engine knows the Track by: a rename or a move never changes it; the name is the chain's `track` (what it publishes is `name.slot`) */
  id: string;
  chain: Chain;
  /** what the modules keep over a reload, by module id; none given: a Track rebuilt under its name keeps what its modules have now */
  saves?: Record<string, unknown>;
  /** a Track the engine has keeps what its modules have now, even with `saves` given (the page adopts a project the engine plays, an undo rebuilds the Tracks); `saves` only for a Track it does not have */
  keep?: boolean;
}

interface Track {
  id: string;
  chain: Chain;
  path: LivePath;
  /** the route of the last message, to send what a changed route releases to the right port */
  lastRoute: LiveRoute | null;
  sent: number;
  /** what the cables of its modules to published names read (PASSES step 5, stage 1) */
  view: BusView;
  /** what it published that a Track reads late, as it was at the end of its turn in the last pass, and in this pass (an event of the last pass is read in this pass only) */
  held: Stream;
  nextHeld: Stream;
  /** the modules its path had run (`runs`) when the page was last told (`evaluated`): what ran between two timer steps (a press, an edit, a message) is shown at the next one */
  shownRuns: number;
}

/** What waits for a key or a controller: the Track whose MIDI in must answer, and which of its MIDI ins (none: any). */
interface Learn {
  track: string;
  kind: "cc" | "pitch";
  module?: string;
}

/** Schedule a one-shot engine wake-up and return its cancellation function. */
export type DeadlineScheduler = (run: () => void, delayMs: number) => () => void;

/** Wake-ups in a row that do not move the deadline on before the timer waits for the next tick (ms) at least (see scheduleWakeup). */
const WAKE_STALLS = 4;
const WAKE_FLOOR_MS = 10;

export const scheduleDeadline: DeadlineScheduler = (run, delayMs) => {
  const timer = setTimeout(run, Math.ceil(delayMs));
  return () => clearTimeout(timer);
};

export class Engine {
  private tracks: Track[] = [];
  /** the notes that are on at the output ports, as the ports have been told: `port|channel|pitch` */
  private readonly sysexResults = new WeakMap<number[], { sent: boolean; attempted: boolean; complete(error: string | null): void }>();
  private onWire = new Set<string>();
  /** the MIDI out (Track and place) whose system messages a port gets in this pass */
  private systemFrom = new Map<string, string>();
  private learnWait: Learn | null = null;
  private lastError = "";

  private ports: EnginePorts;
  private events: EngineEvents;
  private clock: () => number;
  private scheduler: DeadlineScheduler | undefined;
  private wakeup: { at: number; cancel?: () => void } | undefined;
  /** the deadline of the last wake-up that ran, and how many in a row left the next deadline at or before it (see scheduleWakeup) */
  private lastWake: number | undefined;
  private stalls = 0;
  /** the passes run (every Track, or one Track for an event of its own): what a test and `engine-play time` count */
  passes = 0;
  /** a value published late changed, or a late event was published, in the last pass: its readers above read it in the next pass (PASSES step 5, stage 3: the 10 ms check runs one) */
  private lateWaits = false;

  constructor(ports: EnginePorts, events: EngineEvents, clock: () => number = () => performance.now(),
    scheduler?: DeadlineScheduler) {
    this.ports = ports;
    this.events = events;
    this.clock = clock;
    this.scheduler = scheduler;
  }

  // --- the Tracks --------------------------------------------------------------------------------------------------

  private track(id: string): Track | undefined {
    return this.tracks.find((t) => t.id === id);
  }

  private make(data: EngineTrack): Track {
    const path = new LivePath(this.clock);
    if (data.saves) path.load(data.saves);
    const t: Track = { id: data.id, chain: data.chain, path, lastRoute: null, sent: 0, view: new BusView((key) => this.sourcesFor(t, key)), held: new Stream(), nextHeld: new Stream(), shownRuns: -1 };
    path.buses = t.view;
    return t;
  }

  /** All Tracks anew (a project is loaded): what sounds is ended first. */
  setTracks(list: readonly EngineTrack[]): void {
    for (const t of this.tracks) this.flush(t, liveRouteOf(t.chain), t.path.releaseAll());
    this.tracks = list.map((d) => this.make(this.carried(d)));
    this.rewire();
    this.scheduleWakeup();
  }

  /** A new Track at place `at`. */
  addTrack(data: EngineTrack, at: number): void {
    this.tracks.splice(Math.max(0, Math.min(this.tracks.length, at)), 0, this.make(data));
    this.rewire();
  }

  /** A Track is taken away: what it plays ends. */
  removeTrack(track: string): void {
    const t = this.track(track);
    if (!t) return;
    for (const o of t.path.releaseAll()) this.sendTrack(t, o);
    this.tracks = this.tracks.filter((x) => x !== t);
    this.rewire();
    this.scheduleWakeup();
  }

  /** The Tracks in this order (by id). */
  setOrder(ids: readonly string[]): void {
    this.tracks = ids.flatMap((n) => this.tracks.filter((t) => t.id === n));
    this.rewire();
    this.scheduleWakeup();
  }

  /** The Track starts over with the state of a file (import into a Track): what it plays ends, its live path is new. */
  resetTrack(data: EngineTrack): void {
    const t = this.track(data.id);
    if (!t) return;
    for (const o of t.path.releaseAll()) this.sendTrack(t, o);
    const fresh = this.make(this.carried(data));
    t.path = fresh.path;
    t.path.buses = t.view;
    t.chain = fresh.chain;
    this.rewire();
    this.scheduleWakeup();
  }

  /** The chain of a Track now (the page changed it); `evaluate`: the Track is evaluated at once (a CC row sends its value when its source changes: a knob was turned, the chain was edited). */
  setChain(track: string, chain: Chain, evaluate = false): void {
    const t = this.track(track);
    if (!t) return;
    // a module that is gone (or is another kind under the same id now) is forgotten by the live path: its runtime, its pending events, its history
    for (const m of t.chain.modules) {
      if (!chain.modules.some((next) => next.id === m.id && next.type === m.type)) t.path.forgetModule(m.id);
    }
    t.chain = chain;
    t.path.markAll();
    this.rewire();
    if (evaluate) this.frame(t);
    else this.scheduleWakeup();
  }

  // --- the commands of the modules -----------------------------------------------------------------------------------

  /** The button of a module is pressed. */
  press(track: string, id: string): void {
    const t = this.track(track);
    if (!t) return;
    t.path.press(id);
    this.frame(t);
  }

  /** A page's command to a module's node (a goto of a Head or a Sequencer, a Sequencer's queue, a module's own: an edit of the loops, a press of a Mix). `seq`: the page's number of
   * it, which the host confirms; the engine itself does not look at it. */
  nodeCommand(track: string, id: string, cmd: NodeCommand, _seq?: string): void {
    const t = this.track(track);
    if (!t) return;
    t.path.nodeCommand(id, cmd);
    this.frame(t);
  }

  /** The button of a module is held or let go by a source: the hand (the default), or a Crossfader whose leading scene has its push on. */
  hold(track: string, id: string, on: boolean, source = "hand"): void {
    const t = this.track(track);
    if (!t) return;
    t.path.hold(id, on, source);
    this.frame(t);
  }

  /** Send the value of a CC row again, even if it did not change (a device learns a controller from a message). */
  resend(track: string, cc: number): void {
    const t = this.track(track);
    if (!t) return;
    t.path.forgetCc(cc);
    this.frame(t);
  }

  /** A module starts over (initialize, a preset): what the live path kept of it is forgotten. */
  forgetModule(track: string, id: string): void {
    this.track(track)?.path.forgetModule(id);
    this.scheduleWakeup();
  }

  /** Every command of a module is in what `saves` gives: always here, the commands run at once (a proxy of an engine elsewhere waits for the answers). */
  tapesSettled(): boolean {
    return true;
  }

  /** Wait for a key or a controller of a MIDI in of this Track: of `module` when it is given, else of any (null: stop waiting). */
  learn(track: string | null, kind: "cc" | "pitch" | null, module?: string | null): void {
    this.learnWait = track && kind ? { track, kind, ...(module ? { module } : {}) } : null;
  }

  // --- what the page reads ----------------------------------------------------------------------------------------

  stageView(track: string, id: string): unknown {
    return this.track(track)?.path.stageView(id);
  }
  liveContext(track: string): LiveContext {
    return this.track(track)?.path.liveContext() ?? { buses: NO_BUSES, stream: new Stream() };
  }
  /** It counts up when what module `id` of the Track keeps changed: the host sends it again then. */
  savedRev(track: string, id: string): number {
    return this.track(track)?.path.savedRevOf(id) ?? 0;
  }
  /** Goes up when what the modules of a Track keep changed without an edit (a CC value came in): the page saves then. */
  keptRev(track: string): number {
    return this.track(track)?.path.keptRev ?? 0;
  }
  /** How often module `id` of the Track ran (PASSES step 6: the host builds its view again when this moved). */
  runsOf(track: string, id: string): number {
    return this.track(track)?.path.runsOf(id) ?? 0;
  }
  /** How many modules of the Track ran, all told (0 for a Track that is not there). */
  trackRuns(track: string): number {
    return this.track(track)?.path.runs ?? 0;
  }
  /** How many messages the Track sent. */
  sentCount(track: string): number {
    return this.track(track)?.sent ?? 0;
  }

  /** What is kept of the Track with the project (of these modules: all when `ids` is left out). */
  /** What the modules of a Track keep over a reload, by module id; the engine does not look inside. */
  saves(track: string, ids?: readonly string[]): Record<string, unknown> {
    return this.savesOf(this.track(track), ids) ?? {};
  }

  /** The data a Track is built with: what its modules have now when it is kept (`keep`, or no `saves` given) and the engine has it; else what it was given. */
  private carried(d: EngineTrack): EngineTrack {
    if (!d.keep && d.saves) return d;
    return { ...d, saves: this.savesOf(this.track(d.id)) ?? d.saves };
  }

  private savesOf(t: Track | undefined, ids?: readonly string[]): Record<string, unknown> | undefined {
    return t?.path.saves(ids);
  }

  /** Hand the modules of a Track what they kept. */
  load(track: string, saves: Record<string, unknown>): void {
    const t = this.track(track);
    t?.path.load(saves);
  }




  // --- time and messages -------------------------------------------------------------------------------------------

  /**
   * The check of the timer (every 10 ms, PASSES step 5, stage 3): a pass runs only when something waits — a module marked (a late leftover, a queued SysEx) or due by its time
   * (a wake-up the timer of the host ran late), or a late value its readers have not read yet. A quiet patch runs nothing.
   */
  tick(now: number): void {
    if (this.lateWaits || this.tracks.some((t) => t.path.pending(liveRouteOf(t.chain), now))) this.evaluateAll(now, true);
    // what ran since the last check and no pass showed (a press, an edit, a message: no pass may follow) is shown once
    for (const t of this.tracks) this.showRuns(t);
  }

  /** The page is told once that modules of Track `t` ran (it shows its displays): in a timed pass while its events are there, or at the next check. */
  private showRuns(t: Track): void {
    if (t.path.runs === t.shownRuns) return;
    t.shownRuns = t.path.runs;
    this.events.evaluated?.(t.id);
  }

  /** How many modules ran and how many were looked at, in all Tracks, since they were made (the measure of PASSES step 5, stage 2). */
  moduleRuns(): { runs: number; seen: number } {
    let runs = 0, seen = 0;
    for (const t of this.tracks) {
      runs += t.path.runs;
      seen += t.path.seen;
    }
    return { runs, seen };
  }

  /** Queue applications' SysEx at a module output. MIDI Out sends it only via a cable. */
  async queueModuleSysEx(id: string, module: string, messages: readonly number[][]): Promise<string | null> {
    const track = this.track(id);
    if (!track?.chain.modules.some((m) => m.id === module && isSysExDevice(m)) || !liveRouteOf(track.chain))
      return "The SysEx source module is unavailable";
    if (!Array.isArray(messages) || messages.length < 1 || messages.length > 64 || !messages.every(isSysEx))
      return "Invalid SysEx message";
    const packets = messages.map((bytes) => [...bytes]);
    if (!track.path.queueSysEx(module, packets)) return "The SysEx output queue is full";
    const results = await Promise.all(packets.map((bytes) => new Promise<string | null>((complete) => {
      const timer = setTimeout(() => {
        track.path.cancelSysEx(module, bytes);
        this.sysexResults.delete(bytes);
        complete("The engine did not process the SysEx output");
      }, 4000);
      this.sysexResults.set(bytes, { sent: false, attempted: false, complete: (error) => {
        clearTimeout(timer);
        this.sysexResults.delete(bytes);
        complete(error);
      } });
    })));
    return results.find((error) => error !== null) ?? null;
  }

  /** A message from an input port. */
  midi(bytes: number[], timeStamp: number, port: string): void {
    if (bytes[0] === 0xf0) {
      if (!isSysEx(bytes)) return;
      for (const t of this.tracks) {
        const route = liveRouteOf(t.chain);
        // (every MIDI in on that port gets it)
        let took = false;
        for (const l of route?.listens ?? []) if (l.device !== "" && l.device === port && t.path.queueMidiSysEx(l.id, port, [...bytes])) took = true;
        if (took) this.events.received(t.id, bytes, [], port);
      }
      return;
    }
    // a learn: the key or the controller of the MIDI in of that Track answers it, and is not played
    const w = this.learnWait;
    if (w && bytes[0] >= 0x80 && bytes[0] < 0xf0 && bytes.length >= 2) {
      const kind = bytes[0] & 0xf0;
      const t = this.track(w.track);
      const route = t ? liveRouteOf(t.chain) : null;
      const fits = (w.kind === "cc" && kind === 0xb0) || (w.kind === "pitch" && kind === 0x90 && bytes[2] > 0);
      if (fits && route?.listens?.some((l) => (!w.module || l.id === w.module) && l.device !== "" && l.device === port && (bytes[0] & 0x0f) + 1 === l.channel)) {
        this.learnWait = null;
        this.events.learned(bytes[1]);
        return;
      }
    }
    // a message on a port nobody listens to is nobody's: no evaluation (a device that sends a lot, a busy device's notes, would cost a whole step each); a listener on channel 0 (a Clock)
    // takes the system messages only
    const system = bytes[0] >= 0xf0;
    const listens = (r: LiveRoute | null): boolean => !!r?.listens?.some((l) => l.device !== "" && l.device === port && (system || l.channel !== 0));
    // a system message (the clock and the transport too) goes to every module that listens to this port, the Clocks and the MIDI ins; then all Tracks once,
    // from the top. Reset (FF) is given to nobody: forwarded, it would reset every synth behind
    if (system) {
      if (bytes[0] === 0xff) return;
      let took = false;
      for (const t of this.tracks) {
        const route = liveRouteOf(t.chain);
        if (route && listens(route)) {
          const outs = t.path.input(route, bytes, port, timeStamp);
          for (const o of outs) this.sendTrack(t, o);
          took = true;
        }
      }
      if (took) {
        this.evaluateAll(this.clock(), false);
        this.events.clock(bytes);
      }
      return;
    }
    if (!this.tracks.some((t) => listens(liveRouteOf(t.chain)))) return;
    // a message is an evaluation of all Tracks, once, from the top: the Track that listens to it takes it at its place in the order
    this.evaluateAll(this.clock(), false, (t, route) => {
      // a Track none of whose MIDI ins listens to this port takes nothing in
      if (route && !listens(route)) return [];
      const outs = t.path.input(route, bytes, port);
      t.lastRoute = route;
      if (route) this.events.received(t.id, bytes, outs, port);
      return outs;
    });
  }

  /** The notes that sound end (the note-offs of the pitches they began with). */
  releaseNotes(): void {
    for (const t of this.tracks) for (const o of t.path.releaseAll()) this.sendTrack(t, o);
    this.scheduleWakeup();
  }

  /** The panic button: the notes end, and to every MIDI out (once for each device and channel) a note-off for each of the 128 pitches, all notes off and all sound
   * off. The note-offs go out whether the engine knows the note or not: a synth that ignores all notes off (AUv3 in AUM) kept a note that a lost finger or the page
   * before a reload left on. */
  panic(): void {
    const outs = new Map<string, { dev: string; ch: number }>();
    for (const t of this.tracks) {
      const route = liveRouteOf(t.chain);
      for (const o of route ? outputsOfRoute(route) : []) if (o.outDevice) outs.set(`${o.outDevice}|${o.outChannel - 1}`, { dev: o.outDevice, ch: o.outChannel - 1 });
    }
    // what sounds ends; a note-off on a device and channel that gets all of them below is left to those
    for (const t of this.tracks) {
      for (const o of t.path.releaseAll()) {
        const dev = (o as OutMessage).device ?? (liveRouteOf(t.chain) ?? t.lastRoute)?.outDevice ?? "";
        const kind = o[0] & 0xf0;
        if ((kind === 0x80 || (kind === 0x90 && o[2] === 0)) && outs.has(`${dev}|${o[0] & 0x0f}`)) continue;
        if (dev) this.send(t, dev, o);
      }
    }
    for (const [key, { dev, ch }] of outs) {
      for (let n = 0; n < 128; n++) this.ports.sendTo(dev, [0x80 | ch, n, 0]);
      this.ports.sendTo(dev, [0xb0 | ch, 123, 0]);
      this.ports.sendTo(dev, [0xb0 | ch, 120, 0]);
      for (const k of [...this.onWire]) if (k.startsWith(`${key}|`)) this.onWire.delete(k);
    }
    this.scheduleWakeup();
  }

  /** The engine is being discarded by its host. */
  stopDeadlineWakeups(): void {
    this.scheduler = undefined;
    this.wakeup?.cancel?.();
    this.wakeup = undefined;
  }

  private scheduleWakeup(): void {
    if (!this.scheduler) return;
    // (the moment each module next needs a timed pass: a deadline, a `dueAfter`, a held CC value; and the step of those that move every step, which takes a moment of another
    // module, of any Track, that comes within a quarter step: PASSES step 5, stage 3)
    let at: number | undefined;
    let step: number | undefined;
    const min = (a: number | undefined, b: number | undefined): number | undefined => (a === undefined ? b : b === undefined ? a : Math.min(a, b));
    for (const track of this.tracks) {
      const route = liveRouteOf(track.chain);
      const due = route ? track.path.dueMoments(route) : { at: track.path.nextDeadline(null), step: undefined };
      at = min(at, due.at);
      step = min(step, due.step);
    }
    let earliest = nextMoment(at, step);
    // wake-ups that leave their deadline where it was: a few in a row are what two events due at the same moment need (a low pass between them); more mean a Track that fails before
    // its Delay delivers, so the event stays due: then the timer is armed again no sooner than the next tick, else it would run at once without end and evaluate every Track as fast
    // as the machine can
    if (earliest !== undefined && this.lastWake !== undefined && earliest <= this.lastWake) {
      this.stalls++;
      if (this.stalls > WAKE_STALLS) earliest = Math.max(earliest, this.clock() + WAKE_FLOOR_MS);
    } else this.stalls = 0;
    if (this.wakeup?.at === earliest) return;
    this.wakeup?.cancel?.();
    this.wakeup = undefined;
    if (earliest === undefined) return;
    const task: NonNullable<Engine["wakeup"]> = { at: earliest };
    this.wakeup = task;
    task.cancel = this.scheduler(() => {
      if (this.wakeup !== task) return;
      this.wakeup = undefined;
      const now = this.clock();
      if (now >= task.at) {
        this.lastWake = task.at;
        // (a timed pass: what moves by the time moves, at its moment)
        this.evaluateAll(now, true);
      }
      else this.scheduleWakeup();
    }, Math.max(0, earliest - this.clock()));
  }

  // --- inside ------------------------------------------------------------------------------------------------------

  private frame(t: Track): void {
    this.passes++;
    const route = liveRouteOf(t.chain);
    this.flush(t, route, t.path.frame(route, null, true));
    this.scheduleWakeup();
  }

  /** The Tracks, their order or a chain changed: every cable to a published name looks up again where it reads. */
  private rewire(): void {
    for (const t of this.tracks) t.view.reset();
  }

  /**
   * Where a cable of a module of `reader` to the published name `key` reads (PASSES step 5, stage 1), the first with a value: a name from the Tracks above, nearest first; a late
   * name (`lateBusKey`) from all Tracks, bottom first, the reader's own included, as the Track held it at the end of its turn in the last pass (its own modules may have written it
   * again before the reader); in a Track its Publish rows last first.
   */
  private sourcesFor(reader: Track, key: string): BusSource[] {
    // (the rule is shared with the page, which finds the Heads that play a published tape by it: src/ui/readers.ts)
    const late = key.startsWith(lateBusKey(""));
    return publishersFor(this.tracks.map((t) => t.chain), this.tracks.indexOf(reader), key).map((p) => {
      const t = this.tracks[p.track];
      return { from: late ? () => t.held : () => t.path.stream, h: handleOf(p.key) };
    });
  }

  /**
   * One evaluation of all Tracks: from the top, in each the modules from left to right, once. What a Track publishes reaches the Tracks below in the same pass. A message is handed
   * to the Track that listens to it at the moment that Track is evaluated (`deliver`). `timed`: the step of the timer (time passes); a message is an evaluation without time.
   */
  private evaluateAll(now: number, timed: boolean, deliver?: (t: Track, route: LiveRoute | null) => number[][]): void {
    this.passes++;
    // in this pass a port gets the system messages (clock, transport, `system`) of one MIDI out: the first that sends it some
    this.systemFrom.clear();
    const readers = new Set(this.tracks.flatMap((t) => [...wiringOf(t.chain).liveKeys().buses].filter((key) => key.startsWith(lateBusKey("")))));
    // what Tracks read late: what the last pass held is read in this one, this pass holds its own
    const incomingPackets = new Set<number[]>();
    for (const t of this.tracks) {
      [t.held, t.nextHeld] = [t.nextHeld, t.held];
      t.nextHeld.clearAll();
      for (const p of wiringOf(t.chain).publishes()) {
        const v = p.pulse ? t.held.read(handleOf(p.key)) : undefined;
        if (v && isSysEx(v)) incomingPackets.add(v as number[]);
      }
    }
    for (const t of this.tracks) {
      const started = this.events.cost ? this.clock() : 0;
      try {
        const route = liveRouteOf(t.chain);
        if (deliver) {
          const outs = deliver(t, route);
          if (outs.length > 0) this.flush(t, route, outs);
        }
        // (a pass runs only the modules a change reaches: PASSES step 5, stage 2; a timed pass leaves a Track with nothing to do alone, stage 3)
        if (deliver || !timed || !route || t.path.pending(route, now)) this.flush(t, route, route && timed ? t.path.tick(route, now) : t.path.frame(route, now));
        const ctx = t.path.liveContext();
        for (const input of route?.sysexInputs ?? []) {
          const packet = input.read(ctx);
          if (isSysEx(packet)) this.events.sysexInput?.(t.id, input.module, packet);
        }
        if (timed) this.showRuns(t);
        for (const source of wiringOf(t.chain).publishes()) {
          if (!source.late && !readers.has(lateBusKey(source.name))) continue;
          const value = ctx.stream?.read(handleOf(source.key));
          // (the original SysEx packet itself: its delivery acknowledges a queued request)
          if (value) t.nextHeld.publish(handleOf(source.key), source.pulse && isSysEx(value) ? value : [...value]);
        }
      } catch (e) {
        const text = `${t.chain.track}: ${e instanceof Error ? e.message : String(e)}`;
        if (text !== this.lastError) {
          this.lastError = text;
          this.events.error(t.id, text);
        }
      }
      this.events.cost?.(t.id, this.clock() - started);
    }
    // what was published late in this pass and its readers have not read: a changed value, an event (the 10 ms check runs a pass for it)
    this.lateWaits = this.tracks.some((t) => wiringOf(t.chain).publishes().some((p) => {
      const h = handleOf(p.key);
      const next = t.nextHeld.read(h);
      return p.pulse ? (next?.length ?? 0) > 0 : !sameSignal(next, t.held.read(h));
    }));
    // Snapshot before endFrame clears event outputs. A late event exists only in the next full pass.
    const deferred = new Set<number[]>();
    for (const t of this.tracks) {
      for (const p of wiringOf(t.chain).publishes()) {
        const v = p.pulse ? t.nextHeld.read(handleOf(p.key)) : undefined;
        if (v && isSysEx(v)) deferred.add(v as number[]);
      }
    }
    const completePacket = (bytes: number[]): void => {
      const result = this.sysexResults.get(bytes);
      if (result) result.complete(result.sent ? null : result.attempted
        ? "MIDI Out could not send the SysEx message" : "Connect the module's SysEx output to MIDI Out");
    };
    for (const bytes of incomingPackets) completePacket(bytes);
    for (const t of this.tracks) {
      if (timed) for (const bytes of t.path.emittedSysEx()) {
        const result = this.sysexResults.get(bytes);
        if (result && (result.sent || !deferred.has(bytes))) completePacket(bytes);
      }
      t.path.endFrame();
      // the late events of the last pass are over (the values stay until the next pass); the values are composed again without the events of this pass (what a cable reads
      // until the next pass)
      for (const p of wiringOf(t.chain).publishes()) if (p.pulse) t.held.clear(handleOf(p.key));
      t.path.liveContext();
    }
    this.scheduleWakeup();
  }

  /** Send what a Track's live path produced to the output of its MIDI out (the one the last route had, when the route just went away). */
  private flush(t: Track, route: LiveRoute | null, outs: number[][]): void {
    const dev = (route ?? t.lastRoute)?.outDevice ?? "";
    // (a message of a further MIDI out names its port)
    for (const out of outs as OutMessage[]) {
      const port = out.device ?? dev;
      if (out.system) {
        const from = `${this.tracks.indexOf(t)}|${out.from ?? 0}`;
        if ((this.systemFrom.get(port) ?? from) !== from) continue;
        this.systemFrom.set(port, from);
      }
      const sent = this.send(t, port, out);
      const result = out.sysexPacket && this.sysexResults.get(out.sysexPacket);
      if (result) { result.attempted = true; result.sent ||= sent; }
    }
    t.lastRoute = route;
  }

  private sendTrack(t: Track, bytes: number[]): void {
    const dev = (bytes as OutMessage).device ?? (liveRouteOf(t.chain) ?? t.lastRoute)?.outDevice ?? "";
    if (dev) this.send(t, dev, bytes);
  }

  /** Send one message. A note-off goes out only for a note that was sent, and a note-on counts as on only when it went out. */
  private send(t: Track, dev: string, bytes: number[]): boolean {
    const kind = bytes[0] & 0xf0;
    const noteKey = (kind === 0x90 || kind === 0x80) && bytes.length >= 3 ? `${dev}|${bytes[0] & 0x0f}|${bytes[1]}` : null;
    const isOff = kind === 0x80 || (kind === 0x90 && bytes[2] === 0);
    // a note that never went out cannot be ended (a note that was held back while the port was not there, a note of the page before a reload)
    if (noteKey !== null && isOff && !this.onWire.has(noteKey)) {
      this.events.sent(t.id, dev, bytes, false, "not sent: that note is not on", true);
      return false;
    }
    const ok = dev !== "" && this.ports.sendTo(dev, bytes);
    if (ok && noteKey !== null) {
      if (isOff) this.onWire.delete(noteKey);
      else this.onWire.add(noteKey);
    }
    if (ok) t.sent++;
    this.events.sent(t.id, dev, bytes, ok, ok ? `sent: ${describeMessage(bytes)}` : `${dev === "" ? "not sent: no output device chosen" : `not sent: ${dev} is not there`}: ${describeMessage(bytes)}`, false);
    return ok;
  }
}
