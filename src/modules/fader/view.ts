// fader: its drawing. A display of the value it sends between a red line (min) and a green line (max), and the
// lights of its two buttons, which follow the live state without a redraw. (Web code: it is only imported by the page.)

import { displayWidget } from "../../web/widgets/display.ts";
import type { DisplayCell } from "../../web/widgets/display.ts";
import type { ModuleDisplay } from "../../web/moduleviews.ts";
import { theme } from "../../web/widgets/theme.ts";
import type { Module } from "../types.ts";

/** What the live path knows about a Fader module: the value it sends (0..127), its two ends, how far it is (0..1) and where it goes (0 or 1). */
export interface FaderLive {
  value: number;
  min: number;
  max: number;
  level: number;
  target: number;
  /** the gate of the fader is high */
  gate: boolean;
}

/** The display of a Fader module: a bar for the value it sends between a red line (min) and a green line (max). */
export function faderDisplay(mi: number, m: Module, id: string, lv: FaderLive | undefined): DisplayCell {
  const knob = (k: string): number => m.knobs.find((x) => x.id === k)?.value ?? 0;
  const lo = lv ? lv.min : knob("min");
  const hi = lv ? lv.max : knob("max");
  const t = theme.display.line;
  return displayWidget({
    id,
    value: lv ? lv.value / 127 : lo / 127,
    lines: [{ at: lo / 127, colour: t.minColour, title: "min" }, { at: hi / 127, colour: t.maxColour, title: "max" }],
    horizontal: true,
    title: `${m.title}: the value it sends between min (red) and max (green)`,
    data: { m: mi },
  });
}

/** The live state changed: move the bars and light the buttons that are on, without a redraw. */
export function faderShow(root: HTMLElement, moduleId: string, state: FaderLive, displays: ModuleDisplay[]): void {
  for (const d of displays) d.set(state.value / 127, [state.min / 127, state.max / 127]);
  root.querySelector(`.mod[data-id="${moduleId}"] .w-cell.button[data-slot="toggle"]`)?.classList.toggle("lit", state.target >= 1);
  root.querySelector(`.mod[data-id="${moduleId}"] .w-cell.button[data-slot="gate"]`)?.classList.toggle("lit", state.gate);
}

/** A knob is being dragged: the lines of min and max follow the knobs at once; the bar stays where the live state has it (at min without one). */
export function faderPreview(m: Module, displays: ModuleDisplay[], lv: FaderLive | undefined): void {
  const knob = (k: string): number => m.knobs.find((x) => x.id === k)?.value ?? 0;
  const lo = knob("min");
  const hi = knob("max");
  for (const d of displays) d.set(lv ? lv.value / 127 : lo / 127, [lo / 127, hi / 127]);
}
