// midi-out: the description of the module (what it has and how it looks); its code is next to this file.

import type { ModuleKind } from "../types.ts";
import { kind, mkChoice, mkSlot, channelKnob, NO_OUTPUT } from "../helpers.ts";

// What MIDI out sends comes from its cables: `controllers` carries raw controller messages, `pitchbend`, `aftertouch` and `modwheel` values (not scaled).
// `aftertouch` (the choice `atmode`) goes out as channel pressure (the highest voice that is down) or as poly pressure (each ringing note the pressure of its voice).
// `pan` is manual: on auto it would take the pan of any Echo on the left and send CC 10 with every note, over the pan set on the synth
export const midiOutDefinition: ModuleKind = kind("midi-out", "MIDI out", "output", "notes, controllers and program changes to a MIDI device", () => ({ inputs: [mkSlot("gate"), mkSlot("pitch"), mkSlot("velocity"), ...["pitchbend", "aftertouch", "modwheel"].map((name) => ({ ...mkSlot(name), scalable: false })), { name: "controllers", type: "midi" as const, conn: "auto" as const, scalable: false }, { name: "pan", type: "value" as const, conn: "none" as const, manual: true }, ...["program", "bank msb", "bank lsb"].map(mkSlot),
  { name: "program change", type: "event" as const, conn: "auto" as const }, { name: "sysex", type: "sysex", conn: "auto", scalable: false, addedConn: "none" },
  // the system messages and the clock and transport it forwards; a module saved without them gets them unconnected: an old project forwards no clock
  { name: "system", type: "midi", conn: "auto", scalable: false, addedConn: "none" }, ...["clock", "start", "stop", "continue"].map((name) => ({ name, type: "event" as const, conn: "auto" as const, addedConn: "none" as const })),
  // an event on `sync` sends the CC values its 40 ms spacing holds back at once (the ticks of a clock: a value that stops changing goes out on the next tick); it forwards nothing, and it is
  // unconnected (no auto: one may sync on a step as well)
  { name: "sync", type: "event" as const, conn: "none" as const, manual: true }], outputs: [], knobs: [channelKnob()], choices: [{ ...mkChoice("device", "device", [NO_OUTPUT]), field: true }, mkChoice("atmode", "aftertouch", ["channel", "poly"])], device: "" }));
