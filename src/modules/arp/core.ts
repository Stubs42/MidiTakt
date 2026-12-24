// arp: the pure part. What note the cycle plays at a step, from the held notes: no clock, no browser.
//
// The held notes and their copies (the knob `octaves`, 0 the chord as played, +1 the chord and a copy an octave higher, -1 a copy an octave lower ...) are the virtual
// chord. It is put in an order (`direction`): the base list B (up, down, pendulum and random over all its notes; as played: the played order in every copy, the lowest copy first). A
// traversal T says which place of B each step of a round takes (a pendulum goes up and down, the user's order is a list of note numbers: it has octaves of its own for each step, the
// knob `octaves` does not apply). With the length `auto` the cycle is T. With a length of its own (N steps) a shorter N plays the first N steps of T and starts again; a longer one
// goes round T by the step number, and `wrap` says in which octave the notes that went round are played (the same, one octave up or down for every round).

export const DIRECTIONS = ["up", "down", "pendulum", "pendulum (ends twice)", "as played", "random", "user 1", "user 2", "user 3", "user 4"];

/** The user's orders: four of their own, each edited by itself; the first is the order `user` of before (index 6, the tables `order` and `octave`). */
export const USER_FIRST = 6;
/** The notes a step of the user's order can be (chords up to 8 notes): a number above is the note within 8 (an order saved with 9 … 16 plays them as 1 … 8). */
export const NOTES_MAX = 8;
export const USER_ORDERS = 4;
/** Is this direction one of the user's orders? */
export const isUser = (direction: number): boolean => direction >= USER_FIRST && direction < USER_FIRST + USER_ORDERS;
/** The tables of user order `n` (1..4): the note of each step and its octave (the first keeps the names of before). */
export const userTables = (n: number): { order: string; octave: string } => (n <= 1 ? { order: "order", octave: "octave" } : { order: `order ${n}`, octave: `octave ${n}` });
/** The number (1..4) of the user's order a direction is. */
export const userOf = (direction: number): number => Math.max(1, Math.min(USER_ORDERS, direction - USER_FIRST + 1));
export const WRAPS = ["same octave", "octave up", "octave down"];
export const RESTARTS = ["free", "first note", "every new note"];

/** A held note, in the order the keys went down. */
export interface Held {
  pitch: number;
  velocity: number;
}

export interface ArpSettings {
  /** index into DIRECTIONS */
  direction: number;
  /** index into WRAPS: the octave of the notes that went round (a cycle with a length of its own) */
  wrap: number;
  /** the copies of the chord: 0 the chord as played, +n n copies above it (an octave apart), -n n copies below; not for the user's order */
  octaves: number;
  /** the length of the cycle in steps (0: auto) */
  steps: number;
  /** the user's order: for each step the number of the note (1 is the lowest note, 0 a rest; a number above the number of notes goes round by modulo) and its octave (-3..+3, 0 the octave of the note) */
  order: number[];
  stepOctaves: number[];
}

export const STEPS_MAX = 16;
export const ORDER_MAX = 16;
export const OCTAVES_MAX = 4;

/** A pitch moved by octaves and brought back into 0..127 by whole octaves. */
export function inRange(pitch: number, octaves: number): number {
  let p = pitch + 12 * octaves;
  while (p > 127) p -= 12;
  while (p < 0) p += 12;
  return p;
}

/** The held notes in the order of the direction (the base list B). */
export function baseList(held: readonly Held[], direction: number): Held[] {
  const asc = [...held].sort((a, b) => a.pitch - b.pitch);
  if (direction === 1) return asc.reverse();
  if (direction === 4) return [...held];
  return asc;
}

/** The places of B that the steps of one round take, `null` for a rest. `m` is the number of notes. */
export function traversal(m: number, direction: number, order: readonly number[]): (number | null)[] {
  if (m <= 0) return [];
  const up = Array.from({ length: m }, (_, i) => i);
  if (direction === 2) return m <= 2 ? up : [...up, ...up.slice(1, -1).reverse()];
  if (direction === 3) return [...up, ...[...up].reverse()];
  if (isUser(direction)) {
    // the user's order up to the last step that is used; a number is the place of a note (1 is the first), 0 a rest
    let last = Math.min(order.length, ORDER_MAX);
    while (last > 0 && !(order[last - 1] > 0)) last--;
    return order.slice(0, last).map((n) => (n > 0 ? (n - 1) % NOTES_MAX : null));
  }
  return up;
}

/** The copies of the chord the knob `octaves` makes, as octave offsets from the lowest up (0: none, only the chord); the user's order has none (its steps have octaves of their own). */
function copies(s: ArpSettings): number[] {
  const o = isUser(s.direction) ? 0 : Math.max(-OCTAVES_MAX, Math.min(OCTAVES_MAX, Math.round(s.octaves)));
  return Array.from({ length: Math.abs(o) + 1 }, (_x, i) => (o < 0 ? o + i : i));
}

/** The virtual chord in the order of the direction (the base list B): the held notes and their copies. */
export function virtualList(held: readonly Held[], s: ArpSettings): Held[] {
  const all = copies(s).flatMap((o) => held.map((h) => ({ pitch: inRange(h.pitch, o), velocity: h.velocity })));
  // as played: the played order in every copy, the lowest copy first; the others over all the notes
  return s.direction === 4 ? all : baseList(all, s.direction);
}

/** How many steps of the user's order (from the first) a cycle plays: as many as its length (auto: the number of `notes`), all of the order's when it is longer and goes round. */
export function userStepsUsed(order: readonly number[], steps: number, notes: number): number {
  const t = traversal(1, USER_FIRST, order).length;
  return Math.min(steps > 0 ? steps : notes, t);
}

/** The number of the steps of a cycle: its own length, or (auto) a round of the order over the virtual chord; the user's order with auto is as long as the chord. */
export function cycleLength(m: number, s: ArpSettings): number {
  if (s.steps > 0) return s.steps;
  if (isUser(s.direction)) return m;
  return traversal(m * copies(s).length, s.direction, s.order).length;
}

/** What a step of the cycle plays: the note and its velocity, or null (a rest, or nothing held). `pos` counts the steps since the cycle began; `rand` (0..1 for a step) is the draw of the random direction. */
export function arpNote(held: readonly Held[], pos: number, s: ArpSettings, rand: (pos: number) => number = Math.random): Held | null {
  if (held.length === 0) return null;
  const base = virtualList(held, s);
  const m = base.length;
  const t = s.direction === 5 ? Array.from({ length: m }, (_x, i) => i) : traversal(m, s.direction, s.order);
  if (t.length === 0) return null;
  const own = (k: number): number => (isUser(s.direction) ? (s.stepOctaves[k] ?? 0) : 0);
  // the step in the cycle: auto is one round of T; a length of its own plays the first steps of T (shorter) or goes round it (longer), the rounds in the octave `wrap` says
  const n = s.steps > 0 ? s.steps : isUser(s.direction) ? m : t.length;
  const i = ((pos % n) + n) % n;
  const k = i % t.length;
  const round = Math.floor(i / t.length);
  const shift = s.wrap === 1 ? round : s.wrap === 2 ? -round : 0;
  const place = t[k];
  if (place === null) return null;
  const note = s.direction === 5 ? base[Math.min(m - 1, Math.floor(rand(pos) * m))] : base[place % m];
  return { pitch: inRange(note.pitch, shift + own(k)), velocity: note.velocity };
}
