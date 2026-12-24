import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain, liveRouteOf, setConn, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { LivePath } from "../../src/platform/live.ts";
import { setKey } from "../../src/modules/keys/ops.ts";

/** MIDI out: it remembers no voices, only the notes that ring, by pitch. A Keys plays the voices. */
function rig(extra: (c: Chain) => Chain = (c) => c) {
  let c = addModule(addModule({ ...emptyChain(), track: "T" }, "keys", 0), "midi-out", 1);
  c = { ...c, modules: c.modules.map((m) => (m.type === "midi-out" ? { ...m, device: "X" } : m)) };
  c = extra(c);
  const id = c.modules[0].id;
  const lp = new LivePath();
  const route = () => liveRouteOf(c)!;
  // (the first evaluation of a route holds back what is high already: it begins with nothing down)
  lp.frame(route());
  let cur = c;
  return {
    lp,
    get chain() {
      return cur;
    },
    /** keys down (velocity) or up (0), then one evaluation: what MIDI out sent */
    set(notes: Record<number, number>): number[][] {
      for (const [n, v] of Object.entries(notes)) cur = setKey(cur, id, "held", Number(n), v);
      return lp.frame(liveRouteOf(cur)!);
    },
    setChain(next: Chain): number[][] {
      cur = next;
      return lp.frame(liveRouteOf(cur)!);
    },
    id,
  };
}

test("midi out: a chord: every key a note-on; releasing a key in the middle ends only its note, the others are not played again", () => {
  const r = rig();
  const on = r.set({ 60: 100, 64: 100, 67: 100 });
  assert.deepEqual(on.filter((m) => m[0] === 0x90).map((m) => m[1]).sort(), [60, 64, 67]);
  // the voices of 64 and 67 stay where they are (Keys keeps the voices of its keys), but MIDI out does not look at them
  assert.deepEqual(r.set({ 60: 0 }), [[0x80, 60, 0]], "only the note-off of the key that went");
  assert.deepEqual(r.set({ 64: 0 }), [[0x80, 64, 0]]);
  assert.deepEqual(r.set({ 67: 0 }), [[0x80, 67, 0]]);
});

test("midi out: a pitch that rings goes on, whatever voice has it: a gate that stays up is one gate", () => {
  const r = rig();
  r.set({ 60: 100 });
  // a second evaluation with the gate still up: nothing
  assert.deepEqual(r.set({}), []);
  assert.deepEqual(r.set({}), []);
});

test("midi out: a pitch that is gone for a moment is played again, one that changes is the old note-off and then the new note-on", () => {
  const r = rig();
  assert.deepEqual(r.set({ 60: 100 }), [[0x90, 60, 100]]);
  // the key goes up and down: the note-off, then a new note-on
  assert.deepEqual(r.set({ 60: 0 }), [[0x80, 60, 0]]);
  assert.deepEqual(r.set({ 60: 100 }), [[0x90, 60, 100]]);
  // a Transposer turned while the note rings: the pitch of the voice changes
  let c = addModule(r.chain, "transposer", 1);
  r.setChain(c);
  c = setKnob(c, c.modules[1].id, "steps", 2);
  assert.deepEqual(r.setChain(c), [[0x80, 60, 0], [0x90, 62, 100]], "the old pitch is not wanted any more: its note-off goes first");
});

test("midi out: the velocity of a gate that is up is not looked at again; velocity 0 and a gate that is not up are no note", () => {
  const r = rig();
  r.set({ 60: 100 });
  // another velocity for the same key: nothing happens while it rings
  assert.deepEqual(r.set({ 60: 30 }), []);
  // a key that is down with the velocity set to 0 in the table is not a key
  assert.deepEqual(r.set({ 64: 0 }), []);
});

test("midi out: a chord plays every note: Harmony's `chord gates` with `child chord` are the voices", () => {
  const r = rig();
  let c = addModule(r.chain, "harmony", 0);
  c = setConn(c, "midi-out", { slot: "gate" }, { module: "harmony", out: "chord gates" });
  c = setConn(c, "midi-out", { slot: "pitch" }, { module: "harmony", out: "child chord" });
  const on = r.setChain(c).filter((m) => m[0] === 0x90);
  assert.deepEqual(on.map((m) => m[1]), [60, 64, 67], "the triad of the start: one voice for each gate");
  // the gates stay high while the chord stays: a level, no note is played again
  assert.deepEqual(r.setChain(c), []);
});

test("midi out: Voice's `gates` with its `chord` play the voiced chord", () => {
  const r = rig();
  let c = addModule(addModule(r.chain, "harmony", 0), "voice", 1);
  c = setConn(c, "voice", { slot: "scale" }, { module: "harmony", out: "child scale" });
  c = setConn(c, "voice", { slot: "chord pos" }, { module: "harmony", out: "chord positions" });
  c = setConn(c, "midi-out", { slot: "gate" }, { module: "voice", out: "gates" });
  c = setConn(c, "midi-out", { slot: "pitch" }, { module: "voice", out: "chord" });
  const on = r.setChain(c).filter((m) => m[0] === 0x90);
  assert.deepEqual(on.map((m) => m[1]), [60, 64, 67], "the triad, voiced in close position from the tonic");
  assert.deepEqual(r.setChain(c), []);
});

test("midi out: panic and a route that has no notes end every note that rings, on the channel its note-on went to", () => {
  const r = rig();
  r.set({ 60: 100, 64: 100 });
  const offs = r.lp.releaseAll().map((m) => [m[0], m[1]]).sort();
  assert.deepEqual(offs, [[0x80, 60], [0x80, 64]]);
  assert.deepEqual(r.lp.releaseAll(), [], "nothing rings any more");
});
