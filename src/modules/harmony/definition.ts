// harmony: the description of the module (what it has and how it looks); its code is next to this file.

import type { LayoutItem, ModuleKind } from "../types.ts";
import { kind, mkChoice, mkKnob } from "../helpers.ts";
import { CHILD_MAX, CHILD_MODES, CHORDS, PITCH_CENTER, SCALES, defaultTables } from "./core.ts";

/** The widths of the three sections in grid units: the knobs and fields, the scale, the chord. */
export const MAIN_WIDTH = 4;
export const SCALE_WIDTH = 4;
export const CHORD_WIDTH = 4;

// three sections side by side, always visible: knobs and fields, the scale with its weights, the chord
const layout: LayoutItem[] = [
  { at: [0, 0], knob: "scale" },
  { at: [2, 0], knob: "child" },
  { at: [0, 2], knob: "chord" },
  { at: [2, 2], span: [2, 1], button: "childmode" },
  { at: [2, 3], span: [2, 1], button: "follow" },
  { at: [0, 4], span: [2, 1], value: "root", label: true },
  { at: [2, 4], span: [2, 1], value: "center", label: true },
  { at: [MAIN_WIDTH, 0], span: [SCALE_WIDTH, 6], display: "scale" },
  { at: [MAIN_WIDTH + SCALE_WIDTH, 0], span: [CHORD_WIDTH, 6], display: "chord" },
];

// the short names under the slots (the full names are in the tooltip and in the files)
const OUT_LABELS: Record<string, string> = { "mother scale": "mth scl", "mother weights": "mth wts", "mother chord": "mth chd", "child scale": "cld scl", "child weights": "cld wts", "child chord": "cld chd", "chord gates": "chd gates", "chord positions": "chd pos", "center": "ctr", "scale change": "scl chg", "chord change": "chd chg" };
const withLabels = (k: ModuleKind): ModuleKind => ({ ...k, outLabels: OUT_LABELS });

export const harmonyDefinition: ModuleKind = withLabels(kind("harmony", "Harmony", "processor", "root, scale with weights, child (mode) and chord of a project, as material for other modules", () => ({
  // `control`: one pitch cable (a MIDI keyboard): the octave of its pitches says scale, root, child and chord; the last one seen stays. `pitch`, `gate`, `velocity`: a scale that is played, it
  // overrides the stored scales (held keys are the scale, velocities the weights, the lowest key the root). None of them finds its source by itself (no bus flag)
  inputs: [
    { name: "control", type: "pitch" as const, conn: "none" as const },
    { name: "pitch", type: "pitch" as const, conn: "none" as const, manual: true },
    { name: "gate", type: "gate" as const, conn: "none" as const, manual: true },
    { name: "velocity", type: "value" as const, conn: "none" as const, manual: true },
  ],
  // the scale and the chord seen from the child (its tonic comes first in the list) and from the mother (the root comes first), each scale with its weights; the gates of the chord (one high
  // value for each note of it, so a MIDI out plays the chord as voices); the two events: the scale (or the root or the child) changed, the chord changed (a reset for an Arp)
  // in the order of the module: the mother (scale, weights, chord), the child, the gates and the places of the chord, the pitch center (what a Voice module reads), the two events
  outputs: ["mother scale", "mother weights", "mother chord", "child scale", "child weights", "child chord", "chord gates", "chord positions", "center", "scale change", "chord change"],
  outTypes: { "mother scale": "pitch" as const, "mother chord": "pitch" as const, "child scale": "pitch" as const, "child chord": "pitch" as const, "chord gates": "gate" as const, "chord positions": "value" as const, "center": "pitch" as const, "scale change": "event" as const, "chord change": "event" as const },
  knobs: [
    // without `control` they are what is active (and shown and edited); with `control` they only say what the editors show, unless follow is on
    { ...mkKnob("scale", "scale", 1, SCALES, 1), morph: "switch" as const },
    // the mode: one octave (0..11, no octave and no direction), read by the child mode
    { ...mkKnob("child", "child", 0, CHILD_MAX, 0), morph: "switch" as const },
    { ...mkKnob("chord", "chord", 1, CHORDS, 1), morph: "switch" as const },
    // the octave of the first part (the scale) of `control` (C4 = 60 is the octave 4); the root, the child and the chord are the octaves above it. Set once: it is in the menu of the module
    { ...mkKnob("base", "base", 0, 4, 1), connectable: false },
    // the root: the pitch class, a field that is dragged or typed in
    { ...mkKnob("root", "root", 0, 11, 0), morph: "switch" as const, format: "pc" as const },
    // the pitch center: every scale and chord that comes out is placed so that its octave, from the tonic up, contains this pitch (G4 = 67)
    { ...mkKnob("center", "center", 0, 127, PITCH_CENTER), format: "note" as const },
  ],
  choices: [
    // how the value of the child is read (the four methods of the scale-aware Transposer)
    { ...mkChoice("childmode", "child mode", CHILD_MODES), plain: true, connectable: true },
    // follow: with `control` connected the knobs show what the control says and the editors show what is active
    mkChoice("follow", "follow", ["off", "on"], 1),
    // the DNA (menu of the module): on, a weight of 64 in a child other than 0 is taken from the mother scale; off, every child has weights of its own
    mkChoice("dna", "DNA", ["off", "on"], 1),
  ],
  tables: defaultTables(),
  layout,
})));
