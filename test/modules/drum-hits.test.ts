// The `drum hits` display: a hit button (off, fixed, random) and the velocity; the values stay raw drum values.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DRUM_HITS_FORMAT, clickHit, drawHit, hitOf, hitText, hitValue } from "../../src/modules/turing/drumhits.ts";
import { FORMATS, formatsOf, snapStep, toDisplay } from "../../src/modules/turing/ops.ts";
import { scaleHit } from "../../src/modules/drums/tables.ts";

test("a click on an empty step: a fixed hit at about 100; again: random at the same velocity; again: fixed", () => {
  const a = clickHit(0);
  assert.equal(hitOf(a).kind, "fixed");
  assert.ok(Math.abs(hitOf(a).vel - 100) <= 1, String(hitOf(a).vel));
  const b = clickHit(a);
  assert.equal(hitOf(b).kind, "random");
  assert.equal(hitOf(b).vel, hitOf(a).vel);
  assert.equal(clickHit(b), a);
});

test("the values are raw drum values: what the Drums module plays is what the view says", () => {
  for (let vel = 1; vel <= 127; vel++) for (const kind of ["fixed", "random"] as const) {
    const v = hitValue(kind, vel);
    assert.equal(v % 128, 0);
    const played = scaleHit(toDisplay(1, v))!;
    assert.equal(played.always, kind === "fixed");
    assert.ok(Math.abs(played.vel - vel) <= 1, `${kind} ${vel} -> ${played.vel}`);
    assert.deepEqual(hitOf(v), { kind, vel: played.vel });
  }
});

test("drawing the bar keeps the kind; an empty step becomes fixed; 0 is no hit", () => {
  const r = hitValue("random", 80);
  assert.equal(hitOf(drawHit(r, 40)).kind, "random");
  assert.equal(hitOf(drawHit(0, 40)).kind, "fixed");
  assert.equal(drawHit(r, 0), 0);
  assert.equal(hitText(0), "no hit");
  assert.equal(hitText(hitValue("random", 127)), "127 random");
});

test("drum hits is a format of its own after drum velocity, snapped as the 7 bit ones", () => {
  assert.equal(FORMATS[DRUM_HITS_FORMAT], "drum hits");
  assert.deepEqual(formatsOf({}), [0, 1, 2, 3, DRUM_HITS_FORMAT]);
  assert.deepEqual(formatsOf({ laneSlots: { conditions: true } }), [0, 1, 2, 3, DRUM_HITS_FORMAT, 4]);
  assert.equal(snapStep(DRUM_HITS_FORMAT, 1), 128);
});
