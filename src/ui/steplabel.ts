// show values: the value of a step as text on its bar, an add-on to the drawing of a lane (the bars keep their colours). Pure: the caller measures with its font.

/** The width of a text at a font size (the canvas's measureText). */
export type Measure = (text: string, size: number) => number;
/** The font sizes to try, the largest first; the room at the sides of a column (`pad`) and between the label and the bar's end (`gap`, else `pad`). */
export interface LabelSizes {
  max: number;
  min: number;
  pad?: number;
  gap?: number;
}
/** A line is this much of the font size high. */
export const LINE = 1.1;
/** (room compared with a little slack: 10 × 1.1 is not quite 11 in floating point) */
const SLACK = 1e-6;

/** The ways to break a text, as few lines as can be first: one line; two (a pitch: its name over its octave, else in halves); a character a line. */
function breaks(text: string): string[][] {
  const one = [text];
  if (text.length < 2) return [one];
  const pitch = /^([A-Ga-g][#b♯♭]?)(-?\d+)$/.exec(text);
  const half = Math.ceil(text.length / 2);
  const two = pitch ? [pitch[1], pitch[2]] : [text.slice(0, half), text.slice(half)];
  return [one, two, [...text]];
}

/**
 * How a text fits a box `w` × `h`: the first way to break it that fits, at the largest size from `max` down to `min`; a character a line that is not tall enough keeps the characters
 * that fit, from the first. Null: not one character fits. `whole`: no character was dropped.
 */
export function labelLines(text: string, w: number, h: number, measure: Measure, sizes: LabelSizes): { lines: string[]; size: number } | null {
  const r = fitLabel(text, w, h, measure, sizes);
  return r && { lines: r.lines, size: r.size };
}

function fitLabel(text: string, w: number, h: number, measure: Measure, sizes: LabelSizes): { lines: string[]; size: number; whole: boolean } | null {
  if (!text) return null;
  const ways = breaks(text);
  for (const lines of ways) {
    for (let size = sizes.max; size >= sizes.min; size--) {
      if (lines.length * size * LINE <= h + SLACK && lines.every((l) => measure(l, size) <= w + SLACK)) return { lines, size, whole: true };
    }
  }
  // (a character a line, cut to the height)
  const chars = ways[ways.length - 1];
  for (let size = sizes.max; size >= sizes.min; size--) {
    const n = Math.min(chars.length, Math.floor((h + SLACK) / (size * LINE)));
    if (n >= 1 && chars.slice(0, n).every((l) => measure(l, size) <= w + SLACK)) return { lines: chars.slice(0, n), size, whole: false };
  }
  return null;
}

/**
 * Where the label of a step goes on its bar (`top`, `hgt` in a canvas `height` high): inside the bar below its top when it fits there whole, else above the bar; a bar from the middle
 * down (`down`): inside above its lower end, else below it. `y` is the top of the first line.
 */
export function placeLabel(text: string, w: number, bar: { top: number; hgt: number }, height: number, down: boolean, measure: Measure, sizes: LabelSizes):
  { lines: string[]; size: number; y: number; inside: boolean } | null {
  const pad = sizes.gap ?? sizes.pad ?? 2;
  const room = w - (sizes.pad ?? 2);
  const end = bar.top + bar.hgt;
  const inner = fitLabel(text, room, bar.hgt - 2 * pad, measure, sizes);
  const outer = fitLabel(text, room, (down ? height - end : bar.top) - pad, measure, sizes);
  const blockOf = (r: { lines: string[]; size: number }): number => r.lines.length * r.size * LINE;
  const inside = inner && (inner.whole || !outer || inner.lines.length >= outer.lines.length) ? inner : null;
  if (inside) return { lines: inside.lines, size: inside.size, inside: true, y: down ? end - pad - blockOf(inside) : bar.top + pad };
  if (outer) return { lines: outer.lines, size: outer.size, inside: false, y: down ? end + pad : bar.top - pad - blockOf(outer) };
  return null;
}

/**
 * The font size for columns `w` wide in a lane `h` high: the largest from `max` down to `min` at which a reference (`C#4`) fits one line, and one line with its
 * gaps fits half the lane (so a bar of any height has room inside or above it). It does not depend on the texts: every lane of that width and height has it.
 */
export function labelSize(w: number, h: number, measure: Measure, sizes: LabelSizes, reference = "C#4"): number {
  const room = w - (sizes.pad ?? 2);
  const gap = sizes.gap ?? sizes.pad ?? 2;
  for (let size = sizes.max; size > sizes.min; size--) if (measure(reference, size) <= room + SLACK && size * LINE + 2 * gap <= h / 2 + SLACK) return size;
  return sizes.min;
}

/** The labels of a lane at the size of its column width (`labelSize`): each placed as one line, two or a character a line at that size. */
export function placeLabels(texts: readonly string[], w: number, bars: readonly { top: number; hgt: number }[], height: number, downs: readonly boolean[], measure: Measure,
  sizes: LabelSizes): ({ lines: string[]; size: number; y: number; inside: boolean } | null)[] {
  const size = labelSize(w, height, measure, sizes);
  const one = { ...sizes, max: size, min: size };
  return texts.map((t, k) => placeLabel(t, w, bars[k], height, downs[k], measure, one));
}
