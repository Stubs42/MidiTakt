// head: the description of the module (what it has and how it looks); its code is next to this file.

import type { LayoutItem, ModuleKind } from "../types.ts";
import { idKnob, kind, mkChoice, mkKnob } from "../helpers.ts";
import { DIRECTIONS, ENDS, PLAYS } from "./core.ts";
import { HEAD_LANES_MAX } from "./ops.ts";

const layout: LayoutItem[] = [
  // the tapes of all lanes, the loop markers and the head, across the width of the module, on top
  { at: [0, 0], span: [6, 2], display: "tape" },
  { at: [0, 2], knob: "div" },
  { at: [2, 2], knob: "from" },
  { at: [4, 2], knob: "to" },
  // the square toggle between the knobs of the loop range: linked, they move together
  { at: [4, 2], span: [1, 2], toggle: "link", seam: true },
  { at: [0, 4], knob: "stride" },
  { at: [2, 4], span: [2, 1], button: "direction" },
  { at: [2, 5], span: [2, 1], button: "play" },
  // the ends of a bounce and the seed of the random direction belong to different directions, so they share one place right of the direction
  { at: [4, 4], span: [2, 1], button: "ends" },
  { at: [4, 4], span: [2, 1], value: "seed", label: true },
  // the playback switches (as on the Sequencer: mode above freeze)
  { at: [4, 5], span: [2, 1], button: "mode" },
  { at: [4, 6], span: [2, 1], button: "freeze" },
];

export const headDefinition: ModuleKind = kind("head", "Head", "modulator", "a head that plays the tapes of Turing lanes: loop range, direction, stride", () => ({
  // `tape n`: a list of values (the `tape n` of a Turing lane, or a name that is published): no bus flag, it is connected by hand; the + slot adds a lane (an input and an output), the first lane is
  // the master (it says how long the tape is for `to` = end). `step`: the events that step it (a 1/16 clock of the Track or the `step` of a module before it, found by name). `reset`: a rise sends the head to the start of its loop. `value n`: the value of the tape of lane n at the
  // head (a list of one); `step`: an event at every advance; `loop`: an event at the start of every pass of the loop (and at a reset)
  inputs: [
    { name: "step", type: "event" as const, conn: "auto" as const },
    { name: "reset", type: "event" as const, conn: "auto" as const },
    // `pos`: a step number, 0 is `from`, taken round the loop range. Alone it places the head (no stepping by itself: every new number is a step); with `set pos` the head steps as
    // always and a rise of `set pos` sends it to `pos` (to `from` without a pos cable, a reset): that place is played, the next step goes on from it
    { name: "pos", type: "value" as const, conn: "none" as const },
    { name: "set pos", type: "event" as const, conn: "none" as const },
    // `weights`: a list (a lane's tape, or a published name; no bus flag): how likely each step is for the direction random (step i of the tape has weight i; a step with 0 is never drawn, all 0 or not connected: all equal)
    { name: "weights", type: "value" as const, conn: "none" as const },
    { name: "tape 1", type: "value" as const, conn: "none" as const },
  ],
  // `reset`: the `reset` input passed on (its `step` is its own: it steps by div and stride)
  outputs: ["step", "loop", "reset", "value 1"],
  outTypes: { step: "event", loop: "event", reset: "event" },
  thru: { reset: "reset" },
  laneSlots: { input: "tape", output: "value", max: HEAD_LANES_MAX, fixedOutputs: ["step", "loop", "reset"] },
  // the settings of each lane: `gated` (1: every step with a high value is a new gate: the output goes low for a millisecond before it)
  // and what the display of each lane does: `fmt` (14 bit, 7 bit, pitch, drum velocity), `overlay` (where the drum bar stands), `fit` (the bars are scaled to the range of the Turing lane), `bipolar` (bars from
  // the middle), `style` (bars or a stepped line): -1 is "as the Turing lane that the lane reads" (the default); `hidden` (1: the lane is not shown)
  tables: { gated: new Array<number>(HEAD_LANES_MAX).fill(0), fmt: new Array<number>(HEAD_LANES_MAX).fill(-1), overlay: new Array<number>(HEAD_LANES_MAX).fill(-1), fit: new Array<number>(HEAD_LANES_MAX).fill(-1), bipolar: new Array<number>(HEAD_LANES_MAX).fill(-1), style: new Array<number>(HEAD_LANES_MAX).fill(-1), hidden: new Array<number>(HEAD_LANES_MAX).fill(0) },
  knobs: [
    // div: the head moves on every div-th event of its `step` input (1: on every one)
    { ...mkKnob("div", "div", 1, 128, 1), morph: "switch" as const },
    // the loop range in steps of the tape (1 is the first): from, and to (0, shown as "end": the end of the tape of the first lane; more than the tape is long: the tape repeats)
    { ...mkKnob("from", "from", 1, 128, 1), fine: 0.25 },
    { ...mkKnob("to", "to", 0, 128, 0), fine: 0.25, zeroText: "end" },
    // the steps one advance moves (forward, backward, bounce; random ignores it)
    mkKnob("stride", "stride", 1, 16, 1, "×"),
    // the draws of the direction `random`: 0 (shown as "random") is free, never the same twice; another number gives the same positions in every pass (the draw belongs to the number and to the
    // place in the pass). A number can come from another module (a Random, a Seed output)
    { ...mkKnob("seed", "seed", 0, 16383, 0), morph: "switch" as const, step: 16, fine: 2, input: { read: "number" as const, mode: 0 }, zeroText: "random", when: { choice: "direction", values: [3] }, hideWhenOff: true },
    idKnob(),
  ],
  choices: [
    { ...mkChoice("direction", "direction", DIRECTIONS), plain: true, connectable: true },
    { ...mkChoice("play", "play", PLAYS), plain: true, connectable: true },
    // which ends of a bounce are played twice (only for the bounce)
    { ...mkChoice("ends", "bounce ends", ENDS), plain: true, when: { choice: "direction", values: [2] }, connectable: true },
    // link: when it is on, a change of `from` or `to` moves the other one by the same amount (the loop slides over the tape)
    mkChoice("link", "link", ["off", "on"]),
    // how many lanes the display shows at once (all of them by default; fewer for more detail, then they scroll), and whether the hidden lanes are shown
    mkChoice("lanesview", "lanes in view", ["all", ...Array.from({ length: HEAD_LANES_MAX }, (_x, i) => String(i + 1))]),
    mkChoice("showhidden", "show hidden lanes", ["no", "yes"]),
    // (the Sequencer takes these three from here) a click on a step in goto mode lands the head there at the next step, or where the pass
    // would end; freeze: the step input is ignored, the step holds; mode: a click on a step of the display does nothing, or the head goes there
    { ...mkChoice("gotolands", "goto lands", ["next step", "loop end"]), menu: true },
    mkChoice("freeze", "freeze", ["off", "on"]),
    mkChoice("mode", "mode", ["edit", "goto"]),
  ],
  layout,
}));
