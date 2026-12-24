// progress: the standard model (the scales, modes and chords Progress knows). Pure: the scales and their modes, the chord types and their names, reading a chord name, spelling it in the home, the mode a
// chord is drawn from, and the harmonic distance of two chords. Pitch classes are 0..11 (0 is C); a chord is the interval of its root from the root of the home and its type.

/** The six scales of the standard model, as semitones from their first note. */
export const SCALES = [
  { id: "major", name: "major", steps: [0, 2, 4, 5, 7, 9, 11], modes: ["Ionian", "Dorian", "Phrygian", "Lydian", "Mixolydian", "Aeolian", "Locrian"] },
  { id: "hminor", name: "harmonic minor", steps: [0, 2, 3, 5, 7, 8, 11], modes: ["harmonic minor", "Locrian ♮6", "Ionian ♯5", "Dorian ♯4", "Phrygian dominant", "Lydian ♯2", "altered ♭♭7"] },
  { id: "mminor", name: "melodic minor", steps: [0, 2, 3, 5, 7, 9, 11], modes: ["melodic minor", "Dorian ♭2", "Lydian augmented", "Lydian dominant", "Mixolydian ♭6", "Locrian ♮2", "altered"] },
  { id: "hmajor", name: "harmonic major", steps: [0, 2, 4, 5, 7, 8, 11], modes: ["harmonic major", "Dorian ♭5", "Phrygian ♭4", "Lydian ♭3", "Mixolydian ♭2", "Lydian augmented ♯2", "Locrian ♭♭7"] },
  { id: "dim", name: "diminished", steps: [0, 1, 3, 4, 6, 7, 9, 10], modes: ["half-whole", "whole-half"] },
  { id: "whole", name: "whole tone", steps: [0, 2, 4, 6, 8, 10], modes: ["whole tone"] },
] as const;

/** A mode: a scale seen from one of its notes (`degree`: the index of that note in the scale; the symmetric scales have fewer distinct modes than notes). */
export interface Mode {
  scale: number;
  degree: number;
  name: string;
  /** semitones from the tonic of the mode, lowest first */
  steps: number[];
}

/** Every mode of the standard model, in the order of the scales: 7 + 7 + 7 + 7 + 2 + 1 = 31. */
export const MODES: Mode[] = SCALES.flatMap((sc, s) =>
  sc.modes.map((name, degree) => {
    const base = sc.steps[degree];
    return { scale: s, degree, name, steps: sc.steps.map((x) => (((x - base) % 12) + 12) % 12).sort((a, b) => a - b) };
  }),
);

/** The index of a mode by its name (as in MODES), or -1. */
export const modeIndex = (name: string): number => MODES.findIndex((m) => m.name.toLowerCase() === name.trim().toLowerCase());

/**
 * The chord types of the standard model: a name (as written after the root) and the intervals from the root. The first name is the one shown; the others are read too. Each type fits at least one mode
 * (a test checks it), so every chord can be said with the scale it is drawn from.
 */
