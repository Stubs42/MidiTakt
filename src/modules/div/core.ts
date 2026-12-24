// div: the pure part: the count of a clock divider.

export const DIV_MAX = 128;

/** The state of a divider: clocks since the last output, and whether it has emitted since reset. */
export interface DivState {
  skip: number;
  started?: boolean;
}

/**
 * `ticks` clocks come in, in this order: after a `reset` the first clock goes out (and then every `n`th, counted from it); `n` is the number of clocks to skip plus one (1: every clock goes out). Returns how many go out.
 * A reset in the same evaluation comes before the clocks of it.
 */
/**
 * How far a division is through its step (the line inside a step): the events counted towards the next step as a share of `n` (0 at the step, (n - 1) / n just before the
 * next); 0 with a div of 1 or before the first event. Shared by the Head, the Sequencer and the Turing.
 */
export function divPhase(state: DivState, n: number, max = DIV_MAX): number {
  const every = Math.max(1, Math.min(max, Math.round(n)));
  return every <= 1 || !state.started ? 0 : state.skip / every;
}

export function divide(state: DivState, ticks: number, n: number, reset: boolean, max = DIV_MAX): number {
  const every = Math.max(1, Math.min(max, Math.round(n)));
  if (reset) {
    state.skip = 0;
    state.started = false;
  }
  let out = 0;
  for (let i = 0; i < ticks; i++) {
    if (!state.started || state.skip + 1 >= every) {
      out++;
      state.started = true;
      state.skip = 0;
    } else state.skip++;
  }
  return out;
}
