// progress: the description of the module (what it has and how it looks); its code is next to this file. A chord sequencer: its steps hold chords written by
// name; it puts out what Harmony puts out (the scale the chord is drawn from, the chord, the places of the chord for Voice, the home scale), so it can take Harmony's place in a patch.

import type { LayoutItem, ModuleKind } from "../types.ts";
import { idKnob, kind, mkChoice, mkKnob } from "../helpers.ts";
import { PITCH_CENTER } from "../harmony/core.ts";
import { MODES } from "./standard.ts";
import { headDefinition } from "../head/definition.ts";
import { cueAtChoice, cueStepsChoice, syncInputs } from "../slotcue.ts";
import { PROGRESS_MIN_STEPS, PROGRESS_STEPS_MAX, defaultProgressTables } from "./ops.ts";

/** The width of a step of the chord row in grid columns (room for long chord names). */
export const PROGRESS_STEP_W = 2;

// two areas: on the left the global widgets, which cannot be locked to a step: length and div (fields sharing a cell) over root over mode and center (they
// share the cell, mode on top); the list of the styles chosen over cadence over turnaround; on the right the steps: the chord row on top and the knobs that can be locked to a step in the
// rows under it: span, rise, style, signature, substitute, borrow; colour, max notes, tension, surprise, lead into. The chord row is as long as the progression (no pages, no handle; the page sets its width, see
// `progressGrowWidth`), at least `PROGRESS_MIN_STEPS`
/** The first grid column of the steps area (the global area is two knob cells wide; the steps area follows it at once: the margin of a step is the gap). */
export const PROGRESS_STEPS_X = 4;
const X = PROGRESS_STEPS_X;
const layout: LayoutItem[] = [
  // length and div as fields, sharing the first cell
  { at: [0, 0], span: [2, 1], value: "length", label: true },
  { at: [0, 1], span: [2, 1], value: "div", label: true },
  { at: [0, 2], knob: "root" },
  { at: [0, 4], span: [2, 1], button: "mode" },
  { at: [0, 5], span: [2, 1], value: "center", label: true },
  // the styles chosen: a list in one cell; under it the methods that belong to the progression, not to a step
  { at: [2, 0], span: [2, 2], display: "styles" },
  { at: [2, 2], knob: "cadence" },
  { at: [2, 4], knob: "turnaround" },
  { at: [X, 0], span: [PROGRESS_MIN_STEPS * PROGRESS_STEP_W, 2], display: "chords", grow: true },
  { at: [X, 2], knob: "span" },
  { at: [X + 2, 2], knob: "rise" },
  { at: [X + 4, 2], knob: "style" },
  { at: [X + 6, 2], knob: "signature" },
  { at: [X, 4], knob: "colour" },
  { at: [X + 2, 4], knob: "complexity" },
  { at: [X + 4, 4], knob: "tension" },
  { at: [X + 6, 4], knob: "surprise" },
  // the methods that can be locked to a step
  { at: [X + 8, 2], knob: "substitute" },
  { at: [X + 10, 2], knob: "borrow" },
  { at: [X + 8, 4], knob: "lead" },
  { at: [X + 10, 4], knob: "temperature" },
];

/** The words of a mode's name shortened when it is longer than 10 characters, then, still too long, the name of the mode it is built on. */
const MODE_WORDS: [RegExp, string][] = [[/minor/g, "min"], [/major/g, "maj"], [/natural/g, "nat"], [/augmented/g, "aug"], [/melodic/g, "mel"], [/harmonic/g, "harm"], [/dominant/g, "dom"]];
const MODE_ROOTS: [RegExp, string][] = [[/Mixolydian/g, "Mixo"], [/Phrygian/g, "Phryg"], [/Locrian/g, "Loc"], [/altered/g, "alt"], [/Lydian/g, "Lyd"]];
/** The text of a mode in its button: the name up to 10 characters (9 and 10 drawn smaller), else shortened. */
export function modeShort(name: string): string {
  const len = (t: string): number => [...t].length;
  let t = name;
  for (const table of [MODE_WORDS, MODE_ROOTS]) {
    if (len(t) <= 10) return t;
    for (const [re, to] of table) t = t.replace(re, to);
  }
  return t;
}

/** The outputs with the names of Harmony's, so that Voice and the Quantizers find them as they find Harmony's; and a pair to hear the chords by themselves. */
export const PROGRESS_OUTPUTS = ["mother scale", "mother weights", "child scale", "child weights", "child chord", "chord gates", "chord positions", "center", "scale change", "chord change", "pitch", "gate"];

