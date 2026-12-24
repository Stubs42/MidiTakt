// arp: the description of the module (what it has and how it looks); its code is next to this file.

import type { LayoutItem, Module, ModuleKind } from "../types.ts";
import { idKnob, kind, mkChoice, mkKnob, mkSlot } from "../helpers.ts";
import { DIRECTIONS, OCTAVES_MAX, ORDER_MAX, RESTARTS, STEPS_MAX, USER_ORDERS, WRAPS, userTables } from "./core.ts";

/** What the buttons of the main page show (they are a knob wide; the menus and tooltips have the names). */
const DIRECTIONS_SHORT = ["up", "down", "pendulum", "pend. ×2", "as played", "random", "user 1", "user 2", "user 3", "user 4"];
const WRAPS_SHORT = ["same oct", "oct up", "oct down"];
const RESTARTS_SHORT = ["free", "first note", "new note"];

/** The user's orders as a new module has them: each the notes 1 to 8 in turn, no octave changes (four orders, each with its two tables). */
export const defaultOrderTables = (): Record<string, number[]> => {
  const out: Record<string, number[]> = {};
  for (let n = 1; n <= USER_ORDERS; n++) {
    const t = userTables(n);
    out[t.order] = Array.from({ length: ORDER_MAX }, (_, i) => (i < 8 ? i + 1 : 0));
    out[t.octave] = new Array<number>(ORDER_MAX).fill(0);
  }
  return out;
};

/** The width of the module in grid units. */
export const PAGE_WIDTH = 6;

/** The layout of the module (one page: the user's order is edited in the display). */
export function arpLayout(_m: Module): LayoutItem[] {
  // the preview of the cycle in the first row (the editor of the user's order); then steps, div and gate; then order and restart, the octaves, wrapped notes
  return [
    { at: [0, 0], span: [PAGE_WIDTH, 2], display: "roll" },
    { at: [0, 2], knob: "steps" },
    { at: [2, 2], knob: "div" },
    { at: [4, 2], knob: "glen" },
    { at: [0, 4], span: [2, 1], button: "direction" },
    { at: [0, 5], span: [2, 1], button: "restart" },
    { at: [2, 4], knob: "oct" },
    { at: [4, 4], span: [2, 1], button: "wrap" },
    { at: [4, 5], span: [2, 1], button: "view" },
  ];
}

export const arpDefinition: ModuleKind = kind("arp", "Arp", "processor", "a chord as a sequence: its order, a cycle of fixed length, octaves", () => ({
  // `pitch`, `gate`, `velocity`: the chord (voices, as MIDI in makes them with 16 voices); `step`: the events that step it (a 1/16 clock of the Track, or the `step` of a module before it); `reset`: a rise restarts the cycle and the grid at the next tick.
  // `seed`: the draws of the order `random`: without a cable they are free (never the same twice); with one the number on it and the place in the cycle decide every draw, so the same seed gives the same order.
  // One voice comes out.
  inputs: [mkSlot("pitch"), mkSlot("gate"), mkSlot("velocity"), { name: "step", type: "event" as const, conn: "auto" as const }, { name: "reset", type: "event" as const, conn: "auto" as const }, { name: "seed", type: "value" as const, conn: "none" as const }],
  // `step`: a pulse at every step of the module (it goes on to what comes after it)
  // `reset`: the `reset` input passed on (its `step` is its own)
  outputs: ["gate", "pitch", "velocity", "step", "reset"],
  outTypes: { step: "event" as const, reset: "event" as const },
  thru: { reset: "reset" },
  knobs: [
    // div: the module steps on every div-th event of its `step` input (1: on every one)
    { ...mkKnob("div", "div", 1, 128, 1), morph: "switch" as const },
    // the length of the cycle in steps; 0 (auto): as many steps as there are notes in the order
    { ...mkKnob("steps", "steps", 0, STEPS_MAX, 0), zeroText: "auto" },
    // how long a note sounds, as a percentage of the step (100 %: the gate still falls for a moment, so every step is a new note)
    // the length of a gate as a part of the step: 0..127 like the other knobs that are a share (a source that is connected sweeps all of it), shown as 0 to 100 %; 64 is 50 %
    { ...mkKnob("glen", "gate", 0, 127, 64), format: "percent" as const },
    // the copies of the chord: 0 the chord as played, +1 the chord and a copy an octave higher, -1 a copy an octave lower, up to 4; the order plays over all of it.
    // (Not for the user's order: its steps have octaves of their own. The id is new with a module saved before has `octaves`, counted as the octaves of the cycle)
    { ...mkKnob("oct", "octaves", -OCTAVES_MAX, OCTAVES_MAX, 0), step: 0.25, when: { choice: "direction", values: [0, 1, 2, 3, 4, 5] } },
    idKnob(),
  ],
  choices: [
    { ...mkChoice("direction", "order", DIRECTIONS), plain: true, short: DIRECTIONS_SHORT, connectable: true },
    // the octave of the notes that went round, when the cycle has a length of its own that is longer than the virtual chord (only with a length of its own)
    { ...mkChoice("wrap", "wrapped", WRAPS), plain: true, short: WRAPS_SHORT, when: { knob: "steps", above: 0 }, connectable: true },
    // when the cycle starts again: never, with the first note of a chord, or with every note that is added
    { ...mkChoice("restart", "restart", RESTARTS, 1), plain: true, short: RESTARTS_SHORT, connectable: true },
    // the display of a user order: live shows the cycle as it plays, edit the order itself (16 steps, a row for every note and octave a step uses)
    { ...mkChoice("view", "view", ["live", "edit"], 1), plain: true, when: { choice: "direction", values: [6, 7, 8, 9] } },
  ],
  tables: defaultOrderTables(),
  // the layout: see `arpLayout`
  layout: [],
}));
