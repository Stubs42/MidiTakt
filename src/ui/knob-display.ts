import type { Knob } from "../modules/types.ts";

/** One numeric conversion for the face, value editor, and range editor. */
export function knobDisplay(k: Knob, full: readonly [number, number]) {
  const range = k.displayRange ?? (k.format === "percent" ? [0, 100] : undefined);
  if (!range) return null;
  const [lo, hi] = range;
  const [min, max] = k.displayRange ? [k.min, k.max] : full;
  const suffix = k.displayUnit !== undefined ? ` ${k.displayUnit}`
    : k.format === "percent" ? " %"
    : k.suffix ?? (k.unit ? ` ${k.unit}` : "");
  const unit = suffix.trim();
  const present = (value: number) => lo + (value - min) * (hi - lo) / (max - min || 1);
  const edit = (value: number): string => String(range === k.displayRange ? +present(value).toFixed(2) : Math.round(present(value)));
  const format = (value: number): string => `${Math.round(present(value))}${suffix}`;
  const parse = (text: string): number | null => {
    let raw = text.trim();
    if (unit && raw.endsWith(unit)) raw = raw.slice(0, -unit.length).trim();
    const n = Number(raw.replace(",", "."));
    if (!raw || !Number.isFinite(n) || lo === hi) return null;
    const value = min + (n - lo) * (max - min) / (hi - lo);
    return Number.isInteger(min) && Number.isInteger(max) ? Math.round(value) : value;
  };
  return { edit, format, parse };
}

/** What snapping looks at: a knob, or a plain object with the same fields. */
export type SnapLike = Pick<Knob, "min" | "max"> & Partial<Pick<Knob, "format" | "displayRange" | "snap">>;

/**
 * The value a knob with `snap` on stands on and delivers: the real value of the number it shows for `v`. With a display range (or as a percent) of fewer numbers than the knob has
 * values, only the values of those numbers exist (0 .. 2 over 0 .. 127: 0, 64, 127); else the whole numbers. Without `snap` it is `v`. `full`: the range a percent is of.
 */
export function snapKnob(k: SnapLike, v: number, full: readonly [number, number] = [k.min, k.max]): number {
  if (!k.snap) return v;
  const range = k.displayRange ?? (k.format === "percent" ? ([0, 100] as const) : undefined);
  const whole = Math.round(v);
  if (!range) return whole;
  const [lo, hi] = range;
  const [min, max] = k.displayRange ? [k.min, k.max] : full;
  if (lo === hi || max === min) return whole;
  const shown = Math.round(lo + (v - min) * (hi - lo) / (max - min));
  return Math.max(k.min, Math.min(k.max, Math.round(min + (shown - lo) * (max - min) / (hi - lo))));
}

/** Whether `snap` would change anything on a knob: fewer numbers are shown than it has values, or a cable can leave it between two (`cabled`). */
export function canSnap(k: SnapLike, cabled: boolean): boolean {
  const range = k.displayRange ?? (k.format === "percent" ? ([0, 100] as const) : undefined);
  return cabled || (range !== undefined && Math.abs(range[1] - range[0]) < Math.abs(k.max - k.min));
}
