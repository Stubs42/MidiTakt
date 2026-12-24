// The engine as the rack page sees it when the engine runs elsewhere (its frame; later the server): the same methods as the engine itself. A command goes
// over the link as a message (they wait until the engine is ready); what the page reads is the copy the engine sends about 30 times a second. What the page saves with the project (Faders, loops, controllers) is in that copy from the moment
// the page hands a Track over, so a save never writes less than the page gave. (Web code.)

import { groupSaves } from "../ui/saves.ts";
import { withoutView } from "../ui/ownview.ts";
import { keepsLoops } from "../modules/turing/core.ts";
import type { EngineLoad } from "../engine/load.ts";
import type { Engine, EngineEvents, EngineTrack } from "../engine/engine.ts";
import type { EngineCall, EngineEvent, FromEngine, ToEngine, TrackState } from "../engine/protocol.ts";
import { apply } from "../engine/patch.ts";
import { Stream } from "../engine/stream.ts";
import { PendingSteps } from "./pendingsteps.ts";
import type { LiveContext, NodeCommand } from "../platform/live.ts";
import type { MixSaved, TuringSaved } from "../ui/project.ts";
import type { Chain } from "../ui/strip.ts";
import type { TuringCommand } from "./turingbridge.ts";
import type { PortInfo } from "./webmidi.ts";
import type { EngineLink } from "./enginelink.ts";
import { applyEach, diffProject } from "../engine/units.ts";
import type { ProjectCore, Seg, Unit } from "../engine/units.ts";
import type { Project } from "../ui/project.ts";

/** What of the MIDI ports the page uses: the ports there are, whether MIDI is there, and asking for it. */
export interface MidiPorts {
  readonly connected: boolean;
  readonly error: string;
  inputs(): PortInfo[];
  outputs(): PortInfo[];
  connect(): Promise<string | null>;
  enableSysEx?(): Promise<string | null>;
  recheck(): void;
  onPorts: (() => void) | null;
  onMessage: ((bytes: Uint8Array, timeStamp: number, portName: string) => void) | null;
  sendTo(port: string, bytes: number[]): boolean;
}

/** The methods of the engine the page uses. */
export type EngineApi = EngineApiBase & {
  /** what the modules of a Track keep: at once from the engine in the page, by a request from one elsewhere */
  saves(name: string, ids?: readonly string[]): Record<string, unknown> | Promise<Record<string, unknown>>;
  /** the page's copy of the loops and of the banks of the Mixes where the engine is elsewhere (the host groups them); the engine in the page has none: the page groups its `saves` */
  saved?(name: string, ids?: readonly string[]): { turings: Record<string, TuringSaved>; mixes?: Record<string, MixSaved> };
};
type EngineApiBase = Pick<Engine, EngineCall | "setTracks" | "addTrack" | "removeTrack" | "setOrder" | "setChain" | "stageView" | "liveContext" | "keptRev" | "sentCount" | "tick" | "midi" | "queueModuleSysEx" | "tapesSettled">;

/** What the page is told besides the engine events: a message that came in (for the monitor). */
export interface ProxyEvents extends EngineEvents {
  incoming(bytes: number[], at: number, port: string): void;
  /** a state came: the page shows it (the displays of every Track) */
  shown(): void;
  /** the frame is ready */
  ready(): void;
  /** the project the engine's host keeps (V1.3): the page shows it instead of its own (it came first, or again after a gap, a refusal, another screen's open) */
  /** `opened`: another project was opened since the last one this page had (not a reconnect, not a resync) */
  project?(text: string, opened?: boolean): void;
  /** what another screen changed: units to apply to what the page shows (none on a path this page still waits for) */
  remote?(units: Unit[]): void;
  /** what the one history in the host can do, and what it did */
  history?(state: Extract<FromEngine, { t: "history" }>): void;
  /** an edit of this page the host refused, and why (the page takes the whole project next) */
  refused?(why: string): void;
  /** how many screens are connected to the engine's server */
  screens?(n: number): void;
  /** how busy the engine is, once a second */
  load?(load: EngineLoad): void;
  /** the connection to the engine went away or came back (the page takes no edits meanwhile) */
  connection?(up: boolean): void;
  /** every command on the loops is confirmed by the engine: the copy of the loops is the engine's */
  settled?(): void;
  /** what the server sends for the remote devices this screen plays, and the answers to its pings */
  remoteMidi?(msg: Extract<FromEngine, { t: "remote-out" | "clock-pong" }>): void;
}

