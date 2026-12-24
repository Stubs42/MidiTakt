// voice: the pure part. A voicing is a list of rows, each a place in the scale (counted from the tonic) and an octave; the chord says which places sound now; the output is the rows whose place is in the chord.

/** The memory slots, the rows of a voicing, and the limits of a row (as in the chord editor of the Harmony module: places counted from the tonic, a place beyond the scale is its own place; octaves -4..+4). */
export const VOICINGS = 16;
export const VOICE_ROWS = 16;
export const PLACE_MAX = 23;
export const OCTAVE_MAX = 4;

export const TABLE_RANGES: Record<string, { min: number; max: number; length: number }> = {
  vpos: { min: -1, max: PLACE_MAX, length: VOICINGS * VOICE_ROWS },
  voct: { min: -OCTAVE_MAX, max: OCTAVE_MAX, length: VOICINGS * VOICE_ROWS },
};

/** The places of a voicing that is new (all slots): every note of a seven note scale once and the ninth, eleventh and thirteenth: a chord comes out in close position from the tonic, as the chord of Harmony does. */
export const DEFAULT_VOICING_PLACES = [0, 1, 2, 3, 4, 5, 6, 8, 10, 12];

export function defaultVoiceTables(): Record<string, number[]> {
  const vpos = new Array<number>(VOICINGS * VOICE_ROWS).fill(-1);
  for (let s = 0; s < VOICINGS; s++) DEFAULT_VOICING_PLACES.forEach((p, r) => { vpos[s * VOICE_ROWS + r] = p; });
  return { vpos, voct: new Array<number>(VOICINGS * VOICE_ROWS).fill(0) };
}

/** The scale from a list of pitches: the first is the tonic; the distance of every pitch above it (mod 12), each once, ascending (0 first). Null for an empty list. */
export function scaleSteps(pitches: readonly number[]): { tonic: number; steps: number[] } | null {
  if (pitches.length === 0) return null;
  const tonic = pitches[0];
  const steps = [...new Set(pitches.map((p) => (((p - tonic) % 12) + 12) % 12))].sort((a, b) => a - b);
  return { tonic, steps };
}

/** The pitch of a place (0-based) of a scale, with an octave on top: a place beyond the last note of the scale goes into the next octave. */
export const placePitch = (tonic: number, steps: readonly number[], place: number, octave: number): number => tonic + steps[place % steps.length] + 12 * Math.floor(place / steps.length) + 12 * octave;

/** What the stages need besides the table: whether every row sounds (`all`) or each chord place sounds once, in the octave nearest to the pitch center (`nearest`), the inversion (-7..7), the spread (0 close, 1 drop 2, 2 drop 3, 3 open) and the range (0 off, else the most octaves a stage may move a note from its home pitch). */
export interface VoiceOptions {
  octaves: "all" | "nearest";
  center: number;
  inversion: number;
  spread: number;
  range: number;
  /** voice leading: the module chooses the inversion that moves the least from the previous output (the knob `inversion` is not used then) */
  lead: boolean;
  /** the pitches of the previous output (for `lead`) */
  previous: readonly number[];
}

export const VOICE_DEFAULTS: VoiceOptions = { octaves: "all", center: 67, inversion: 0, spread: 0, range: 1, lead: false, previous: [] };

/** A note on its way through the stages: the row of the voicing it comes from, its place, the pitch the table gave it (home) and the pitch now. */
export interface VoiceNote {
  row: number;
  place: number;
  home: number;
  pitch: number;
}

/** The table stage: the rows whose place is among the places of the chord (0-based) are notes at their home pitch. With `nearest` only one row for each place sounds: the one whose pitch is nearest to the center (a tie goes to the lower pitch). */
export function tableNotes(scale: readonly number[], places: readonly number[], rows: readonly { pos: number; oct: number }[], o: VoiceOptions): VoiceNote[] {
  const sc = scaleSteps(scale);
  if (!sc) return [];
  const have = new Set(places);
  const all: VoiceNote[] = [];
  rows.forEach((r, row) => {
    if (r.pos < 0 || !have.has(r.pos)) return;
    const pitch = placePitch(sc.tonic, sc.steps, r.pos, r.oct);
    all.push({ row, place: r.pos, home: pitch, pitch });
  });
  if (o.octaves === "all") return all;
  const best = new Map<number, VoiceNote>();
  for (const n of all) {
    const b = best.get(n.place);
    const d = Math.abs(n.pitch - o.center);
    const bd = b ? Math.abs(b.pitch - o.center) : Infinity;
    if (!b || d < bd || (d === bd && n.pitch < b.pitch)) best.set(n.place, n);
  }
  return all.filter((n) => best.get(n.place) === n);
}

