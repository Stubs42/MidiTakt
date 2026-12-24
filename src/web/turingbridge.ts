// The way from the pages of a Turing module to its loops in the live path (which the app owns, Track by Track). Set by the app. (Web code.)

import type { LaneClipboardEdit, SlotSettings, StepEdit, StepValue, StepWriteMode } from "../modules/turing/core.ts";

export type TuringCommand =
  | { op: "select"; slot: number }
  | { op: "store"; slot: number }
  | { op: "recall"; slot: number }
  | { op: "load"; slot: number }
  // a Sequencer: `show` loads a slot into the editor without switching what plays (no load counted). (Its queue and goto are playback:
  // the engine's `nodeCommand`)
  | { op: "show"; slot: number }
  | { op: "shift"; direction: 1 | -1; lane?: number; steps?: number[] }
  | { op: "randomize"; lane?: number; steps?: number[] }
  | { op: "clear"; lane?: number; steps?: number[] }
  | { op: "reverse"; lane?: number; steps?: number[] }
  | { op: "shuffle"; lane?: number; steps?: number[] }
  | { op: "euclid"; hits: number; lane?: number; steps?: number[] }
  | { op: "ramp"; lane: number; kind: "up" | "down" | "interpolate"; steps?: number[] }
  | { op: "recordOnce"; lane?: number }
  | { op: "removeLane"; lane: number }
  | { op: "moveLane"; from: number; to: number }
  | { op: "set"; lane: number; at: number; value: number } | { op: "lock"; lane: number; at: number; on: boolean; steps?: number[] } | { op: "clearLocks"; lane: number }
  | { op: "moveSteps"; lanes: number[]; length: number; steps: number[]; direction: -1 | 1; distance?: number }
  | { op: "editClipboard"; lanes: { lane: number; edit: LaneClipboardEdit; low?: number }[]; fixed: boolean; length: number }
  /** record before / after: a step inserted at `at` in each of `lanes`, holding what the lane's input carries now; a lane without input copies its step `from` (the clicked one) */
  | { op: "setSteps"; lane: number; length: number; values: StepValue[]; mode: StepWriteMode }
  | { op: "tape"; lane: number; steps: number[]; locks?: number[] | null }
  | { op: "slotLane"; slot: number; lane: number; steps: number[] | null; locks?: number[] | null; master?: number | null }
  /** a Sequencer: a slot's loop settings (a paste), null: none */
  | { op: "slotSettings"; slot: number; settings: SlotSettings | null };

export interface TuringBridge {
  /** run a command on the module `id` of the Track `track` */
  command(track: string, id: string, cmd: TuringCommand): void;
  /** an edit action is held down (true) or let go (false) */
  hold(track: string, id: string, action: "rnd" | "clr" | "rec", on: boolean): void;
  /** files of one lane (the page asks for the file): a lane (its settings, tape and memory), or a sequence (its tape, or with `slot` its loop in that memory slot) */
  exportLane?(track: string, id: string, lane: number): void;
  importLane?(track: string, id: string, lane: number): void;
  /** `duplicate lane`: a lane at the end with this lane's settings, tape and memory */
  duplicateLane?(track: string, id: string, lane: number): void;
  exportSequence?(track: string, id: string, lane: number, slot: number | null): void;
  importSequence?(track: string, id: string, lane: number, slot: number | null): void;
  /** all lanes of a lane module to the page's lane clipboard, and from it into a lane module of any kind; `copiedLanes`: how many lanes are on it */
  copyLanes?(track: string, id: string): void;
  pasteLanes?(track: string, id: string): void;
  copiedLanes?(): number;
  /** a memory slot as a whole to the page's slot clipboard, and from it into a slot (a Sequencer); `copiedSlot`: a slot is on it */
  copySlot?(track: string, id: string, slot: number): void;
  pasteSlot?(track: string, id: string, slot: number): void;
  /** `clear slot`: the slot as nobody stored into it */
  clearSlot?(track: string, id: string, slot: number): void;
  copiedSlot?(): boolean;
}

export const turingBridge: { current: TuringBridge | null } = { current: null };