/** The page's copy of the loops and the banks (for their display and their undo); what is saved the page asks for (`saves`). */
interface Saved {
  turings: Record<string, TuringSaved>;
  mixes: Record<string, MixSaved>;
}

export class EngineProxy implements EngineApi {
  private link: EngineLink;
  private isReady = false;
  /** while the page takes over the project of the server: nothing goes to the engine (it plays that project already); what is kept for saving is kept */
  private muted = false;
  private queue: ToEngine[] = [];
  private tracks: Record<string, TrackState> = {};
  /** the context of each state of a Track the engine sent */
  private contexts = new WeakMap<TrackState["ctx"], LiveContext>();
  private savedOf = new Map<string, Saved>();
  /** what the engine sent last, whole: the patches apply to it (`tracks` is it too, with what the page changed at once: a rename, a removed Track, new Tracks) */
  private base: Record<string, TrackState> = {};
  /** the rev of the copy (patches go on from it; null: no state yet), and whether the page asked for the whole state and waits for it */
  private rev: number | null = null;
  private resyncing = false;
  /** the steps this page drew that the engine has not done yet: drawn over its views */
  private pending = new PendingSteps();
  /** the frame counts its time from another moment: what to add to a time of the frame to have it in the time of the page */
  private shift = 0;
  private sysexRequests = new Map<string, (error: string | null) => void>();
  private savesRequests = new Map<string, (saves: Record<string, unknown>) => void>();
  private savesFails = new Map<string, () => void>();
  /** the commands on the loops that the engine has not confirmed yet, by number; the numbers start with this page's own mark (other screens get the answers too) */
  private unconfirmed = new Set<string>();
  private readonly mark = `${Math.random().toString(36).slice(2, 8)}-`;
  private seq = 0;
  private events: ProxyEvents;
  private portList: { inputs: PortInfo[]; outputs: PortInfo[]; connected: boolean; error: string } = { inputs: [], outputs: [], connected: false, error: "" };

  // --- edits: what the page changed goes as units, compared once a tick with the project as it was sent last
  /** who this page is: in every edit it sends */
  /** who this page is to the engine: the tab, kept across reloads; none given: one of its own */
  readonly screen: string;
  /** the project as the page has it now */
  private source: (() => ProjectCore) | null = null;
  /** the chains given by `setChain` since the last edit: what is sent, also when the page shows them a moment later (a preset: the chain, then what it keeps) */
  private givenChains = new Map<string, Chain>();
  /** the project as this page sent it last (the host's, with this page's edits that wait for their answer); null: none yet */
  private sentCore: ProjectCore | null = null;
  /** the units of each edit of this page that the host has not answered yet, by its number */
  private waiting = new Map<number, Unit[]>();
  private editSeq = 0;
  /** the number of the last edit or open of the host this page took (null: none yet), and whether it asked for the whole project and waits for it */
  private lastRev: number | null = null;
  private wholeAsked = false;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private evaluateIds = new Set<string>();
  /** whether what the page changes now is a user's step of the history (the page switches it off while a cable or a morph writes), and whether the edit waiting to go is one */
  private mode = false;
  private flushStep: boolean | null = null;
  /** the baseline of the project this page took last (its edits carry it), whether the link to the engine is away, and whether the engine was ready once */
  private baseline: number | undefined;
  private lost = false;
  private everReady = false;
  private addedSaves = new Map<string, Record<string, unknown>>();

  /** The ports as the frame sees them (the page never sends: the frame does). */
  readonly ports: MidiPorts;

  constructor(link: EngineLink, events: ProxyEvents, screen?: string) {
    this.screen = screen ?? Math.random().toString(36).slice(2, 10);
    this.events = events;
    this.link = link;
    link.onMessage = (msg) => this.receive(msg);
    link.onConnection = (up) => {
      if (!up) this.linkLost();
    };
    const self = this;
    this.ports = {
      get connected() { return self.portList.connected; },
      get error() { return self.portList.error; },
      inputs: () => this.portList.inputs,
      outputs: () => this.portList.outputs,
      connect: async () => {
        this.post({ t: "connect" });
        return null;
      },
      recheck: () => undefined,
      onPorts: null,
      onMessage: null,
      sendTo: () => false,
    };
  }

