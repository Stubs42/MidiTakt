// text: the description of the module (what it has and how it looks); its code is next to this file.

import type { LayoutItem, ModuleKind } from "../types.ts";
import { kind, mkChoice, valuesOnly } from "../helpers.ts";

/** The width of the module in grid columns when the user has not changed it, and the least and the most. */
export const TEXT_COLS = 12;
export const TEXT_COLS_MIN = 4;
export const TEXT_COLS_MAX = 64;

/** The fonts of the text (the theme's sans serif and a monospace one) and the sizes, in u (the size of the text follows the zoom like everything else). */
export const TEXT_FONTS = ["variable", "fixed"];
export const TEXT_SIZES = ["small", "medium", "large", "huge"];
export const TEXT_SIZE_U = [1.1, 1.4, 1.8, 2.4];

// one display fills the module: the text, edited in place
const layout: LayoutItem[] = [{ at: [0, 0], span: [TEXT_COLS, 6], display: "text", grow: true }];

// a note in the patch: no inputs, no outputs, no signal; what it keeps is the text (`Module.text`), the name in its header (`Module.label`) and the look of the text (the choices `font` and `size`, in the menu of the module)
export const textDefinition: ModuleKind = {
  ...valuesOnly(kind("text", "Text", "comment", "a note in the patch: text you type in, with a name of its own", () => ({
    inputs: [],
    outputs: [],
    knobs: [],
    choices: [mkChoice("font", "font", TEXT_FONTS, 0), mkChoice("size", "size", TEXT_SIZES, 2)],
    text: "",
    layout,
    // the field fills the whole body of the module: its margin is the same at the top and at the sides
    fill: true,
  }))),
  resize: { min: TEXT_COLS_MIN, max: TEXT_COLS_MAX },
};
