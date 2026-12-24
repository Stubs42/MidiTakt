// progress: the plan as a job (Progress plans in a thread of their own): plain data in, the plan out, the same at once (the frame, the page) or in the server's job worker.

import { defineJob } from "../../platform/jobs.ts";
import { draw } from "../../core/hash.ts";
import { corpusNow } from "./corpus.ts";
import { makeRankedPlan } from "./plan.ts";
import type { RankedSettings } from "./plan.ts";
import type { Chord, Home } from "./standard.ts";

export const PLAN_JOB = "progress.plan";

/** What a plan is made from: what is written, the home, the settings of every step, the free steps, the seed (0: a new draw) and the name of the draw (`rid`). */
export interface PlanJobInput {
  written: (Chord | null)[];
  home: Home;
  settings: RankedSettings[];
  free: boolean[];
  seed: number;
  rid: string;
}

/** The plan: ranked when the table of the corpus is there, else what is written, each step holding the chord before. */
export function planJob(p: PlanJobInput): (Chord | null)[] {
  const table = corpusNow();
  const n = p.written.length;
  if (!table)
    return p.written.map((_w, s) => {
      for (let k = 0; k < n; k++) {
        const w = p.written[(((s - k) % n) + n) % n];
        if (w) return w;
      }
      return null;
    });
  const random = (s: number, k: number): number => (p.seed === 0 ? Math.random() : draw(p.seed, p.rid, s, k) / 4294967296);
  return makeRankedPlan(p.written, p.home, (s) => p.settings[s], random, table, (s) => p.free[s] ?? false);
}

defineJob(PLAN_JOB, planJob);
