// integra: the definition: values only; the preset ports in and out (it passes the upstream preset on unless it sends its own), a SysEx input for the device's replies and a SysEx output
// for what it writes; the knobs are the controls added to its tone panel.

import { kind, mkSlot, valuesOnly } from "../helpers.ts";
import { integraWidth, PRESET_PORTS } from "./model.ts";

export const integraDefinition = valuesOnly(kind("integra", "Integra", "modulator", "browse INTEGRA-7 tones and control their CCs", () => ({
  inputs: [...PRESET_PORTS.map((name) => ({ ...mkSlot(name), ...(name === "program change" ? { type: "event" as const } : {}) })),
    { name: "sysex", type: "sysex", conn: "none", manual: true, scalable: false }],
  hideIns: true,
  outputs: [...PRESET_PORTS, "sysex"],
  outTypes: { "program change": "event", sysex: "sysex" },
  knobs: [],
  fill: true,
  layout: [{ display: "integra", at: [0, 0], span: [integraWidth([]), 6] }],
})));
