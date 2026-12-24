// turing: the saved form of the loops of a Turing module and back (pure). `turingSavedOf` is what the live path writes into snapshots and saved projects (the tape, the memory, the
// step locks and masters of, each only where something holds it); `turingStateOf` makes a state from it again, so the page's copy in server mode can run the same commands
// as the engine (EngineProxy).

import { SLOTS, STEPS_MAX, copySettings, createState, fullLocks, fullSteps, hasLocks, slotMarked } from "./core.ts";
import type { TuringState } from "./core.ts";
import type { TuringSaved } from "../../ui/project.ts";

/** The saved form of a state: the loops and memory, with the locks and masters only where a lane or a slot has any. */
export function turingSavedOf(st: TuringState): TuringSaved {
  return { lanes: st.lanes.map((l) => l.steps.slice()), memory: st.memory.map((m) => (m ? m.map((x) => x.slice()) : null)), active: st.active,
    ...(st.playing !== null && st.playing !== undefined ? { playing: st.playing } : {}),
    // the step locks and the masters of the slots only where there are any: a module without them is saved as before
    ...(hasLocks(st.lanes) ? { locks: st.lanes.map((l) => l.locks?.slice() ?? new Array<number>(STEPS_MAX).fill(0)) } : {}),
    ...(st.memLocks.some((m) => m !== null) ? { memoryLocks: st.memLocks.map((m) => (m ? m.map((x) => x.slice()) : null)) } : {}),
    ...(st.memMasters.some((m) => m !== null) ? { memoryMasters: st.memMasters.map((m) => (m ? m.slice() : null)) } : {}),
    // a Sequencer's loop settings of the slots
    ...(st.memSettings.some((m) => m !== null) ? { memorySettings: st.memSettings.map((m) => (m ? copySettings(m) : null)) } : {}) };
}

/**
 * A state made from the saved form (`low`: the low value of each lane, what short loops are filled with). The lanes' lengths and heads are not saved: they stay as a new state has
 * them, so only what `turingSavedOf` writes is meaningful.
 */
export function turingStateOf(s: TuringSaved, low: readonly number[]): TuringState {
  const st = createState(s.lanes.length);
  st.lanes.forEach((l, i) => {
    l.steps = fullSteps(s.lanes[i], low[i] ?? 0);
    if (s.locks?.[i]) l.locks = fullLocks(s.locks[i]);
  });
  st.memory = Array.from({ length: SLOTS }, (_x, k) => s.memory[k]?.map((x) => x.slice()) ?? null);
  st.memLocks = Array.from({ length: SLOTS }, (_x, k) => s.memoryLocks?.[k]?.map(fullLocks) ?? null);
  st.memMasters = Array.from({ length: SLOTS }, (_x, k) => s.memoryMasters?.[k]?.slice() ?? null);
  st.memSettings = Array.from({ length: SLOTS }, (_x, k) => { const x = s.memorySettings?.[k]; return x ? copySettings(x) : null; });
  st.active = Math.max(0, Math.min(SLOTS - 1, s.active | 0));
  st.playing = playingOf(s);
  st.filled = st.memory.map((_m, k) => slotMarked(st, k, [...low]));
  return st;
}

/** The slot a saved Sequencer plays (null: not saved, the editor's slot). */
export const playingOf = (s: TuringSaved): number | null => (s.playing === undefined || !Number.isFinite(s.playing) ? null : Math.max(0, Math.min(SLOTS - 1, Math.round(s.playing))));
