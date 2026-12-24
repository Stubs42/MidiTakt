// ratchet: the times and velocities of the hits, without any state.

/** The velocity (7 bit) of hit `j` of `hits` with a ramp of -1..1: above 0 the hits rise to the velocity, below 0 they fall from it. Never below 1 (0 would be a note-off). */
export function rampVelocity(velocity: number, ramp: number, j: number, hits: number): number {
  const t = hits > 1 ? j / (hits - 1) : 0;
  const factor = ramp >= 0 ? 1 - ramp * (1 - t) : 1 + ramp * t;
  return Math.max(1, Math.min(127, Math.round(velocity * factor)));
}

/** How long a hit sounds (ms): its share of its slot; at least 1 ms of silence lies before the next one, so that each is a note of its own. */
export function hitMs(slotMs: number, share: number): number {
  return Math.max(1, Math.min(slotMs - 1, slotMs * share));
}

/** A value of the list `ramps` (7 bit) as a ramp in percent: 64 is none, 0 is -100, 127 is +100. */
export function rampOfSeven(v: number): number {
  return v >= 64 ? ((v - 64) / 63) * 100 : ((v - 64) / 64) * 100;
}