  get ready(): boolean {
    return this.isReady;
  }

  /** false while the link to the engine is away */
  get connected(): boolean {
    return !this.lost;
  }

  /** the engine was ready once: a project that comes now is the one that plays after a lost connection, shown over what the page has */
  get wasReady(): boolean {
    return this.everReady;
  }

  /** The link is away: what waits for the engine is dropped (nothing typed offline goes later), what asks it is answered at once, and nothing goes until it is ready again. */
  private linkLost(): void {
    if (this.lost) return;
    this.lost = true;
    this.isReady = false;
    this.queue = [];
    this.waiting.clear();
    if (this.flushTimer !== null) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    this.flushStep = null;
    this.evaluateIds.clear();
    this.givenChains.clear();
    this.addedSaves.clear();
    this.wholeAsked = false;
    this.pending.clear();
    this.rev = null;
    this.resyncing = false;
    for (const fail of [...this.savesFails.values()]) fail();
    for (const complete of [...this.sysexRequests.values()]) complete("no connection to the engine");
    if (this.unconfirmed.size > 0) {
      this.unconfirmed.clear();
      this.events.settled?.();
    }
    this.events.connection?.(false);
  }

  /** End the link (the page goes on with an engine of its own). */
  dispose(): void {
    this.link.close();
    for (const complete of this.sysexRequests.values()) complete("Engine connection closed");
  }

  /** Run `fn` with nothing going to the engine (the page builds what the engine plays already). */
  quietly(fn: () => void): void {
    this.muted = true;
    try {
      fn();
    } finally {
      this.muted = false;
    }
  }

  /** Where the page's project is read as it is now (to compare). */
  setSource(current: () => ProjectCore): void {
    this.source = current;
  }

  /** The engine is in the server (it plays on when this page goes; each screen keeps its own view) or in a frame of this page (it goes with it). */
  setServer(on: boolean): void {
    this.server = on;
    this.setLocalView(on);
  }
  private server = false;
  /** This page goes away (a reload, a closed tab): an engine in a frame goes with it, its notes end; an engine in the server plays on, nothing is sent (a reload had ended its
   *  notes, reset every MIDI out and let go of every module: heard as the patch reset). */
  pageGoes(): void {
    if (!this.server) this.releaseNotes();
  }

  /** With the engine in the server each screen keeps its own view (folds, slots hidden or shown): it is left out of what is compared and sent. */
  setLocalView(on: boolean): void {
    this.localView = on;
    if (this.sentCore) this.sentCore = this.core(this.sentCore);
  }
  private localView = false;
  /** whether this screen's view is its own (the engine in the server) */
  get viewIsLocal(): boolean {
    return this.localView;
  }
  private core(c: ProjectCore): ProjectCore {
    return this.localView ? withoutView(c) : c;
  }

  /** The page's project now, with the chains given by `setChain` that it does not show yet. */
  private now(): ProjectCore {
    const now = this.source!();
    if (this.givenChains.size === 0) return this.core(now);
    return this.core({ ...now, tracks: now.tracks.map((t) => (this.givenChains.has(t.id) ? { ...t, chain: this.givenChains.get(t.id)! } : t)) });
  }

  /** Whether what the page changes from now on is a user's step; what changed before goes first, so a step and a quiet change are never one edit. */
  stepMode(on: boolean): void {
    if (on !== this.mode && this.flushTimer !== null) this.flush();
    this.mode = on;
  }

  /** The page changed its project: compared and sent within a tick (`evaluate`: this Track is evaluated at once by the engine; `step`: a step of the history or not, else as the mode says). */
  changed(evaluate?: string, step?: boolean): void {
    if (this.muted || this.lost) return;
    const s = step ?? this.mode;
    if (this.flushTimer !== null && this.flushStep !== null && this.flushStep !== s) this.flush();
    this.flushStep = s;
    if (evaluate !== undefined) this.evaluateIds.add(evaluate);
    if (this.flushTimer === null) this.flushTimer = setTimeout(() => this.flush(), 10);
  }

