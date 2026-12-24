// Progress plans in a thread of their own: the server's job worker (a real worker; no engine thread, no MIDI).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { startJobWorker } from "../../src/server/jobs.ts";
import { defineJob } from "../../src/platform/jobs.ts";
import { setCorpus } from "../../src/modules/progress/corpus.ts";
import { PLAN_JOB, planJob } from "../../src/modules/progress/planjob.ts";
import type { PlanJobInput } from "../../src/modules/progress/planjob.ts";
import { modeIndex, parseChord } from "../../src/modules/progress/standard.ts";

setCorpus(JSON.parse(readFileSync("src/modules/progress/corpus.json", "utf8")));
const C = { root: 0, mode: modeIndex("Ionian") };

function input(seed: number): PlanJobInput {
  const written = Array.from({ length: 8 }, (_x, s) => (s % 2 === 0 ? parseChord(["C", "Am", "F", "G"][s / 2], C)! : null));
  return { written, home: C, settings: Array.from({ length: 8 }, () => ({ span: 16, rise: 127, style: null })), free: Array.from({ length: 8 }, () => true), seed, rid: "progress.progress" };
}

/** ask until the runner gives a value (at most 10 s) */
async function result(run: () => unknown): Promise<unknown> {
  for (let i = 0; i < 1000; i++) {
    const v = run();
    if (v !== undefined) return v;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error("no result");
}

test("the worker makes a seeded plan equal to the one made at once", async (t) => {
  const w = startJobWorker();
  t.after(() => w.stop());
  const p = input(7);
  const got = await result(() => w.run(PLAN_JOB, "k", p, "seven"));
  assert.deepEqual(got, planJob(p));
});

test("seed 0: a plan of the right length", async (t) => {
  const w = startJobWorker();
  t.after(() => w.stop());
  const got = (await result(() => w.run(PLAN_JOB, "k", input(0), "zero"))) as unknown[];
  assert.equal(got.length, 8);
  assert.ok(got.every((c) => c !== null));
});

test("a job the worker does not know: the runner falls back to at once", async (t) => {
  defineJob("t.here", (x: number) => x * 2);
  const w = startJobWorker();
  t.after(() => w.stop());
  assert.equal(await result(() => w.run("t.here", "k", 21, "a")), 42);
});