/**
 * The inversion: positive, n times the lowest note moves up whole octaves until it is above the highest; negative, n times the highest note moves down whole octaves until it is below the lowest. Counted in the notes there are
 * (more inversions than notes only go round again, the limit of the range holds them).
 */
export function invert(notes: VoiceNote[], n: number): void {
  const k = Math.max(-7, Math.min(7, Math.round(n)));
  if (notes.length < 2) return;
  for (let i = 0; i < Math.abs(k); i++) {
    const pitches = notes.map((x) => x.pitch);
    if (k > 0) {
      const low = notes[pitches.indexOf(Math.min(...pitches))];
      low.pitch += 12 * Math.ceil((Math.max(...pitches) - low.pitch + 1) / 12);
    } else {
      const high = notes[pitches.indexOf(Math.max(...pitches))];
      high.pitch -= 12 * Math.ceil((high.pitch - Math.min(...pitches) + 1) / 12);
    }
  }
}

/** The spread, on the notes ranked from the top: 1 drop 2 (the second from the top goes down an octave), 2 drop 3 (the third), 3 open (the second and the fourth). A chord with too few notes is not changed. */
export function spread(notes: VoiceNote[], mode: number): void {
  const ranked = [...notes].sort((a, b) => b.pitch - a.pitch);
  const down = (rank: number): void => {
    if (ranked[rank]) ranked[rank].pitch -= 12;
  };
  const m = Math.round(mode);
  if (m === 1 && ranked.length >= 2) down(1);
  else if (m === 2 && ranked.length >= 3) down(2);
  else if (m === 3 && ranked.length >= 2) {
    down(1);
    down(3);
  }
}

/** The range: no note is more than `range` octaves away from its home pitch (a note that went further is moved back to the limit; the others stay). 0: off. */
export function limit(notes: VoiceNote[], range: number): void {
  const r = Math.max(0, Math.round(range));
  if (r === 0) return;
  for (const n of notes) {
    const d = Math.round((n.pitch - n.home) / 12);
    n.pitch = n.home + 12 * Math.max(-r, Math.min(r, d));
  }
}

/** How far a chord is from the previous one: the sum of the distances of its notes to the nearest note of the previous chord (a note that is held costs 0), and how many of its notes are not held. */
export function leadCost(pitches: readonly number[], previous: readonly number[]): { distance: number; moved: number } {
  let distance = 0;
  let moved = 0;
  for (const p of pitches) {
    const d = Math.min(...previous.map((q) => Math.abs(p - q)));
    distance += d;
    if (d > 0) moved++;
  }
  return { distance, moved };
}

const cloneNotes = (notes: readonly VoiceNote[]): VoiceNote[] => notes.map((n) => ({ ...n }));

/**
 * The voiced chord: the table stage, then the inversion (or the voice leading: the inversion, from -n to +n, whose result after the spread and the range is the nearest to the previous chord: the least distance, then the
 * fewest notes that move, then the smallest inversion; the first chord, with nothing before it, is not inverted), the spread and the range. `rowPitch` has the pitch of each row now (-1: the row is silent), `pitches` the pitches that come out, each once, ascending. A pitch outside
 * 0..127 is dropped.
 */
export function voiceChord(scale: readonly number[], places: readonly number[], rows: readonly { pos: number; oct: number }[], options: Partial<VoiceOptions> = {}): { pitches: number[]; rowPitch: number[] } {
  const o = { ...VOICE_DEFAULTS, ...options };
  const table = tableNotes(scale, places, rows, o);
  const stages = (k: number): VoiceNote[] => {
    const notes = cloneNotes(table);
    invert(notes, k);
    spread(notes, o.spread);
    limit(notes, o.range);
    return notes;
  };
  const pitchesOf = (notes: readonly VoiceNote[]): number[] => [...new Set(notes.map((n) => n.pitch).filter((p) => p >= 0 && p <= 127))];
  let notes: VoiceNote[];
  if (o.lead) {
    notes = stages(0);
    if (o.previous.length > 0 && table.length > 1) {
      let best: { distance: number; moved: number; k: number } | null = null;
      const most = Math.min(7, table.length);
      for (let k = -most; k <= most; k++) {
        const cost = leadCost(pitchesOf(stages(k)), o.previous);
        const better = !best || cost.distance < best.distance || (cost.distance === best.distance && (cost.moved < best.moved || (cost.moved === best.moved && Math.abs(k) < Math.abs(best.k))));
        if (better) best = { ...cost, k };
      }
      notes = stages(best!.k);
    }
  } else notes = stages(o.inversion);
  const rowPitch = rows.map((_r, row) => {
    const n = notes.find((x) => x.row === row);
    return n && n.pitch >= 0 && n.pitch <= 127 ? n.pitch : -1;
  });
  return { pitches: [...new Set(rowPitch.filter((p) => p >= 0))].sort((a, b) => a - b), rowPitch };
}
