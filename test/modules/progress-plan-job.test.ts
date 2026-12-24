// Progress plans in a thread of their own: the plan made again is a job. While it is out the plan before plays (with the chords written by hand); the start of a round
// and the first plan are made at once.
import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LivePath } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, setConn, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { SIGNAL_MAX } from "../../src/platform/signal.ts";
import { setCorpus } from "../../src/modules/progress/corpus.ts";
import { setFree, setStepChord } from "../../src/modules/progress/ops.ts";
import { modeIndex, parseChord } from "../../src/modules/progress/standard.ts";
import { setJobRunner } from "../../src/platform/jobs.ts";
import { PLAN_JOB, planJob } from "../../src/modules/progress/planjob.ts";
import type { PlanJobInput } from "../../src/modules/progress/planjob.ts";

setCorpus(JSON.parse(readFileSync("src/modules/progress/corpus.json", "utf8")));
const C = { root: 0, mode: modeIndex("Ionian") };

/** I – vi – IV – V on 8 free steps, a wide span, seed 7, a step every 4 evaluations (a round: 32) */
function patch(): Chain {
  let c = [[0, "C"], [2, "Am"], [4, "F"], [6, "G"]].reduce((x, [at, t]) => setStepChord(x, "progress", at as number, parseChord(t as string, C)!), addModule(emptyChain(), "progress", 0));
  c = setKnob(setKnob(setKnob(c, "progress", "span", 16), "progress", "rise", 127), "progress", "div", 4);
  for (let st = 0; st < 8; st++) c = setFree(c, "progress", st, true);
  c = addModule(addModule(c, "math", 0), "math", 0);
  const [seedM, stepM] = [c.modules[0].id, c.modules[1].id];
  c = setKnob(setKnob(c, seedM, "a", 7), seedM, "b", 1);
  c = setKnob(setKnob(c, stepM, "a", SIGNAL_MAX), stepM, "b", 1);
  c = setConn(c, "progress", { slot: "seed" }, { module: seedM, out: "r1" });
  return setConn(c, "progress", { slot: "step" }, { module: stepM, out: "r1" });
}

/** a runner that keeps what is asked and answers when the test says so */
function held(t: TestContext) {
  const asked: { name: string; key: string; input: PlanJobInput; id: string }[] = [];
  const answers = new Map<string, unknown>();
  setJobRunner({
    run(name, key, input, id) {
      if (answers.has(id)) return answers.get(id);
      if (!asked.some((a) => a.id === id && a.key === key)) asked.push({ name, key, input: input as PlanJobInput, id });
      return undefined;
    },
  });
  t.after(() => setJobRunner(null));
  return { asked, answer: (a: (typeof asked)[number]) => answers.set(a.id, planJob(a.input)) };
}

/** a Track's live path on a clock the test sets: `at(ms)` evaluates at that time */
function timed() {
  let time = 0;
  const live = new LivePath(() => time);
  return { live, at: (route: Parameters<LivePath["frame"]>[0], ms: number) => { time = ms; live.frame(route, ms); } };
}

const planOf = (live: LivePath): (unknown | null)[] => (live.stageView("progress") as { plan: (unknown | null)[] }).plan;
const json = (x: unknown): string => JSON.stringify(x);

test("the first plan is made at once: no job", (t) => {
  const r = held(t);
  const { live, at } = timed();
  const route = liveRouteOf(patch())!;
  live.restart(route);
  at(route, 0);
  assert.equal(r.asked.length, 0);
  assert.equal(planOf(live).length, 8);
});

test("a knob change: the plan before plays while the job is out, the result is taken at the next evaluation", (t) => {
  const r = held(t);
  const { live, at } = timed();
  const c = patch();
  live.restart(liveRouteOf(c)!);
  at(liveRouteOf(c)!, 0);
  const first = json(planOf(live));
  const route = liveRouteOf(setKnob(c, "progress", "span", 2))!;
  for (const ms of [1000, 1050, 1130]) at(route, ms);
  assert.equal(r.asked.length, 1, "one job once the knob is still");
  assert.equal(r.asked[0].name, PLAN_JOB);
  assert.equal(json(planOf(live)), first, "while it is out: the plan before");
  const due = live.dueAt(route);
  assert.ok(due !== undefined && due <= 1135, `asks to be evaluated within 5 ms (${due})`);
  r.answer(r.asked[0]);
  at(route, 1135);
  const now = json(planOf(live));
  assert.notEqual(now, first);
  assert.equal(now, json(planJob(r.asked[0].input)));
  // (the same as made at once)
  setJobRunner(null);
  const once = new LivePath();
  once.restart(route);
  once.frame(route, 0);
  assert.equal(json(planOf(once)), now, "the job's plan is the plan made at once");
});

test("a chord written by hand on a fixed step is heard at once while the job is out", (t) => {
  const r = held(t);
  const { live, at } = timed();
  const c = patch();
  live.restart(liveRouteOf(c)!);
  at(liveRouteOf(c)!, 0);
  const dm = parseChord("Dm", C)!;
  const route = liveRouteOf(setStepChord(setFree(c, "progress", 1, false), "progress", 1, dm))!;
  at(route, 10);
  assert.equal(r.asked.length, 1, "a change of the structure: a job at once");
  const at1 = planOf(live)[1] as { root: number; type: number };
  assert.deepEqual([at1.root, at1.type], [dm.root, dm.type]);
});

test("the start of a round with a change waiting: made at once; the late answer changes nothing", (t) => {
  const r = held(t);
  const { live, at } = timed();
  const c = patch();
  live.restart(liveRouteOf(c)!);
  at(liveRouteOf(c)!, 0);
  const first = json(planOf(live));
  const route = liveRouteOf(setKnob(c, "progress", "span", 2))!;
  // (frame 1 … 31: the rest of the first round, the job asked and not answered)
  for (let f = 1; f < 32; f++) at(route, 1000 + f * 10);
  assert.equal(r.asked.length, 1);
  assert.equal(json(planOf(live)), first, "not answered: the plan before");
  at(route, 1000 + 32 * 10);
  const made = json(planOf(live));
  assert.equal(made, json(planJob(r.asked[0].input)), "step 1 of the round plays the new plan");
  r.answer(r.asked[0]);
  at(route, 1000 + 33 * 10);
  assert.equal(json(planOf(live)), made);
});

test("a chord written and taken back while the job is out: the plan before plays again and nothing waits", (t) => {
  const r = held(t);
  const { live, at } = timed();
  const c = patch();
  const route0 = liveRouteOf(c)!;
  live.restart(route0);
  at(route0, 0);
  const first = json(planOf(live));
  const dm = parseChord("Dm", C)!;
  at(liveRouteOf(setStepChord(setFree(c, "progress", 1, false), "progress", 1, dm))!, 10);
  assert.equal(r.asked.length, 1);
  at(route0, 20);
  assert.equal(json(planOf(live)), first, "taken back: the plan before, without the chord");
  const due = live.dueAt(route0);
  assert.ok(due === undefined || due > 20 + 5, `nothing waits (${due})`);
  r.answer(r.asked[0]);
  for (let f = 3; f < 70; f++) at(route0, f * 10);
  assert.equal(json(planOf(live)), first, "and the late answer for the chord is not taken");
});
