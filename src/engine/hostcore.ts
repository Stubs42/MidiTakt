// What runs the engine, wherever it runs: the engine, its MIDI ports, a steady timer, the chains it plays and the state the page shows, about 30 times a second.
// The frame (src/engine/host.ts: postMessage, Web MIDI, a worker timer) and the server (server/engine.ts: a socket, MIDI in Node) are only shells round it. No DOM, no Node here.

import { LoadMeter } from "./load.ts";
import { Engine, scheduleDeadline } from "./engine.ts";
import { ENGINE_CALLS } from "./protocol.ts";
import type { EngineEvent, FromEngine, ToEngine, TrackState } from "./protocol.ts";
import type { Chain } from "../ui/strip.ts";
import { StateStream } from "./patch.ts";
import { ShownState } from "./shown.ts";
import type { PatchNode } from "./patch.ts";
import { ProjectStore } from "./store.ts";
import type { Applied, ProjectCore } from "./store.ts";
import { History } from "./history.ts";
import type { ContentPart, HistoryMark } from "./history.ts";
import { apply, applyEach, diff, diffProject, reverse, unchangedSince } from "./units.ts";
import { leftText } from "./lefttext.ts";
import type { Unit } from "./units.ts";
import { groupSaves } from "../ui/saves.ts";
import { syncDevices } from "../modules/devices.ts";
import { serializeProject } from "../ui/project.ts";
import type { Project } from "../ui/project.ts";

/** How often the page is sent what it shows (ms): about 30 times a second. */
export const STATE_MS = 33;
/** When nothing changed, the page is still told the rev this often (ms), so it knows the link is alive. */
export const HEARTBEAT_MS = 500;
/** How often the host looks whether what the modules keep moved by itself, for the server to write the project (ms). */
export const KEPT_LOOK_MS = 10000;
/** A screen's step of the history closes after this long without a change from it (ms), as the page's Session did. */
export const STEP_QUIET_MS = 350;
/** The step of the timer (ms), as in the page before. */
export { TICK_MS } from "../platform/live.ts";
import { TICK_MS } from "../platform/live.ts";
import { isSysex, withRemotes } from "./remotes.ts";

/** A port as the page lists it (the name is what a module keeps). */
export interface HostPort {
  id: string;
  name: string;
}

/** The MIDI ports of the host: Web MIDI in the frame, a MIDI package in the server. */
export interface HostIO {
  readonly connected: boolean;
  readonly error: string;
  inputs(): HostPort[];
  outputs(): HostPort[];
  connect(): Promise<string | null>;
  enableSysEx?(): Promise<string | null>;
  recheck(): void;
  onPorts: (() => void) | null;
  onMessage: ((bytes: Uint8Array, timeStamp: number, portName: string) => void) | null;
  sendTo(port: string, bytes: number[]): boolean;
}

/** What the shell gives the host: the ports, how a message goes to the page, the time, and a timer that keeps its step. */
export interface HostShell {
  io: HostIO;
  /** `to`: the screen that asked, as `receive` was given it (an answer goes to it alone); none: every screen */
  post(msg: FromEngine, to?: unknown): void;
  now(): number;
  /** the time origin of `now` (ms since 1970), so the page can put the times of the engine into its own */
  timeOrigin: number;
  every(fn: () => void, ms: number): () => void;
  /** the project changed (an edit, a file opened, a command on what the modules keep): the server writes it down a moment later */
  changed?(): void;
  /** the CPU (percent of one core since the last time) and the memory (MB) of the process, where there is one to ask (the server) */
  usage?(): { cpu: number; memory: number };
  /** the project's remote devices are ports, played by the screens (the server; the frame has none) */
  remotes?: boolean;
}

type FullState = Extract<FromEngine, { t: "state" }>;
type Shown = { tracks: Record<string, TrackState> };

