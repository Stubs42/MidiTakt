// The Scale module's data as lists, and the sorting of pitch/weight pairs.

import type { Module } from "../types.ts";
import { SCALE_VELOCITY, scaleDown, scaleOctave } from "./ops.ts";

/**
 * The keys of a Scale module that are down, with the weight (0..127) and the velocity of each, lowest first (the pitches of the octave of the module: C4 is 60). `incoming`: the keys (pitch class →
 * velocity) that the notes on its inputs hold down; a key down on the screen has the velocity 100.
 */
export function scaleOf(m: Module, incoming: ReadonlyMap<number, number> = new Map()): { pitch: number[]; weight: number[]; velocity: number[] } {
  const base = 12 * (scaleOctave(m) + 1);
  const own = scaleDown(m);
  const pcs = [...new Set([...own.keys(), ...incoming.keys()])].sort((a, b) => a - b);
  return {
    pitch: pcs.map((pc) => base + pc),
    weight: pcs.map((pc) => Math.round(m.knobs.find((k) => k.id === `w${pc}`)?.value ?? 64)),
    velocity: pcs.map((pc) => (own.has(pc) ? SCALE_VELOCITY : incoming.get(pc) ?? SCALE_VELOCITY)),
  };
}

/**
 * Pitches and the weights that belong to them (paired by index; a missing weight is 64), sorted by pitch with each
 * weight travelling with its pitch. The same pitch twice counts once, the later one wins.
 */
export function sortPairs(pitch: readonly number[], weight: readonly number[] = []): { pitch: number[]; weight: number[] } {
  const last = new Map<number, number>();
  pitch.forEach((p, i) => last.set(p, weight[i] ?? 64));
  const sorted = [...last.keys()].sort((a, b) => a - b);
  return { pitch: sorted, weight: sorted.map((p) => last.get(p) as number) };
}
