// Times counted in 128ths of a whole note, as fractions of a whole note in their lowest terms: 64 is 1/2, 8 is 1/16, 96 is 3/4, 128 is 1/1, 256 is 2/1, 2 is 1/64, 3 is 3/128. Pure.

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/** The units a time can be counted in, by how many of them make a whole note: 1/128 (the function generator), 1/2048 (the length of a Gate that follows the tempo), a quarter, 1/1024 (a Slew). */
export const WHOLE_NOTE_UNITS: Record<string, number> = { "/128": 128, "/2048": 2048, "/4": 4, "/1024": 1024 };

/**
 * A time as the knob shows it: always its real number, so it can be followed while dialling. Over its units when the fraction is no simpler (17/1024, 3/128); with the fraction of a
 * whole note in its lowest terms in brackets when it is (256 (1/4), 4 (1/32), 4 (1/1)). 0 is 0.
 */
export function timeText(units: number, unit: string): string {
  const per = WHOLE_NOTE_UNITS[unit] ?? 128;
  const n = Math.round(units);
  if (n <= 0) return "0";
  return gcd(n, per) === 1 ? `${n}/${per}` : `${n} (${fractionText(n, per)})`;
}

/** The units of 1/128 as a fraction of a whole note in its lowest terms (a whole number of units only: a value with a fraction is rounded). */
export function fractionText(units: number, perWhole = 128): string {
  const n = Math.max(1, Math.round(units));
  const g = gcd(n, perWhole);
  return `${n / g}/${perWhole / g}`;
}

/**
 * What a user typed for a time: a fraction of a whole note (`1/4`, `3/8`, `2/1`), or a plain number, which is a number of 1/128 (as the knob always took it). The units, or null when it is neither.
 * A fraction is worked out in whole units (1/256 is not a unit: it is 0.5, taken as 1 by the knob's minimum).
 */
export function parseFraction(text: string, perWhole = 128): number | null {
  // (what a knob shows, `256 (1/4)`: the number before the brackets is the value)
  const t = text.replace(/\(.*\)\s*$/, "").trim().replace(/,/g, ".");
  const f = /^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/.exec(t);
  if (f) {
    const a = Number(f[1]);
    const b = Number(f[2]);
    return b > 0 && Number.isFinite(a / b) ? Math.round((a / b) * perWhole) : null;
  }
  const n = Number(t);
  return t !== "" && Number.isFinite(n) ? n : null;
}
