// The time a module that counts it (a fade, a curve, a clock of its own) takes from one look to the next (PASSES step 4). A module that rested — it said it needs no time, so its Track
// was left alone at the steps of the timer — counts from the step before this look, as if it had looked then: the rest took no time of it.

export class Elapsed {
  private last: number | null = null;
  /** the module needs no time now (its `dueAfter` says nothing): the next look counts from the step before it */
  resting = false;

  /** The ms since the last look (0 the first time), at most `max`; `stepBefore`: the timer step before this look (`LiveContext.stepBefore`). */
  take(now: number, stepBefore: number | undefined, max: number): number {
    const last = this.last;
    this.last = now;
    if (last === null) return 0;
    const from = this.resting && stepBefore !== undefined ? Math.max(last, stepBefore) : last;
    return Math.max(0, Math.min(max, now - from));
  }

  /** a first look again */
  clear(): void {
    this.last = null;
  }
}

/** The first of the moments that is after `t` (undefined: none): what a module's `dueAfter` gives when it waits for one of several moments (a moment at or before `t` has passed). */
export function firstAfter(t: number, moments: Iterable<number | null | undefined>): number | undefined {
  let due: number | undefined;
  for (const x of moments) if (x !== null && x !== undefined && x > t && (due === undefined || x < due)) due = x;
  return due;
}