  /** What changed since the project was sent last, as one edit (nothing changed: nothing goes). */
  private flush(): void {
    if (this.flushTimer !== null) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    const step = this.flushStep ?? this.mode;
    this.flushStep = null;
    // (while the whole project is asked for, nothing goes: the answer would not have it, and this page takes the answer)
    if (this.wholeAsked) return;
    if (this.muted || !this.source || !this.sentCore) {
      this.evaluateIds.clear();
      return;
    }
    const now = this.now();
    this.givenChains.clear();
    const units = diffProject(this.sentCore, now);
    // (a Track is evaluated again only if the edit changes it: the engine has its chain as it is, a pass would only cost (a reload's redraw had every Track planned again, audible))
    const touched = trackKeys(units);
    const evaluate = [...this.evaluateIds].filter((id) => touched === "all" || touched.has(id));
    this.evaluateIds.clear();
    if (units.length === 0 && evaluate.length === 0) return;
    // (a Track added carries what its modules keep: a duplicate, an imported Track)
    const withSaves = units.map((u) => {
      const k = u.at.length === 2 && u.at[0] === "tracks" ? (u.at[1] as { k?: string }).k : undefined;
      const saves = k !== undefined ? this.addedSaves.get(k) : undefined;
      return saves && "set" in u && !("was" in u) ? { ...u, set: { ...(u.set as object), saves } } : u;
    });
    this.addedSaves.clear();
    const seq = ++this.editSeq;
    this.waiting.set(seq, units);
    this.sentCore = now;
    this.send({ t: "edit", screen: this.screen, seq, units: withSaves, ...(evaluate.length ? { evaluate } : {}), ...(step ? {} : { quiet: true as const }), ...(this.baseline !== undefined ? { base: this.baseline } : {}) });
  }

  /** Whether two paths meet: one is the other or lies within it. */
  private static meet(a: readonly Seg[], b: readonly Seg[]): boolean {
    const n = Math.min(a.length, b.length);
    for (let i = 0; i < n; i++) {
      const x = a[i], y = b[i];
      if (typeof x === "object" ? typeof y !== "object" || x.k !== y.k : x !== y) return false;
    }
    return true;
  }

  private askWhole(): void {
    if (this.wholeAsked) return;
    this.wholeAsked = true;
    this.send({ t: "whole" });
  }

  /** Whether path `a` is `b` or lies above it. */
  private static covers(a: readonly Seg[], b: readonly Seg[]): boolean {
    return a.length <= b.length && EngineProxy.meet(a, b);
  }

  /**
   * Another screen's units as this page takes them, while its own edits wait for their answer (the host applies those after the other's): a unit under a value this page set is
   * dropped (this page's value comes over it); the steps of a table this page set are left out of it; an order this page set wins; any other unit is applied, followed by this page's
   * own units under it again (a Track moved by another screen keeps the knob this page drags).
   */
  private filterRemote(units: readonly Unit[]): Unit[] {
    const mine = [...this.waiting.values()].flat();
    const out: Unit[] = [];
    for (const u of units) {
      if (mine.some((m) => !("order" in m) && !("cells" in m) && EngineProxy.covers(m.at, u.at))) continue;
      if ("order" in u && mine.some((m) => "order" in m && EngineProxy.covers(m.at, u.at) && EngineProxy.covers(u.at, m.at))) continue;
      let take: Unit = u;
      if ("cells" in u) {
        const own = new Set(mine.filter((m): m is Extract<Unit, { cells: unknown }> => "cells" in m && EngineProxy.covers(m.at, u.at) && EngineProxy.covers(u.at, m.at)).flatMap((m) => m.cells.map((c) => c[0])));
        const cells = u.cells.filter((c) => !own.has(c[0]));
        if (cells.length === 0) continue;
        take = { at: u.at, cells };
      }
      out.push(take);
      for (const m of mine) if (m.at.length > u.at.length && EngineProxy.covers(u.at, m.at)) out.push(m);
    }
    return out;
  }

  /** An edit the host applied. */
  private edited(msg: Extract<FromEngine, { t: "edited" }>): void {
    // (what this page changed and did not send yet goes first: it is then one of its edits that wait, and the other screen's unit on its path is not applied over it)
    if (this.flushTimer !== null && msg.screen !== this.screen) this.flush();
    if (msg.screen === this.screen) this.waiting.delete(msg.seq);
    if (this.wholeAsked || this.lastRev === null) return;
    if (msg.rev !== this.lastRev + 1) {
      this.askWhole();
      return;
    }
    this.lastRev = msg.rev;
    if (msg.screen === this.screen) return;
    const units = this.filterRemote(msg.units);
    if (units.length === 0 || !this.sentCore) return;
    // (the host's own undo, redo or recall may carry the file's view: this screen's view is not compared)
    this.sentCore = this.core(applyEach(this.sentCore, units));
    this.events.remote?.(units);
  }

