import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain, setConn } from "../../src/ui/strip.ts";
import { addHeadLane, removeHeadLane, setHeadLaneTable } from "../../src/modules/head/ops.ts";
import { setTuringTable } from "../../src/modules/turing/ops.ts";
import { laneShow, normOf, valueText } from "../../src/modules/head/lanes.ts";
import { noteName } from "../../src/ui/edit.ts";
import type { Chain, Module } from "../../src/ui/strip.ts";

const mod = (c: Chain, id: string): Module => c.modules.find((m) => m.id === id)!;

function build(): Chain {
  let c = addModule(addModule(emptyChain(), "turing", 0), "head", 1);
  c = setConn(c, "head", { slot: "tape 1" }, { module: "turing", out: "tape 1" });
  return c;
}

test("a lane of the Head shows what the Turing lane it reads shows, until the user says otherwise", () => {
  let c = build();
  assert.equal(laneShow(c, mod(c, "head"), 0).fmt, 0, "14 bit to begin with");
  c = setTuringTable(setTuringTable(setTuringTable(c, "turing", "fmt", 0, 2), "turing", "fit", 0, 1), "turing", "bipolar", 0, 1);
  c = setTuringTable(setTuringTable(c, "turing", "low", 0, 4000), "turing", "high", 0, 8000);
  const own = laneShow(c, mod(c, "head"), 0);
  assert.equal(own.fmt, 2, "pitch, as the Turing lane");
  assert.equal(own.fit, true);
  assert.equal(own.bipolar, true);
  assert.deepEqual([own.low, own.high], [4000, 8000]);
  assert.equal(own.style, 0, "bars to begin with");
  const lined = setTuringTable(c, "turing", "style", 0, 1);
  assert.equal(laneShow(lined, mod(lined, "head"), 0).style, 1, "a stepped line, as the Turing lane");
  const barred = setHeadLaneTable(lined, "head", "style", 0, 0);
  assert.equal(laneShow(barred, mod(barred, "head"), 0).style, 0, "the user's own setting wins");
  // the user changes the lane of the Head: its own settings win, the others still follow
  const mine = setHeadLaneTable(c, "head", "fmt", 0, 1);
  assert.equal(laneShow(mine, mod(mine, "head"), 0).fmt, 1, "7 bit");
  assert.equal(laneShow(mine, mod(mine, "head"), 0).fit, true, "the rest is still the Turing lane's");
  // and back to "as the Turing lane"
  const back = setHeadLaneTable(mine, "head", "fmt", 0, -1);
  assert.equal(laneShow(back, mod(back, "head"), 0).fmt, 2);
});

test("saved ranges scale by default and the full-scale setting still works", () => {
  for (const type of ["sequence", "turing"]) {
    let c = addModule(addModule(emptyChain(), type, 0), "head", 1);
    c = setConn(c, "head", { slot: "tape 1" }, { module: type, out: "tape 1" });
    c = setTuringTable(setTuringTable(c, type, "low", 0, 100), type, "high", 0, 200);
    const show = laneShow(c, mod(c, "head"), 0);
    assert.deepEqual([100, 150, 200].map((v) => normOf(show, v)), [0, 0.5, 1]);
    c = setTuringTable(c, type, "fit", 0, 2);
    assert.equal(laneShow(c, mod(c, "head"), 0).fit, false);
  }
});

test("without a Turing lane to ask (nothing connected, a published name) a lane is 14 bit, bars from the bottom", () => {
  const c = addModule(emptyChain(), "head", 0);
  const s = laneShow(c, mod(c, "head"), 0);
  assert.deepEqual([s.fmt, s.fit, s.bipolar, s.overlay], [0, false, false, 0]);
  const bus = { ...c, published: ["Tape"], modules: c.modules.map((m) => ({ ...m, inputs: m.inputs.map((x) => (x.name === "tape 1" ? { ...x, conn: { bus: "Tape" } } : x)) })) };
  assert.equal(laneShow(bus, mod(bus, "head"), 0).fmt, 0);
});

test("the height of a bar: the full range, or the range of the lane when it is scaled to it", () => {
  assert.equal(normOf({ fit: false, low: 0, high: 16383 }, 8191.5), 0.5);
  assert.equal(normOf({ fit: true, low: 4000, high: 8000 }, 6000), 0.5);
  assert.equal(normOf({ fit: true, low: 4000, high: 8000 }, 9000), 1, "beyond the range: the top");
  assert.equal(normOf({ fit: true, low: 4000, high: 8000 }, 100), 0);
  assert.equal(normOf({ fit: true, low: 8000, high: 4000 }, 6000), 0.5, "low and high may be the other way round");
});

test("the value of a step as the lane writes it: 14 bit, 7 bit, a note name, the drum value and its hit", () => {
  assert.equal(valueText(0, 16383), "16383");
  assert.equal(valueText(1, 16383), "127");
  assert.equal(valueText(1, 0), "0");
  assert.equal(valueText(2, Math.round((60 * 16383) / 127)), noteName(60), "a pitch: its note name");
  assert.match(valueText(3, 16383), /^127 → \d+$/, "the top: a fixed hit");
  assert.match(valueText(3, 0), /no hit/, "the bottom: no hit");
});

test("a setting of a lane moves up with the lanes when a lane is removed", () => {
  let c = addHeadLane(addHeadLane(addModule(emptyChain(), "head", 0), "head"), "head");
  c = setHeadLaneTable(setHeadLaneTable(setHeadLaneTable(c, "head", "fmt", 1, 2), "head", "fmt", 2, 1), "head", "hidden", 2, 1);
  c = removeHeadLane(c, "head", 0);
  assert.deepEqual(mod(c, "head").tables!.fmt.slice(0, 3), [2, 1, -1], "lane 2 is lane 1 now, lane 3 is lane 2");
  assert.deepEqual(mod(c, "head").tables!.hidden.slice(0, 3), [0, 1, 0]);
});
