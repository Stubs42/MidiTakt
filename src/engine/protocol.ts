// The messages between the page and the engine frame. The page calls the engine (a command: the name of a method of the engine and its arguments); the frame tells the page what
// happened (a learn answered, an error, a message of the clock) and sends it what it shows, about 30 times a second: for each Track the Faders, the views of the modules, the clock, the values
// for the probes and the knobs, and what is saved with the project (the loops of the Turing modules only when they changed).

import type { EngineLoad } from "./load.ts";
import type { Engine } from "./engine.ts";
import type { LiveContext } from "../platform/live.ts";
import type { Signal } from "../platform/signal.ts";
import type { MixSaved, TuringSaved } from "../ui/project.ts";
import type { PortInfo } from "../web/webmidi.ts";
import type { PatchNode } from "./patch.ts";
import type { Unit } from "./units.ts";
import type { Project } from "../ui/project.ts";

/** The methods of the engine that the page calls (they change something; what the page reads comes with the state). */
/** (the project itself, its Tracks, their order and their chains, the page does not give by calls: it sends edits, small edits of , which the host applies to the project it keeps) */
export const ENGINE_CALLS = ["resetTrack", "load", "press", "hold", "resend", "forgetModule", "nodeCommand", "learn", "releaseNotes", "panic"] as const;
export type EngineCall = (typeof ENGINE_CALLS)[number];

/** The page to the frame. */
export type ToEngine =
  /** `screen`: who calls; `step`: a user's edit of what the modules keep, a step of the history (the engine ignores both) */
  | { t: "call"; m: EngineCall; a: unknown[]; screen?: string; step?: true }
  /** ask for MIDI access again (the button in the header) */
  | { t: "connect" }
  | { t: "sysex"; id: string; track: string; module: string; messages: number[][] }
  /** what the modules of a Track keep, asked when the page writes something down */
  | { t: "saves"; id: string; track: string; ids?: string[] }
  /** what a screen changed: units keyed by fixed ids (src/engine/units.ts), its number `seq` of the screen `screen`; `evaluate`: Tracks the engine evaluates at once */
  /** (`quiet`: no step of the history: a view setting, a scene morph) */
  /** (`base`: the project it was made on, the `base` of the last `project` the screen took: an edit on a project replaced since is refused) */
  /** remote devices: what a screen's local input feeds into one (`at`: the engine's time), which ones the screen plays, and a ping to compare the clocks */
  | { t: "remote-in"; screen: string; name: string; bytes: number[]; at: number }
  | { t: "remote-plays"; screen: string; names: string[] }
  | { t: "clock-ping"; screen: string; sent: number }
  | { t: "edit"; screen: string; seq: number; units: Unit[]; evaluate?: string[]; quiet?: true; base?: number }
  /** the one history: the screen's step closes now; undo, redo, keep a snapshot, recall it */
  | { t: "stepEnd" | "undo" | "redo" | "snapshot" | "recall"; screen: string }
  /** a project opened on a screen (a file, New): it replaces the project for every screen, with what its modules keep */
  | { t: "open"; screen: string; seq: number; project: Project }
  /** send me the whole project (a screen that missed an edit, or whose edit was refused) */
  | { t: "whole" }
  /** restart the server: only the engine in the server does it, the frame does not know it */
  | { t: "restart" }
  /** the page missed a patch (its rev is not the next): send it the full state */
  | { t: "resync" }
  /** what this screen shows that the server need not send to every screen: its Monitor is open (it is sent the MIDI that goes out and comes in) */
  | { t: "watch"; monitor: boolean };

/** The values of a Track as the page is sent them: by key, plain. */
export interface WireContext {
  values: Record<string, Signal>;
  buses: Record<string, Signal>;
  heldKnobs?: LiveContext["heldKnobs"];
}

/** What the page shows of a Track. */
export interface TrackState {
  views: Record<string, unknown>;
  /** the values the cables of the chain carry, as plain data (the page reads them through a stream it makes of them) */
  ctx: WireContext;
  /** it counts up when what the modules keep changed without an edit (a CC value came in): the page saves then */
  keptRev?: number;
  sent: number;
  /** what is saved with the project (the loops always: when they did not change it is the object of the last state, so a patch does not carry them) */
  /** the loops and the banks, for the page's display and its undo of them; what is saved the page asks for (`saves`) */
  saved: { turings: Record<string, TuringSaved>; mixes?: Record<string, MixSaved> };
}

