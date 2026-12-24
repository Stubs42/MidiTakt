// The lane format `condition`: offered only where `laneSlots.conditions` says so;
// a condition lane ignores snap and range, and the lane machinery never changes its values.

import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain } from "../../src/ui/strip.ts";
import { CONDITION_FORMAT, FORMATS, formatsOf, pastShown, snapStep, toDisplay, parseLaneValue, setTuringTable } from "../../src/modules/turing/ops.ts";
import { createState, store, load, writeSelectedSteps } from "../../src/modules/turing/core.ts";
import { encodeCondition, parseCondition } from "../../src/modules/sequencer/conditions.ts";

const v = encodeCondition({ kind: 1, length: 8, passes: 0b110001 }); // 1,5,6:8

test("the format condition: its name, no snap", () => {
  assert.equal(FORMATS[CONDITION_FORMAT], "condition");
  assert.equal(snapStep(CONDITION_FORMAT, 1), 1);
  assert.equal(toDisplay(CONDITION_FORMAT, v), v);
});

test("show as offers condition on the Sequencer only", () => {
  const c = ["sequencer", "sequence", "turing"].reduce((ch, t, k) => addModule(ch, t, k), emptyChain());
  const [sequencer, sequence, turing] = ["sequencer", "sequence", "turing"].map((t) => c.modules.find((m) => m.type === t)!);
  assert.ok(formatsOf(sequencer).includes(CONDITION_FORMAT));
  assert.deepEqual(formatsOf(sequence), [0, 1, 2, 3, 5]);
  assert.deepEqual(formatsOf(turing), [0, 1, 2, 3, 5]);
});

test("a condition lane with a range is never past what it shows; the format can be set and keeps the values", () => {
  let c = addModule(emptyChain(), "sequencer", 0);
  const id = c.modules[0].id;
  c = setTuringTable(c, id, "high", 0, 100);
  assert.equal(pastShown(c.modules[0], 0, 16000), true);
  c = setTuringTable(c, id, "fmt", 0, CONDITION_FORMAT);
  assert.equal(c.modules[0].tables!.fmt[0], CONDITION_FORMAT);
  assert.equal(pastShown(c.modules[0], 0, 16000), false);
});

test("store, load and a paste keep a condition exactly", () => {
  const st = createState(1);
  st.lanes[0].steps[0] = v;
  store(st, 3, 0);
  st.lanes[0].steps[0] = 0;
  load(st, 3, 0);
  assert.equal(st.lanes[0].steps[0], v);
  writeSelectedSteps(st.lanes[0], st.lanes[0].length, [[1, v]], "all");
  assert.equal(st.lanes[0].steps[1], v);
});

test("parseCondition reads a name; parseLaneValue in the format condition takes it", () => {
  assert.equal(parseCondition("1,5,6:8"), v);
  assert.equal(parseCondition("!fill"), encodeCondition({ kind: 3, length: 1, passes: 0 }));
  assert.equal(parseCondition("first"), 6 << 11);
  assert.equal(parseCondition(""), 0);
  assert.equal(parseCondition("none"), 0);
  assert.equal(parseCondition(":4"), encodeCondition({ kind: 1, length: 4, passes: 0 }));
  assert.equal(parseCondition("9:8"), null);
  assert.equal(parseCondition("hello"), null);
  assert.equal(parseLaneValue(CONDITION_FORMAT, "3:4"), encodeCondition({ kind: 1, length: 4, passes: 0b100 }));
});