export const CHORD_TYPES: { names: string[]; iv: number[] }[] = [
  { names: ["", "maj", "M"], iv: [0, 4, 7] },
  { names: ["m", "min", "-"], iv: [0, 3, 7] },
  { names: ["dim", "°", "o"], iv: [0, 3, 6] },
  { names: ["aug", "+"], iv: [0, 4, 8] },
  { names: ["sus2"], iv: [0, 2, 7] },
  { names: ["sus4", "sus"], iv: [0, 5, 7] },
  { names: ["6"], iv: [0, 4, 7, 9] },
  { names: ["m6", "min6", "-6"], iv: [0, 3, 7, 9] },
  { names: ["7"], iv: [0, 4, 7, 10] },
  { names: ["maj7", "M7", "Δ", "Δ7", "ma7"], iv: [0, 4, 7, 11] },
  { names: ["m7", "min7", "-7"], iv: [0, 3, 7, 10] },
  { names: ["m7b5", "ø", "ø7", "-7b5"], iv: [0, 3, 6, 10] },
  { names: ["dim7", "°7", "o7"], iv: [0, 3, 6, 9] },
  { names: ["mMaj7", "m(maj7)", "-Δ7", "mΔ7"], iv: [0, 3, 7, 11] },
  { names: ["7#5", "7+", "aug7"], iv: [0, 4, 8, 10] },
  { names: ["maj7#5", "Δ#5", "+maj7"], iv: [0, 4, 8, 11] },
  { names: ["7b5"], iv: [0, 4, 6, 10] },
  { names: ["7sus4", "7sus"], iv: [0, 5, 7, 10] },
  { names: ["add9", "add2"], iv: [0, 2, 4, 7] },
  { names: ["madd9", "m(add9)"], iv: [0, 2, 3, 7] },
  { names: ["6/9", "69"], iv: [0, 2, 4, 7, 9] },
  { names: ["m6/9", "m69"], iv: [0, 2, 3, 7, 9] },
  { names: ["9"], iv: [0, 2, 4, 7, 10] },
  { names: ["maj9", "M9", "Δ9"], iv: [0, 2, 4, 7, 11] },
  { names: ["m9", "min9", "-9"], iv: [0, 2, 3, 7, 10] },
  { names: ["7b9"], iv: [0, 1, 4, 7, 10] },
  { names: ["7#9"], iv: [0, 3, 4, 7, 10] },
  { names: ["7#11"], iv: [0, 4, 6, 7, 10] },
  { names: ["maj7#11", "Δ#11"], iv: [0, 4, 6, 7, 11] },
  { names: ["11"], iv: [0, 2, 4, 5, 7, 10] },
  { names: ["m11", "min11", "-11"], iv: [0, 2, 3, 5, 7, 10] },
  { names: ["13"], iv: [0, 2, 4, 7, 9, 10] },
  { names: ["maj13", "M13", "Δ13"], iv: [0, 2, 4, 7, 9, 11] },
  { names: ["m13", "min13", "-13"], iv: [0, 2, 3, 7, 9, 10] },
  { names: ["13b9"], iv: [0, 1, 4, 7, 9, 10] },
  { names: ["7alt", "alt"], iv: [0, 1, 3, 4, 6, 8, 10] },
];

/** A chord: its root as the interval from the root of the home (0..11) and its type (an index of CHORD_TYPES). */
export interface Chord {
  root: number;
  type: number;
}

/** The home of a progression: its root (a pitch class) and its mode (an index of MODES). */
export interface Home {
  root: number;
  mode: number;
}

const mod12 = (v: number): number => ((v % 12) + 12) % 12;

/** The pitch classes of a chord in a home (absolute: 0 is C). */
export const chordPcs = (c: Chord, home: Home): number[] => CHORD_TYPES[c.type].iv.map((i) => mod12(home.root + c.root + i));

// --- names --------------------------------------------------------------------------------------

const SHARP_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLAT_NAMES = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
const LETTERS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** The major keys written with flats (F, B♭, E♭, A♭, D♭, G♭): their pitch classes. */
const FLAT_KEYS = new Set([5, 10, 3, 8, 1, 6]);

/**
 * Whether the home is written with flats: by the major key whose notes cover the most notes of the home (a mode of major: its parent key; C Phrygian lives in A♭ major, so flats; E Phrygian
 * in C major, no accidentals, so sharps for what is outside).
 */
export function homeUsesFlats(home: Home): boolean {
  const pcs = new Set(MODES[home.mode].steps.map((s) => mod12(home.root + s)));
  let best = 0;
  let bestCount = -1;
  for (let key = 0; key < 12; key++) {
    const count = SCALES[0].steps.filter((s) => pcs.has(mod12(key + s))).length;
    // a tie goes to the key with fewer accidentals (nearer C on the circle of fifths)
    if (count > bestCount || (count === bestCount && fifthsFromC(key) < fifthsFromC(best))) {
      best = key;
      bestCount = count;
    }
  }
  return FLAT_KEYS.has(best);
}

/** How many steps a major key is from C on the circle of fifths (0..6). */
function fifthsFromC(key: number): number {
  const up = mod12(key * 7);
  return Math.min(up, 12 - up);
}

const NUMERALS = ["I", "♭II", "II", "♭III", "III", "IV", "♯IV", "V", "♭VI", "VI", "♭VII", "VII"];

