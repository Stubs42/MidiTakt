// quantizer: its drawing. The bell curve of the random stage as a line: how likely a note is, by its distance from the incoming note in
// semitones (-12 .. +12, the note itself in the middle, one fine grey line there), as a smooth line. It follows the knobs span and rise at once. (Web code.)

import { plotWidget } from "../../web/widgets/plot.ts";
import type { ModuleDisplay, PopupItem, RowHost } from "../../web/moduleviews.ts";
import { setChoice } from "../../ui/chain.ts";
import { theme } from "../../web/widgets/theme.ts";
import type { Module } from "../types.ts";
import { CURVE_HALF, curvePoints, curveValues } from "./curve.ts";

const knob = (m: Module, id: string, fallback: number): number => m.knobs.find((k) => k.id === id)?.value ?? fallback;

const titleOf = (m: Module, span: number, rise: number): string =>
  `${m.title}: how likely a note is by its distance from the incoming note, -12 to +12 semitones (span ${span}, rise ${Math.round((rise / 127) * 100)} %); the line in the middle is the note itself`;

/** The display of the bell curve: 2 knobs wide and 1 knob high. `set(_, [span, rise])` redraws it. */
export function quantizerDisplay(mi: number, m: Module, id: string): ModuleDisplay {
  const unit = theme.grid.unit;
  const w = plotWidget({
    id,
    // the display reaches one semitone beyond the largest span (a bell reaches 0 there), the note itself is in the middle
    half: CURVE_HALF + 1,
    cols: 4 * unit.w,
    rows: 2 * unit.h,
    // the curve keeps the same distance from the frame on the left, the right and the top: as wide as a semitone
    pad: (4 * unit.w) / (2 * (CURVE_HALF + 1)),
    title: titleOf(m, knob(m, "span", 0), knob(m, "rise", 64)),
    data: { m: mi },
  });
  const draw = (span: number, rise: number): void => {
    w.setPoints(curvePoints(span, rise));
    // (the title says span and rise too: a value drawn in place changes it)
    w.el.title = titleOf(m, span, rise);
    // the weight of each semitone, for tests and for reading it off
    w.el.dataset.values = curveValues(span, rise).map((v) => Math.round(v * 100)).join(",");
  };
  draw(knob(m, "span", 0), knob(m, "rise", 64));
  return { el: w.el, set: (span, at) => draw(span, at?.[0] ?? 64), mark: (notes) => w.setMarks(notes) };
}

/** A knob is being dragged: the curve follows span and rise at once. */
export function quantizerPreview(m: Module, displays: ModuleDisplay[]): void {
  for (const d of displays) d.set(knob(m, "span", 0), [knob(m, "rise", 64)]);
}

/** The notes the Quantizer holds (from its state in the live path): a green dot in the middle for each, a red one where a note was moved to. */
export function quantizerActivity(state: unknown, displays: ModuleDisplay[]): void {
  const notes = Array.isArray(state) ? (state as { in: number; out: number }[]) : [];
  const marks = notes.map((n) => (n.out !== n.in ? { offset: n.out - n.in } : {}));
  for (const d of displays) d.mark?.(marks);
}

/** What the menu of the module offers: GRAB on and off. */
export function quantizerMenu(host: RowHost, _mi: number, m: Module): PopupItem[] {
  const on = (m.choices?.find((x) => x.id === "grab")?.value ?? 0) === 1;
  return [
    {
      label: "GRAB", key: "GRAB",
      value: on ? "on" : "off",
      title: "on: a weight of 100 % in the span is taken, no draw",
      enabled: true,
      run: () => {
        host.closePopup();
        host.apply(setChoice(host.chain(), m.id, "grab", on ? 0 : 1), `GRAB ${on ? "off" : "on"}`);
      },
    },
  ];
}