/** One thing that happened, in the order it happened (they come with the next state). */
export type EngineEvent =
  | { e: "sent"; track: string; port: string; bytes: number[]; ok: boolean; why: string; quiet: boolean; at: number }
  | { e: "in"; bytes: number[]; port: string; at: number }
  | { e: "received"; track: string; bytes: number[]; outs: number[][] }
  | { e: "sysex-input"; track: string; module: string; bytes: number[] }
  | { e: "clock"; bytes: number[] };

/**
 * What a screen whose Monitor is closed is sent of what happened: not the messages that went out (its out light follows the Track's sent count) nor what
 * came in at a port (the Monitor alone shows them); a send that failed (the red light) and the rest stay. Nothing to leave out: the same list.
 */
export function leanEvents(events: EngineEvent[]): EngineEvent[] {
  const keep = (e: EngineEvent): boolean => e.e === "sent" ? !e.ok && !e.quiet : e.e !== "in";
  return events.every(keep) ? events : events.filter(keep);
}

/** The frame to the page. */
export type FromEngine =
  /** the frame is there; `timeOrigin`: when its clock started (its times are from then) */
  | { t: "ready"; timeOrigin: number }
  | { t: "ports"; inputs: PortInfo[]; outputs: PortInfo[]; connected: boolean; error: string }
  /** the whole of what the page shows, at `rev` (to a page that comes or resyncs); later states come as patches */
  | { t: "state"; rev: number; tracks: Record<string, TrackState>; events: EngineEvent[]; done: string[] }
  /** what changed since `rev - 1` (src/engine/patch.ts; no `tracks`/`firstClock`: they did not change; a heartbeat when nothing happened for a while), what happened, and the numbers of the
   *  commands the engine did since the last message (`nodeCommand`'s seq) */
  | { t: "patch"; rev: number; tracks?: PatchNode; events: EngineEvent[]; done: string[] }
  /** a learn answered: the number, to the screen that asked */
  | { t: "learned"; n: number; screen?: string }
  | { t: "sysex-result"; id: string; error: string | null }
  | { t: "saves-result"; id: string; saves: Record<string, unknown> }
  | { t: "error"; track: string; text: string }
  /** the project the host keeps and plays, at `rev` (V1.3): to a screen that connects or asks (`whole`), and to every screen after an `open` (then with the opener's
   *  `screen` and `seq`) */
  /** (`base`: the number of the open this project comes from; edits carry it) */
  /** remote devices: what the engine sent to one, to a screen that plays it (`at`: the engine's time it was sent at); the answer to a ping (`at`: the engine's time) */
  | { t: "remote-out"; name: string; bytes: number[]; at: number }
  | { t: "clock-pong"; sent: number; at: number }
  | { t: "project"; text: string; rev: number; base: number; screen?: string; seq?: number }
  /** an edit the host applied, to every screen, the sender too: its number `rev`, who sent it, and its units with what the host had before */
  | { t: "edited"; rev: number; screen: string; seq: number; units: Unit[] }
  /** an edit the host did not apply (its target is gone), to every screen: the sender says why and takes the whole project */
  | { t: "refused"; rev: number; screen: string; seq: number; why: string }
  /** what the one history can do, to every screen when it changed or a request was done (`done`: what was done) */
  /** what each screen can do with its own steps (a screen with no entry: nothing); `done` and `left` answer the screen that undid or redid alone:
   *  `left`, the values left as they were because they changed since (how many, the first names) */
  | { t: "history"; canRecall: boolean; screens: Record<string, { canUndo: boolean; canRedo: boolean }>; done?: "undone" | "redone" | "recalled" | "snapshot"; left?: { count: number; names: string[] } }
  /** how many screens are connected */
  | { t: "screens"; n: number }
  /** how busy the engine is, once a second */
  | ({ t: "load" } & EngineLoad)
  /** a command of a module with a number was done: its number as the page gave it, and what the module keeps now (null: nothing, no such module); the page's undo history
   *  takes the state after a change from these, never from a guess */
  | { t: "commandDone"; seq: string; track: string; id: string; kept: unknown };
