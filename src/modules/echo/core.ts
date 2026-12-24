// echo: the pure part: the velocity and the pan of an echo. No cables, no clock.

/**
 * The velocity curve of the echoes, like the velocity curve of the Drums module: `x` (0..1) is the place along the repetitions, the result (1..0) how much of the velocity is still there. 0 is the
 * straight line from the top left to the bottom right; above 0 it bends up (+100 %: a flat line at the top with a drop at the right edge: nothing falls off), below 0 it bends down (-100 %: an immediate
 * drop at the left edge: nothing is left after it). The exponent is that of the velocity curve of Drums.
 */
export function falloffShape(curve: number, x: number): number {
  const u = Math.max(-1, Math.min(1, curve));
  if (x <= 0) return 1;
  if (x >= 1) return 0;
  const gamma = u >= 0 ? 1 - u : u <= -1 ? Infinity : 1 / (1 + u);
  return Math.pow(1 - x, gamma);
}

/**
 * The shape of the curve at `x` (0..1), where the echoes lie on it (`k / count`, see `echoFactor`): as `falloffShape`, except that the **right edge is the last echo itself** — the drop that
 * the curves have there (at +100 % the shape falls from 1 to 0) belongs to the repetition after it. So the last echo has the shape just inside the edge: at +100 % it keeps everything (nothing
 * falls off, as the curve says) and at 0 it is at 0 (the falloff is reached there).
 */
export function echoShape(curve: number, x: number): number {
  if (x < 1) return falloffShape(curve, x);
  return curve >= 1 ? 1 : 0;
}

/**
 * How loud echo `k` (1 is the first) is compared with the note, 0..1. The falloff (0..1) is how low the velocity of the **last echo** is: 100 % is the lowest (0: it is not played then), 0 is no fall
 * at all; the curve says how the velocity gets there along the repetitions (see `echoShape`), spread over the `count` echoes (the note itself at 0, the last echo at 1), so at 0 every step down is
 * the same and one echo alone is as low as the falloff says (it was worked out for `count + 1` repetitions before, so the last echo always had some and the first echo of one was at 50 %).
 */
export function echoFactor(k: number, count: number, falloff: number, curve: number): number {
  const f = Math.max(0, Math.min(1, falloff));
  return Math.max(0, 1 - f * (1 - echoShape(curve, k / Math.max(1, count))));
}

/** The velocity (7 bit) of echo `k` of a note with this velocity: 0 is no echo (it is not played: a note-on with velocity 0 would be a note-off). */
export function echoVelocity(velocity: number, k: number, count: number, falloff: number, curve: number): number {
  return Math.max(0, Math.min(127, Math.round(velocity * echoFactor(k, count, falloff, curve))));
}

/** The shapes of the spread of the pan along the repetitions: a falling ramp (the echoes start spread out and move in to the centre), a rising ramp (they start at the centre and spread out), a triangle (out and back in). */
export const PAN_SHAPES = ["falling ramp", "rising ramp", "triangle"] as const;

/**
 * How much of the pan (0..1) the echo at `x` (0..1, `k / count`) has: the pan curve says how it falls (as the velocity curve, and as on it the echoes lie: see `echoShape`); the shape turns
 * that round (a rising ramp: the other way along the repetitions) or folds it in the middle (a triangle: half a rising ramp, then half a falling one).
 */
export function panFactor(shape: number, curve: number, x: number): number {
  if (shape === 1) return echoShape(curve, 1 - x);
  if (shape === 2) return x <= 0.5 ? echoShape(curve, 1 - 2 * x) : echoShape(curve, 2 * x - 1);
  return echoShape(curve, x);
}

/** The sides of the first echo of the pan: to the left or to the right (the next one goes to the other side), or every echo at random. */
export const PAN_SIDES = ["left", "right", "random"] as const;

/**
 * How far echo `k` is panned from the pan of the note (7 bit units, -63..63; the notes themselves are not moved): `amount` is the pan (0..1, 1 is the full side) and `shape` what the pan curve
 * makes of it for this echo (0..1). Left or right: the echoes alternate, the first on that side. Random: a draw `random()` (0..1) for each echo, on either side.
 */
export function panOffset(side: number, k: number, amount: number, shape: number, random: () => number): number {
  const reach = 63 * Math.max(0, Math.min(1, amount)) * Math.max(0, Math.min(1, shape));
  if (amount <= 0) return 0;
  if (side === 2) return Math.round((random() * 2 - 1) * reach);
  const first = side === 1 ? 1 : -1;
  return (k % 2 === 1 ? first : -first) * Math.round(reach) || 0;
}

