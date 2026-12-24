// midi-in: the description of the module (what it has and how it looks); its code is next to this file.

import type { ModuleKind } from "../types.ts";
import { kind, mkChoice, mkKnob, channelKnob, NO_INPUT } from "../helpers.ts";

export const midiInDefinition: ModuleKind = kind("midi-in", "MIDI in", "source", "notes, controllers and program changes from a MIDI device", () => ({
  // MIDI in is a device and a channel; its outputs are always there, and the rows you add (a controller or a key each)
  inputs: [], outputs: ["gate", "pitch", "velocity", "ccnumber", "ccvalue", "controllers", "pitchbend", "aftertouch", "modwheel", "program", "bank msb", "bank lsb", "program change", "sysex", "system", "clock", "start", "stop", "continue"],
  // (`system`: the system messages of its device, raw; `clock`, `start`, `stop`, `continue`: its clock and transport, as a Clock module gives them)
  outTypes: { "program change": "event", sysex: "sysex", controllers: "midi", system: "midi", clock: "event", start: "event", stop: "event", continue: "event" }, knobs: [channelKnob(), { ...mkKnob("voices", "voices", 1, 16, 1), morph: "switch" as const, connectable: false, field: true, fieldUnits: 2 }],
  // voices: how many keys sound at once through the modules of the Track (1: a mono line, the last key that is down; more: a chord, every key a voice of its own)
  choices: [{ ...mkChoice("device", "device", [NO_INPUT]), field: true }], device: "",
  // (a Track may have several, each on its own device and channel)
}));
