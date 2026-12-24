// The test bench of the ranking of Progress: known progressions, each with one open step (`?`), the chords that must rank high there and the ones
// that must rank low. Every change to the distance is measured against it (`npm run bench`). A case with a style counts only once styles exist.

export interface BenchCase {
  name: string;
  /** the home: its root (a note name) and its mode (a name of MODES) */
  home: [string, string];
  /** the progression, a chord name per step; `?` is the open step, `-` an empty step (the chord before goes on) */
  steps: string[];
  high: string[];
  low: string[];
  style?: "blues" | "modal";
}

export const BENCH: BenchCase[] = [
  { name: "ii–V–I", home: ["C", "Ionian"], steps: ["Dm7", "G7", "?"], high: ["C", "Cmaj7"], low: ["F#", "Db", "Ebm"] },
  { name: "ii before V–I", home: ["C", "Ionian"], steps: ["?", "G7", "C"], high: ["Dm7", "F", "Dm"], low: ["E", "Bb", "F#"] },
  { name: "the 50s (I–vi–IV–V)", home: ["C", "Ionian"], steps: ["C", "Am", "?", "G"], high: ["F", "Dm", "Dm7"], low: ["E", "Ab"] },
  { name: "I–vi–IV–V, the vi", home: ["C", "Ionian"], steps: ["C", "?", "F", "G"], high: ["Am", "Em"], low: ["F#", "Db"] },
  { name: "deceptive (V–vi)", home: ["C", "Ionian"], steps: ["G7", "?", "F"], high: ["Am"], low: ["F#m", "Db"] },
  { name: "plagal (vi–IV–I–V)", home: ["C", "Ionian"], steps: ["Am", "F", "?", "G"], high: ["C"], low: ["F#", "Bbm"] },
  { name: "Andalusian cadence", home: ["A", "Aeolian"], steps: ["Am", "G", "?", "E"], high: ["F"], low: ["F#m", "Cm"] },
  { name: "minor ii–V–i", home: ["A", "Aeolian"], steps: ["Bm7b5", "E7", "?"], high: ["Am"], low: ["Bb", "Eb"] },
  { name: "Andalusian, the second chord", home: ["A", "Aeolian"], steps: ["Am", "?", "F", "E"], high: ["G"], low: ["Bb", "C#m"] },
  { name: "I–V–vi–IV, the end", home: ["C", "Ionian"], steps: ["C", "G", "Am", "?"], high: ["F"], low: ["Db", "Ab"] },
  { name: "vi–IV–I–V, the end", home: ["C", "Ionian"], steps: ["Am", "F", "C", "?"], high: ["G"], low: ["Db", "F#"] },
  { name: "jazz turnaround (I–vi–ii–V)", home: ["C", "Ionian"], steps: ["Cmaj7", "Am7", "?", "G7"], high: ["Dm7"], low: ["Bb", "E"] },
  { name: "Aeolian rock loop (i–♭VI–♭VII)", home: ["A", "Aeolian"], steps: ["Am", "F", "?"], high: ["G"], low: ["C#", "Eb"] },
  { name: "Phrygian: the ♭II after the tonic", home: ["E", "Phrygian"], steps: ["Em", "?", "Em", "-"], high: ["F"], low: ["F#m", "B"] },
  { name: "Mixolydian: the ♭VII", home: ["C", "Mixolydian"], steps: ["C", "?", "C", "-"], high: ["Bb"], low: ["B", "Em"] },
  { name: "Lydian: the II", home: ["C", "Lydian"], steps: ["C", "?", "C", "-"], high: ["D"], low: ["F", "Dm"] },
  { name: "12-bar blues, bar 10", home: ["C", "Mixolydian"], steps: ["C7", "-", "-", "-", "F7", "-", "C7", "-", "G7", "?", "C7", "G7"], high: ["F7"], low: ["Am7", "Db7"], style: "blues" },
  { name: "Dorian vamp", home: ["D", "Dorian"], steps: ["Dm7", "?", "Dm7", "G"], high: ["G", "C"], low: ["A7", "Bb"], style: "modal" },
];