/** The pan (7 bit, 64 is the centre) of an echo: the pan of the note plus its offset, inside 0..127. */
export const echoPan = (base: number, offset: number): number => Math.max(0, Math.min(127, Math.round(base + offset)));

// ---- long notes: what happens when an echo is due while the one before it of the same note still sounds

/** What a note that is longer than the time between its echoes does: each echo is cut where the next one begins (retrigger), they run into one (prolong), none are made (no echo), or the ones that are due while one sounds are left out (skip). */
export const LONG_NOTES = ["retrigger", "prolong", "no echo", "skip"] as const;

/** When an echo plays: from and to (ticks; `Infinity` while the note is still on). */
export interface EchoWindow {
  from: number;
  to: number;
}

/** A note that came in (a rise of a gate) with the plan of its echoes: what the rule `long notes` works on. `off` is null while it still sounds. */
export interface EchoNote {
  id: number;
  pitch: number;
  on: number;
  off: number | null;
  /** the time of each echo after the note-on (ticks), and how loud it is (0: a rest, which neither plays nor holds up another) */
  starts: readonly number[];
  velocities: readonly number[];
}

/** When the gates of the notes and of their echoes are high: `inputs` the note itself (by `id`; it can be made longer by `prolong`), `echoes` each echo of it (`null`: not played). */
export interface EchoResolution {
  inputs: Map<number, EchoWindow>;
  echoes: Map<number, (EchoWindow | null)[]>;
}

/**
 * When each echo plays, for the setting `long notes` (`mode`, see LONG_NOTES). An echo is the note delayed: it plays from `on + start` to `off + start`. **Whenever a gate is to rise on the output while
 * the gate of the same pitch is still high** (the note that came in, also of another voice or another note, or an echo that rings, of this note or another) it is a long note, and the rule applies:
 *  - retrigger: by age, see `retriggerEchoes`;
 *  - prolong: the echo runs into what rings: it is not played and the gate that rings (also the note that came in) lasts until the end of the new echo;
 *  - no echo: if it is the first echo of its note, the note has no echoes at all; otherwise it is left out like in skip;
 *  - skip: the echo is left out, the next one that comes after the pitch has stopped sounding plays (a note a little longer than the time gets every second echo).
 * And a note that comes in while an echo of the same pitch rings cuts that echo (retrigger only); in every mode the note itself is played: its voice goes low
 * for one evaluation when a voice of its pitch is high, so MIDI out (a pitch is one note) plays it again (see `echoNode`). A rest (velocity 0) neither plays nor
 * holds up another echo.
 */
export function resolveEchoes(mode: number, notes: readonly EchoNote[]): EchoResolution {
  const echoes = new Map<number, (EchoWindow | null)[]>();
  const inputs = new Map<number, EchoWindow>();
  const candidates: { note: EchoNote; k: number; w: EchoWindow }[] = [];
  for (const note of notes) {
    echoes.set(note.id, note.starts.map(() => null));
    inputs.set(note.id, { from: note.on, to: note.off === null ? Infinity : note.off });
    note.starts.forEach((start, k) => {
      if ((note.velocities[k] ?? 0) > 0) candidates.push({ note, k, w: { from: note.on + start, to: note.off === null ? Infinity : note.off + start } });
    });
  }
  candidates.sort((a, b) => a.w.from - b.w.from || a.note.on - b.note.on || a.k - b.k);
  if (mode === 0) return retriggerEchoes(notes, candidates, inputs, echoes);
  const dead = new Set<number>();
  const accepted: { note: EchoNote; k: number; w: EchoWindow }[] = [];
  // the rule is per pitch: the notes and the accepted echoes of a pitch are looked at together, never those of another (this keeps the work small with many notes)
  const notesOf = new Map<number, EchoNote[]>();
  for (const n of notes) (notesOf.get(n.pitch) ?? notesOf.set(n.pitch, []).get(n.pitch)!).push(n);
  const acceptedOf = new Map<number, { note: EchoNote; k: number; w: EchoWindow }[]>();
  for (const cand of candidates) {
    if (dead.has(cand.note.id)) continue;
    const from = cand.w.from;
    const same = notesOf.get(cand.note.pitch) ?? [];
    const here = acceptedOf.get(cand.note.pitch) ?? acceptedOf.set(cand.note.pitch, []).get(cand.note.pitch)!;
    // what sounds on this pitch at this moment: the notes that came in and the echoes that are accepted so far
    const gates = same.map((n) => inputs.get(n.id)!).filter((w) => w.from <= from && from < w.to);
    const ringing = here.filter((a) => a.w.from <= from && from < a.w.to).map((a) => a.w);
    if (gates.length === 0 && ringing.length === 0) {
      accepted.push(cand);
      here.push(cand);
      continue;
    }
    if (mode === 1) {
      for (const w of [...gates, ...ringing]) w.to = Math.max(w.to, cand.w.to);
    } else if (mode === 2) {
      // no echo: a note whose first echo is due while the pitch sounds has none
      if (cand.k === cand.note.velocities.findIndex((v) => v > 0)) dead.add(cand.note.id);
    }
    // skip (3), and what is left over of no echo: the echo is not played
  }
  for (const a of accepted) if (!dead.has(a.note.id)) echoes.get(a.note.id)![a.k] = a.w;
  return { inputs, echoes };
}

