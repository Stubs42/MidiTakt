import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain, isFrozen, readersOf, setConn, setFrozen, setShowOuts } from "../src/ui/strip.ts";

test("readersOf: the inputs and knobs an output feeds, by name or by auto, in the order of the modules", () => {
  let c = addModule(addModule(addModule(addModule(emptyChain(), "compare", 0), "fence", 1), "midi-out", 2), "random", 3);
  c = setConn(c, "midi-out", { slot: "gate" }, { module: "compare", out: "a>b" });
  c = setConn(c, "random", { knob: "seed" }, { module: "compare", out: "a>b" });
  assert.deepEqual(readersOf(c, "compare", "a>b").map((r) => [r.module, r.target]), [["midi-out", { slot: "gate" }], ["random", { knob: "seed" }]]);
  assert.deepEqual(readersOf(c, "compare", "a<b"), []);
  // the pitch of MIDI out finds the Fence's pitch by itself (auto)
  assert.deepEqual(readersOf(c, "fence", "pitch").map((r) => [r.module, r.target]), [["midi-out", { slot: "pitch" }]]);
});

test("setShowOuts: a view setting kept with the module, off is no field", () => {
  const c = addModule(emptyChain(), "compare", 0);
  const on = setShowOuts(c, "compare", true);
  assert.equal(on.modules[0].showOuts, true);
  assert.equal("showOuts" in setShowOuts(on, "compare", false).modules[0], false);
  assert.equal(setShowOuts(c, "compare", false), c);
});

test("setFrozen: a widget locked by hand is a key in the module; the last one unlocked takes the field away", () => {
  const c = addModule(emptyChain(), "compare", 0);
  const on = setFrozen(setFrozen(c, "compare", "knob", "a", true), "compare", "choice", "x", true);
  assert.deepEqual(on.modules[0].frozen, ["knob:a", "choice:x"]);
  assert.equal(isFrozen(on.modules[0], "knob", "a"), true);
  assert.equal(isFrozen(on.modules[0], "knob", "b"), false);
  assert.equal(setFrozen(on, "compare", "knob", "a", true), on);
  const off = setFrozen(setFrozen(on, "compare", "knob", "a", false), "compare", "choice", "x", false);
  assert.equal("frozen" in off.modules[0], false);
});