export const progressDefinition: ModuleKind = kind("progress", "Progress", "source", "a chord sequencer: chords by name, the scales and chords Harmony would put out", () => ({
  // `step`: the events that move it (the step of a Turing or a published Step, found by name); `reset`: back to the first step
  inputs: [
    { name: "step", type: "event" as const, conn: "auto" as const },
    { name: "reset", type: "event" as const, conn: "auto" as const },
    // the draws of the plan: none or 0, free (a new plan every round); a number, the same rounds from every reset
    { name: "seed", type: "value" as const, conn: "none" as const },
    // the memory slot (1..16, as the Turing's `mem`): a change of the number loads the slot; the first number it gets only selects it
    { name: "mem", type: "value" as const, conn: "none" as const, manual: true },
    // the sync inputs (as the Sequencer's): a cue on `mem` can land on the rise of one (`cue at`)
    ...syncInputs(),
  ],
  // `step` and `reset`: the inputs passed on, so the modules after it get them as a bus
  outputs: [...PROGRESS_OUTPUTS, "step", "reset", "mem"],
  // (`step` is written by the module: frozen, it sends none)
  thru: { reset: "reset" },
  outTypes: { step: "event" as const, reset: "event" as const, "mother scale": "pitch" as const, "child scale": "pitch" as const, "child chord": "pitch" as const, "chord gates": "gate" as const, "chord positions": "value" as const, center: "pitch" as const, "scale change": "event" as const, "chord change": "event" as const, pitch: "pitch" as const, gate: "gate" as const },
  knobs: [
    // the home: its root (the chords are written relative to it: a new root transposes the progression) and its mode (the choice `mode`)
    { ...mkKnob("root", "root", 0, 11, 0), format: "pc" as const, morph: "switch" as const },
    { ...mkKnob("length", "length", 1, PROGRESS_STEPS_MAX, 8), morph: "switch" as const },
    // div: a step on every div-th event of `step` (the first after a reset is one), as the Turing; 16 new: a bar of 16ths a step
    { ...mkKnob("div", "div", 1, 128, 16), morph: "switch" as const },
    { ...mkKnob("center", "center", 0, 127, PITCH_CENTER), format: "note" as const },
    // the plan: span, the farthest harmonic distance a chord may go (0: as written); rise, how the chances spread over the distance (the curve of the Quantizer)
    { ...mkKnob("span", "span", 0, 16, 0), fine: 0.25 },
    { ...mkKnob("rise", "rise", 0, 127, 64), format: "percent" as const },
    // the weight of the styles chosen: 0, they are ignored; 100 %, only the songs of the styles count
    { ...mkKnob("style", "style", 0, 127, 64), format: "percent" as const },
    // the weight of the character of the home's mode in the ranking: 50 % the weight 20; 0 off, 100 % twice
    { ...mkKnob("signature", "signature", 0, 127, 64), format: "percent" as const },
    // the most notes a chord may have: 3 triads, 4 sevenths, 5 ninths, 6 elevenths and thirteenths, 7 all
    { ...mkKnob("complexity", "max notes", 3, 7, 3), defaults: [3, 4], morph: "switch" as const }, // 3 new: triads, a double tap 3 / 4
    // the chance that the plan colours a chord it chose with a richer one on the same root (Cmaj7, Cadd9, Am9 …)
    { ...mkKnob("colour", "colour", 0, 127, 0), format: "percent" as const },
    // which chords the ranking prefers by their tension: 50 % as it was (a little against tension), less: consonant ones, more: tense ones (sevenths, diminished, altered)
    { ...mkKnob("tension", "tension", 0, 127, 64), format: "percent" as const },
    // how bound to familiar phrases: 0 the long runs of chords decide (the phrases as songs play them), 50 % as before, 100 % only the neighbours (each chord fits them, the phrase is free)
    { ...mkKnob("surprise", "surprise", 0, 127, 64), format: "percent" as const },
    // how strictly the plan follows the ranking: 50 % as before; less, the best ranked chords; more, the ranking counts less and less (span and rise still limit)
    { ...mkKnob("temperature", "temp", 0, 127, 64), name: "temperature", format: "percent" as const },
    // the methods in the plan: how much each lifts the chords it proposes (0: off); `lead` is read on the step led into, cadence and turnaround belong to the progression (no lock)
    { ...mkKnob("substitute", "substitute", 0, 127, 0), format: "percent" as const },
    { ...mkKnob("borrow", "borrow", 0, 127, 0), format: "percent" as const },
    { ...mkKnob("lead", "lead into", 0, 127, 0), format: "percent" as const },
    { ...mkKnob("cadence", "cadence", 0, 127, 0), format: "percent" as const },
    { ...mkKnob("turnaround", "turn", 0, 127, 0), name: "turnaround", format: "percent" as const },
    // the step whose chord is heard on `pitch` / `gate` while it is clicked in the chord row (1..64; 0: none): set by the page, not shown
    { ...mkKnob("listen", "listen", 0, PROGRESS_STEPS_MAX, 0), connectable: false, morph: "switch" as const },
    // the dice: the seed of the editor's plan with follow off, thrown on the page (0: free); not stored with a slot, and the seed input never draws it
    { ...mkKnob("dice", "dice", 0, 16383, 0), connectable: false, morph: "switch" as const },
    // the salt of its draws
    idKnob(),
  ],
  choices: [
    { ...mkChoice("mode", "mode", MODES.map((md) => md.name), 0), plain: true, short: MODES.map((md) => modeShort(md.name)), fit: true, connectable: true },
    // the chord row shows the Roman numerals under the names (the view for the pros)
    mkChoice("numerals", "Roman numerals", ["off", "on"], 0),
    // follow (as the Sequencer's): on, what the editor holds plays; off, offline editing — the module plays on, the edits are not heard until store and a load
    // or follow on again
    { ...mkChoice("follow", "follow", ["off", "on"], 1), menu: true },
    // freeze: the Head's (one definition): the step events are ignored, the chord holds, no step goes out; not stored with a slot
    headDefinition.make("x", 0).choices!.find((x) => x.id === "freeze")!,
    // what a change of the number on `mem` does (the Sequencer's switch): only selects (ignore), plays the slot now (as before), or cues it to the cue point, where it
    // starts on its first step (restart) or keeps the step (legato); the cue point is the end of the progression, every `cue steps` steps, or a sync input
    { ...mkChoice("slotchange", "slot change", ["ignore", "play now", "cue restart", "cue legato"], 1), menu: true },
    { ...cueAtChoice(), menu: true },
    cueStepsChoice(),
  ],
  tables: defaultProgressTables(),
  layout,
}));
