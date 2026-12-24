// harmony: the repository of known scales, the same 42 as in OrangeLine MOTHER (MotherScales.hpp), and what is done with it: the name of the scale a pattern of notes is (seen from a tonic),
// and the notes a name stands for. A scale is written as the semitone gaps between its notes, going up from the tonic (the last gap leads back to the tonic): major is 2212221. The patterns
// include the modes (Dorian is 2122212), so the name shown is the name of the mode of the child. Pure.

/** The semitone gaps of the known scales, from the tonic upward (the gaps add up to 12). */
export const SCALE_KEYS = [
  "2212221", "2122212", "1222122", "2221221", "2212212", "2122122", "1221222",
  "2221212", "1212222", "313131", "22122111", "321132", "111111111111",
  "1322211", "1312131", "2131122", "2121222", "2212131", "2122131", "42141",
  "2131131", "14214", "14232", "14142", "2222121", "22121211", "2211222",
  "22323", "2122221", "32232", "1222221", "1222131", "21212121", "12121212",
  "1311231", "1312122", "222312", "311223", "132132", "114114", "2131212",
  "222222",
];

export const SCALE_NAMES = [
  "Major", "Dorian", "Phrygian", "Lydian", "Mixolydian", "Aeolian - natural Minor", "Locrian",
  "Acoustic", "Altered", "Augmented", "Bebop dom.", "Blues", "Chromatic",
  "Enigmatic", "Flamenco", "Gypsy", "Half diminished", "harmonic Major", "harmonic Minor", "Hirajoshi",
  "Hungarian", "Miyako-bushi", "Insen", "Iwato", "Lydian augmented", "Bebop Major", "Locrian Major",
  "Pentatonic Major", "melodic Minor", "Pentatonic Minor - Yo", "Neapolitan Major", "Neapolitan Minor", "Octatonic 1", "Octatonic 2",
  "Persian", "Phrygian dominant", "Prometheus", "Harmonics", "Tritone", "Tritone 2S", "Ukrainian Dorian",
  "Wholetone",
];

/** The semitone gaps between the notes of a scale, going up from the tonic and round to it again (a scale of one note has the gap 12). `positions` are the on positions, `tonic` one of them. */
export function gapsFrom(positions: readonly number[], tonic: number): number[] {
  const n = positions.length;
  const i = positions.indexOf(tonic);
  if (n === 0 || i < 0) return [];
  return positions.map((_x, k) => {
    const a = positions[(i + k) % n];
    const b = positions[(i + k + 1) % n];
    return ((b - a + 11) % 12) + 1;
  });
}

/** The gaps as text: the digits as MOTHER shows them (2212221), with a hyphen between them when a gap has two digits. */
export function gapsText(gaps: readonly number[]): string {
  return gaps.some((g) => g >= 10) ? gaps.join("-") : gaps.join("");
}

/** What a scale is called, seen from a tonic: the name from the repository, or the gaps as text when the pattern is not known. */
export function scaleName(positions: readonly number[], tonic: number): { name: string | null; gaps: string; text: string } {
  const gaps = gapsFrom(positions, tonic);
  const i = SCALE_KEYS.indexOf(gaps.join(""));
  const text = gapsText(gaps);
  return { name: i >= 0 ? SCALE_NAMES[i] : null, gaps: text, text: i >= 0 ? SCALE_NAMES[i] : text };
}

/** The on positions (relative to the root, lowest first) of a scale of the repository: the gaps walked up from the tonic. */
export function presetPositions(index: number): number[] {
  const out = [0];
  let p = 0;
  const key = SCALE_KEYS[index] ?? "";
  for (let k = 0; k < key.length - 1; k++) {
    p += Number(key[k]);
    out.push(p);
  }
  return out;
}
