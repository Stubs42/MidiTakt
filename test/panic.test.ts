import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../src/platform/live.ts";
import { stepped, tick } from "./modules/drive.ts";
import { addModule, emptyChain, liveRouteOf, setChoice, setConn, setKnob } from "../src/ui/strip.ts";

const noteOns = (ms: number[][]): number[][] => ms.filter((m) => (m[0] & 0xf0) === 0x90 && m[2] > 0);
const noteOffs = (ms: number[][]): number[][] => ms.filter((m) => (m[0] & 0xf0) === 0x80);

/** The first lane is high on every step (a Gate opens on a value above 0). */
const fillHigh = (live: LivePath, route: NonNullable<ReturnType<typeof liveRouteOf>>): void => {
  for (let i = 0; i < 16; i++) live.nodeCommand("turing", { op: "own", cmd: { op: "set", lane: 0, at: i, value: 16383 } });
};

test("after the panic a gate that is still high plays again only after it has fallen once (the panic must not start a note)", () => {
  // a Turing module feeds a Gate with a long gate (4 s) and the pitch of MIDI out: a note that is made by modules, not by a key
  let c = addModule(addModule(addModule(addModule(stepped(emptyChain()), "midi-in", 0), "turing", 1), "gate", 2), "midi-out", 3);
  c = setKnob(c, "gate", "threshold", 127); // these tests: every value opens a gate (unless a test sets the threshold)
  const g = c.modules[2].id;
  c = setConn(c, g, { slot: "in" }, { module: "turing", out: "cv 1" });
  c = setConn(c, g, { slot: "trigger" }, { module: "turing", out: "step" });
  c = setConn(c, "midi-out", { slot: "pitch" }, { module: "turing", out: "cv 1" });
  c = setKnob(c, "turing", "lock", 127);
  c = setKnob(c, g, "length", 4000);
  const route = liveRouteOf(c)!;
  const live = new LivePath();
  live.restart(route);
  fillHigh(live, route);
  // the first evaluation of a new route (no tick yet: the gate is low), then the first step opens the gate: a note starts
  live.frame(route);
  assert.equal(noteOns(tick(live, route)).length, 1, "a note starts");
  // the panic ends it
  assert.equal(noteOffs(live.releaseAll()).length, 1);
  // the gate is still high (4 s): nothing may start the note again
  assert.equal(noteOns(tick(live, route)).length, 0, "no note after the panic");
  assert.equal(noteOns(tick(live, route)).length, 0, "and not at the next evaluation either");
});
