// The `drum hits` display of a lane: the same values as `drum velocity` (the raw 7 bit value the Drums module reads: 0 no hit, 1..63 a random hit, 64..127 a
// fixed one, each scaled to 1..127), shown as a hit button (off, fixed, random) and the velocity the hit plays with. Only the view is new; a value written here is a raw drum value.
// Pure.

import { scaleHit } from "../drums/tables.ts";

/** The format number of `drum hits` in a lane's `fmt` table (after `condition`). */
export const DRUM_HITS_FORMAT = 5;
/** The velocity a click on an empty step gives it (a fixed hit). */
export const HIT_DEFAULT_VEL = 100;

export type HitKind = "none" | "fixed" | "random";

const seven = (v: number): number => Math.max(0, Math.min(127, Math.floor(v) >> 7));

/** What a lane value plays as: its kind and the velocity (1..127; 0 for no hit). */
export function hitOf(v: number): { kind: HitKind; vel: number } {
  const hit = scaleHit(seven(v));
  return hit ? { kind: hit.always ? "fixed" : "random", vel: hit.vel } : { kind: "none", vel: 0 };
}

/** The lane value (14 bit, a raw drum value × 128) for a hit of `kind` with velocity `vel` (0..127): the raw value whose velocity is nearest; velocity 0 or `none` is no hit. */
export function hitValue(kind: HitKind, vel: number): number {
  const v = Math.max(0, Math.min(127, Math.round(vel)));
  if (kind === "none" || v === 0) return 0;
  const raw = kind === "fixed" ? 64 + Math.round((v * 63) / 127) : Math.max(1, Math.min(63, Math.round((v * 63) / 127)));
  return Math.min(127, raw) * 128;
}

/** A click on a step's hit button: no hit becomes a fixed hit at HIT_DEFAULT_VEL; a hit switches between fixed and random and keeps its velocity. */
export function clickHit(v: number): number {
  const h = hitOf(v);
  if (h.kind === "none") return hitValue("fixed", HIT_DEFAULT_VEL);
  return hitValue(h.kind === "fixed" ? "random" : "fixed", h.vel);
}

/** A step's velocity bar drawn to `vel`: the step keeps its kind (no hit becomes a fixed hit); 0 is no hit. */
export function drawHit(v: number, vel: number): number {
  const h = hitOf(v);
  return hitValue(h.kind === "none" ? "fixed" : h.kind, vel);
}

/** The tooltip of a step: the velocity and the kind. */
export function hitText(v: number): string {
  const h = hitOf(v);
  return h.kind === "none" ? "no hit" : `${h.vel} ${h.kind}`;
}
