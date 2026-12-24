// funcgen: the description of the function generator (envelope and LFO in one module); its code is next to this file.

import type { LayoutItem, Module, ModuleKind } from "../types.ts";
import { kind, mkChoice, mkKnob, mkSlot } from "../helpers.ts";
import { POINTS_MAX, WAVES } from "./core.ts";
import { TIME_MAX } from "./ops.ts";
import { clockSlot, CLOCK_RENAMES } from "../sync.ts";

/** The width of the display, which is also the editor of the points, in grid columns (the module can be made wider: the display and the button of the shape grow), and its height in grid rows. */
export const DISPLAY_COLS = 6;
export const DISPLAY_ROWS = 2;

/** The layout of the module (a wave has `skew` and `phase`, a curve of points has `decay`: the knob that does not apply is not there). */
export function funcgenLayout(_m: Module): LayoutItem[] {
  return [
    // the curve (or the wave) with the level that runs through it
    { at: [0, 0], span: [DISPLAY_COLS, DISPLAY_ROWS], display: "curve", grow: true },
    // the shape across the whole width, and under it the unit of the times, one-shot or loop, and what a gate does
    { at: [0, 2], span: [DISPLAY_COLS, 1], button: "shape", grow: true },
    { at: [0, 3], span: [2, 1], button: "unit" },
    { at: [2, 3], span: [2, 1], button: "repeat" },
    { at: [4, 3], span: [2, 1], button: "restart" },
    // the knobs: the time of one round (the length of the curve, the period of a wave), then what the shape has
    { at: [0, 4], knob: "length" },
    // `skew` is in the same place for every shape; then a curve of points has `decay`, a wave `phase`
    { at: [2, 4], knob: "skew" },
    { at: [4, 4], knob: "decay" },
    { at: [4, 4], knob: "phase" },
  ];
}

/** What a step is in ms at 120 bpm, for the conversion of the times when the unit changes: 1/128 (500 ms a quarter note, 32 steps), ms, a quarter note (slow sync), a second (slow). */
const MS_PER_STEP = [500 / 32, 1, 500, 1000];

/** The module can be made wider with the handle at its right edge: the display and the button of the shape grow. */
const withResize = (k: ModuleKind): ModuleKind => ({ ...k, resize: { min: DISPLAY_COLS, max: 32 } });

const per = (v: number): number[] => new Array<number>(POINTS_MAX).fill(v);
const first = (head: number[], rest = 0): number[] => [...head, ...per(rest).slice(head.length)];

export const funcgenDefinition: ModuleKind = { ...withResize(kind("funcgen", "Function", "modulator", "an envelope and an LFO: a curve of points with a sustain point, or a wave", () => ({
  // `gate`: the notes (the sustain lasts as long as any gate is high); `reset`: a rise starts the curve again
  // `step`: when it is connected the curve is played by steps: `reset` takes it back to the first point, each rise runs it to the next step point (the points with the step mark) and it waits there; the gate and the
  // sustain point do nothing then
  // `clock`: the ticks of the Clock: synced, the times are counted in them; without a cable sync is off
  inputs: [mkSlot("gate"), { name: "reset", type: "event" as const, conn: "none" as const, manual: true }, { name: "step", type: "event" as const, conn: "none" as const, manual: true }, clockSlot()],
  // `loop`: an event when the sustain loop or the repeat begins again; `end`: an event when the curve has ended
  // `step` and `reset`: the inputs passed on (its own inputs stay unconnected by default: a cable on `step` plays the curve by steps)
  outputs: ["out", "loop", "end", "step", "reset"],
  outTypes: { loop: "event", end: "event", step: "event", reset: "event" },
  thru: { step: "step", reset: "reset" },
  knobs: [
    // (the output is always 0 to 100 %: the depth, a bipolar signal and an offset are for an Attenuator after it)
    // the time of one round, in the unit of the times: the length of the curve of the points, from the first to the last point (without the time the sustain point is held; the last point is at the right end of the
    // display and dragging it to the side changes this), or the cycle of a wave
    { ...mkKnob("length", "length", 1, TIME_MAX[0], 128, "/128"), format: "fraction" as const, rangeByChoice: { choice: "unit", ranges: [[1, TIME_MAX[0]], [1, TIME_MAX[1]], [1, TIME_MAX[0]], [1, TIME_MAX[1]]], defs: [128, 1000, 4, 1], convert: MS_PER_STEP }, unitByChoice: { choice: "unit", units: ["/128", "ms", "/4", "s"] } },
    // a bend of time round the middle of the round: a wave leans over (a triangle becomes a saw, a square changes its pulse), a curve of points takes more time for its first half (above 0) or for its second half
    { ...mkKnob("skew", "skew", -100, 100, 0, "%"), defaults: [0] },
    // where in its cycle a wave is at the start (and at a restart): -180 to +180 degrees
    { ...mkKnob("phase", "phase", -180, 180, 0, "°"), defaults: [-180, -90, 0, 90, 180], when: { choice: "shape", values: [1, 2, 3] }, hideWhenOff: true },
    // the time the sustain factor takes to fall from 1 to 0 (the largest value: none), in the unit of the times: 1/128 notes, or ms
    { ...mkKnob("decay", "decay", 1, TIME_MAX[0], TIME_MAX[0], "/128"), format: "fraction" as const, rangeByChoice: { choice: "unit", ranges: [[1, TIME_MAX[0]], [1, TIME_MAX[1]], [1, TIME_MAX[0]], [1, TIME_MAX[1]]], convert: MS_PER_STEP }, unitByChoice: { choice: "unit", units: ["/128", "ms", "/4", "s"] }, maxText: "none", when: { choice: "shape", values: [0] }, hideWhenOff: true },
  ],
  choices: [
    { ...mkChoice("shape", "shape", ["points", ...WAVES]), plain: true },
    // the unit of the times: 1/128 notes (at the tempo of the page) or milliseconds
    // synced needs the ticks of a clock (a cable on `clock`): without one the button shows ms and does nothing. The slow options (menu of the module: slow on/off) count the times in seconds (ms: s) and, synced, in quarter
    // notes (1/128: 1/4), so an LFO can take minutes or up to 256 bars; a click on the button switches synced and ms and keeps the slow setting
    { ...mkChoice("unit", "time", ["synced", "ms", "slow sync", "slow s"]), plain: true, needs: "clock", cycle: [1, 0, 3, 2], offShows: [1, 1, 3, 3] },
    // without a gate there is nothing to restart it: the button shows free and does nothing
    { ...mkChoice("restart", "restart", ["free", "new gate", "each gate"], 1), plain: true, needs: "gate" },
    // one round and then it rests (it starts with a gate, as `restart` says, or with `reset`), or round after round: with `restart` free a loop runs by itself (an LFO). The id stays `repeat`: 0 is one-shot, 1 is loop
    { ...mkChoice("repeat", "play", ["one-shot", "loop"]), plain: true },
  ],
  // the points: the place in the curve (permille of its length: the first at 0, the last at 1000), the level (permille), the shape of the segment to the next, and a mark (1: the sustain point, only one, not the
  // first or the last); `count[0]` is how many there are (an ADSR to begin with: attack, decay, the sustain, the end of the release; the length is one bar, 1/1: the attack and the decay are about a sixteenth note each, the sustain point is an eighth note in)
  tables: {
    time: first([0, 63, 125, 1000]),
    level: first([0, 1000, 600, 0]),
    shape: first([1, 1, 1, 1], 1),
    mark: first([0, 0, 1, 0]),
    count: first([4]),
  },
  layout: [],
}))), slotRenames: CLOCK_RENAMES };
