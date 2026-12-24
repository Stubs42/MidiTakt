// fence: the pure part (after OrangeLine's FENCE). A value is kept inside a range: above `high` the step is taken away as often as it takes to come down to it, below
// `low` it is added: a wrap by whole steps (not a mirror), so a value that is a note keeps its name when the step is an octave. Everything is on the 14 bit scale of the cables (a note n
// is n * 128).

/** The largest value of a cable. */
export const VALUE_MAX = 16383;
/** A semitone and an octave on the 14 bit scale of a pitch. */
export const SEMITONE = 128;
export const OCTAVE = 12 * SEMITONE;
/** The highest note. */
export const NOTE_MAX = 127 * SEMITONE;

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/**
 * A value inside `low` .. `high` by whole steps: above `high` it comes down to the last step at or under it, below `low` up to the first step at or over it. A step wider than the range can
 * leave it outside the other end (as FENCE does: it says so). The result stays inside the values of a cable.
 */
export function fenceValue(v: number, low: number, high: number, step: number): number {
  const s = Math.max(1, step);
  let out = v;
  if (out > high) {
    out -= Math.floor((out - high) / s) * s;
    if (out > high) out -= s;
  }
  if (out < low) {
    out += Math.floor((low - out) / s) * s;
    if (out < low) out += s;
  }
  return clamp(Math.round(out), 0, VALUE_MAX);
}

/** The note nearest to a value (14 bit: the note times 128), and its pitch class (0 is C). */
export const toNote = (v: number): number => clamp(Math.round(v / SEMITONE), 0, 127) * SEMITONE;
export const pitchClass = (v: number): number => ((Math.round(v / SEMITONE) % 12) + 12) % 12;

/**
 * A note inside `low` .. `high` (all rounded to notes): by whole octaves, so it keeps its name. When the range is narrower than an octave a note may still be above it after that: then it goes
 * to the nearest note of the pitch class `fallback` (0 is C) — down from where it is when the range is nearer below, else from the octave below upwards (as FENCE does).
 */
export function fenceNote(v: number, low: number, high: number, fallback: number): number {
  const lo = toNote(low);
  const hi = Math.max(lo, toNote(high));
  let out = toNote(v);
  if (out > hi) {
    out -= Math.floor((out - hi) / OCTAVE) * OCTAVE;
    if (out > hi) out -= OCTAVE;
  }
  if (out < lo) {
    out += Math.floor((lo - out) / OCTAVE) * OCTAVE;
    if (out < lo) out += OCTAVE;
  }
  if (out > hi) {
    const alt = ((Math.round(fallback) % 12) + 12) % 12;
    const dLow = lo - (out - OCTAVE);
    const dHigh = out - hi;
    if (dLow > dHigh) {
      for (let n = 0; n < 12 && pitchClass(out) !== alt; n++) out -= SEMITONE;
    } else {
      out -= OCTAVE;
      for (let n = 0; n < 12 && pitchClass(out) !== alt; n++) out += SEMITONE;
    }
  }
  return clamp(out, 0, NOTE_MAX);
}

/** The notes inside `low` .. `high` (rounded to notes) that have the name of `v` (its pitch class), low to high: the octaves a note can go to. */
export function octavesOf(v: number, low: number, high: number): number[] {
  const lo = toNote(low);
  const hi = Math.max(lo, toNote(high));
  const pc = pitchClass(v);
  const out: number[] = [];
  for (let at = lo; at <= hi; at += SEMITONE) if (pitchClass(at) === pc) out.push(at);
  return out;
}

/**
 * Random octave (not in FENCE): a note goes to one of the octaves of its name inside the range, each as likely as the others (`r`: a draw 0 .. 1), not to the nearest by octaves:
 * a random input over every octave fills a range at the low end evenly, instead of favouring its top octave. A range without a note of that name (narrower than an octave) takes the fallback
 * note as before.
 */
export function fenceNoteRandom(v: number, low: number, high: number, fallback: number, r: number): number {
  const all = octavesOf(v, low, high);
  if (all.length === 0) return fenceNote(v, low, high, fallback);
  return all[Math.min(all.length - 1, Math.floor(Math.max(0, r) * all.length))];
}

