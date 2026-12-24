// voice: the description of the module (what it has and how it looks); its code is next to this file.

import type { LayoutItem, ModuleKind } from "../types.ts";
import { kind, mkChoice, mkKnob } from "../helpers.ts";
import { VOICE_DEFAULTS, VOICINGS, defaultVoiceTables } from "./core.ts";

/** The width of the display in grid columns: the 16 memory slots on top (8 by 2), the rows 1..8 and 9..16 of the selected voicing under them, as wide (it was 12, the slots beside the rows). */
export const VOICE_WIDTH = 8;

// the controls of the stages at the left, in the order of the stages: the table (`octaves`), then the inversion and the spread, then the range with the center that it and `octaves` work round; the editor beside them
const layout: LayoutItem[] = [
  { at: [0, 0], span: [2, 1], button: "octaves", onArc: true },
  { at: [2, 0], span: [2, 1], button: "lead", onArc: true },
  { at: [0, 2], knob: "inversion" },
  { at: [2, 2], knob: "spread" },
  { at: [0, 4], span: [2, 1], value: "center", label: true, shift: [0, 1.4] },
  { at: [2, 4], knob: "range" },
  { at: [4, 0], span: [VOICE_WIDTH, 6], display: "voice" },
];

// voices the chord of a Harmony module: `scale` (the scale list from the tonic: the first note is the root), `chord pos` (the places of the chord: `chord positions` of Harmony), `voicing` (the number of the
// memory slot, 1..16: the selected slot; without a cable the knob `slot`, which a click on a slot sets) and `center` (the pitch center of Harmony: `center`; without a cable the field `center`). None finds its source by
// itself (the outputs of Harmony are not meant to be found by a bus). The stages: the table, the inversion, the spread, and the range that holds every note within some octaves of its home pitch
export const voiceDefinition: ModuleKind = kind("voice", "Voice", "processor", "voices the chord of Harmony: which scale places sound in which octaves", () => ({
  inputs: [
    { name: "scale", type: "pitch" as const, conn: "none" as const },
    { name: "chord pos", type: "value" as const, conn: "none" as const },
    { name: "voicing", type: "value" as const, conn: "none" as const },
    { name: "center", type: "pitch" as const, conn: "none" as const },
  ],
  // the voiced chord (a plain pitch list), and one high value for each of its pitches: with both on the gate and the pitch of a MIDI out the chord plays as voices
  outputs: ["chord", "gates"],
  outTypes: { chord: "pitch" as const, gates: "gate" as const },
  knobs: [
    // the selected voicing without a cable on `voicing` (a click on a slot of the editor sets it)
    { ...mkKnob("slot", "slot", 1, VOICINGS, 1), connectable: false },
    // the inversion: positive lifts the lowest notes an octave, negative lowers the highest
    // (not while `lead` is on: the module chooses the inversion then)
    { ...mkKnob("inversion", "inversion", -7, 7, VOICE_DEFAULTS.inversion), when: { choice: "lead", values: [0] } },
    // the spread of the ranked notes: close, drop 2, drop 3, open
    { ...mkKnob("spread", "spread", 0, 3, VOICE_DEFAULTS.spread), zeroText: "close", maxText: "open" },
    // how many octaves a stage may move a note away from its home pitch (0: no limit)
    { ...mkKnob("range", "range", 0, 4, VOICE_DEFAULTS.range), zeroText: "off" },
    // the pitch center (octave 0 and the target of `nearest`): a note field, overridden by a cable on `center`
    { ...mkKnob("center", "center", 0, 127, VOICE_DEFAULTS.center), format: "note" as const, connectable: false },
  ],
  // all: every row of the voicing sounds (a place in several rows is doubled); nearest: each chord place sounds once, in the octave nearest to the center
  // lead: voice leading, the inversion that moves the least from the previous chord (instead of the knob `inversion`: one or the other)
  choices: [{ ...mkChoice("octaves", "octaves", ["all", "nearest"]), plain: true, connectable: true }, { ...mkChoice("lead", "lead", ["off", "on"]), connectable: true }],
  tables: defaultVoiceTables(),
  layout,
}));
