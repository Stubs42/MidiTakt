// mix: the description of the module (what it has and how it looks); its code is next to this file.

import type { InSlot, Knob, LayoutItem, ModuleKind } from "../types.ts";
import { kind, mkChoice, mkKnob, valuesOnly } from "../helpers.ts";
import { MIX_LEVEL_DEF, MIX_LEVEL_MAX, MIX_PAN_DEF, MIX_PAN_MAX, MIX_SLOTS, MIX_SYNCS } from "./core.ts";

/** The `sync n` inputs: only the one the `sync` knob points at is read. */
const syncSlot = (n: number): InSlot => ({ name: `sync ${n}`, type: "event", conn: "none" });

/** The first channel of a new module: its two buttons (the others come with `Add Voice`). */
const firstVoiceInputs: InSlot[] = [
  { name: "mute 1", type: "event", conn: "none", button: true },
  { name: "solo 1", type: "event", conn: "none", button: true },
];

/** The fader of a channel: a knob, 0 .. 127, 100 (unity) when nothing moved it. */
const firstLevel: Knob = { id: "level 1", label: "level", min: 0, max: MIX_LEVEL_MAX, def: MIX_LEVEL_DEF, value: MIX_LEVEL_DEF, connectable: true, conn: "none", locks: 0 };

/** The pan of a channel: a knob, 0 .. 127, 64 (the centre, ±0 %) when nothing moved it. */
const firstPan: Knob = { id: "pan 1", label: "pan", min: 0, max: MIX_PAN_MAX, def: MIX_PAN_DEF, value: MIX_PAN_DEF, connectable: true, conn: "none", locks: 0 };

/**
 * The widget grid of a module without channels (the view builds it from the channels it shows, `layout?` of the module view). One column, as the Select's: the `sync` knob, `hold` as a
 * plain button under it, the six shortcuts in two columns of three (square, the size of the Select's buttons) and `Sync` across both of those columns in the last row of the module, where
 * it fills the height that is left.
 * (The channels follow at `MIX_CHANNEL_X`; `Add Voice`, `mute all`, `unmute all` and `clear solo` are the edit group of the side, where the Turing and the Progress keep theirs.)
 */
export const MIX_LAYOUT: LayoutItem[] = [
  { at: [0, 0], knob: "sync" },
  // a normal button (a choice drawn as a button, as the Attenuator's `depth`): the six sync inputs are ignored while it is on
  { at: [0, 2], span: [2, 1], button: "hold" },
  { at: [0, 3], span: [2, 2], display: "syncs" },
  { at: [0, 5], span: [2, 1], button: "sync" },
];

/** The first column of the channels on the grid (one column is two units wide). */
export const MIX_CHANNEL_X = 2;

// A performance bank for a Track's channels: a mute, a solo, a fader and a pan for each, swapped on one sync event, with 16 memory slots. It makes no sound: it puts out five lists
// (gates, volumes, pans, mutes, solos), one voice for each channel, and a Track takes its own voice out with an Index module. The reference lists in (`mutes`, `solos`, `volumes`) write
// the buttons and the faders of the channel of their voice when that voice changes (they do not take a control away), and the number on `mem` selects a memory slot.
export const mixDefinition: ModuleKind = valuesOnly(kind("mix", "Mix", "modulator", "mutes, solos, levels and pans for channels, swapped on one sync event", () => ({
  inputs: [
    ...Array.from({ length: MIX_SYNCS }, (_x, i) => syncSlot(i + 1)),
    // the manual sync: a click on `Sync` (or a rise on a cable) commits everything pending at once, whatever the `sync` knob says and while `hold` is on
    { name: "sync", type: "event", conn: "none", button: true },
    // the references: the mute, the solo and the level of the channel of each voice (another Mix's lists, a Turing's `cv`, a Random, a Scenes list)
    { name: "mutes", type: "gate", conn: "none", manual: true },
    { name: "solos", type: "gate", conn: "none", manual: true },
    { name: "volumes", type: "value", conn: "none", manual: true },
    // the selected memory slot (1..16), and the event that loads it now (the buttons of the memory do the same)
    { name: "mem", type: "value", conn: "none", manual: true },
    { name: "load", type: "event", conn: "none" },
    ...firstVoiceInputs,
  ],
  outputs: ["gates", "volumes", "pans", "mutes", "solos", "mem"],
  outTypes: { gates: "gate", mutes: "gate", solos: "gate" },
  knobs: [
    // which of the six sync events lands what is armed; connectable (a Turing lane or a Random moves the sync point of a set)
    { ...mkKnob("sync", "sync", 1, MIX_SYNCS, 1), step: 1, morph: "switch" },
    firstLevel,
    firstPan,
  ],
  choices: [
    // on: the six sync inputs are ignored and a press only arms (steady red); `Sync` lands them at any time
    { ...mkChoice("hold", "hold", ["off", "on"]), connectable: true },
    // the toggle of the memory (the button between `load` and `store`): on, a store and a load include the fader and the pan of each channel; off they are not touched at all
    mkChoice("volume", "volume", ["off", "on"]),
    // what a change of the number on `mem` does: nothing, or load the slot (a switch in the module's menu, as the other menus have them, so its two names are `off` and `on`; the value stays 0 / 1 in the file and in the live path)
    mkChoice("memchange", "Load on slot change", ["off", "on"]),
  ],
  names: [""],
  // the display order (display place → voice index), the number of voices (the high-water mark of the five lists) and the colour each channel wears (-1: none)
  tables: { order: [0], count: [1], hue: [-1] },
  memory: Array.from({ length: MIX_SLOTS }, () => null),
  layout: MIX_LAYOUT,
})));
