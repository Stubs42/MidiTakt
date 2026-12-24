import { test } from "node:test";
import { Stream } from "../../src/engine/stream.ts";
import assert from "node:assert/strict";
import { addModule, emptyChain, setChoice, setConn, setKnob } from "../../src/ui/strip.ts";
import { gateHeatHit } from "../../src/modules/gate/live.ts";
import { from7 } from "../../src/platform/signal.ts";
import type { Chain } from "../../src/ui/strip.ts";

// Every module that draws from a seed salts its draws: one seed can feed many modules, and each draws its own values; no Seed module is needed to fan it out.
test("Gate, Echo, Fence and Progress have a salt; a new one gets a random salt", () => {
  for (const type of ["gate", "echo", "fence", "progress"]) {
    const c = addModule(emptyChain(), type as never, 0);
    const salt = c.modules[0].knobs.find((k) => k.id === "id");
    assert.equal(salt?.label, "salt", type);
    assert.ok(salt && salt.value >= 1 && salt.value <= 16383, `${type}: ${salt?.value}`);
  }
});

test("the heat of a Gate draws from its seed and its salt: not from the name of its Track", () => {
  const gate = (track: string, salt: number): Chain => {
    let c: Chain = { ...addModule(emptyChain(), "gate", 0), track, published: ["Seed"] };
    c = setChoice(c, "gate", "heat", 1);
    c = setKnob(setKnob(c, "gate", "id", salt), "gate", "threshold", 64);
    return setConn(c, "gate", { slot: "seed" }, { bus: "Seed" });
  };
  const hits = (c: Chain): string => {
    const ctx = { buses: Stream.from({ Seed: [77] }) };
    let out = "";
    for (let v = 0; v < 128; v++) for (let voice = 0; voice < 4; voice++) out += gateHeatHit(c, 0, from7(v), voice, ctx) ? "1" : "0";
    return out;
  };
  assert.equal(hits(gate("Drums", 500)), hits(gate("Percussion", 500)), "renaming the Track keeps the hits");
  assert.notEqual(hits(gate("Drums", 500)), hits(gate("Drums", 501)), "another salt draws other hits");
});
