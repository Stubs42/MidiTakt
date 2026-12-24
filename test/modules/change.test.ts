import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, renameInput, renameOutput, resolve, setConn, setKnob } from "../../src/ui/strip.ts";
import { MODULE_KINDS } from "../../src/modules/registry.ts";
import { SIGNAL_MAX } from "../../src/platform/signal.ts";

// The Change: the last value that came in is held, and a value that is not the one that was held is said once with a pulse on `change`.

test("a Change is a module of values: one `in`, `out` with the last value, `change` as an event, no knob", () => {
  const kind = MODULE_KINDS.find((k) => k.type === "change")!;
  assert.ok(kind, "the picker offers it");
  assert.equal(kind.title, "Change");
  assert.equal(kind.role, "modulator");
  assert.equal(kind.valuesOnly, true, "values only: no gate and no pitch goes through it");
  assert.equal(kind.renameSlots, true, "the slots can be given names (a bus)");
  assert.ok(kind.node, "it works in the live path");
  const m = kind.make("change", 0);
  assert.deepEqual(m.inputs.map((s) => [s.name, s.type, s.conn]), [["in", "value", "none"]], "unconnected to begin with");
  assert.deepEqual(m.outputs, ["out", "change"]);
  assert.deepEqual(m.outTypes, { change: "event" }, "`change` is a pulse of one evaluation");
  assert.deepEqual(m.knobs, []);
  // the live path takes `change` for an event: it is emptied at the end of the pass, so a later evaluation (a knob that is dragged) does not see the pulse again
  let c = addModule(addModule(emptyChain(), "midi-in", 0), "change", 1);
  assert.deepEqual(liveRouteOf(c)!.nodes!.find((n) => n.id === "change")!.events, ["change"]);
  // `in` and `out` can be the same named bus: the velocity of the left, held, and the velocity for what is on the right
  c = setConn(c, "change", { slot: "in" }, "auto");
  assert.equal(resolve(c, 1, "in", "auto"), null, "nothing is called `in`");
  c = renameOutput(renameInput(c, "change", "in", "velocity"), "change", "out", "velocity");
  assert.deepEqual(resolve(c, 1, "in", "auto"), { module: "midi-in", out: "velocity" }, "the input takes the velocity of MIDI in");
});

/** A Knobs module with a Change behind it, at a knob value: the chain to evaluate. */
function knobChain(value: number) {
  let c = addModule(addModule(emptyChain(), "knobs", 0), "change", 1);
  c = setConn(c, "change", { slot: "in" }, { module: "knobs", out: "knob 1" });
  return setKnob(c, "knobs", "k1", value);
}

/** The output and the pulse of the Change after one evaluation of this chain. */
function seen(lp: LivePath): { out?: readonly number[]; change?: readonly number[] } {
  const v = lp.liveContext().stream?.record()!;
  return { out: v["change.out"], change: v["change.change"] };
}

test("change: the first value is only held, the same value says nothing, another one is a pulse of one evaluation", () => {
  const lp = new LivePath();
  const at = (value: number) => {
    lp.frame(liveRouteOf(knobChain(value)));
    return seen(lp);
  };
  assert.deepEqual(at(7), { out: [896], change: [0] }, "the first value only sets what is held (7 bit 7 is 896 in 14 bit)");
  assert.deepEqual(at(7), { out: [896], change: [0] }, "the same value again is no change");
  assert.deepEqual(at(9), { out: [1152], change: [SIGNAL_MAX] }, "another value: held and said once");
  assert.deepEqual(at(9), { out: [1152], change: [0] }, "and quiet again in the evaluation after");
  assert.deepEqual(at(7), { out: [896], change: [SIGNAL_MAX] }, "back is a change as well");
  assert.deepEqual(at(0), { out: [0], change: [SIGNAL_MAX] }, "0 is a value as any other");
});

test("change: without a cable the value stays, and a panic lets the next value in without a pulse", () => {
  const lp = new LivePath();
  const wired = knobChain(9);
  lp.frame(liveRouteOf(wired));
  assert.deepEqual(seen(lp), { out: [1152], change: [0] });
  // the cable is taken off: what was held stays (nothing came in), and nothing is said
  lp.frame(liveRouteOf(setConn(wired, "change", { slot: "in" }, "none")));
  assert.deepEqual(seen(lp), { out: [1152], change: [0] }, "the value stays where it was");
  // a panic (or another route) forgets what was held: the next value is what it is, no change against what came before
  lp.releaseAll();
  lp.frame(liveRouteOf(knobChain(7)));
  assert.deepEqual(seen(lp), { out: [896], change: [0] }, "the first value after a panic only sets what is held");
});

test("change: a list keeps its places — a key that goes and a second voice are changes too", () => {
  let c = addModule(addModule(emptyChain(), "midi-in", 0), "change", 1);
  c = setKnob(c, "midi-in", "voices", 2);
  c = setConn(c, "change", { slot: "in" }, { module: "midi-in", out: "gate" });
  const lp = new LivePath();
  const route = liveRouteOf(c)!;
  const seen = () => {
    const v = lp.liveContext().stream?.record()!;
    return { out: v["change.out"], change: v["change.change"] };
  };
  lp.frame(route);
  assert.deepEqual(seen(), { out: [], change: [0] }, "nothing on the cable yet: an empty list is held, and nothing is said");
  lp.handle(route, [0x90, 60, 100]);
  assert.deepEqual(seen(), { out: [SIGNAL_MAX], change: [SIGNAL_MAX] }, "a key is a change from the empty list");
  lp.handle(route, [0x90, 64, 100]);
  assert.deepEqual(seen(), { out: [SIGNAL_MAX, SIGNAL_MAX], change: [SIGNAL_MAX] }, "a second voice is another value");
  lp.handle(route, [0x80, 60, 0]);
  const fallen = seen();
  assert.equal(fallen.out!.length, 2, "the place of the key that went stays");
  assert.equal(fallen.out![0], 0, "and it is low there now");
  assert.deepEqual(fallen.change, [SIGNAL_MAX], "a gate that falls is a change as well");
  lp.handle(route, [0x80, 64, 0]);
  assert.deepEqual(seen(), { out: [0, 0], change: [SIGNAL_MAX] }, "the last key too");
});
