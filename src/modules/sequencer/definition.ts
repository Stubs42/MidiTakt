// sequencer: the description of the module. A Sequence and a Head in one module: the Sequence's lanes, memory and lane
// editor, the Head's knobs and outputs, and the switch of the slot that plays with a lead and a tail around it. The lanes are kept by the live path as a Sequence's (the editor); the
// module's node plays them (its code is next to this file).

import { cueAtChoice, cueStepsChoice, syncInputs } from "../slotcue.ts";
import type { ModuleKind } from "../types.ts";
import { kind, mkChoice, mkKnob, valuesOnly } from "../helpers.ts";
import { LANES_MAX } from "../turing/core.ts";
import { sequenceDefinition } from "../sequence/definition.ts";
import { headDefinition } from "../head/definition.ts";
import { EDGE_CELLS, EMPTY } from "./edges.ts";

/** The grid of `cue at` steps: the steps between two cue points */
// (the steps of `cue steps`: shared with the Turing and the Progress, src/modules/slotcue.ts)
export { CUE_STEPS } from "../slotcue.ts";

/** The width of the display in grid columns, and of the controls left of it. */
export const SEQUENCER_DISPLAY = 16;
const CONTROLS = 6;

const seq = sequenceDefinition.make("x", 0);
const head = headDefinition.make("x", 0);
const headKnob = (id: string) => head.knobs.find((k) => k.id === id)!;
const headChoice = (id: string) => head.choices!.find((x) => x.id === id)!;
const seqChoice = (id: string) => seq.choices!.find((x) => x.id === id)!;

