// turing: the description of the module (what it has and how it looks); its code is next to this file.

import type { ModuleKind } from "../types.ts";
import { kind, valuesOnly, mkKnob, mkChoice } from "../helpers.ts";
import { LANES_MAX } from "./core.ts";
import { defaultTables } from "./ops.ts";
import { headDefinition } from "../head/definition.ts";
import { cueAtChoice, cueStepsChoice, syncInputs } from "../slotcue.ts";

/** The width of the display of a Turing module in grid columns (the module can only be made wider: up to 96). */
export const TURING_WIDTH = 16;
const withResize = (k: ModuleKind): ModuleKind => ({ ...k, resize: { min: TURING_WIDTH, max: 96 } });

const lanes = (n: number, prefix: string): string[] => Array.from({ length: n }, (_, i) => `${prefix} ${i + 1}`);

export const turingDefinition: ModuleKind = withResize(valuesOnly(kind("turing", "Turing", "modulator", "a Turing machine: loops that mutate, in lanes", () => ({
  // `mem`: the number of the memory slot (1..16: the slot is selected, and a change recalls or loads it, as the choice `on slot change` says); `recall` and `load`: a rise does what the button of the page does on the selected slot.
  // `step`: the events that step it (a 1/16 clock of the Track, found by name: a published `Step`, or the `step` of a module before it); `reset`: the heads go back to 0 (a key, the Control track, the start of the sequencer, a trigger of another module). `in n`: the external source of a lane (what
  // it takes a replacement from, or records). `cv n`: the value of the step of a lane; `tape n`: the whole loop of a lane as a list (its first `length` steps, as they are now; a Head module plays it);
  // `step`: an event at every step (it drives a Gate module). `all`: the values of all lanes in one list, in the order of the lanes (what a Drums module takes as the velocities of its channels).
  // `pos` and `set pos`: a step number (0 the first step, round each lane's length). `pos` alone: the heads are where it says and every new number is a step (the module does not step
  // by itself); with `set pos` the module steps as always and a rise of `set pos` sends the heads to `pos` (to 0 without a pos cable: a reset), that place is played and the next step goes on from it
  inputs: [{ name: "step", type: "event" as const, conn: "auto" as const }, { name: "reset", type: "event" as const, conn: "auto" as const }, { name: "pos", type: "value" as const, conn: "none" as const }, { name: "set pos", type: "event" as const, conn: "none" as const }, { name: "mem", type: "value" as const, conn: "none" as const, manual: true }, { name: "recall", type: "event" as const, conn: "none" as const }, { name: "load", type: "event" as const, conn: "none" as const }, ...syncInputs(), ...lanes(2, "in").map((name) => ({ name, type: "value" as const, conn: "none" as const }))],
  // `reset`: the `reset` input passed on, so the modules after it get it as a bus (its `step` is its own: it steps by div)
  // `landed` (the Sequencer's): an event when a slot lands or on a reset (the Heads that play its tapes can take it as their reset)
  outputs: ["step", "reset", "landed", "group 0", "mem", ...lanes(2, "cv"), ...lanes(2, "tape")],
  outTypes: { step: "event", reset: "event", landed: "event" },
  thru: { reset: "reset" },
  // `group 1` .. `group n`: the lanes of the group, each at the place of its voice (added and removed in the menu of the module, the group of a lane chosen in the display);
  // `all` is the group of the lanes that are in no other
  laneSlots: { input: "in", output: "cv", max: LANES_MAX, fixedOutputs: ["step", "reset", "landed", "group 0", "mem"], extraOutputs: ["tape"], keptOutputs: "group", namedOutputs: true, loops: true },
  knobs: [
    // the length of the loops of the lanes that are set to `main` (a lane with a length of its own does not follow it)
    { ...mkKnob("length", "length", 1, 128, 16), fine: 0.25 },
    // div: the module steps on every div-th event of its `step` input (1: on every one); the first one after a reset or a start is a step
    { ...mkKnob("div", "div", 1, 128, 1), morph: "switch" as const },
    // lock: how firmly the loops are held (100 %: nothing changes, as with every lane locked; 0 %: every step is replaced)
    { ...mkKnob("lock", "lock", 0, 127, 64), format: "percent" as const },
    // random: where a replacement comes from (100 %: only from chance, 0 %: only from the source, the memory slot or the input)
    { ...mkKnob("balance", "random", 0, 127, 127), format: "percent" as const },
    // delay: a step that reads the input waits this long after its clock tick (the notes of a sequencer or a keyboard arrive a little after the tick): with the input as source, and while recording
    mkKnob("delay", "delay", 0, 100, 0, "ms"),
  ],
  // memory: the source of a replacement is the active slot, or the external sources of the lanes
  choices: [{ ...mkChoice("source", "source", ["memory", "input"]), plain: true, toggleOnly: true, connectable: true }, mkChoice("momentary", "momentary", ["click", "momentary"]), mkChoice("recmode", "record", ["toggle", "momentary", "cycle"]),
    // how many lanes are shown at once (all, or 1..8: the others are scrolled to) and whether hidden lanes are shown too (view settings)
    mkChoice("lanesview", "lanes in view", ["all", ...Array.from({ length: LANES_MAX }, (_x, i) => String(i + 1))]), mkChoice("showhidden", "show hidden lanes", ["no", "yes"]),
    // what a change of the number on `mem` does besides selecting the memory slot (in the menu of the module)
    // (the Sequencer's switch: a cue waits for `cue at` and starts the slot on its first step, or keeps the places of the heads)
    // (a button on the face, labelled as the Sequencer's)
    mkChoice("memchange", "slot change", ["none", "recall", "load", "cue restart", "cue legato"]),
    // the cue point of a cue (the loop end of the main loop, every `cue steps` steps, a sync input), in the menu
    { ...cueAtChoice(), menu: true },
    cueStepsChoice(),
    // the length mode of the main lanes: fixed, insert and delete keep the length; dynamic, they make all main lanes longer and shorter (the `length` knob)
    mkChoice("lengthmode", "length", ["fixed", "dynamic"]),
    // follow (as the Sequencer's and the Progress'): on, the editor is the tape that plays; off, the tape plays on by itself and the editor is offline (store, then
    // recall or load to hear it); freeze: the Head's (one definition): the step events are ignored, no step goes out. Neither is kept with a slot
    { ...mkChoice("follow", "follow", ["off", "on"], 1), menu: true },
    headDefinition.make("x", 0).choices!.find((x) => x.id === "freeze")!],
  // the settings of each lane (the length of its loop, 0: `main`; lock, edit, its colour, the range of its random values, the length mode, the selection edit, the display range, …): every
  // table of `RANGES` (ops.ts), so a load keeps them all (upgradeChain keeps only the tables of the template; a hand-written list here lost the newer ones on every reload)
  tables: defaultTables(),
  laneGrids: { x: [0, 0], y: [0, 0] },
  names: new Array<string>(LANES_MAX).fill(""),
  // the performance knobs and the source stand at the left in two columns; the pages (16 wide) are one display. The four columns are the Sequencer's four beside its pages: the
  // buttons both have (freeze, follow, length mode) stand where they stand there; delay, length and div are half-high fields (no room for knobs)
  layout: [
    { at: [0, 0], knob: "lock" },
    { at: [2, 0], knob: "balance" },
    // (length where the Sequencer's play is, div where its pre div is, `slot change` where its slot change is, source and delay in the last row)
    { at: [0, 2], span: [2, 1], value: "length", label: true },
    { at: [2, 2], span: [2, 1], button: "freeze" },
    { at: [0, 3], span: [2, 1], button: "follow" },
    { at: [2, 3], span: [2, 1], button: "lengthmode" },
    { at: [0, 4], span: [2, 1], value: "div", label: true },
    { at: [2, 4], span: [2, 1], button: "memchange" },
    { at: [0, 5], span: [2, 1], button: "source" },
    { at: [2, 5], span: [2, 1], value: "delay", label: true },
    { at: [4, 0], span: [TURING_WIDTH, 6], display: "pages", grow: true },
  ],
}))));
