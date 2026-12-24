// Progress plans in a thread of their own: the platform's job runner. At once by default; threaded per key, with only the newest input sent next.
import { test } from "node:test";
import assert from "node:assert/strict";
import { defineJob, runJob, setJobRunner, threadedRunner } from "../src/platform/jobs.ts";
import type { JobPort } from "../src/platform/jobs.ts";

defineJob("t.add", (x: number) => x + 1);

type Asked = { key: string; id: string; name: string; input: unknown };
type Answer = { key: string; id: string; value?: unknown; error?: string };

function fakePort(): JobPort & { posts: Asked[]; answer(m: Answer): void; exit(): void } {
  let on: ((m: Answer) => void) | null = null;
  let exit: (() => void) | null = null;
  const posts: Asked[] = [];
  return {
    posts,
    post: (m) => void posts.push(m),
    onMessage: (fn) => void (on = fn),
    onExit: (fn) => void (exit = fn),
    answer: (m) => on?.(m),
    exit: () => exit?.(),
  };
}

test("at once by default", () => {
  assert.equal(runJob("t.add", "k", 1, "1"), 2);
});

test("threaded: undefined until the result, then the result", (t) => {
  const port = fakePort();
  setJobRunner(threadedRunner(port));
  t.after(() => setJobRunner(null));
  assert.equal(runJob("t.add", "k", 1, "a"), undefined);
  assert.equal(runJob("t.add", "k", 1, "a"), undefined, "asked again: not sent again");
  assert.deepEqual(port.posts.map((p) => p.id), ["a"]);
  port.answer({ key: "k", id: "a", value: 2 });
  assert.equal(runJob("t.add", "k", 1, "a"), 2);
  assert.equal(runJob("t.add", "k", 1, "a"), 2, "kept while it is the one asked for");
});

test("a newer input while one is out: only the newest is sent next; the old result is dropped", (t) => {
  const port = fakePort();
  setJobRunner(threadedRunner(port));
  t.after(() => setJobRunner(null));
  runJob("t.add", "k", 1, "a");
  runJob("t.add", "k", 2, "b");
  runJob("t.add", "k", 3, "c");
  assert.deepEqual(port.posts.map((p) => p.id), ["a"]);
  port.answer({ key: "k", id: "a", value: 2 });
  assert.equal(runJob("t.add", "k", 3, "c"), undefined, "a's result is not c's");
  assert.deepEqual(port.posts.map((p) => [p.id, p.input]), [["a", 1], ["c", 3]]);
  port.answer({ key: "k", id: "c", value: 4 });
  assert.equal(runJob("t.add", "k", 3, "c"), 4);
  // (another key is its own)
  assert.equal(runJob("t.add", "j", 5, "x"), undefined);
  assert.deepEqual(port.posts.at(-1), { key: "j", id: "x", name: "t.add", input: 5 });
});

test("an error or the worker's exit: jobs run at once from then on", (t) => {
  t.after(() => setJobRunner(null));
  const port = fakePort();
  setJobRunner(threadedRunner(port));
  runJob("t.add", "k", 1, "a");
  port.answer({ key: "k", id: "a", error: "no such job" });
  assert.equal(runJob("t.add", "k", 1, "a"), 2);
  assert.equal(runJob("t.add", "q", 7, "z"), 8);
  const gone = fakePort();
  setJobRunner(threadedRunner(gone));
  assert.equal(runJob("t.add", "k", 1, "a"), undefined);
  gone.exit();
  assert.equal(runJob("t.add", "k", 1, "a"), 2);
});
