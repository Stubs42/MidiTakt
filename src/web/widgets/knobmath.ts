// The numbers behind the knob, without any DOM so they can be tested in Node.

import { theme } from "./theme.ts";

export interface KnobRange {
  min: number;
  max: number;
  value: number;
}

/** How the mouse changes a knob (an app setting): drag up and down, or around the dial. */
export type KnobMode = "vertical" | "rotary";

/** The path of the dial arc from the start of the sweep to fraction `f` (0..1) of it. */
export function arcPath(cx: number, cy: number, r: number, startDeg: number, sweepDeg: number, f: number): string {
  const a = (deg: number) => [cx + r * Math.cos((deg * Math.PI) / 180), cy + r * Math.sin((deg * Math.PI) / 180)];
  const [x0, y0] = a(startDeg);
  const [x1, y1] = a(startDeg + sweepDeg * f);
  return `M${x0.toFixed(3)} ${y0.toFixed(3)} A${r} ${r} 0 ${sweepDeg * f > 180 ? 1 : 0} 1 ${x1.toFixed(3)} ${y1.toFixed(3)}`;
}

/** A knob with a logarithmic curve (`Knob.curve`): equal turns are equal ratios, so a range from 1 to 16383 has as much room below 128 as above (needs a minimum above 0). */
const isLog = (v: { min: number; curve?: "log" }): boolean => v.curve === "log" && v.min > 0;

export const fractionOf = (v: KnobRange & { curve?: "log" }): number => {
  if (v.max === v.min) return 0;
  if (isLog(v)) return Math.max(0, Math.min(1, Math.log(Math.max(v.min, v.value) / v.min) / Math.log(v.max / v.min)));
  return Math.max(0, Math.min(1, (v.value - v.min) / (v.max - v.min)));
};

/** The value at fraction `f` of a logarithmic knob. */
const logValue = (v: { min: number; max: number }, f: number): number => v.min * Math.pow(v.max / v.min, Math.max(0, Math.min(1, f)));

const clamp = (v: KnobRange, x: number): number => Math.max(v.min, Math.min(v.max, x));

/**
 * The value a drag of `dy` pixels (up is positive) from `v0` gives. With Shift (`fine`) a pixel is worth `v.fine` values, or a 600th of the
 * range when the knob names none; with Ctrl+Shift (`finest`) a quarter of that again, for the last steps of a big range.
 */
export function dragValue(v: Pick<KnobRange, "min" | "max"> & { fine?: number; curve?: "log" }, v0: number, dy: number, fine: boolean, finest = false): number {
  const t = theme.knob;
  if (isLog(v)) {
    // a pixel is a fraction of the turn (a Shift pixel a smaller one), whatever the value
    const perPx = fine || finest ? 1 / t.dragPxFine / (finest ? t.finestDivisor : 1) : 1 / t.dragPx;
    return Math.round(logValue(v, fractionOf({ ...v, value: v0 }) + dy * perPx));
  }
  const range = v.max - v.min;
  const perPx = fine || finest ? (v.fine ?? range / t.dragPxFine) / (finest ? t.finestDivisor : 1) : range / t.dragPx;
  return Math.round(clamp(v as KnobRange, v0 + dy * perPx));
}

/** The turn from angle `a` to angle `b` in degrees, the short way round: -180 < result <= 180. */
export function angleDelta(a: number, b: number): number {
  let d = (b - a) % 360;
  if (d > 180) d -= 360;
  else if (d <= -180) d += 360;
  return d;
}

/** The angle of a point seen from a centre, in degrees; screen coordinates, so clockwise is positive. */
export const angleOf = (cx: number, cy: number, x: number, y: number): number => (Math.atan2(y - cy, x - cx) * 180) / Math.PI;

/**
 * Rotary mode: the unrounded value after the pointer turned by `deltaDeg` around the dial. A full
 * sweep of the dial is the whole range; clockwise raises the value. The value stays in the range,
 * and nothing is stored beyond the ends, so turning back answers at once.
 */
export function rotaryValue(v: Pick<KnobRange, "min" | "max"> & { curve?: "log" }, current: number, deltaDeg: number): number {
  const t = theme.knob;
  if (isLog(v)) return logValue(v, fractionOf({ ...v, value: current }) + (deltaDeg * t.rotary.sensitivity) / t.dial.sweepDeg);
  return clamp(v as KnobRange, current + ((deltaDeg * t.rotary.sensitivity) / t.dial.sweepDeg) * (v.max - v.min));
}