/** The name of a pitch class, spelled as the home writes it. */
export const pcName = (pc: number, flats: boolean): string => (flats ? FLAT_NAMES : SHARP_NAMES)[mod12(pc)];

/**
 * The name of a chord in a home: `Dm7`, `Bbmaj7`, `F#ø` (the first name of its type). A root that is a note of the home is spelled as the home writes; one outside it as its numeral says
 * (♭VII in C is B♭, not A♯; ♯IV is F♯).
 */
export function chordName(c: Chord, home: Home): string {
  const inHome = MODES[home.mode].steps.includes(mod12(c.root));
  const flats = inHome ? homeUsesFlats(home) : NUMERALS[mod12(c.root)].startsWith("♭");
  return `${pcName(home.root + c.root, flats)}${CHORD_TYPES[c.type].names[0]}`;
}


/** The Roman numeral of a chord (the view for the pros): the degree from the root of the home as in major, lower case when the third is minor (`ii7`, `♭VII`, `viiø`). */
export function chordNumeral(c: Chord): string {
  const iv = CHORD_TYPES[c.type].iv;
  const minor = iv.includes(3) && !iv.includes(4);
  const n = NUMERALS[mod12(c.root)];
  const roman = minor ? n.replace(/[IV]+/, (r) => r.toLowerCase()) : n;
  const name = CHORD_TYPES[c.type].names[0];
  // the minor third is in the case of the numeral: `m7` is written `7`, `m` nothing; the diminished chords as numerals write them (`viiø7`, `vii°`, `vii°7`)
  const special: Record<string, string> = { m7b5: "ø7", dim: "°", dim7: "°7" };
  const suffix = special[name] ?? (minor && name.startsWith("m") && !name.startsWith("maj") ? name.slice(1) : name);
  return `${roman}${suffix}`;
}

/** The suffixes that are read, each to its type (the names of CHORD_TYPES; the first one that has a suffix wins). */
const SUFFIXES: Map<string, number> = (() => {
  const m = new Map<string, number>();
  CHORD_TYPES.forEach((t, i) => t.names.forEach((n) => { if (!m.has(n)) m.set(n, i); }));
  return m;
})();

/**
 * Read a chord name: a root (`C`, `F#`, `Bb`, `B♭`, lower case too) and a type (`m7`, `maj7`, `ø`, `7#9`, `sus4`, `6/9` …; spaces are ignored). Returns the chord in the home (its root as the
 * interval from the root of the home), or null for a name that is not one.
 */
export function parseChord(text: string, home: Home): Chord | null {
  const t = text.trim().replace(/\s+/g, "").replace(/♭/g, "b").replace(/♯/g, "#");
  const m = /^([A-Ga-g])([#b]?)(.*)$/.exec(t);
  if (!m) return null;
  const pc = LETTERS[m[1].toUpperCase()] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0);
  const rest = m[3];
  const type = SUFFIXES.get(rest) ?? SUFFIXES.get(rest.replace(/^min/, "m").replace(/^-/, "m"));
  if (type === undefined) return null;
  return { root: mod12(pc - home.root), type };
}

// --- the mode a chord is drawn from -------------------------------------------------------------

/** A mode at a root that contains a chord: where it is (`root`: the pitch class of the tonic of the mode) and the places of the chord's notes in it (counted from its tonic, 0 is the tonic). */
export interface Drawn {
  mode: number;
  root: number;
  places: number[];
  /** the 5th of the chord had to be left out to fit */
  no5?: boolean;
}

/** The pitch classes of a mode at a root. */
const modePcs = (mode: number, root: number): number[] => MODES[mode].steps.map((s) => mod12(root + s));

/** How far a mode at a root is from the home: the number of its notes that are not notes of the home (G major from C major: 1, F#; for the major keys the steps on the circle of fifths). */
export function foreignNotes(mode: number, root: number, home: Home): number {
  const homePcs = new Set(modePcs(home.mode, home.root));
  return modePcs(mode, root).filter((p) => !homePcs.has(p)).length;
}

/**
 * The mode a chord is drawn from (the scale Progress puts out with it): among all modes at all roots that contain every note of the chord — first with its 5th, else without it — the one
 * nearest the home (the fewest notes that are not in the home), then one whose tonic is the root of the chord (as a child of Harmony: Dm in C major is D Dorian, D7 is D Mixolydian of G
 * major), then the scales in their order (major first). Null when none fits (never for a type of CHORD_TYPES).
 */
export function drawnFrom(c: Chord, home: Home): Drawn | null {
  const full = chordPcs(c, home);
  const root = mod12(home.root + c.root);
  const fifth = mod12(root + 7);
  const tries: { pcs: number[]; no5: boolean }[] = [{ pcs: full, no5: false }];
  if (full.includes(fifth)) tries.push({ pcs: full.filter((p) => p !== fifth), no5: true });
  for (const { pcs, no5 } of tries) {
    let best: (Drawn & { score: number[] }) | null = null;
    MODES.forEach((md, mi) => {
      for (let r = 0; r < 12; r++) {
        const inMode = modePcs(mi, r);
        if (!pcs.every((p) => inMode.includes(p))) continue;
        const score = [foreignNotes(mi, r, home), r === root ? 0 : 1, md.scale, mi, mod12(r - root)];
        if (!best || less(score, best.score)) best = { mode: mi, root: r, places: full.map((p) => inMode.indexOf(p)), ...(no5 ? { no5 } : {}), score };
      }
    });
    if (best) {
      const { score: _s, ...drawn } = best as Drawn & { score: number[] };
      void _s;
      return drawn;
    }
  }
  return null;
}

const less = (a: number[], b: number[]): boolean => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i];
  return false;
};

