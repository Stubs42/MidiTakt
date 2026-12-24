// copy, paste and clear a memory slot as a whole on every module with slots: one helper for the modules that keep a slot as a snapshot (Progress, Mix).
import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain } from "../../src/ui/strip.ts";
import { copyMemorySlot, putMemorySlot } from "../../src/modules/memslot.ts";
import { storeSlot } from "../../src/modules/progress/ops.ts";

test("a Progress slot copied and pasted into another slot: the same snapshot, not shared; cleared: empty", () => {
  let c = addModule({ ...emptyChain(), track: "T" }, "progress", 0);
  const id = c.modules[0].id;
  c = storeSlot(c, id, 2);
  const copied = copyMemorySlot(c.modules[0], 2);
  assert.ok(copied);
  c = putMemorySlot(c, id, 5, copied, 16);
  const m = c.modules[0];
  assert.deepEqual(m.memory?.[5], m.memory?.[2]);
  assert.notEqual(m.memory?.[5], m.memory?.[2], "a copy");
  assert.equal(m.memory?.length, 16);
  c = putMemorySlot(c, id, 5, null, 16);
  assert.equal(c.modules[0].memory?.[5], null, "cleared");
  assert.ok(c.modules[0].memory?.[2], "the other slot stays");
  assert.equal(copyMemorySlot(c.modules[0], 7), null, "an empty slot copies as empty");
});
