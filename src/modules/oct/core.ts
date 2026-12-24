// oct: the pure part.

/** A note moved by whole octaves; a result outside 0..127 moves back by whole octaves (as in the Transposer), so the note stays a note. */
export function shiftOctaves(note: number, octaves: number): number {
  let r = note + 12 * Math.round(octaves);
  while (r > 127) r -= 12;
  while (r < 0) r += 12;
  return r;
}
