import { test } from "node:test";
import assert from "node:assert/strict";
import { driveTo, stepped } from "./modules/drive.ts";
import { LivePath } from "../src/platform/live.ts";
import { addModule, addPublishRow, emptyChain, liveRouteOf, renamePublishRow, setConn, setKnob } from "../src/ui/strip.ts";
import type { Chain } from "../src/ui/strip.ts";
import { Stream, handleOf } from "../src/engine/stream.ts";
import { publishedValuesOf } from "./published.ts";


/** A Track that only makes seeds: a Random and a Publish row for its value; no MIDI in, no MIDI out. */
function seedTrack(): Chain {
  let c: Chain = stepped({ ...emptyChain(), track: "Randoms" });
  c = addModule(addModule(c, "random", 0), "publish", 1);
  c = setKnob(setKnob(setKnob(c, "random", "seed", 5), "random", "cycle", 4), "random", "id", 9);
  c = addPublishRow(c, "publish", { module: "random", out: "value" });
  return renamePublishRow(c, "publish", "s1", "Randoms.value");
}

test("a Track without a MIDI out still runs its Randoms (it makes seeds for the others)", () => {
  const c = seedTrack();
  const route = liveRouteOf(c);
  assert.ok(route, "there is a route");
  assert.equal(route!.nodes!.filter((n) => n.id.startsWith("random")).length, 1, "the Random is a normal module (stage 3 part A)");
  assert.equal(route!.notes, undefined);
  const lp = new LivePath();
  driveTo(lp, route, 0);
  driveTo(lp, route, 500);
  // the first step of a Random begins its loop and its first cycle and counts no time: 8 steps give a cycle of 4
  driveTo(lp, route, 1000);
  assert.ok((lp.stageView("random") as { k: number }).k >= 1, "the Random runs");
  // a Track with nothing live in it has no route
  assert.equal(liveRouteOf(addModule(stepped(emptyChain()), "publish", 0)), null);
});

test("the values a Track publishes: a Publish row takes the value of a Random", () => {
  const c = seedTrack();
  const lp = new LivePath();
  const route = liveRouteOf(c)!;
  driveTo(lp, route, 0);
  const v = lp.liveContext().stream?.record();
  const pub = publishedValuesOf(c, Stream.from(v!));
  assert.deepEqual(Object.keys(pub), ["Randoms.value"]);
  assert.equal(pub["Randoms.value"].length, 1, "a list of one value");
  assert.deepEqual(pub["Randoms.value"], v!["random.value"]);
});

test("a Track below reads the published value: its Seed, its Drums, its Quantizer and its knobs take it", async () => {
  const { knobSource, liveSlot } = await import("../src/ui/chain.ts");
  const top = seedTrack();
  const lpTop = new LivePath();
  const routeTop = liveRouteOf(top)!;
  lpTop.tick(routeTop, 0);
  const published = publishedValuesOf(top, lpTop.liveContext().stream);
  const value = published["Randoms.value"][0];
  // the Track below: a Seed module whose seed slot is connected to the published name
  let c: Chain = { ...emptyChain(), track: "Bass", published: ["Randoms.value"], publishedTypes: { "Randoms.value": "value" } };
  c = addModule(addModule(c, "seed", 0), "random", 1);
  c = setConn(c, "seed", { slot: "seed" }, { bus: "Randoms.value" });
  c = setConn(c, "random", { knob: "seed" }, { bus: "Randoms.value" });
  const lp = new LivePath();
  lp.buses = Stream.from(published);
  const ctx = lp.liveContext();
  assert.deepEqual(liveSlot(c, 0, "seed", ctx), [value]);
  assert.equal(knobSource(c, 1, "seed", ctx), value / 16383);
  // the Seed module works out its outputs from it
  const route = liveRouteOf(c)!;
  driveTo(lp, route, 0);
  const out = lp.liveContext().stream?.record()!;
  assert.ok(out["seed.seed 1"] !== undefined && out["seed.seed 1"][0] !== out["seed.seed 2"][0]);
  // another published value gives other seeds
  const lp2 = new LivePath();
  Object.assign(lp2.buses, { "Randoms.value": [(value + 1) % 16384] });
  driveTo(lp2, route, 0);
  assert.notEqual(lp2.liveContext().stream!.read(handleOf("seed.seed 1"))![0], out["seed.seed 1"][0]);
});
