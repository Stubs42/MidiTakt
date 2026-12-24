// crossfader: the description of the module (what it has and how it looks); its code is next to this file.

import type { LayoutItem, ModuleKind } from "../types.ts";
import { kind, mkKnob, valuesOnly } from "../helpers.ts";
import { MAX_SCENES } from "../../ui/scenes.ts";

// one display fills the whole slim module (2 columns, 6 rows): the button of the scene B on top, the vertical fader under it, the button of the scene A at the bottom. The knobs have no place of their own: the
// fader is `position`, the buttons are `a` and `b` (a drag, a click for the list of scenes, the right mouse button for the cable)
const layout: LayoutItem[] = [{ at: [0, 0], span: [2, 6], display: "fader" }];

// morphs the knobs and choices that are in both the scene A and the scene B. The position is a number 0..16383 (a cable that is connected is the number), A and B are numbers of scenes (1..),
// so a Turing lane or a Random can step through the scenes. The choices jump from A's value to B's in the middle of the fader (no setting for it).
export const crossfaderDefinition: ModuleKind = valuesOnly(kind("crossfader", "Cross", "modulator", "morphs between two scenes: the knobs move, the choices jump", () => ({
  inputs: [],
  outputs: ["position"],
  outTypes: { position: "value" },
  knobs: [
    { ...mkKnob("position", "position", 0, 16383, 0), input: { read: "number" as const, mode: 0 }, fine: 8, format: "percent" as const },
    { ...mkKnob("a", "A scene", 1, MAX_SCENES, 1), morph: "switch" as const, input: { read: "number" as const, mode: 0 } },
    { ...mkKnob("b", "B scene", 1, MAX_SCENES, 2), morph: "switch" as const, input: { read: "number" as const, mode: 0 } },
  ],
  layout,
})));
