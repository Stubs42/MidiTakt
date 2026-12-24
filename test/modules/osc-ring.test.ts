// The Oscillator sends only its new frame: its frames are a ring, so two views a step apart differ in one place and a patch carries one frame; the page
// takes the ring in the order of the frames' numbers, the same as a list in order.
import { test } from "node:test";
import assert from "node:assert/strict";
import { OscCapture, type OscViewState } from "../../src/modules/osc/live.ts";
import { OscHistory } from "../../src/modules/osc/history.ts";
import { diff } from "../../src/engine/patch.ts";

const sample = (value: number) => [{ slot: "in 1", source: "s", signal: [value], event: false }];

test("two views of an Oscillator a step apart differ in one frame", () => {
  const c = new OscCapture();
  for (let i = 0; i < 30; i++) c.observe(i * 10, sample(i % 7), true);
  const a = c.view();
  c.observe(300, sample(3), true);
  const b = c.view();
  const d = diff(a, b) as { keys: Record<string, unknown> };
  const frames = d.keys.frames as { items?: unknown[] };
  assert.ok(frames.items, "the frames change by index");
  assert.equal(frames.items.length, 1);
});

test("the page takes a ring the same as the frames in order", () => {
  const c = new OscCapture();
  const ringed = new OscHistory();
  const ordered = new OscHistory();
  for (let i = 0; i < 40; i++) {
    c.observe(i * 10, sample((i * 3) % 11), true);
    const v = c.view();
    ringed.accept(v);
    ordered.accept({ ...v, frames: [...v.frames].sort((x, y) => x.seq - y.seq) } as OscViewState);
  }
  assert.equal(ringed.size, ordered.size);
  assert.equal(ringed.through, ordered.through);
  assert.deepEqual(JSON.stringify(ringed), JSON.stringify(ordered));
});
