// The touch log (#touchlog): one short line per pointer event, to see on a tablet what its browser sends.
import { test } from "node:test";
import assert from "node:assert/strict";
import { logLine, TouchLog } from "../src/web/touchlog.ts";

test("a line: the event, the finger, first or not, where, and whether a pinch runs", () => {
  assert.equal(logLine({ type: "pointerdown", id: 3, primary: true, kind: "touch", where: "keys canvas", pinching: false }), "down   #3 1st touch keys canvas");
  assert.equal(logLine({ type: "pointerup", id: 4, primary: false, kind: "touch", where: "knob", pinching: true }), "up     #4     touch knob · pinch");
  assert.equal(logLine({ type: "pointercancel", id: 4, primary: false, kind: "touch", where: "", pinching: false }), "cancel #4     touch");
});

test("the log keeps the last lines; a finger's moves are written once until it does something else", () => {
  const l = new TouchLog(3);
  l.add("down #1", 1, false);
  l.add("move #1", 1, true);
  l.add("move #1", 1, true);
  l.add("move #1", 1, true);
  assert.deepEqual(l.lines, ["down #1", "move #1"]);
  l.add("held 60 100", null, false);
  l.add("up #1", 1, false);
  assert.deepEqual(l.lines, ["move #1", "held 60 100", "up #1"]);
});
