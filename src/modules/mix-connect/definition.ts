// mix connect: the definition: the notes of the Track and the gates, volumes and pans lists of a Mix in; the notes, one volume and one pan out; the channel says which place of the lists.

import { kind, mkKnob, mkSlot } from "../helpers.ts";
import { INDEX_VOICES } from "../index/definition.ts";

export const mixConnectDefinition = kind("mix-connect", "Mix Connect", "processor", "apply one Mix channel to a track", () => ({
  inputs: [
    mkSlot("gate"), mkSlot("pitch"), mkSlot("velocity"),
    { ...mkSlot("gates"), type: "gate" }, mkSlot("volumes"), mkSlot("pans"),
  ],
  outputs: ["gate", "pitch", "velocity", "volume", "pan"],
  thru: { pitch: "pitch", velocity: "velocity" },
  knobs: [{ ...mkKnob("channel", "channel", 0, INDEX_VOICES - 1, 0), step: 1, morph: "switch",
    input: { read: "number", mode: 0 } }],
  layout: [{ at: [0, 0], span: [2, 2], value: "channel", label: true }],
}));