/**
 * The setting retrigger. Everything in the order of its time; for each pitch, what sounds on it and its **age**: a note that came in has age 0, its echo k has age k.
 * - A note that comes in is always played.
 * - An echo is played when nothing sounds on its pitch, when what sounds is **older** (a younger one cuts an older one, never the other way round), or when it is the **next repetition of what
 *   sounds** (the same note, one step further: a long note that its own echoes play again). Else it is left out; the next repetition of its note is looked at anew.
 */
function retriggerEchoes(notes: readonly EchoNote[], candidates: readonly { note: EchoNote; k: number; w: EchoWindow }[], inputs: Map<number, EchoWindow>, echoes: Map<number, (EchoWindow | null)[]>): EchoResolution {
  interface Sounding { id: number; age: number; w: EchoWindow }
  const events = [
    ...notes.map((note) => ({ note, age: 0, w: inputs.get(note.id)! })),
    ...candidates.map((c) => ({ note: c.note, age: c.k + 1, w: c.w })),
  ].sort((a, b) => a.w.from - b.w.from || a.age - b.age || a.note.on - b.note.on);
  /** the echo that was played last on a pitch */
  const last = new Map<number, Sounding>();
  /** the notes that came in on a pitch, so far */
  const came = new Map<number, EchoNote[]>();
  for (const e of events) {
    const { pitch, id } = e.note;
    const from = e.w.from;
    const echo = last.get(pitch);
    const ringing = echo && from < echo.w.to ? echo : null;
    if (e.age === 0) {
      // a note that comes in cuts the echo that rings
      if (ringing) ringing.w.to = from;
      (came.get(pitch) ?? came.set(pitch, []).get(pitch)!).push(e.note);
      continue;
    }
    // what sounds now: the echo played last while it rings, else a note that came in and is still held
    const held = ringing ? undefined : (came.get(pitch) ?? []).filter((n) => from < inputs.get(n.id)!.to).pop();
    const sounds = ringing ?? (held ? { id: held.id, age: 0 } : null);
    if (sounds && !(sounds.age > e.age || (sounds.id === id && sounds.age === e.age - 1))) continue;
    if (ringing) ringing.w.to = from;
    echoes.get(id)![e.age - 1] = e.w;
    last.set(pitch, { id, age: e.age, w: e.w });
  }
  return { inputs, echoes };
}

// ---- the plan of the echoes of one note: when each one comes, how loud it is, how far it is panned

/** The lists that make a pattern of the repetitions (14 bit values; an empty list is not connected): element k is repetition k. */
export interface EchoLists {
  /** the share of the velocity that comes in, 0 (a rest: the echo is not played) .. 16383 (all of it) */
  velocities: readonly number[];
  /** the pan of the echo around the centre (the middle of the range is no move) */
  pans: readonly number[];
  /** the time from the echo before it (or from the note), as a value of the knob `time` (1 .. its largest) */
  delays: readonly number[];
}

export const NO_LISTS: EchoLists = { velocities: [], pans: [], delays: [] };

/** How many echoes there are: the length of the longest list that is connected, else `count`; never more than `limit`. */
export function repetitionsOf(count: number, lists: EchoLists, limit: number): number {
  const longest = Math.max(lists.velocities.length, lists.pans.length, lists.delays.length);
  return Math.max(0, Math.min(limit, longest > 0 ? longest : count));
}