/** Start the engine in a shell; returns what takes the messages of the page. */
export interface EngineHost {
  /** `from`: who sent it (the server's socket of a screen): an answer to it goes back to it alone */
  receive(msg: ToEngine, from?: unknown): void;
  /** a screen (as `receive` was given it) that went: nothing more goes to it; the keys it held on remote devices are let go */
  gone(from: unknown): void;
  full(): FullState;
  playing(): boolean;
  stop(): void;
  shownStats(): { builds: number; tracks: number; views: number };
  /** play this project (a file opened; the server's own at its start): a new baseline */
  open(p: Project, by?: { screen: string; seq: number }): void;
  /** the project as it is now, with what the modules keep, as a file has it; null: none yet */
  projectText(): string | null;
  /** the number of the last edit or open applied */
  rev(): number;
  /** the number of the last open: the project's baseline */
  base(): number;
  /** what the one history can do: for a screen that connects */
  historyState(): HistoryState;
}
type HistoryState = Extract<FromEngine, { t: "history" }>;

/** A copy of plain data (what the engine keeps may change in place). */
const clone = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
/** The id of the Track a unit adds or removes whole, or undefined. */
const wholeTrack = (u: Unit): string | undefined => (u.at.length === 2 && u.at[0] === "tracks" && typeof u.at[1] === "object" ? u.at[1].k : undefined);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function startEngineHost(shell: HostShell): EngineHost {
  const { post } = shell;
  // remote devices: the names each screen (as `receive` was given it) plays; a send to one goes to each of them
  const plays = new Map<unknown, Set<string>>();
  // (the keys and sustains each screen holds on each remote device, as what it fed in says: "channel note" and "channel" by device)
  const held = new Map<unknown, Map<string, { notes: Set<number>; sustain: Set<number> }>>();
  const hold = (from: unknown, name: string, b: number[]): void => {
    const kind = b[0] & 0xf0;
    const ch = b[0] & 0x0f;
    if (kind !== 0x90 && kind !== 0x80 && !(kind === 0xb0 && b[1] === 64)) return;
    let byName = held.get(from);
    if (!byName) held.set(from, (byName = new Map()));
    let h = byName.get(name);
    if (!h) byName.set(name, (h = { notes: new Set(), sustain: new Set() }));
    if (kind === 0xb0) {
      if (b[2] >= 64) h.sustain.add(ch);
      else h.sustain.delete(ch);
    } else if (kind === 0x90 && b[2] > 0) h.notes.add((ch << 7) | b[1]);
    else h.notes.delete((ch << 7) | b[1]);
  };
  let remotesSeen = "";
  const remoteList = (): string[] => store?.core().settings.remotes ?? [];
  const io: HostIO & { changed?(): void } = shell.remotes
    ? withRemotes(shell.io, remoteList, (name, bytes) => {
        for (const [to, names] of plays) if (names.has(name)) post({ t: "remote-out", name, bytes, at: shell.now() }, to);
      })
    : shell.io;
  /** the remote devices of the project changed (an edit, an open): the ports and the device choices follow, as for a port that came or went */
  const remotesMaybeChanged = (): void => {
    const now = JSON.stringify(remoteList());
    if (now === remotesSeen) return;
    remotesSeen = now;
    io.changed?.();
  };
  const events: EngineEvent[] = [];
  const chains = new Map<string, Chain>();
  // how busy the engine is: all its work is timed, and how late its timer and its wake-ups run
  const meter = new LoadMeter(() => shell.now());
  const timed: typeof scheduleDeadline = (run, delayMs) => {
    const due = shell.now() + delayMs;
    return scheduleDeadline(() => {
      meter.late(shell.now() - due);
      meter.run(run);
    }, delayMs);
  };

  /** the screen whose learn waits (its answer goes to it) */
  let learnScreen: string | undefined;
  // MIDI in to out (server processing, stage 1: the baseline): the first send while a message in is handled
  let handling = false;
  let sentAt: number | null = null;
  const engine = new Engine({ sendTo: (port, bytes) => {
    if (handling && sentAt === null) sentAt = shell.now();
    return io.sendTo(port, bytes);
  } }, {
    sent: (track, port, bytes, ok, why, quiet) => events.push({ e: "sent", track, port, bytes, ok, why, quiet, at: shell.now() }),
    received: (track, bytes, outs) => events.push({ e: "received", track, bytes, outs }),
    learned: (n) => post({ t: "learned", n, ...(learnScreen !== undefined ? { screen: learnScreen } : {}) }),
    error: (track, text) => post({ t: "error", track, text }),
    clock: (bytes) => events.push({ e: "clock", bytes }),
    sysexInput: (track, module, bytes) => events.push({ e: "sysex-input", track, module, bytes }),
    cost: (track, ms) => meter.track(track, ms),
  }, () => shell.now(), timed);

  /** what the page is shown of the Tracks, built only where a pass or a call touched something (PASSES step 6) */
  const shown = new ShownState(engine);
  /** what the page was sent last (patches are the difference to it), the numbers of the commands on the loops done since the last message, and when a message last went out */
  const stream = new StateStream<Shown>();
  let done: string[] = [];
  let postedAt = shell.now();

  // the chains the engine has, by Track (to know which modules to report on); every call that gives a chain keeps it here too. A call that may change the loops without counting them
  // (an undo, a preset, a file) sends them again
  function remember(m: string, a: unknown[]): void {
    if (["resetTrack", "load", "forgetModule"].includes(m)) shown.forget(typeof a[0] === "string" ? a[0] : (a[0] as { id: string }).id);
    if (m === "resetTrack") {
      const t = a[0] as { id: string; chain: Chain };
      chains.set(t.id, t.chain);
    }
  }

  // the project: the screens send edits, the store applies them, the engine is given what changed
  let store: ProjectStore | null = null;
  /** a chain as the engine plays it: its device choices on the ports the host has (the screens do not send them: each screen's view of the ports is no edit) */
  const playable = (c: Chain): Chain => syncDevices(c, io.inputs().map((p) => p.name), io.outputs().map((p) => p.name));
  const savesAll = (): Record<string, Record<string, unknown>> => Object.fromEntries([...chains.keys()].map((id) => [id, engine.saves(id)]));
  const projectText = (): string | null => (store ? serializeProject(store.project(savesAll())) : null);
  function open(p: Project, by?: { screen: string; seq: number }): void {
    // (the project before is kept as the snapshot: Recall brings it back)
    const before = store ? takeSnapshot() : null;
    if (store) store.replace(p);
    else {
      store = new ProjectStore(p);
      store.rev = 1;
    }
    const tracks = store.core().tracks;
    const savesOf = new Map(p.strips.map((s) => [s.id, s.saves ?? {}]));
    shown.forget();
    chains.clear();
    for (const t of tracks) chains.set(t.id, playable(t.chain));
    meter.run(() => engine.setTracks(tracks.map((t) => ({ id: t.id, chain: chains.get(t.id)!, saves: savesOf.get(t.id) ?? {} }))));
    base = store.rev;
    post({ t: "project", text: projectText() ?? "", rev: store.rev, base, ...(by ? { screen: by.screen, seq: by.seq } : {}) });
    shell.changed?.();
    // (a new project: a new baseline and a new history; the snapshot is the project before)
    closeAllSteps();
    history.clear();
    snap = before ? { ...before, mark: history.mark() } : null;
    postHistory();
    remotesMaybeChanged();
  }
  /** the engine is given what an applied edit changed, and every screen is told (`screen` "": the host's own, an undo or a recall: every screen applies it) */
  function play(r: Applied, screen: string, seq: number): void {
    meter.run(() => {
      for (const id of r.removed) {
        chains.delete(id);
        engine.removeTrack(id);
      }
      for (const t of r.added) {
        shown.forget(t.id);
        chains.set(t.id, playable(t.chain));
        engine.addTrack({ id: t.id, chain: chains.get(t.id)!, saves: t.saves }, Number.MAX_SAFE_INTEGER);
      }
      for (const c of r.chains) {
        chains.set(c.id, playable(c.chain));
        engine.setChain(c.id, chains.get(c.id)!, c.evaluate);
      }
      if (r.order) engine.setOrder(r.order);
    });
    // (a Track gone or moved: every Track is built again for the page; else those that changed)
    if (r.removed.length > 0 || r.order) shown.touch(undefined);
    else for (const c of r.chains) shown.touch(c.id);
    post({ t: "edited", rev: r.rev, screen, seq, units: r.units });
    shell.changed?.();
    remotesMaybeChanged();
  }

  // --- the one history: the screens' edits and their commands on what the modules keep are steps, for all screens
  const history = new History();
  const stepTimers = new Map<string, ReturnType<typeof setTimeout>>();
  /** what a snapshot keeps: the project, and the loops and banks of each Track's modules (by Track id, then module id) */
  let snap: { core: ProjectCore; saves: Record<string, Record<string, unknown>>; mark: HistoryMark } | null = null;
  let shownHistory = "";
  /** the number of the last open */
  let base = 0;
  const historyState = (): HistoryState => ({
    t: "history",
    canRecall: snap !== null,
    screens: Object.fromEntries(history.screens().map((x) => [x, { canUndo: history.canUndo(x), canRedo: history.canRedo(x) }])),
  });
  /** every screen is told what the history can do when it changed, or what was done; an undo's or a redo's answer (with what it left) goes to the screen that asked alone
   *  (`to`), the others are told what changed of what they can do */
  function postHistory(done?: HistoryState["done"], to?: unknown, left?: HistoryState["left"]): void {
    const s = historyState();
    const key = JSON.stringify(s);
    if (done && to !== undefined) {
      if (key !== shownHistory) post(s);
      shownHistory = key;
      post({ ...s, done, ...(left && left.count > 0 ? { left } : {}) }, to);
      return;
    }
    if (!done && key === shownHistory) return;
    shownHistory = key;
    post(done ? { ...s, done } : s);
  }
  function closeStep(screen: string): void {
    clearTimeout(stepTimers.get(screen));
    stepTimers.delete(screen);
    history.close(screen);
    postHistory();
  }
  function closeAllSteps(): void {
    for (const t of stepTimers.values()) clearTimeout(t);
    stepTimers.clear();
    history.closeAll();
  }
  /** a part of the screen's open step; its quiet time starts again */
  function record(screen: string, part: { units?: Unit[]; content?: ContentPart }): void {
    if (!part.units?.length && !part.content?.units.length) return;
    history.record(screen, part);
    clearTimeout(stepTimers.get(screen));
    stepTimers.set(screen, setTimeout(() => closeStep(screen), STEP_QUIET_MS));
  }
  /** what the modules of the Tracks these units remove whole keep now (an undo brings a Track back with them) */
  function savesOfRemoved(units: readonly Unit[]): Map<string, Record<string, unknown>> {
    const out = new Map<string, Record<string, unknown>>();
    for (const u of units) {
      const k = wholeTrack(u);
      if (k !== undefined && !("set" in u) && chains.has(k)) out.set(k, clone(engine.saves(k)));
    }
    return out;
  }
  /** the units as the history keeps them: a Track removed with what its modules kept, a Track added with what it was given */
  function keptUnits(r: Applied, removed: Map<string, Record<string, unknown>>): Unit[] {
    const given = new Map(r.added.map((t) => [t.id, t.saves]));
    return r.units.map((u): Unit => {
      const k = wholeTrack(u);
      if (k === undefined || "order" in u || "cells" in u) return u;
      if (!("set" in u) && isObj(u.was) && removed.has(k)) return { ...u, was: { ...u.was, saves: removed.get(k) } };
      if (!("was" in u) && isObj(u.set) && given.get(k) && Object.keys(given.get(k)!).length > 0) return { ...u, set: { ...u.set, saves: given.get(k) } };
      return u;
    });
  }
  /** what the modules of the Tracks whose make-up these units change keep now (a module removed takes it along into the step) */
  function savesOfChanged(units: readonly Unit[]): Map<string, Record<string, unknown>> {
    const out = new Map<string, Record<string, unknown>>();
    for (const u of units) {
      const k = u.at[0] === "tracks" && u.at.length > 2 && u.at.length <= 5 && typeof u.at[1] === "object" ? u.at[1].k : undefined;
      if (k !== undefined && chains.has(k) && !out.has(k)) out.set(k, clone(engine.saves(k)));
    }
    return out;
  }
  /** the modules an edit removed from a Track, each with what it kept, as content parts (an undo puts the module back with it) */
  function removedModules(r: Applied, kept: Map<string, Record<string, unknown>>): ContentPart[] {
    const out: ContentPart[] = [];
    for (const c of r.chains) {
      const had = kept.get(c.id);
      if (!had) continue;
      const ids = new Set(c.chain.modules.map((m) => m.id));
      for (const [id, v] of Object.entries(had)) if (!ids.has(id)) out.push({ track: c.id, id, units: diff(v, undefined) });
    }
    return out;
  }
  /** apply units to what a module keeps now, one by one (a module that is gone: nothing) */
  function loadContent(track: string, id: string, units: readonly Unit[]): void {
    if (!chains.get(track)?.modules.some((m) => m.id === id)) return;
    const cur = clone(engine.saves(track, [id])[id]);
    const next = applyEach(cur, units);
    if (next === cur) return;
    meter.run(() => (next === undefined ? engine.forgetModule(track, id) : engine.load(track, { [id]: next })));
    shown.forget(track);
    shown.touch(track);
    shell.changed?.();
  }
  /** take back the screen's last own step, or do its next again: the project units one by one, each only where the value is still what the step
   *  left (what changed since, by anyone or anything, is left, and the asker is told what), then what the modules keep the same way. The step then holds what is in effect,
   *  so a redo does again only what the undo took back */
  function back(kind: "undo" | "redo", screen: string, from?: unknown): void {
    // (the asker's open step closes first; another screen's drag that goes on stays its own step)
    clearTimeout(stepTimers.get(screen));
    stepTimers.delete(screen);
    const step = kind === "undo" ? history.undo(screen) : history.redo(screen);
    if (!step) {
      postHistory();
      return;
    }
    // (a Track the step adds or removes whole and that is there now: what its modules keep now goes along, so the other way brings it back with it)
    const now = kind === "undo" ? "set" : "was";
    step.units = step.units.map((u): Unit => {
      const k = wholeTrack(u);
      if (k === undefined || !chains.has(k) || !(now in u) || !isObj((u as Record<string, unknown>)[now])) return u;
      return { ...u, [now]: { ...((u as Record<string, unknown>)[now] as object), saves: clone(engine.saves(k)) } } as Unit;
    });
    const names: string[] = [];
    let count = 0;
    const units = kind === "undo" ? reverse(step.units) : step.units;
    if (units.length > 0 && store) {
      const { applied, left, taken } = store.applyUnchanged({ screen: "", seq: 0, units });
      if (applied.units.length > 0) play(applied, "", 0);
      step.units = kind === "undo" ? reverse(taken) : taken;
      count += left.length;
      for (const u of left) names.push(leftText(store.core(), u.at));
    }
    const parts = kind === "undo" ? [...step.content].reverse() : step.content;
    const kept: ContentPart[] = [];
    for (const p of parts) {
      const took = contentUnchanged(p.track, p.id, kind === "undo" ? reverse(p.units) : p.units);
      if (took.left > 0) {
        count += took.left;
        const mod = chains.get(p.track)?.modules.find((m) => m.id === p.id);
        const track = store?.core().tracks.find((x) => x.id === p.track);
        names.push(`${mod?.title ?? p.id} in ${track?.name ?? p.track}`);
      }
      if (took.units.length > 0) kept.push({ ...p, units: kind === "undo" ? reverse(took.units) : took.units });
    }
    step.content = kind === "undo" ? kept.reverse() : kept;
    postHistory(kind === "undo" ? "undone" : "redone", from, { count, names: [...new Set(names)].slice(0, 3) });
  }
  /** apply units to what a module keeps, each only where it is still what the unit says was there: what was taken (as applied) and how many were left (a module that is gone:
   *  all of them) */
  function contentUnchanged(track: string, id: string, units: readonly Unit[]): { units: Unit[]; left: number } {
    // (a module that is not there: what it kept stays in the step as it is, nothing to compare; the step's own units may just have removed it, a redo of a removal)
    if (!chains.get(track)?.modules.some((m) => m.id === id)) return { units: [...units], left: 0 };
    let cur: unknown = clone(engine.saves(track, [id])[id]);
    const took: Unit[] = [];
    let left = 0;
    for (const u of units) {
      // (what a module kept, whole, where the step says it had nothing: the module comes back with this undo or redo, and what it has now is only what it was made with)
      const t = u.at.length === 0 && !("was" in u) ? u : unchangedSince(cur, u);
      if (!t) {
        left++;
        continue;
      }
      const r = apply(cur, [t]);
      if ("refused" in r) continue;
      cur = r.value;
      took.push(...r.was);
    }
    if (took.length > 0) loadContent(track, id, took);
    return { units: took, left };
  }
  /** the project now, and the loops and banks of its modules */
  function takeSnapshot(): { core: ProjectCore; saves: Record<string, Record<string, unknown>> } {
    const saves: Record<string, Record<string, unknown>> = {};
    for (const [id, c] of chains) {
      const g = groupSaves(c, engine.saves(id));
      saves[id] = clone({ ...g.turings, ...g.mixes });
    }
    return { core: store!.core(), saves };
  }
  function snapshot(): void {
    if (!store) return;
    snap = { ...takeSnapshot(), mark: history.mark() };
    postHistory("snapshot");
  }
  /** the snapshot back, for every screen; every screen's steps made after it go (the recall is no step) */
  function recall(screen: string): void {
    if (!snap || !store) return;
    closeStep(screen);
    const kept = snap.saves;
    const want = diffProject(store.core(), snap.core).map((u): Unit => {
      const k = wholeTrack(u);
      return k !== undefined && !("was" in u) && isObj((u as { set?: unknown }).set) && kept[k] ? { ...u, set: { ...((u as { set: object }).set), saves: kept[k] } } as Unit : u;
    });
    const r = store.applyEach({ screen: "", seq: 0, units: want });
    if (r.units.length > 0) play(r, "", 0);
    const added = new Set(r.added.map((t) => t.id));
    for (const [track, mods] of Object.entries(kept)) {
      if (added.has(track) || !chains.has(track)) continue;
      for (const [id, v] of Object.entries(mods)) {
        if (!chains.get(track)!.modules.some((m) => m.id === id)) continue;
        const units = diff(clone(engine.saves(track, [id])[id]), v);
        if (units.length === 0) continue;
        loadContent(track, id, units);
      }
    }
    history.cutAfter(snap.mark);
    postHistory("recalled");
  }

  function edit(msg: Extract<ToEngine, { t: "edit" }>): void {
    if (!store) {
      post({ t: "refused", rev: 0, screen: msg.screen, seq: msg.seq, why: "there is no project yet" });
      return;
    }
    if (msg.base !== undefined && msg.base !== base) {
      post({ t: "refused", rev: store.rev, screen: msg.screen, seq: msg.seq, why: "the project was replaced on another screen" });
      return;
    }
    const removed = msg.quiet ? new Map() : savesOfRemoved(msg.units);
    const changed = msg.quiet ? new Map() : savesOfChanged(msg.units);
    const r = store.apply(msg);
    if ("refused" in r) {
      post({ t: "refused", rev: store.rev, screen: msg.screen, seq: msg.seq, why: r.refused });
      return;
    }
    play(r, msg.screen, msg.seq);
    if (msg.quiet) return;
    record(msg.screen, { units: keptUnits(r, removed) });
    for (const c of removedModules(r, changed)) record(msg.screen, { content: c });
  }

  const midiIn = (bytes: Uint8Array, timeStamp: number, port: string): void => {
    const list = Array.from(bytes);
    events.push({ e: "in", bytes: list, port, at: timeStamp });
    handling = true;
    sentAt = null;
    try {
      meter.run(() => engine.midi(list, timeStamp, port));
    } finally {
      handling = false;
    }
    meter.handled(timeStamp, sentAt !== null, sentAt ?? 0);
  };
  io.onMessage = midiIn;
  const ports = (): void => post({ t: "ports", inputs: io.inputs(), outputs: io.outputs(), connected: io.connected, error: io.error });
  io.onPorts = () => {
    ports();
    // (a port came or went: the device choices of the chains follow it)
    for (const [id, c] of chains) {
      const next = playable(c);
      if (next === c) continue;
      chains.set(id, next);
      shown.touch(id);
      meter.run(() => engine.setChain(id, next));
    }
  };

  let lastTick: number | null = null;
  const stopTicks = shell.every(() => {
    const now = shell.now();
    if (lastTick !== null) meter.late(now - lastTick - TICK_MS);
    lastTick = now;
    meter.run(() => engine.tick(now));
  }, TICK_MS);

  // what the page shows, about 30 times a second: built only where a pass or a call touched something; nothing ran, nothing is built or compared
  function state(): void {
    const tracks = shown.build(chains);
    const node = tracks ? stream.next({ tracks }) : undefined;
    const happened = events.splice(0);
    const now = shell.now();
    if (!node && happened.length === 0 && done.length === 0 && now - postedAt < HEARTBEAT_MS) return;
    const split = (key: keyof Shown): PatchNode | undefined => (!node ? undefined : "set" in node ? { set: (node.set as Shown)[key] } : "keys" in node ? node.keys[key] : undefined);
    const tracksNode = split("tracks");
    post({ t: "patch", rev: stream.rev, ...(tracksNode ? { tracks: tracksNode } : {}), events: happened, done: done.splice(0) });
    postedAt = now;
  }
  const full = (): FullState => {
    const { rev, state: s } = stream.full();
    return { t: "state", rev, tracks: s?.tracks ?? {}, events: [], done: [] };
  };
  const stateTimer = setInterval(() => meter.run(state), STATE_MS);
  const loadTimer = setInterval(() => {
    const used = shell.usage?.();
    post({ t: "load", ...meter.take(), ...(used ? { process: used } : {}) });
  }, 1000);
  const portTimer = setInterval(() => io.recheck(), 1500);
  // what the modules keep moved by itself (a Fader come to rest, a loop rewritten, a Mix memory landed): the project changed, so the server writes it (it alone keeps the project
  // while the engine is there). Looked at every 10 s: a patch that plays (a Turing that rewrites its loop, a CC that moves) is written at most that
  // often (a write takes some ms on this thread; an edit is written a second after it, as before).
  let keptSum = -1;
  const keptTimer = setInterval(() => {
    let sum = 0;
    for (const id of chains.keys()) sum += engine.keptRev(id);
    if (keptSum !== -1 && sum !== keptSum) shell.changed?.();
    keptSum = sum;
  }, KEPT_LOOK_MS);
  void io.connect();
  post({ t: "ready", timeOrigin: shell.timeOrigin });
  // (a page that comes later is told the ports with the ready: the host sends them again on a new page, see `hello`)
  return {
    stop() {
      stopTicks();
      clearInterval(stateTimer);
      clearInterval(loadTimer);
      clearInterval(portTimer);
      clearInterval(keptTimer);
      for (const t of stepTimers.values()) clearTimeout(t);
      stepTimers.clear();
      io.onMessage = null;
      io.onPorts = null;
      engine.stopDeadlineWakeups();
    },
    /** what the page was sent last, whole: for a page that comes or that missed a patch; the patches after it go on from its rev */
    full,
    /** what building the page's state cost so far (PASSES step 6): builds that gave a state, Tracks built again, views asked for */
    shownStats(): { builds: number; tracks: number; views: number } {
      return { ...shown.stats };
    },
    open,
    projectText,
    historyState,
    base: () => base,
    rev: () => store?.rev ?? 0,
    /** the engine has Tracks (a page gave it a project since the host started) */
    playing(): boolean {
      return chains.size > 0;
    },
    gone(from: unknown): void {
      plays.delete(from);
      const byName = held.get(from);
      held.delete(from);
      if (!byName) return;
      for (const [name, h] of byName) {
        if (!remoteList().includes(name)) continue;
        for (const k of h.notes) midiIn(Uint8Array.of(0x80 | (k >> 7), k & 0x7f, 0), shell.now(), name);
        for (const ch of h.sustain) midiIn(Uint8Array.of(0xb0 | ch, 64, 0), shell.now(), name);
      }
    },
    receive(msg: ToEngine, from?: unknown): void {
      if (msg.t === "edit") {
        edit(msg);
        return;
      }
      if (msg.t === "open") {
        open(msg.project, { screen: msg.screen, seq: msg.seq });
        return;
      }
      // remote devices: which ones the screen plays, what it feeds into one (as from that port; SysEx dropped), a ping to compare the clocks
      if (msg.t === "remote-plays") {
        if (shell.remotes) plays.set(from, new Set(msg.names));
        return;
      }
      if (msg.t === "remote-in") {
        if (shell.remotes && remoteList().includes(msg.name) && !isSysex(msg.bytes)) {
          hold(from, msg.name, msg.bytes);
          midiIn(Uint8Array.from(msg.bytes), msg.at, msg.name);
        }
        return;
      }
      if (msg.t === "clock-ping") {
        post({ t: "clock-pong", sent: msg.sent, at: shell.now() }, from);
        return;
      }
      if (msg.t === "stepEnd") {
        closeStep(msg.screen);
        return;
      }
      if (msg.t === "undo" || msg.t === "redo") {
        back(msg.t, msg.screen, from);
        return;
      }
      if (msg.t === "snapshot") {
        snapshot();
        return;
      }
      if (msg.t === "recall") {
        recall(msg.screen);
        return;
      }
      if (msg.t === "whole") {
        if (store) post({ t: "project", text: projectText() ?? "", rev: store.rev, base });
        return;
      }
      if (msg.t === "resync") {
        post(full());
        return;
      }
      if (msg.t === "connect") {
        void io.connect().then(() => io.enableSysEx?.());
        return;
      }
      if (msg.t === "saves") {
        // (in the order of the messages: what a cut takes out after asking is still there for the answer)
        post({ t: "saves-result", id: msg.id, saves: engine.saves(msg.track, msg.ids) }, from);
        return;
      }
      if (msg.t === "sysex") {
        const send = async (): Promise<void> => {
          const permission = await io.enableSysEx?.();
          const error = permission ?? await engine.queueModuleSysEx(msg.track, msg.module, msg.messages);
          post({ t: "sysex-result", id: msg.id, error }, from);
        };
        void send().catch(() => post({ t: "sysex-result", id: msg.id, error: "SysEx transport failed" }, from));
        return;
      }
      if (msg.t === "call" && (ENGINE_CALLS as readonly string[]).includes(msg.m)) {
        // a call touches the Track it names by its id (one that is there before and after it), every Track otherwise (a remove, a call for all)
        const named = typeof msg.a[0] === "string" && chains.has(msg.a[0]) ? msg.a[0] : undefined;
        // (a Track reset: its chain on the host's ports, as every chain the engine plays)
        const a = msg.m === "resetTrack" ? [{ ...(msg.a[0] as { chain: Chain }), chain: playable((msg.a[0] as { chain: Chain }).chain) }, ...msg.a.slice(1)] : msg.a;
        remember(msg.m, a);
        if (msg.m === "learn") learnScreen = msg.screen;
        shown.touch(named !== undefined && chains.has(named) ? named : undefined);
        // a user's edit of what the modules keep (a step drawn, a randomize, a preset's or a paste's data): what it changed is a part of the screen's step
        const track = msg.step && store ? (msg.m === "resetTrack" ? (a[0] as { id: string }).id : typeof a[0] === "string" ? a[0] : undefined) : undefined;
        const ids = msg.m === "nodeCommand" || msg.m === "forgetModule" ? [a[1] as string] : msg.m === "load" && isObj(a[1]) ? Object.keys(a[1]) : undefined;
        const before = track !== undefined && chains.has(track) ? clone(engine.saves(track, ids)) : null;
        meter.run(() => (engine[msg.m] as (...args: unknown[]) => void).apply(engine, a));
        if (before && track !== undefined) {
          const after = engine.saves(track, ids);
          for (const id of new Set([...Object.keys(before), ...Object.keys(after)])) record(msg.screen ?? "", { content: { track, id, units: diff(before[id], clone(after[id])) } });
        }
        // a command with a number: confirmed at once, with what the module keeps now (the page's undo history waits for this), and with the next patch, which has its cells
        if (msg.m === "nodeCommand" && msg.a[3] !== undefined) {
          const [track, id, , seq] = msg.a as [string, string, unknown, string];
          post({ t: "commandDone", seq: String(seq), track, id, kept: engine.saves(track, [id])[id] ?? null });
          done.push(String(seq));
        }
        if (msg.m === "nodeCommand" || msg.m === "load" || msg.m === "resetTrack") shell.changed?.();
      }
    },
  };
}
