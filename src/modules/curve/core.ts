// curve: the shape of the module (core: no browser). One number, 0..100 %, bends the line that what comes in follows to what comes out: 50 % is
// the straight diagonal, under it the curve sags to the bottom, above it it rises to the top — the family of the velocity curve of the Drums module
// (`curveVelocity`), with its middle at 50 % instead of at 0 %. At the ends the line lies flat, as there: at 0 % nothing comes out (not even an input of
// the greatest value) and at 100 % everything comes out at the top, whatever comes in.

/** The range of the knob, and the setting that is the straight line: 50 %. */
export const CURVE_MIN = 0;
export const CURVE_MAX = 100;
export const CURVE_DEF = 50;

/**
 * The exponent of the curve at a setting of the knob, as the drums' velocity curve: 1 at 50 % (a straight line), above 1 under it (the curve sags: a half
 * comes out under a half) and under 1 over it (it rises). Towards 0 % it grows to `CURVE_FLAT` (only the greatest value is still let through) and it is 0
 * at 100 % (every value at the top). The clamp keeps `1 / (1 + u)` a count with an end, which the 0 % of the drums would make NaN.
 */
export const CURVE_FLAT = 100;

export function curveGamma(percent: number): number {
  const u = Math.max(-1 + 1 / CURVE_FLAT, Math.min(1, (percent - CURVE_DEF) / (CURVE_MAX - CURVE_DEF)));
  return u >= 0 ? 1 - u : 1 / (1 + u);
}

/**
 * The value that comes out for a value that comes in, both 0..1: `x` through the curve at `percent`. At 0 % nothing comes out, not even an input of 1 (the
 * curve lies flat along the bottom, the drums' -100 %: nothing plays), and at 100 % everything comes out as 1, whatever comes in (flat along the top, the
 * drums' every hit at the full velocity) — the two flat ends of the curve, with no step up at an edge of the display.
 */
export function curveValue(x: number, percent: number): number {
  if (percent <= CURVE_MIN) return 0;
  // at 100 % the exponent is 0, so also an input of 0 comes out as 1 (0 ** 0 = 1): the line along the top has no step at its left end
  return Math.pow(Math.max(0, Math.min(1, x)), curveGamma(percent));
}

/** The curve as points for the display, `steps` of them across: [what comes in (0..1), what comes out (0..1)]. */
export function curvePoints(percent: number, steps = 64): [number, number][] {
  const n = Math.max(1, Math.round(steps));
  return Array.from({ length: n + 1 }, (_, i) => {
    const x = i / n;
    return [x, curveValue(x, percent)] as [number, number];
  });
}
