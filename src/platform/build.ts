// Settings of the build (they are changed in the source, not in a project):.

/** The shortest gate any module makes, in milliseconds: a shorter length is made as long as this. */
export const MIN_GATE_MS = 20;

/** The shortest gate in units of 1/512 of a quarter note (a gate length that follows the tempo): the same number, 20/2048 of a whole note (19.5 ms at 120 bpm), the minimum of the knob `length` in both modes. */
export const MIN_GATE_UNITS = MIN_GATE_MS;