export const sequencerDefinition: ModuleKind = {
  ...valuesOnly(kind("sequencer", "Sequencer", "modulator", "lanes of steps kept in 16 memory slots and played by its own head; a lead and a tail around a change of the slot", () => ({
    // `step`: the head steps (and the recording, as on a Sequence); `reset`: back to the start. `mem`: the number of a slot (what it does: `on slot change`); `load`: an event that switches to
    // the slot `mem` names (or, without a `mem` cable, the slot loaded on the page). `pos`, `set pos`: as on the Head. `in n`: the lanes and what each records. (It plays forward
    // only, one step at a time: lead and tail belong to a sequence played from start to end; a Head on its `tape n` can play it any other way. User)
    inputs: [
      { name: "step", type: "event" as const, conn: "auto" as const },
      { name: "reset", type: "event" as const, conn: "auto" as const },
      { name: "mem", type: "value" as const, conn: "none" as const, manual: true },
      { name: "load", type: "event" as const, conn: "none" as const },
      // the sync inputs: events the user patches (a bar, a phrase); `cue at` names the one a cue lands on
      ...syncInputs(),
      // `left`: the countdown (a song Sequencer's `left`); `next`: the slot that comes (a song's `next n`): it is armed and lands when the countdown runs out, its lead before.
      // With `next` patched `mem` is the slot that plays now
      { name: "left", type: "value" as const, conn: "none" as const },
      { name: "next", type: "value" as const, conn: "none" as const },
      { name: "pos", type: "value" as const, conn: "none" as const },
      { name: "set pos", type: "event" as const, conn: "none" as const },
      // the step conditions of its condition lanes: `fill` a level (high: fill on); `pre` one value per voice,
      // high where that voice's latest random hit played (Drums' `pre`, by a late cable)
      { name: "fill", type: "value" as const, conn: "none" as const },
      { name: "pre", type: "value" as const, conn: "none" as const },
      ...[1, 2].map((n) => ({ name: `in ${n}`, type: "value" as const, conn: "none" as const })),
    ],
    // `step` and `loop` (the Head's events), `reset` (passed on), `mem` (the slot that plays), `value n` (each lane at the head, with lead and tail), `tape n` (each lane's loop as a list, as
    // a Sequence puts it out: a Head can follow it), `group n`; `next n` the values of group n at the next step, `left` the step events until the head's next advance,
    // `landed` an event when a slot lands (the slot that plays again too) or on a reset
    outputs: ["step", "loop", "reset", "landed", "group 0", "next 0", "mem", "left", "value 1", "value 2", "tape 1", "tape 2"],
    outTypes: { step: "event" as const, loop: "event" as const, reset: "event" as const, landed: "event" as const },
    thru: { reset: "reset" },
    laneSlots: { input: "in", output: "value", extraOutputs: ["tape"], max: LANES_MAX, fixedOutputs: ["step", "loop", "reset", "landed", "group 0", "next 0", "mem", "left"], keptOutputs: "group", twinOutputs: "next", namedOutputs: true, loops: true, stepless: true, edges: true, gated: true, conditions: true },
    // `pre div`: the `step` events are divided by it before `div` (a song on the patch step: 16 makes its steps bars, `div` the bars of a song step); `left` and the
    // countdowns count the events before both. A half-high field on the face (no room for a knob)
    knobs: [...seq.knobs, { ...mkKnob("prediv", "pre div", 1, 128, 1), morph: "switch" as const }, headKnob("div"), headKnob("from"), headKnob("to"), headKnob("id")],
    choices: [seqChoice("lanesview"), seqChoice("showhidden"), seqChoice("lengthmode"), headChoice("play"), headChoice("link"),
      // what a change of the number on `mem` does: only names the slot of the next `load`, plays it now (legato), or cues it to the cue point, where
      // it starts on its first step (restart) or keeps the head's position (legato); the lead plays before the cue point. On the face, so a song track can choose it by a cable
      { ...mkChoice("slotchange", "slot change", ["ignore", "play now", "cue restart", "cue legato"]), connectable: true },
      // the cue point: the loop end, every `cue steps` steps of the pass (counted from its start, the loop end too), or the next rise of a sync input (the names of the inputs
      // are shown)
      { ...cueAtChoice(),
        // (with a countdown on `left` the switch a `mem` change asks for comes when it runs out: `cue at` has no meaning then)
        whenInput: { slot: "left", connected: false } },
      cueStepsChoice(),
      // with follow on an edit of the tape plays at once and is temporary (red: store keeps it), or goes into the playing slot too; with follow
      // off the edit buffer is offline whatever it says
      { ...mkChoice("writethrough", "write through", ["off", "on"]), menu: true },
      // freeze: the Head's (one definition for both); follow: the editor shows the slot that plays and moves with it. No `mode` and no `goto lands`: the step menu has goto now and
      // goto cue
      mkChoice("follow", "follow", ["off", "on"]),
      headChoice("freeze")],
    // the Sequence's lane settings, and the lead and tail of the editor's sequence: the lengths (lane settings), the cells (16 to a lane) and the take flags
    tables: { ...seq.tables, leadlen: new Array<number>(LANES_MAX).fill(0), taillen: new Array<number>(LANES_MAX).fill(0), takelead: new Array<number>(LANES_MAX).fill(1), taketail: new Array<number>(LANES_MAX).fill(1), freeloop: new Array<number>(LANES_MAX).fill(0), loopfrom: new Array<number>(LANES_MAX).fill(0), loopto: new Array<number>(LANES_MAX).fill(0),
      leadcells: new Array<number>(LANES_MAX * EDGE_CELLS).fill(EMPTY), tailcells: new Array<number>(LANES_MAX * EDGE_CELLS).fill(EMPTY), edgeslot: new Array<number>(LANES_MAX).fill(-1) },
    laneGrids: { x: [0, 0], y: [0, 0] },
    names: new Array<string>(LANES_MAX).fill(""),
    layout: [
      { at: [0, 0], knob: "length" },
      { at: [0, 2], knob: "delay" },
      { at: [0, 4], knob: "div" },
      { at: [2, 0], knob: "from" },
      { at: [4, 0], knob: "to" },
      { at: [4, 0], span: [1, 2], toggle: "link", seam: true },
      { at: [2, 2], span: [2, 1], button: "play" },
      // (freeze beside play, length mode where freeze was, pre div where length mode was; cue steps is in the menu)
      { at: [4, 2], span: [2, 1], button: "freeze" },
      { at: [2, 3], span: [2, 1], button: "follow" },
      { at: [4, 3], span: [2, 1], button: "lengthmode" },
      { at: [2, 4], span: [2, 1], value: "prediv", label: true },
      { at: [4, 4], span: [2, 1], button: "slotchange" },
      { at: [2, 5], span: [2, 1], button: "cueat" },
      // the steps until the next cue point (read only)
      { at: [4, 5], span: [2, 1], display: "cueleft" },
      { at: [CONTROLS, 0], span: [SEQUENCER_DISPLAY, 6], display: "pages", grow: true },
    ],
  }))),
  resize: { min: CONTROLS + SEQUENCER_DISPLAY, max: 96 },
};
