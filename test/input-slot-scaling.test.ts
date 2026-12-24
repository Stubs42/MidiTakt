import assert from "node:assert/strict";
import { test } from "node:test";
import { addModule, emptyChain, liveSlot, setConn, setSlotScaling, upgradeChain } from "../src/ui/strip.ts";
import { from7, SIGNAL_MAX } from "../src/platform/signal.ts";
import { Stream } from "../src/engine/stream.ts";

test("input slots scale each voice independently and preserve the setting through upgrade", () => {
  const c = { ...addModule(emptyChain(), "attenuator", 0), published: ["source"] };
  const id = c.modules[0].id;
  const wired = setConn(c, id, { slot: "in" }, { bus: "source" });
  const source = [0, from7(64), SIGNAL_MAX];
  const ctx = { buses: Stream.from({ source }) };

  assert.equal(liveSlot(wired, 0, "in", ctx), source);
  const scaled = upgradeChain(setSlotScaling(wired, id, "in", 63, 64));
  assert.deepEqual(liveSlot(scaled, 0, "in", ctx), [8192, 12256, 16319]);
  assert.deepEqual(liveSlot(scaled, 0, "in", {}), []);
  assert.deepEqual(liveSlot(setSlotScaling(scaled, id, "in", 127, 64), 0, "in", ctx), [8192, SIGNAL_MAX, SIGNAL_MAX]);
  assert.equal(liveSlot(setSlotScaling(scaled, id, "in", 127, 0), 0, "in", ctx), source);

  const optedOut = { ...scaled, modules: scaled.modules.map((m) => ({ ...m, inputs: m.inputs.map((s) => ({ ...s, scalable: false })) })) };
  assert.equal(liveSlot(optedOut, 0, "in", ctx), source);
  assert.equal(setSlotScaling(optedOut, id, "in", 0, 0), optedOut);
});

test("the Curacao-1 ratchet count path can scale a list at the receiving slot", () => {
  const c = addModule(addModule(emptyChain(), "drums", 0), "ratchet", 1);
  const [drums, ratchet] = c.modules;
  const wired = setConn(c, ratchet.id, { slot: "counts" }, { module: drums.id, out: "velocity" });
  const scaled = setSlotScaling(wired, ratchet.id, "counts", 5, 0);
  const ctx = { stream: Stream.from({ [`${drums.id}.velocity`]: [0, SIGNAL_MAX] }) };
  assert.deepEqual(liveSlot(scaled, 1, "counts", ctx), [0, 645]);
  assert.equal(setSlotScaling(scaled, ratchet.id, "gate", 0, 0), scaled);
});