/** The element of a list for repetition `k` (1 is the first): the last one repeats when the list is shorter. */
const element = (list: readonly number[], k: number): number => list[Math.min(k - 1, list.length - 1)];

/** The longest gap that the acceleration can make when nothing else says: four bars of four quarter notes at 120 bpm (ms). */
export const GAP_MAX = 4 * 4 * 500;

/** The gap before echo `k` (1 is the first): the gap of the knob times 0.7 for each step before it (the ratio of a bouncing ball) to the power of `accel` (-1..1), at least 1 and at most `max` (a gap that is longer to begin with stays). All times of the Echo are ms. */
export const accelGap = (gap: number, accel: number, k: number, max: number = GAP_MAX): number => Math.max(1, Math.min(Math.max(gap, max), Math.round(gap * Math.pow(0.7, Math.max(-1, Math.min(1, accel)) * (k - 1)))));

/** What `planEcho` needs besides the lists. */
export interface EchoPlanInput {
  /** the velocity of the note (7 bit) and the number of echoes */
  velocity: number;
  count: number;
  /** the time between two echoes (ms), when no list gives it */
  gap: number;
  /** the longest gap the acceleration may make (ms; default `GAP_MAX`) */
  gapMax?: number;
  /** -1..1: each gap is shorter (above 0: faster, like a bouncing ball) or longer (below 0) than the one before; 0 (or missing) keeps them equal */
  accel?: number;
  falloff: number;
  curve: number;
  pan: number;
  side: number;
  panCurve: number;
  /** the shape of the spread of the pan along the repetitions (see `panFactor`) */
  panShape: number;
  /** a value of the knob `time` is this many ms, and the range of that knob (what a delay value 0 .. 16383 is mapped to) */
  ticksPerUnit: number;
  delayMin: number;
  delayMax: number;
  /** the value of a list is mapped on the range in a logarithmic way, as the knob `ms` turns (equal steps are equal ratios) */
  delayLog?: boolean;
}

/** What the echoes of one note are: the time of each from the note-on (ticks), its velocity (7 bit, 0: not played), its pan offset, and the time the display ends at (one more gap). */
export interface EchoPlan {
  starts: number[];
  velocities: number[];
  offsets: number[];
  end: number;
}

/** The delay of a value of the list `delays` in ticks: the value of the knob `time` it stands for (a whole number), at least one tick. */
export const delayTicks = (v: number, input: Pick<EchoPlanInput, "ticksPerUnit" | "delayMin" | "delayMax" | "delayLog">): number => {
  const f = Math.max(0, Math.min(16383, v)) / 16383;
  if (input.delayLog && input.delayMin > 0) return Math.max(1, Math.round(input.delayMin * Math.pow(input.delayMax / input.delayMin, f)) * input.ticksPerUnit);
  return Math.max(1, Math.round(input.delayMin + f * (input.delayMax - input.delayMin)) * input.ticksPerUnit);
};

/**
 * The echoes of one note. A connected list replaces what the knobs would give: `delays` the distances between the echoes (added up), `velocities` how loud each one is (a share of the velocity of the
 * note; 0 is a rest), `pans` how far each one is panned (around the centre). What no list gives comes from the knobs. `random(k)` is the draw (0..1) for the pan of echo `k` in the mode random.
 */
export function planEcho(a: EchoPlanInput, lists: EchoLists, random: (k: number) => number): EchoPlan {
  const plan: EchoPlan = { starts: [], velocities: [], offsets: [], end: 0 };
  let t = 0;
  let last = a.gap;
  for (let k = 1; k <= a.count; k++) {
    last = lists.delays.length > 0 ? delayTicks(element(lists.delays, k), a) : accelGap(a.gap, a.accel ?? 0, k, a.gapMax);
    t += last;
    plan.starts.push(t);
    plan.velocities.push(
      lists.velocities.length > 0 ? Math.max(0, Math.min(127, Math.round(a.velocity * Math.max(0, Math.min(1, element(lists.velocities, k) / 16383))))) : echoVelocity(a.velocity, k, a.count, a.falloff, a.curve),
    );
    plan.offsets.push(
      lists.pans.length > 0 ? Math.max(-64, Math.min(63, (Math.floor(element(lists.pans, k)) >> 7) - 64)) : panOffset(a.side, k, a.pan, panFactor(a.panShape, a.panCurve, k / Math.max(1, a.count)), () => random(k)),
    );
  }
  plan.end = t + last;
  return plan;
}
