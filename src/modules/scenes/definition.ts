// scenes: the description of the module (what it has and how it looks); its code is next to this file.

import type { LayoutItem, ModuleKind } from "../types.ts";
import { kind, mkChoice, mkKnob, valuesOnly } from "../helpers.ts";
import { defaultTableSelection } from "./ops.ts";
import { MAX_SCENES } from "../../ui/scenes.ts";

/** The width of the module in grid columns when the user has not changed it, and the least and the most (the left part, the scene buttons, takes what it needs of it and the right part the rest). */
export const SCENES_COLS = 14;
export const SCENES_COLS_MIN = 8;
export const SCENES_COLS_MAX = 64;

// one display fills the module: at the left the scene buttons (with the radio `widgets | table` on top and `apply` at the bottom), at the right the widgets of the selected scene, or the table of the scenes that are on
const layout: LayoutItem[] = [{ at: [0, 0], span: [SCENES_COLS, 6], display: "editor", grow: true }];

// the editor of the scenes of the project: it makes no signal; it only looks at the scenes and changes them. What it keeps of its own: the scene it shows (the knob `scene`, 1..) and whether it shows the widgets
// or the table (the choice `view`); both are view settings, saved with the module, so several modules can show several scenes side by side. Two inputs let a source drive it: `scene` (the number of the scene,
// 1..: it selects the scene) and `apply` (a rise writes the selected scene into its widgets); the choice `onchange` (in the menu of the module) makes a change of the number apply the scene too
export const scenesDefinition: ModuleKind = {
  ...valuesOnly(kind("scenes", "Scenes", "modulator", "the editor of the scenes: the widgets of a scene, or all scenes as a table", () => ({
    inputs: [
      { name: "scene", type: "value" as const, conn: "none" as const },
      { name: "apply", type: "event" as const, conn: "none" as const },
    ],
    outputs: [],
    knobs: [{ ...mkKnob("scene", "scene", 1, MAX_SCENES, 1), morph: "switch" as const, connectable: false }],
    choices: [mkChoice("view", "view", ["widgets", "table"], 0), mkChoice("onchange", "on scene change", ["select", "apply"], 0)],
    // the scenes that are on in the table mode (a selection of its own: the widgets mode has the knob `scene`)
    tables: { tsel: defaultTableSelection() },
    layout,
  }))),
  resize: { min: SCENES_COLS_MIN, max: SCENES_COLS_MAX },
};
