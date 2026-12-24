// drums: the numbers of the channels (core: no browser). The module has 16 channels; one channel is one drum pitch with its settings, kept in tables
// of one value for each channel. More channels (32, 64) later are more entries in the tables and more banks of 16 on the page.

/** The number of channels. */
export const CHANNELS = 16;

/** The tables of a Drums module: name, label, range and what a new channel has. Their values are saved with the module (`Module.tables`). */
export interface DrumTable {
  id: string;
  label: string;
  min: number;
  max: number;
  /** the value of a new module for channel i */
  def(i: number): number;
  /** how the value is drawn: a pitch (note names), a number, a percent, a length in 32nd notes */
  unit?: "note" | "percent" | "32nd";
  /** the values a double click goes round (like a knob with several defaults); without it: `def` */
  defaults?: number[];
}

/** The pitches of the General MIDI drum map that a new module starts with: kick, snare, hats, toms, cymbals, rim, clap. */
export const GM_DRUMS = [36, 38, 42, 46, 41, 43, 45, 47, 49, 51, 37, 39, 40, 44, 48, 50];

/** The highest value of the gate length table. */
export const GATE_MAX = 127;
/** The bend of the gate length curve: the length in 128ths of a whole note is 1 + 127 times the place on the slider (0..1) to this power. 1 is straight, higher gives more control over short gates. */
export const GATE_CURVE = 2;

/**
 * The gate length of a table value, in 128ths of a whole note (a bar of 4 beats is 128): 0 is 0 (the gate of the input), 1 is 1/128, 127 is 128/128, and the values between follow a curve
 * (`GATE_CURVE`): a value on the middle of the slider is about 1/4 note, a quarter of the way about 1/16 note, so the short gates are finely controlled.
 */
export function gateLength128(v: number): number {
  if (!(v > 0)) return 0;
  const p = (Math.min(GATE_MAX, v) - 1) / (GATE_MAX - 1);
  return 1 + (128 - 1) * Math.pow(p, GATE_CURVE);
}

/** The gate length of a table value in 32nd notes (the unit of the timing of a hit): 0 stays 0. */
export const gateLength32 = (v: number): number => gateLength128(v) / 4;

export const DRUM_TABLES: DrumTable[] = [
  { id: "in", label: "pitch in", min: 0, max: 127, def: (i) => GM_DRUMS[i] ?? 36, unit: "note" },
  { id: "out", label: "pitch out", min: 0, max: 127, def: (i) => GM_DRUMS[i] ?? 36, unit: "note" },
  // the gate length: 0 is the gate that comes in (the note-off of the input ends the note), 1 is the shortest, 127 the longest (see `gateLength128`)
  { id: "gate", label: "gate length", min: 0, max: GATE_MAX, def: () => 0, unit: "32nd" },
  // the velocity curve: 0 % is straight (what goes in comes out), above it bends up (+100 %: every hit at full velocity), below it bends down (-100 %: nothing plays)
  { id: "vcurve", label: "velocity curve", min: -100, max: 100, def: () => 0, unit: "percent", defaults: [0] },
  // the heat attenuation: 100 % takes the Heat knob as it is, 0 mutes the random hits of the channel, a negative setting inverts the knob
  { id: "heat", label: "heat attenuation", min: -100, max: 200, def: () => 100, unit: "percent", defaults: [100, 0] },
  // the colour of a channel on the pages: a hue, or -1 for the colour of the module
  { id: "hue", label: "colour", min: -1, max: 359, def: () => -1 },
];

/** The longest name of a channel. */
export const NAME_LENGTH = 5;

export const defaultNames = (): string[] => Array.from({ length: CHANNELS }, () => "");

export function defaultTables(): Record<string, number[]> {
  return Object.fromEntries(DRUM_TABLES.map((t) => [t.id, Array.from({ length: CHANNELS }, (_, i) => t.def(i))]));
}

// ---- the rules for a hit

/**
 * The velocity of a hit before the curve, 1..127, or null for a velocity of 0 (no hit). From 64 up the hit always plays and 64..127 is scaled to
 * 1..127; below 64 it is a random hit, which plays by the heat, and 1..63 is scaled to 1..127. The result is never 0: a note-on with velocity 0
 * is a note-off in MIDI, and some interfaces drop it.
 */
/** The value of a `pre` output: a random decision played 127 (high), dropped 0, none (a sure hit, no hit) 64 (half); shared by every module that makes the heat's decisions. */
export function preValue(played: boolean | null): number {
  return played === null ? 8192 : played ? 16383 : 0;
}

export function scaleHit(velocity: number): { always: boolean; vel: number } | null {
  if (velocity <= 0) return null;
  const always = velocity >= 64;
  const v = always ? ((velocity - 64) / 63) * 127 : (velocity / 63) * 127;
  return { always, vel: Math.max(1, Math.min(127, Math.round(v))) };
}

/**
 * The shape of the velocity curve, as the display draws it: a velocity 0..127 comes out as 0..127 along the line, without the floor of 1 that a played hit has.
 * At +100 % every velocity comes out at 127 — also an input of 0 (`0 ** 0` is 1), so the line lies flat along the top from its left edge on — and at -100 %
 * nothing comes out at all: a line along the bottom. So the line has no step up or down at an edge.
 */
export function velocityShape(vel: number, curve: number): number {
  if (curve <= -100) return 0;
  const u = Math.min(1, curve / 100);
  // the exponent of the curve: 1 straight, 0 at +100 % (a flat line at the top), growing without end towards -100 %
  const gamma = u >= 0 ? 1 - u : 1 / (1 + u);
  return 127 * (Math.max(0, Math.min(127, vel)) / 127) ** gamma;
}

/**
 * The velocity curve of a channel, -100..+100 % (the logic of the rise of the Quantizer): 0 is straight, a positive value bends the curve up
 * (+100 %: every hit has the full velocity), a negative value bends it down (-100 %: nothing plays: the module does not call this for it).
 * It passes through the full velocity, so a hit at 127 stays at 127 until -100 %. The result is at least 1.
 */
export function curveVelocity(vel: number, curve: number): number {
  return Math.max(1, Math.min(127, Math.round(velocityShape(vel, curve))));
}

/** The next value of a double click on a slider of a table: round the `defaults` of the table (the first one when the value is none of them). */
export function nextTableDefault(table: DrumTable, i: number, current: number): number {
  const list = table.defaults && table.defaults.length > 0 ? table.defaults : [table.def(i)];
  const at = list.indexOf(current);
  return list[at < 0 ? 0 : (at + 1) % list.length];
}

/**
 * The heat that counts for a channel: the Heat knob (0..1) scaled by the heat setting of the channel (-1..2). Positive settings scale the
 * heat (50 % halves it, 200 % doubles it up to a guaranteed hit); a negative setting inverts it first (-100 % plays when the knob is at 0 and never when it is at 100 %).
 */
export function channelHeat(heat: number, setting: number): number {
  const h = Math.max(0, Math.min(1, heat));
  return Math.min(1, setting >= 0 ? h * setting : (1 - h) * -setting);
}
