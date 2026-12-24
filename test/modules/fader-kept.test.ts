// A Fader says what it keeps changed when it comes to rest at a new level: the server then writes the project; while it moves, nothing is counted.
import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { Stream, handleOf } from "../../src/engine/stream.ts";
import { legacyRoute } from "../legacy.ts";
import { faderNodeOf } from "../../src/modules/fader/live.ts";

const fader = { id: "f", inBeats: 4, outBeats: 2, max: () => 100, min: () => 0, clock: () => null as number[] | null, toggle: { key: "midi-in.gate" }, gate: null };
const route = () => legacyRoute({ outChannel: 1, passNotes: false, inKeys: [36], ccRows: [{ cc: 7, key: "f.level", read: (ctx: { stream?: Stream }) => ctx.stream?.read(handleOf("f.level")) ?? null }], nodes: [faderNodeOf(fader as never)] });
const press = (p: LivePath, r: ReturnType<typeof route>): void => {
  p.handle(r, [0x80, 36, 0]);
  p.frame(r);
  p.handle(r, [0x90, 36, 100]);
};

test("a Fader that comes to rest at a new level counts one change of what it keeps; while it fades nothing is counted", () => {
  const p = new LivePath();
  const r = route();
  p.tick(r, 0);
  const atStart = p.keptRev;
  press(p, r);
  p.tick(r, 30);
  p.tick(r, 1020);
  assert.equal(p.keptRev, atStart, "half way: nothing counted");
  p.tick(r, 2100);
  p.tick(r, 2200);
  assert.equal(p.keptRev, atStart + 1, "at rest at the top: one change");
  p.tick(r, 3000);
  assert.equal(p.keptRev, atStart + 1, "resting on: no more");
  press(p, r);
  p.tick(r, 3010);
  p.tick(r, 4200);
  p.tick(r, 4300);
  assert.equal(p.keptRev, atStart + 2, "faded out and at rest: one more");
});

test("a Fader that its gate opens and closes counts nothing: the gate sets it again after a reload", () => {
  const p = new LivePath();
  const gated = { ...fader, inBeats: 0, outBeats: 0, toggle: null, gate: { key: "midi-in.gate" } };
  const r = legacyRoute({ outChannel: 1, passNotes: false, inKeys: [36], ccRows: [{ cc: 7, key: "f.level", read: (ctx: { stream?: Stream }) => ctx.stream?.read(handleOf("f.level")) ?? null }], nodes: [faderNodeOf(gated as never)] });
  p.tick(r, 0);
  const atStart = p.keptRev;
  for (let i = 0; i < 4; i++) {
    p.handle(r, [0x90, 36, 100]);
    p.tick(r, 100 + i * 200);
    p.tick(r, 150 + i * 200);
    p.handle(r, [0x80, 36, 0]);
    p.frame(r);
    p.tick(r, 200 + i * 200);
    p.tick(r, 250 + i * 200);
  }
  assert.equal(p.keptRev, atStart);
});
