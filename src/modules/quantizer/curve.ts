// quantizer: the bell curve of the random stage: how likely a note is by its distance from the incoming note.
// Rise 0 % is only the note itself (a single line, no spread), rise 100 % is a rectangle: every note within the span has the same
// weight. In between it gets fuller: 1 - (d / (span + 1))^n with n = u / (1 - u), u = rise / 127: 50 % is a triangle, below it the peak is sharper, above it fuller. The display and the draw use this one function.

/** How far the display looks to each side of the incoming note, in semitones (the largest span). */
export const CURVE_HALF = 12;

/**
 * The weight, 0..1, of a note at distance `d` semitones from the incoming one, for a span and a rise (0..127). `exact`: the span as it is (the plan of Progress, its distances come in
 * half steps and its span knob in quarters); else it is rounded to whole semitones (the Quantizer).
 */
export function bell(rise: number, d: number, span: number, exact = false): number {
  const a = Math.abs(d);
  const s = exact ? span : Math.round(span);
  if (a === 0) return 1;
  if (s <= 0 || a > s || rise <= 0) return 0;
  const u = Math.min(1, rise / 127);
  if (u >= 1) return 1;
  // n is 0 at rise 0 (nothing but the centre), 1 at 50 % (a triangle: the weight falls in a straight line), and goes to infinity at 100 % (a rectangle)
  const n = u / (1 - u);
  return Math.max(0, 1 - Math.pow(a / (s + 1), n));
}

/** The weights at -12 .. +12 semitones (25 values, the centre is index 12), for the display. */
export function curveValues(span: number, rise: number): number[] {
  const out: number[] = [];
  for (let d = -CURVE_HALF; d <= CURVE_HALF; d++) out.push(bell(rise, d, span));
  return out;
}

/**
 * The curve as a line for the display: x in semitones from the incoming note, y 0..1. The same function as `bell`, drawn continuously:
 * a bell or a triangle is one line that falls from the middle to 0 at the distance span + 1 (a triangle is two straight lines from the top
 * in the middle down to the bottom, with no vertical drop at the end); rise 100 % is a rectangle with straight sides at the same
 * distance (span + 1), so the sides do not jump in when the rise reaches 100 %. Without a span, or at rise 0, the note itself: a single vertical line in the middle.
 */
export function curvePoints(span: number, rise: number): [number, number][] {
  const s = Math.min(CURVE_HALF, Math.round(span));
  if (s <= 0 || rise <= 0) return [[0, 0], [0, 1]];
  const u = Math.min(1, rise / 127);
  const reach = s + 1;
  // 100 %: the rectangle is what the bell becomes as it gets fuller: straight sides at the same distance (span + 1) where the bell reaches 0
  if (u >= 1) return [[-reach, 0], [-reach, 1], [reach, 1], [reach, 0]];
  const n = u / (1 - u);
  const out: [number, number][] = [];
  // a point every quarter of a semitone, down to 0 at the distance span + 1
  for (let i = -4 * reach; i <= 4 * reach; i++) out.push([i / 4, Math.max(0, 1 - Math.pow(Math.abs(i / 4) / reach, n))]);
  return out;
}