  /** a message of this screen's remote devices (what its inputs play, what it plays, its pings): queued until the engine is ready, dropped while the link is lost */
  remoteSend(msg: Extract<ToEngine, { t: "remote-in" | "remote-plays" | "clock-ping" }>): void {
    this.send(msg);
  }

  /** The link, as it is (queued until the engine is ready). */
  private send(msg: ToEngine): void {
    if (this.lost) return;
    if (!this.isReady) {
      this.queue.push(msg);
      return;
    }
    this.link.send(msg);
  }

  private post(msg: ToEngine): void {
    if (this.muted || this.lost) return;
    // (what the page changed goes before what it asks next: a load into a Track it just added finds it)
    if (this.flushTimer !== null) this.flush();
    if (!this.isReady) {
      this.queue.push(msg);
      return;
    }
    this.link.send(msg);
  }

  private call(m: EngineCall, ...a: unknown[]): void {
    this.post({ t: "call", m, a, screen: this.screen });
  }

  /** A call that changes what the modules keep: a step of the history when the user made it. */
  private stepCall(step: boolean, m: EngineCall, ...a: unknown[]): void {
    this.post({ t: "call", m, a, screen: this.screen, ...(step ? { step: true as const } : {}) });
  }

  /** The screen's step of the history ends now (a palette choice, a discrete edit): what changed goes first. */
  /** Whether this screen's Monitor is open: the engine sends it the MIDI that goes out and comes in only then; told again to an engine that is back. */
  watch(monitor: boolean): void {
    this.monitorOpen = monitor;
    this.send({ t: "watch", monitor });
  }
  private monitorOpen = false;

  endStep(): void {
    this.post({ t: "stepEnd", screen: this.screen });
  }

  /** Ask the one history: what changed goes first, so an undo takes it back too. */
  history(kind: "undo" | "redo" | "snapshot" | "recall"): void {
    this.post({ t: kind, screen: this.screen });
  }

  queueModuleSysEx(track: string, module: string, messages: number[][]): Promise<string | null> {
    const id = `${performance.timeOrigin}-${performance.now()}-${Math.random()}`;
    return new Promise((resolve) => {
      const complete = (error: string | null): void => {
        clearTimeout(timer);
        this.sysexRequests.delete(id);
        resolve(error);
      };
      const timer = setTimeout(() => complete("The engine did not answer the SysEx request"), 5000);
      this.sysexRequests.set(id, complete);
      this.post({ t: "sysex", id, track, module, messages });
    });
  }

