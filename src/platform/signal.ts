// The signal on a cable: an ordered list of 14 bit values, 0..16383. What a number means is the business of the modules (a pitch is a note number
// scaled over the range, a gate is high at 50 % or more, a controller is scaled over the range). Pure: no browser.

/** The largest value of a signal (14 bit). */
/** a value of this size or more is high (a gate, a trigger) */
export const SIGNAL_HALF = 8192;
export const SIGNAL_MAX = 16383;

/** The most voices of a MIDI in and the most controller messages a MIDI in takes in one evaluation (the number of MIDI channels of a device). It is no limit of a cable: a cable carries a list of any length (the tape of a Turing lane is up to 128 values). */
export const SIGNAL_LENGTH_MAX = 16;

/** The values on a cable, in the order the source gave them. */
export type Signal = readonly number[];

/** A signal of one value. */
export const one = (v: number): Signal => [v];

/** A 7 bit number (a controller, a velocity, a note number) as a 14 bit value: the 7 bits are the high bits, the low bits are 0 (`v * 128`; 127 is 16256). */
export const from7 = (v: number): number => Math.max(0, Math.min(127, Math.round(v))) << 7;

/** The 7 bit number of a 14 bit value, for what goes out as a controller or a velocity (the high bits). */
export const to7 = (v: number): number => Math.max(0, Math.min(127, v >> 7));

/** A value as a fraction of its range, 0..1, or null for a signal with nothing on it. `i` is the place in the list. */
export const fraction = (s: Signal | null | undefined, i = 0): number | null => (s && s.length > i ? Math.max(0, Math.min(1, s[i] / SIGNAL_MAX)) : null);

/** The note number (0..127) of a pitch value, the one conversion every module that works on pitches uses. */
export const noteOf = (v: number): number => Math.max(0, Math.min(127, Math.floor(v) >> 7));

/** The pitch value of a note number (the inverse of `noteOf` for the 128 notes). */
export const pitchOf = (note: number): number => from7(note);

/** How many ticks a clock signal carries in this evaluation (the values of 50 % or more), or null when no clock is connected. */
export const ticksOf = (s: Signal | null | undefined): number | null => (s ? s.filter((v) => v >= SIGNAL_MAX / 2).length : null);
