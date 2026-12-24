// sequence: the description of the module (what it has and how it looks); it is a Turing module without stepping and without chance: its lanes are tapes that
// are edited by hand and kept in the 16 memory slots; a Head plays them (loop range, direction, stride, div), so one Sequence can feed several Heads that play it differently.
// The loops, the memory, the edit actions, the groups, the lane files and the display are those of the Turing module (the live path keeps it as a Turing that never steps).

import type { ModuleKind } from "../types.ts";
import { kind, mkChoice, mkKnob, valuesOnly } from "../helpers.ts";
import { LANES_MAX } from "../turing/core.ts";
import { turingDefinition } from "../turing/definition.ts";
import { masterKnob } from "../turing/ops.ts";
import { cueAtChoice, cueStepsChoice, syncInputs } from "../slotcue.ts";

/** The width of the display in grid columns (the module can only be made wider: up to 96). */
export const SEQUENCE_WIDTH = 16;

export const sequenceDefinition: ModuleKind = {
  ...valuesOnly(kind("sequence", "Sequence", "modulator", "lanes of steps edited by hand and kept in 16 memory slots: tapes for Heads to play", () => ({
    // `step` and `reset`: they move the head that records (the record action of the edit area writes the input of each lane at the head); nothing else steps, nothing replaces a step.
    // `mem`: the number of a memory slot (1..16): a change loads it into the lanes (the first number only selects it, so a loaded project keeps its tapes). `in n`: the lanes (the + slot adds
    // one) and what each records. `tape n`: the steps of a lane as far as its length goes, one list (a Head plays it); `all`: the tapes of all lanes one after the other;
    // `group n` (added in the menu of the module): the tapes of the lanes in the group one after the other
    inputs: [{ name: "step", type: "event" as const, conn: "auto" as const }, { name: "reset", type: "event" as const, conn: "auto" as const }, { name: "mem", type: "value" as const, conn: "none" as const, manual: true }, ...syncInputs(), ...[1, 2].map((n) => ({ name: `in ${n}`, type: "value" as const, conn: "none" as const }))],
    // `step` and `reset`: the inputs passed on, so the modules after it get them as a bus
    // `landed` (the Sequencer's): an event when a slot lands or on a reset; patched into the `reset` of the Heads, a cue restart starts them on their first step
    outputs: ["step", "reset", "landed", "group 0", "mem", "tape 1", "tape 2"],
    outTypes: { step: "event" as const, reset: "event" as const, landed: "event" as const },
    thru: { step: "step", reset: "reset" },
    laneSlots: { input: "in", output: "tape", max: LANES_MAX, fixedOutputs: ["step", "reset", "landed", "group 0", "mem"], keptOutputs: "group", namedOutputs: true, loops: true, stepless: true },
    // the length of the lanes that are set to `main` (a lane with a length of its own does not follow it)
    // delay: a step that records waits this long after its clock tick (the notes of a sequencer or a keyboard arrive a little after the tick), as on the Turing module
    // `master n`: the master of each lane, what its unlocked steps play while its step locks are on (the lane row draws it; not on the grid)
    knobs: [{ ...mkKnob("length", "length", 1, 128, 16), fine: 0.25, morph: "switch" as const }, mkKnob("delay", "delay", 0, 100, 0, "ms"), masterKnob(0), masterKnob(1)],
    // the settings of the display (as the Turing module's); `memchange` 2: a change on `mem` loads the slot
    choices: [mkChoice("lanesview", "lanes in view", ["all", ...Array.from({ length: LANES_MAX }, (_x, i) => String(i + 1))]), mkChoice("showhidden", "show hidden lanes", ["no", "yes"]),
      // (as the Turing's: a cue waits for `cue at` on the steps that pass through, or a sync input; a cue restart puts the recording head on the first step and the
      // event on `landed` restarts the Heads that take it as their reset)
      { ...mkChoice("memchange", "slot change", ["none", "recall", "load", "cue restart", "cue legato"]), value: 2 },
      cueAtChoice(),
      cueStepsChoice(),
      // follow (as the Turing's): on, the editor is the tape that plays; off, the tapes play on and the editor is offline (store, then recall or load to hear it). Not kept with a slot
      { ...mkChoice("follow", "follow", ["off", "on"], 1), menu: true },
      // the length mode of the main lanes, as the Turing module's
      mkChoice("lengthmode", "length", ["fixed", "dynamic"])],
    // the settings of each lane, as a Turing lane has them (lock, gated and the source are not used)
    // and the step locks of a lane (a Sequence's own; listed here so that a saved project keeps them)
    tables: { ...turingDefinition.make("x", 0).tables, steplocks: new Array<number>(LANES_MAX).fill(0), autolock: new Array<number>(LANES_MAX).fill(0) },
    laneGrids: { x: [0, 0], y: [0, 0] },
    names: new Array<string>(LANES_MAX).fill(""),
    // the four columns are the Sequencer's four beside its pages (as the Turing's): the buttons they share stand where they stand there; length and delay as knobs on top
    layout: [
      { at: [0, 0], knob: "length" },
      { at: [2, 0], knob: "delay" },
      { at: [0, 3], span: [2, 1], button: "follow" },
      { at: [2, 3], span: [2, 1], button: "lengthmode" },
      { at: [2, 4], span: [2, 1], button: "memchange" },
      { at: [0, 5], span: [2, 1], button: "cueat" },
      { at: [4, 0], span: [SEQUENCE_WIDTH, 6], display: "pages", grow: true },
    ],
  }))),
  resize: { min: SEQUENCE_WIDTH, max: 96 },
};