  private receive(msg: FromEngine): void {
    if (msg.t === "commandDone") {
      // (only the commands on the loops have a number: what the module keeps is its loops)
      const saved = this.savedOf.get(msg.track);
      if (saved && msg.kept) this.savedOf.set(msg.track, { ...saved, turings: { ...saved.turings, [msg.id]: msg.kept as TuringSaved } });
      if (this.unconfirmed.delete(msg.seq) && this.unconfirmed.size === 0) this.events.settled?.();
    } else if (msg.t === "ready") {
      // (a new link: what was on its way is lost, nothing is waited for)
      this.pending.clear();
      this.rev = null;
      this.resyncing = false;
      if (this.unconfirmed.size > 0) {
        this.unconfirmed.clear();
        this.events.settled?.();
      }
      this.isReady = true;
      this.everReady = true;
      const back = this.lost;
      this.lost = false;
      this.shift = msg.timeOrigin - performance.timeOrigin;
      for (const q of this.queue.splice(0)) this.link.send(q);
      // (an engine that is back, or new, knows nothing of this screen's Monitor)
      if (this.monitorOpen && back) this.link.send({ t: "watch", monitor: true });
      this.events.ready();
      if (back) this.events.connection?.(true);
    } else if (msg.t === "ports") {
      this.portList = { inputs: msg.inputs, outputs: msg.outputs, connected: msg.connected, error: msg.error };
      this.ports.onPorts?.();
    } else if (msg.t === "project") {
      this.wholeAsked = false;
      this.lastRev = msg.rev;
      // (a project opened since the one this page had: every screen starts with its view; a server that is back after a restart plays the project it kept, its base
      // counted anew: not opened)
      const opened = this.baseline !== undefined && msg.base !== this.baseline && !this.lost;
      this.baseline = msg.base;
      // (the answer to this page's own open: it has that project)
      if (msg.screen === this.screen) return;
      // the project that plays: what the page would have given the engine of its own is dropped, and it shows this one; its edits that wait are answered by it
      this.queue = this.queue.filter((q) => q.t !== "call" && q.t !== "edit" && q.t !== "open");
      this.waiting.clear();
      if (this.flushTimer !== null) clearTimeout(this.flushTimer);
      this.flushTimer = null;
      this.givenChains.clear();
      this.events.project?.(msg.text, opened);
      this.sentCore = this.source ? this.core(this.source()) : null;
    } else if (msg.t === "edited") this.edited(msg);
    else if (msg.t === "refused") {
      if (msg.screen !== this.screen) return;
      this.waiting.delete(msg.seq);
      this.events.refused?.(msg.why);
      this.askWhole();
    } else if (msg.t === "sysex-result") this.sysexRequests.get(msg.id)?.(msg.error);
    else if (msg.t === "saves-result") this.savesRequests.get(msg.id)?.(msg.saves);
    else if (msg.t === "screens") this.events.screens?.(msg.n);
    else if (msg.t === "remote-out" || msg.t === "clock-pong") this.events.remoteMidi?.(msg);
    else if (msg.t === "history") this.events.history?.(msg);
    else if (msg.t === "load") this.events.load?.(msg);
    else if (msg.t === "learned") {
      // (a learn answers the screen that asked)
      if (msg.screen === undefined || msg.screen === this.screen) this.events.learned(msg.n);
    }
    else if (msg.t === "error") this.events.error(msg.track, msg.text);
    else if (msg.t === "state") {
      // the whole state (a page that came, or after a gap): the copy is it
      this.rev = msg.rev;
      this.resyncing = false;
      this.base = msg.tracks;
      this.take(msg.tracks, msg.done, msg.events);
    } else if (msg.t === "patch") {
      if (this.resyncing || this.rev === null || (msg.rev !== this.rev && msg.rev !== this.rev + 1)) {
        // a patch missed (or none before it): the whole state is asked for once; until it comes the copy stays, but what was done and what happened are taken (the state has them)
        if (!this.resyncing) {
          this.resyncing = true;
          this.link.send({ t: "resync" });
        }
        this.pending.done(msg.done);
        this.emit(msg.events);
        return;
      }
      this.rev = msg.rev;
      // (every message shows the engine's state, as a full state did: what the page changed at once in its copy lasts until the engine has done those calls; the engine's
      // state may not change at all, a project given again)
      const tracks = msg.tracks ? (this.base = apply(this.base, msg.tracks)) : this.base;
      this.take(tracks, msg.done, msg.events);
    }
  }

  /** The engine's state as the copy (from a state or a patch), the commands it did, and what happened; then the page shows it. */
  private take(tracks: Record<string, TrackState>, done: readonly string[], events: readonly EngineEvent[]): void {
    const changed = tracks !== this.tracks;
    this.tracks = tracks;
    if (changed) {
      for (const [name, t] of Object.entries(tracks)) {
        const was = this.savedOf.get(name);
        this.savedOf.set(name, { turings: t.saved.turings ?? was?.turings ?? {}, mixes: t.saved.mixes ?? was?.mixes ?? {} });
      }
    }
    this.pending.done(done);
    this.emit(events);
    this.events.shown();
  }

  private emit(events: readonly EngineEvent[]): void {
    for (const e of events) {
      if (e.e === "sent") this.events.sent(e.track, e.port, e.bytes, e.ok, e.why, e.quiet);
      else if (e.e === "in") this.events.incoming(e.bytes, e.at + this.shift, e.port);
      else if (e.e === "received") this.events.received(e.track, e.bytes, e.outs, "");
      else if (e.e === "sysex-input") this.events.sysexInput?.(e.track, e.module, e.bytes);
      else if (e.e === "clock") this.events.clock(e.bytes);
    }
  }