// --- the harmonic distance ----------------------------------------------------------------------

/** The smallest number of semitones between two pitch classes (0..6). */
const pcDist = (a: number, b: number): number => {
  const d = mod12(a - b);
  return Math.min(d, 12 - d);
};

/**
 * How far the notes move from one chord to another: each note of either chord goes to the nearest note of the other, and the sum is halved (so a note that is in both costs nothing, and a
 * chord that gains or loses a note pays for it). F → Dm: 1 (C to D); F → G: 6.
 */
export function noteMotion(a: number[], b: number[]): number {
  const one = (from: number[], to: number[]): number => from.reduce((s, p) => s + Math.min(...to.map((q) => pcDist(p, q))), 0);
  return (one(a, b) + one(b, a)) / 2;
}

/**
 * The harmonic distance of a candidate chord from the written one, in a home (the user's idea, a first formula, to be made smarter later behind this function): how far the
 * notes move, plus how many notes the mode the candidate is drawn from brings that are not in the home.
 */
export function harmonicDistance(written: Chord, candidate: Chord, home: Home): number {
  const motion = noteMotion(chordPcs(written, home), chordPcs(candidate, home));
  const drawn = drawnFrom(candidate, home);
  const away = drawn ? foreignNotes(drawn.mode, drawn.root, home) : 7;
  return motion + away;
}

// --- chords stacked in the home -----------------------------------------------------------------

/** The type whose intervals are exactly these (sorted, from 0), or -1. */
export function typeOfIntervals(iv: readonly number[]): number {
  const key = [...iv].sort((a, b) => a - b).join(",");
  return CHORD_TYPES.findIndex((t) => t.iv.join(",") === key);
}

/** The chord stacked in thirds on a degree (0..6) of a seven-note home: a triad (3 notes) or a seventh chord (4). Null for a mode of another size or a stack that has no name. */
export function stackedChord(home: Home, degree: number, size: 3 | 4): Chord | null {
  const steps = MODES[home.mode].steps;
  if (steps.length !== 7) return null;
  const notes = Array.from({ length: size }, (_x, k) => steps[(degree + 2 * k) % 7]);
  const type = typeOfIntervals(notes.map((p) => mod12(p - notes[0])));
  return type >= 0 ? { root: notes[0], type } : null;
}

/** The degree (0..6) of a chord in a seven-note home when its root is a note of the home and all its notes are (a chord of the home), else -1. */
export function degreeOf(c: Chord, home: Home): number {
  const steps = MODES[home.mode].steps;
  if (steps.length !== 7) return -1;
  const degree = steps.indexOf(mod12(c.root));
  if (degree < 0) return -1;
  const inHome = CHORD_TYPES[c.type].iv.every((i) => steps.includes(mod12(c.root + i)));
  return inHome ? degree : -1;
}
