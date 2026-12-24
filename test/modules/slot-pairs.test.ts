import assert from "node:assert/strict";
import { test } from "node:test";
import { LivePath } from "../../src/platform/live.ts";
import { addCountPair, removeCountPair } from "../../src/modules/count/ops.ts";
import { addHeadLane, removeHeadLane } from "../../src/modules/head/ops.ts";
import { addIndexPair, removeIndexPair } from "../../src/modules/index/ops.ts";
import { addRepeatPair, removeRepeatPair } from "../../src/modules/repeat/ops.ts";
import { addLane, removeLane, setStepLocks } from "../../src/modules/turing/ops.ts";
import { outputType, setChoiceConn, setChoiceMode } from "../../src/ui/chain.ts";
import { addModule, emptyChain, liveRouteOf, setKnob, upgradeChain } from "../../src/ui/strip.ts";
import { handleOf } from "../../src/engine/stream.ts";

for (const [type, prefix, add, remove] of [
  ["count", "start", addCountPair, removeCountPair],
  ["head", "value", addHeadLane, removeHeadLane],
  ["index", "out", addIndexPair, removeIndexPair],
  ["delay", "out", addIndexPair, removeIndexPair],
  ["repeat", "out", addRepeatPair, removeRepeatPair],
  ["turing", "cv", addLane, removeLane],
  ["sequence", "tape", addLane, removeLane],
] as const) {
  test(`${type}: surviving slot names and cables stay the same when a number is reused`, () => {
    let chain = addModule(addModule(emptyChain(), type, 0), "arp", 1);
    for (let i = 0; i < 2 && !chain.modules[0].outputs.includes(`${prefix} 3`); i++) chain = add(chain, type);
    assert.ok(chain.modules[0].outputs.includes(`${prefix} 3`));
    chain = setChoiceConn(chain, "arp", "direction", { module: type, out: `${prefix} 3` });
    chain = setChoiceMode(chain, "arp", "direction", 0);
    chain = setChoiceConn(chain, "arp", "wrap", { module: type, out: `${prefix} 2` });
    chain = remove(chain, type, 1);
    assert.ok(chain.modules[0].outputs.includes(`${prefix} 3`));
    assert.ok(!chain.modules[0].outputs.includes(`${prefix} 2`));
    chain = add(chain, type);
    assert.ok(chain.modules[0].outputs.includes(`${prefix} 2`));
    chain = upgradeChain(JSON.parse(JSON.stringify(chain)));
    const choice = (id: string) => chain.modules[1].choices!.find((item) => item.id === id)!;
    assert.deepEqual(choice("direction").conn, { module: type, out: `${prefix} 3` });
    assert.equal(choice("direction").listMode, 0);
    assert.equal(choice("wrap").conn, undefined);
    assert.equal(choice("wrap").listMode, undefined);
  });
}

test("Count's re-added start output is still an event after reopening the project", () => {
  let chain = addCountPair(addModule(emptyChain(), "count", 0), "count");
  chain = addCountPair(removeCountPair(chain, "count", 1), "count");
  assert.equal(outputType(chain, chain.modules[0], "start 2"), "event");
  const reopened = upgradeChain(JSON.parse(JSON.stringify(chain)));
  assert.equal(outputType(reopened, reopened.modules[0], "start 2"), "event");
});

test("Sequence retains the surviving tape and master when reusing a deleted lane number", () => {
  let chain = addModule(emptyChain(), "sequence", 0);
  chain = addLane(chain, "sequence");
  chain = setStepLocks(chain, "sequence", 2, true);
  chain = setKnob(chain, "sequence", "master 3", 3210);
  const route = liveRouteOf(chain)!;
  const live = new LivePath();
  live.restart(route);
  live.nodeCommand("sequence", { op: "own", cmd: { op: "removeLane", lane: 0 } });
  chain = removeLane(chain, "sequence", 0);
  const reduced = liveRouteOf(chain)!;
  live.frame(reduced);
  assert.equal(live.liveContext().stream?.read(handleOf("sequence.tape 1")), undefined);
  assert.equal(live.liveContext().stream?.read(handleOf("sequence.tape 3"))?.[0], 3210);
  chain = addLane(chain, "sequence");
  chain = upgradeChain(JSON.parse(JSON.stringify(chain)));
  live.frame(liveRouteOf(chain)!);
  assert.equal(live.liveContext().stream?.read(handleOf("sequence.tape 1"))?.[0], 0);
  assert.equal(live.liveContext().stream?.read(handleOf("sequence.tape 3"))?.[0], 3210);
});