  // --- commands: to the frame -----------------------------------------------------------------------------------

  /** the chain of each Track, to sort what the engine keeps of its modules by their kind (`groupSaves`) */
  private chainOf = new Map<string, Chain>();
  private seed(t: EngineTrack): void {
    this.chainOf.set(t.id, t.chain);
    // (a Track given no data keeps what its modules have: the engine carries it over, the copy here stays)
    if ((t.saves && !t.keep) || !this.savedOf.has(t.id)) {
      const g = groupSaves(t.chain, t.saves ?? {});
      this.savedOf.set(t.id, { turings: g.turings, mixes: g.mixes });
    }
  }
  setTracks(list: readonly EngineTrack[]): void {
    this.savedOf.clear();
    // (the Tracks the engine has already are shown as it sent them until its next message: a reorder on another screen, the same project again)
    this.tracks = Object.fromEntries(list.filter((t) => this.base[t.id]).map((t) => [t.id, this.base[t.id]]));
    for (const t of list) this.seed(t);
    // (the Tracks built again, the engine has them: an undo, another screen's project: compared as any change; else a project opened, or the page's first project (the host has none
    // of its own: the frame, a server without a file; a server with one answers with it, which drops this open): it replaces the project for every screen)
    if (list.some((t) => t.keep) && this.sentCore) {
      this.changed();
      return;
    }
    if (this.muted || !this.source) return;
    if (this.flushTimer !== null) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    this.flushStep = null;
    this.evaluateIds.clear();
    this.addedSaves.clear();
    this.waiting.clear();
    this.givenChains.clear();
    // (the project goes whole, with the view the file has: every screen starts with it; what is compared from now on is without it)
    const whole = this.source();
    this.sentCore = this.core(whole);
    // (with what the Tracks were given to keep: a file's own, not what the page kept of the project before)
    const saves = new Map(list.map((t) => [t.id, t.saves]));
    const { tracks, ...rest } = whole;
    const project: Project = { ...rest, strips: tracks.map((t) => ({ ...t, ...(saves.get(t.id) && Object.keys(saves.get(t.id)!).length ? { saves: saves.get(t.id) } : {}) })) };
    this.send({ t: "open", screen: this.screen, seq: ++this.editSeq, project });
  }
  addTrack(data: EngineTrack, _at: number): void {
    this.seed(data);
    if (data.saves) this.addedSaves.set(data.id, data.saves);
    this.changed();
  }
  removeTrack(id: string): void {
    this.savedOf.delete(id);
    this.chainOf.delete(id);
    // (a copy: the engine's state, which the patches apply to, stays as it sent it)
    const { [id]: _gone, ...rest } = this.tracks;
    this.tracks = rest;
    this.changed();
  }
  setOrder(_ids: readonly string[]): void {
    this.changed();
  }
  resetTrack(data: EngineTrack): void {
    this.seed(data);
    this.stepCall(this.mode, "resetTrack", data);
  }
  setChain(name: string, chain: Chain, evaluate = false): void {
    this.chainOf.set(name, chain);
    this.givenChains.set(name, chain);
    this.changed(evaluate ? name : undefined);
  }
  load(name: string, saves: Record<string, unknown>): void {
    const s = groupSaves(this.chainOf.get(name), saves);
    const was = this.savedOf.get(name) ?? { turings: {}, mixes: {} };
    this.savedOf.set(name, { turings: { ...was.turings, ...s.turings }, mixes: { ...was.mixes, ...s.mixes } });
    this.stepCall(this.mode, "load", name, saves);
  }
  press(name: string, id: string): void {
    this.call("press", name, id);
  }
  /** A user's edit of what a module keeps (a step drawn, a randomize, a store): a step of the history in the host. */
  editCommand(name: string, id: string, cmd: NodeCommand): void {
    this.command(name, id, cmd, true);
  }
  nodeCommand(name: string, id: string, cmd: NodeCommand): void {
    this.command(name, id, cmd, false);
  }
  private command(name: string, id: string, cmd: NodeCommand, step: boolean): void {
    // an edit of the loops of a module: the engine does it and confirms it with what the module keeps: the copy takes it then; the page never does a command itself
    const m = this.chainOf.get(name)?.modules.find((x) => x.id === id);
    const own = cmd.op === "own" ? (cmd.cmd as TuringCommand | { op: "hold" }) : null;
    if (!own || own.op === "hold" || !m || !keepsLoops(m)) {
      this.stepCall(step, "nodeCommand", name, id, cmd);
      return;
    }
    if (this.muted) return;
    const seq = `${this.mark}${++this.seq}`;
    this.unconfirmed.add(seq);
    this.pending.add(seq, name, id, own);
    this.stepCall(step, "nodeCommand", name, id, cmd, seq);
  }
  hold(name: string, id: string, on: boolean, source = "hand"): void {
    this.call("hold", name, id, on, source);
  }
  resend(name: string, cc: number): void {
    this.call("resend", name, cc);
  }
  forgetModule(name: string, id: string): void {
    this.stepCall(this.mode, "forgetModule", name, id);
  }
  /** Every command on the loops is confirmed: the copy of the loops is what the engine has. */
  tapesSettled(): boolean {
    return this.unconfirmed.size === 0;
  }
  learn(name: string | null, kind: "cc" | "pitch" | null): void {
    this.call("learn", name, kind);
  }
  releaseNotes(): void {
    this.call("releaseNotes");
  }
  panic(): void {
    this.call("panic");
  }
  /** the frame has its own timer and its own MIDI: nothing to do */
  tick(): void {}
  midi(): void {}

