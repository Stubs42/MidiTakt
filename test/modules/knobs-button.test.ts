import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, setKnob } from "../../src/ui/strip.ts";
import { addKnob, setKnobBits, setKnobButton, setKnobRange, setKnobWidget, upgradeKnobs, widgetOf } from "../../src/modules/knobs/ops.ts";
import { MODULE_KINDS } from "../../src/ui/strip.ts";
import { handleOf } from "../../src/engine/stream.ts";

test("knobs: a knob drawn as a button (a push button, half high, off to begin with), in the layout in its place", () => {
  let c = addKnob(addModule(emptyChain(), "knobs", 0), "knobs");
  c = setKnob(c, "knobs", "k2", 90);
  c = setKnobWidget(c, "knobs", "k2", "button");
  const m = c.modules[0];
  assert.equal(widgetOf(m, "k2"), "button");
  assert.deepEqual(m.knobs[1].button, { mode: "push" });
  assert.equal(m.knobs[1].value, 0, "off: the bottom of the range");
  assert.deepEqual(m.layout?.[1], { at: [0, 2], span: [2, 2], knobButton: "k2" });
  assert.deepEqual(m.outputs, ["knob 1", "knob 2"], "its output stays");
  // back to a knob: the button is gone; to a field: a field
  assert.equal(setKnobWidget(c, "knobs", "k2", "knob").modules[0].knobs[1].button, undefined);
  assert.equal(widgetOf(setKnobWidget(c, "knobs", "k2", "field").modules[0], "k2"), "field");
});

test("knobs: the mode of a button; a load keeps it", () => {
  let c = setKnobWidget(addModule(emptyChain(), "knobs", 0), "knobs", "k1", "button");
  c = setKnobButton(c, "knobs", "k1", { mode: "toggle" });
  assert.deepEqual(c.modules[0].knobs[0].button, { mode: "toggle" });
  const template = MODULE_KINDS.find((k) => k.type === "knobs")!.make("knobs", 0);
  const loaded = upgradeKnobs(JSON.parse(JSON.stringify(c.modules[0])), template);
  assert.deepEqual(loaded.knobs[0].button, { mode: "toggle" });
  assert.equal(loaded.layout?.[0].knobButton, "k1");
  // a mode that is not one is dropped
  const bad = upgradeKnobs({ ...c.modules[0], knobs: [{ ...c.modules[0].knobs[0], button: { mode: "hold" as never } }] }, template);
  assert.equal(bad.knobs[0].button, undefined);
});

test("knobs: a click button sends the top of its range for one evaluation when it goes on, else the bottom", () => {
  let c = setKnobWidget(addModule(emptyChain(), "knobs", 0), "knobs", "k1", "button");
  c = setKnobButton(c, "knobs", "k1", { mode: "click" });
  c = setKnobBits(setKnobRange(c, "knobs", "k1", 10, 100), "knobs", "k1", 7);
  const live = new LivePath();
  const out = (): number | undefined => live.liveContext().stream?.read(handleOf("knobs.knob 1"))?.[0];
  const route0 = liveRouteOf(c)!;
  live.restart(route0);
  live.frame(route0);
  assert.equal(out(), 10 * 128, "off");
  const pressed = setKnob(c, "knobs", "k1", 100);
  const route1 = liveRouteOf(pressed)!;
  live.restart(route1);
  live.frame(route1);
  assert.equal(out(), 100 * 128, "the press: one pulse");
  live.frame(route1);
  assert.equal(out(), 10 * 128, "held: no more");
  // a push button sends its value as it is
  const push = setKnob(setKnobButton(c, "knobs", "k1", { mode: "push" }), "knobs", "k1", 100);
  const route2 = liveRouteOf(push)!;
  live.restart(route2);
  live.frame(route2);
  live.frame(route2);
  assert.equal(out(), 100 * 128);
});

test("knobs: a toggle button with a cable flips on each rise of it (an event toggles it); a click still sets it", async () => {
  const { setConn } = await import("../../src/ui/strip.ts");
  let c = addModule(addModule(emptyChain(), "knobs", 0), "knobs", 1);
  const [src, tg] = c.modules.map((m) => m.id);
  c = setKnobWidget(c, tg, "k1", "button");
  c = setKnobButton(c, tg, "k1", { mode: "toggle" });
  c = setKnobBits(c, tg, "k1", 7);
  c = setConn(c, tg, { knob: "k1" }, { module: src, out: "knob 1" });
  const live = new LivePath();
  const out = (): number | undefined => live.liveContext().stream?.read(handleOf(`${tg}.knob 1`))?.[0];
  const frame = (chain: typeof c): number | undefined => {
    const r = liveRouteOf(chain)!;
    live.restart(r);
    live.frame(r);
    return out();
  };
  const ev = (v: number) => setKnob(c, src, "k1", v);
  const seen = [frame(ev(0)), frame(ev(127)), frame(ev(127)), frame(ev(0)), frame(ev(127)), frame(ev(0))];
  assert.deepEqual(seen.map((v) => (v ?? -1) >= 64 * 128), [false, true, true, true, false, false]);
  // (the page shows the toggle's state: the module's view)
  assert.deepEqual(live.stageView(tg), { toggles: { k1: false } });
  frame(ev(127));
  assert.deepEqual(live.stageView(tg), { toggles: { k1: true } });
  frame(ev(0));
  // a click on the button (its value) sets the state the next rise flips
  assert.equal((frame(setKnob(ev(0), tg, "k1", 127)) ?? -1) >= 64 * 128, true);
});
