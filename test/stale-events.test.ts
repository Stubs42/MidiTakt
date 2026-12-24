import { test } from "node:test";
import { Stream } from "../src/engine/stream.ts";
import assert from "node:assert/strict";
import { LivePath } from "../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, setConn, setKnob } from "../src/ui/strip.ts";
import { addPublishRow } from "../src/modules/publish/ops.ts";
import type { Chain } from "../src/ui/strip.ts";
import { loopView } from "./modules/loops-of.ts";
import { publishedValuesOf } from "./published.ts";


// the Control track: a Clock, a Div of 6 and a Publish of the 1/16 clock; below it a Turing module that steps on it
function tracks() {
  let top: Chain = { ...addModule(addModule(addModule(emptyChain(), "clock", 0), "div", 1), "publish", 2), track: "Control" };
  top = { ...top, modules: top.modules.map((m) => (m.type === "clock" ? { ...m, device: "DEV" } : m)) };
  top = setConn(setKnob(top, "div", "div", 6), "div", { slot: "clk" }, { module: "clock", out: "clock" });
  top = setConn(top, "div", { slot: "reset" }, { module: "clock", out: "start" });
  return addPublishRow(top, "publish", { module: "div", out: "clk" });
}

test("an event of one pass does not count again in an evaluation that something else causes (a knob that is dragged): the published 1/16 clock is gone when the pass is over", () => {
  const top = tracks();
  const names = Object.keys(publishedValuesOf(top, Stream.from({ "div.clk": [16383] })));
  assert.ok(names.length > 0, "the Publish row publishes the Div");
  const bus = names[0];
  let low: Chain = { ...addModule(emptyChain(), "turing", 0), track: "Seq", published: [bus], publishedTypes: { [bus]: "event" } };
  low = setConn(setKnob(low, "turing", "lock", 127), "turing", { slot: "step" }, { bus });
  const topRoute = liveRouteOf(top)!;
  const lowRoute = liveRouteOf(low)!;
  const topLp = new LivePath();
  const lowLp = new LivePath();
  const heads = (): number => loopView(lowLp, "turing")!.lanes[0].head;
  // what the page does for a message: the Track above is evaluated, then the Track below with what the first publishes, then the end of the pass, then the published values are read again
  const pass = (bytes: number[], t: number): void => {
    topLp.input(topRoute, bytes, "DEV", t);
    topLp.frame(topRoute);
    lowLp.buses = Stream.from(publishedValuesOf(top, topLp.liveContext().stream));
    lowLp.frame(lowRoute);
    topLp.endFrame();
    lowLp.endFrame();
    lowLp.buses = Stream.from(publishedValuesOf(top, topLp.liveContext().stream));
  };
  pass([0xfa], 0);
  pass([0xf8], 21);
  const before = loopView(lowLp, "turing")!.rev;
  const at = heads();
  // a knob is dragged: the Track below is evaluated again and again with no tick (what `moved` does), the published values are the ones after the pass
  for (let i = 0; i < 5; i++) lowLp.frame(lowRoute);
  assert.equal(loopView(lowLp, "turing")!.rev, before, "no step from the evaluations of a knob");
  assert.equal(heads(), at, "the head stands where it was");
});
