// Note names and their parsing (C-1 = 0, C4 = 60). Pure.

const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

/** MIDI note number as text; C4 = 60. */
export function noteName(n: number): string {
  return `${NAMES[((n % 12) + 12) % 12]}${Math.floor(n / 12) - 1}`;
}

/** The pitch class a text names ("D", "c#", "Eb"), or null. */
export function parsePc(text: string): number | null {
  const m = /^([A-Ga-g])([#♯b♭]?)$/.exec(text.trim());
  if (!m) return null;
  const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1].toUpperCase() as "C"];
  return (base + (m[2] === "#" || m[2] === "♯" ? 1 : m[2] === "b" || m[2] === "♭" ? -1 : 0) + 12) % 12;
}

/** The inverse of noteName; null if the text is not a note. */
export function parseNote(text: string): number | null {
  const m = /^([A-Ga-g])([#b]?)(-?\d)$/.exec(text.trim());
  if (!m) return null;
  const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1].toUpperCase() as "C"];
  const n = base + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0) + (Number(m[3]) + 1) * 12;
  return n >= 0 && n <= 127 ? n : null;
}
