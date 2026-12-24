// echo: the description of the module (what it has and how it looks); its code is next to this file.

import type { LayoutItem, ModuleKind } from "../types.ts";
import { idKnob, kind, mkChoice, mkKnob, mkSlot } from "../helpers.ts";
import { LONG_NOTES, PAN_SHAPES, PAN_SIDES } from "./core.ts";
import { clockSlot, CLOCK_RENAMES } from "../sync.ts";

/** The most echoes of a note. */
export const ECHO_MAX = 8;

/** The width of the display in grid columns: it runs the whole height of the module, to the right of the knobs. */
export const DISPLAY_WIDTH = 3;

/** The module is as high as every module: three knob rows on the standard grid (no framed groups, as in the other modules): the delay, the velocity and the pan, one row each; the display runs the whole height to their right. */
const layout: LayoutItem[] = [
  // the repetitions, turned a quarter round: the note at the top, the echoes below it at their real times, a line for each (how loud, or how far it is panned) and which of them sound now
  { at: [6, 0], span: [DISPLAY_WIDTH, 6], display: "echo" },
  // the delay: how many echoes, how far apart (in 1/16 notes with a clock cable, in ms without one: the other knob is not there), and how that changes (faster: a bouncing ball, slower)
  { at: [0, 0], knob: "count" },
  { at: [2, 0], knob: "time" },
  { at: [2, 0], knob: "ms" },
  { at: [4, 0], knob: "accel" },
  // the velocity: how much quieter each echo is, how that bends along the repetitions, and what a note that is longer than the time between two echoes does
  { at: [0, 2], knob: "falloff" },
  { at: [2, 2], knob: "fallcurve" },
  { at: [4, 2], span: [2, 1], button: "overlap" },
  // the pan: how far the echoes are panned (none at 0), how that bends along the repetitions, to which side the first one goes, and the shape of the spread
  { at: [0, 4], knob: "pan" },
  { at: [2, 4], knob: "pancurve" },
  { at: [4, 4], span: [2, 1], button: "panside" },
  { at: [4, 5], span: [2, 1], button: "panshape" },
];

export const echoDefinition: ModuleKind = { ...kind("echo", "Echo", "processor", "echoes of notes: later, quieter, panned left and right", () => ({
  // the notes come in through pitch, gate and velocity (they find the MIDI in of the Track by themselves) and go out through the same three: the notes first, in their place, then the echoes in rounds
  // (voice i of echo k is output voice k * n + i); `pan` has the same layout. The velocity that comes in is 100 %, the pan that comes in the centre of the echoes (no cable: the middle).
  // `seed`: the draws of the pan side random (the same seed and echo give the same pan; without a cable the draws are free)
  inputs: [
    mkSlot("pitch"), mkSlot("gate"), mkSlot("velocity"),
    { name: "pan", type: "value" as const, conn: "none" as const },
    // the ticks of the Clock: a time in 1/16 notes is counted in them; without a cable the time is in ms. When the ticks stop the echoes play out on the timer
    clockSlot(),
    // a rise ends every echo that sounds and drops those to come (the Clock's stop on it cuts the echoes at a stop; without it they play out)
    { name: "reset", type: "event" as const, conn: "none" as const, manual: true },
    { name: "seed", type: "value" as const, conn: "none" as const },
    // lists that make a pattern of the repetitions (element k is echo k; the longest connected list says how many echoes there are, `count` is not used then): `velocities` the share of the velocity
    // that comes in (0 is a rest), `pans` the pan around the centre, `delays` the distances between the echoes as values of the knob `time`: a multitap delay
    // (only there while `multitap` is on: the menu of the module)
    { name: "velocities", type: "value" as const, conn: "none" as const, optional: "multitap" },
    { name: "pans", type: "value" as const, conn: "none" as const, optional: "multitap", manual: true },
    { name: "delays", type: "value" as const, conn: "none" as const, optional: "multitap" },
  ],
  outputs: ["pitch", "gate", "velocity", "pan"],
  knobs: [
    // 0 switches the echoes off: the notes pass through
    { ...mkKnob("count", "count", 0, ECHO_MAX, 3), zeroText: "off" },
    // the distance of two echoes in sixteenth notes (32nd notes: the right mouse button on the knob), as the step of the Turing module
    { ...mkKnob("time", "time", 1, 64, 3, "/16"), rangeByChoice: { choice: "stepunit", ranges: [[1, 64], [1, 128]] }, unitByChoice: { choice: "stepunit", units: ["/16", "/32"] }, whenInput: { slot: "clock", connected: true }, hideWhenOff: true },
    // without a clock cable the distance is in ms; the turn is logarithmic, so the low end is fine (fine at the low end: 50 ms is the shortest, 4 s the longest)
    { ...mkKnob("ms", "time", 50, 4000, 250, "ms"), curve: "log" as const, whenInput: { slot: "clock", connected: false }, hideWhenOff: true },
    // each gap is shorter (above 0: faster, like a bouncing ball) or longer (below 0) than the one before; 0 keeps them equal
    { ...mkKnob("accel", "accel", -100, 100, 0, "%"), defaults: [0] },
    { ...mkKnob("falloff", "falloff", 0, 127, 64), format: "percent" as const },
    // the bend of the falloff along the repetitions: 0 straight, below it the first echoes drop fast, above it the last ones; drawn as a curve in a frame
    { ...mkKnob("fallcurve", "vel curve", -100, 100, 0, "%"), face: "falloff" },
    // how far the echoes are panned from the pan of the note: 0 is none, 100 % the full side
    { ...mkKnob("pan", "pan", 0, 127, 0), format: "percent" as const },
    // the pan along the repetitions: the same curve as the velocity curve, how much of the pan is left at each echo (+100 %: all the same, 0 a straight fall to the centre, -100 % the first echo at once at the centre)
    { ...mkKnob("pancurve", "pan curve", -100, 100, 100, "%"), face: "pan", defaults: [100, 0] },
    // the salt of its draws
    idKnob(),
  ],
  choices: [
    // what the echoes of a note that is longer than the time between them do: each is cut where the next begins (retrigger), they run into one long one (prolong), none are made (no echo), or the ones that are due while one sounds are left out (skip)
    { ...mkChoice("overlap", "long notes", LONG_NOTES.slice()), plain: true, connectable: true },
    { ...mkChoice("panside", "first echo", PAN_SIDES.slice()), plain: true, connectable: true },
    // how the pan is spread along the repetitions: a falling ramp (spread out at first, in to the centre with each echo), a rising ramp (from the centre out), a triangle (out and back in)
    { ...mkChoice("panshape", "shape", PAN_SHAPES.slice()), plain: true, icons: ["ramp-down", "ramp-up", "triangle"], connectable: true },
    // the lists that make a pattern (the multitap) are slots only while this is on (the menu of the module)
    mkChoice("multitap", "multitap inputs", ["off", "on"]),
    mkChoice("stepunit", "step unit", ["1/16", "1/32"]),
  ],
  layout,
})), slotRenames: CLOCK_RENAMES };