  // --- reads: the copy -------------------------------------------------------------------------------------------

  stageView(name: string, id: string): unknown {
    // (the steps drawn here that the engine has not done yet over its view)
    return this.pending.over(name, id, this.tracks[name]?.views[id]);
  }
  liveContext(name: string): LiveContext {
    const wire = this.tracks[name]?.ctx;
    if (!wire) return { stream: new Stream(), buses: new Stream() };
    // (made once for each state the engine sent: the page reads it many times between two states)
    let ctx = this.contexts.get(wire);
    if (!ctx) this.contexts.set(wire, (ctx = { stream: Stream.from(wire.values), buses: Stream.from(wire.buses), ...(wire.heldKnobs ? { heldKnobs: wire.heldKnobs } : {}) }));
    return { ...ctx };
  }
  keptRev(name: string): number {
    return this.tracks[name]?.keptRev ?? 0;
  }
  sentCount(name: string): number {
    return this.tracks[name]?.sent ?? 0;
  }
  saved(name: string, ids?: readonly string[]): Saved {
    const s = this.savedOf.get(name) ?? { turings: {}, mixes: {} };
    if (!ids) return s;
    const pick = <T>(r: Record<string, T>): Record<string, T> => Object.fromEntries(Object.entries(r).filter(([k]) => ids.includes(k)));
    return { turings: pick(s.turings), mixes: pick(s.mixes) };
  }

  /** What the modules of a Track keep: asked of the engine, answered in the order of the messages. No answer within 5 s fails: an empty answer would be taken for "nothing kept". */
  saves(name: string, ids?: readonly string[]): Promise<Record<string, unknown>> {
    const id = `${performance.timeOrigin}-${performance.now()}-${Math.random()}`;
    // (no connection: the page goes on with what it last heard, at once)
    if (this.lost) return Promise.reject(new Error("no connection to the engine"));
    return new Promise((resolve, reject) => {
      const done = (): void => {
        clearTimeout(timer);
        this.savesRequests.delete(id);
        this.savesFails.delete(id);
      };
      const timer = setTimeout(() => {
        done();
        reject(new Error("the engine did not say what its modules keep"));
      }, 5000);
      this.savesFails.set(id, () => {
        done();
        reject(new Error("no connection to the engine"));
      });
      this.savesRequests.set(id, (saves) => {
        done();
        resolve(saves);
      });
      this.post({ t: "saves", id, track: name, ...(ids ? { ids: [...ids] } : {}) });
    });
  }
}

/** The Tracks an edit's units change, by id ("all": a unit at the list of Tracks itself). */
function trackKeys(units: readonly Unit[]): Set<string> | "all" {
  const keys = new Set<string>();
  for (const u of units) {
    if (u.at[0] !== "tracks") continue;
    const k = (u.at[1] as { k?: string } | undefined)?.k;
    if (k === undefined) return "all";
    keys.add(k);
  }
  return keys;
}
