// Turing and Sequence: a memory slot keeps the loop settings as a Sequencer's does: the main length, the length mode, each lane's length, length mode and
// step locks. A load plays them at once (also with no page and with follow off), a slot stored before keeps the lengths as they are.
import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { tick, stepped } from "./drive.ts";
import { addModule, emptyChain, liveRouteOf, setChoice, setConn, setKnob } from "../../src/ui/strip.ts";
import { handleOf } from "../../src/engine/stream.ts";
import { loopView } from "./loops-of.ts";
import type { Chain } from "../../src/modules/types.ts";
import { setTuringTable } from "../../src/modules/turing/ops.ts";
import { settingsInto, settingsOf } from "../../src/modules/sequencer/slotsettings.ts";
import { pasteSlot } from "../../src/modules/turing/transfer.ts";

/** A Turing or a Sequence at lock 100 %, its lanes 16 steps; a Math module for the number on `mem` (on slot change: load). */
function rig(kind: "turing" | "sequence") {
  let c = addModule(addModule(stepped(emptyChain()), "math", 0), kind, 1);
  const [math, t] = c.modules.map((m) => m.id);
  if (kind === "turing") c = setKnob(c, t, "lock", 127);
  c = setChoice(c, t, "memchange", 2);
  const live = new LivePath();
  let route = liveRouteOf(c)!;
  live.restart(route);
  tick(live, route);
  const view = () => loopView(live, t)! as ReturnType<typeof loopView> & { takenSettings?: { lanes: { length: number }[] } | null; settingsTaken?: number };
  const tape = (): number => live.liveContext().stream!.read(handleOf(`${t}.tape 1`))?.length ?? -1;
  const steps = (n: number): void => { for (let k = 0; k < n * 6; k++) tick(live, route); };
  const r = {
    live, t, math, view, tape, steps,
    get c() { return c; },
    set: (next: Chain) => { c = next; route = liveRouteOf(c)!; steps(1); },
    cmd: (cmd: object) => { live.nodeCommand(t, { op: "own", cmd } as never); steps(1); },
    /** `mem` to slot n (1-based): the first number only names it on a Sequence, so the cable comes on with another slot first */
    mem: (n: number) => {
      if (!connected) {
        r.set(setConn(setKnob(setKnob(c, math, "a", n === 16 ? 15 : 16), math, "b", 1), t, { slot: "mem" }, { module: math, out: "r1" }));
        connected = true;
      }
      r.set(setKnob(c, math, "a", n));
    },
  };
  let connected = false;
  return r;
}

for (const kind of ["turing", "sequence"] as const) {
  test(`${kind}: a slot keeps each lane's length; a load plays it at once, without a page`, () => {
    const r = rig(kind);
    r.set(setTuringTable(r.c, r.t, "length", 0, 12));
    r.cmd({ op: "store", slot: 0 });
    r.set(setTuringTable(r.c, r.t, "length", 0, 7));
    assert.equal(r.view().lanes[0].length, 7, "the module's length plays before the load");
    r.mem(1);
    assert.equal(r.view().lanes[0].length, 12, "slot 1's length plays");
    assert.equal(r.tape(), 12, "its tape is 12 steps");
    assert.equal(r.view().takenSettings?.lanes[0].length, 12, "the page is handed the slot's settings to put into the module");
  });

  test(`${kind}: a slot keeps the main length; a lane on main follows it`, () => {
    const r = rig(kind);
    r.cmd({ op: "store", slot: 0 });
    r.set(setKnob(r.c, r.t, "length", 8));
    assert.equal(r.view().lanes[0].length, 8);
    r.mem(1);
    assert.equal(r.view().lanes[0].length, 16, "the slot's main length plays");
  });

  test(`${kind}: a slot stored with no settings (an older version) keeps the lengths as they are`, () => {
    const r = rig(kind);
    r.cmd({ op: "store", slot: 0 });
    r.cmd({ op: "slotSettings", slot: 0, settings: null });
    r.set(setTuringTable(r.c, r.t, "length", 0, 5));
    r.mem(1);
    assert.equal(r.view().lanes[0].length, 5, "the length as it was");
  });

  test(`${kind}: an edit of the length after a load is heard (the module is the editor again)`, () => {
    const r = rig(kind);
    r.set(setTuringTable(r.c, r.t, "length", 0, 12));
    r.cmd({ op: "store", slot: 0 });
    r.mem(1);
    r.set(setTuringTable(r.c, r.t, "length", 0, 9));
    assert.equal(r.view().lanes[0].length, 9);
  });

  test(`${kind}: follow off, \`mem\` plays the slot's lengths; the editor and an edit of its lengths are not heard`, () => {
    const r = rig(kind);
    r.set(setTuringTable(r.c, r.t, "length", 0, 12));
    r.cmd({ op: "store", slot: 0 });
    r.set(setChoice(r.c, r.t, "follow", 0));
    r.set(setTuringTable(r.c, r.t, "length", 0, 7));
    assert.equal(r.tape(), 12, "follow off: what played before goes on (the edit is not heard)");
    r.set(setTuringTable(r.c, r.t, "length", 0, 10));
    r.cmd({ op: "store", slot: 1 });
    r.mem(2);
    assert.equal(r.tape(), 10, "slot 2 plays with its length");
    r.mem(1);
    assert.equal(r.tape(), 12, "slot 1 plays with its length");
    assert.equal(r.view().lanes[0].length, 10, "the editor keeps its own (the module's length)");
    r.set(setTuringTable(r.c, r.t, "length", 0, 4));
    assert.equal(r.tape(), 12, "an edit of the editor is not heard");
    r.set(setChoice(r.c, r.t, "follow", 1));
    assert.equal(r.view().takenSettings?.lanes[0].length, 12, "follow on: the page is handed what plays");
  });
}

test("slot settings on a Turing: only the controls it has (no from, to, play, lane loops)", () => {
  let c = addModule(stepped(emptyChain()), "turing", 0);
  const t = c.modules[0].id;
  c = setTuringTable(setKnob(c, t, "length", 12), t, "length", 1, 5);
  const s = settingsOf(c.modules[0]);
  assert.equal(s.length, 12);
  assert.equal(s.lanes[1].length, 5);
  const back = settingsInto(setKnob(c, t, "length", 3), t, s);
  assert.equal(back.modules[0].knobs.find((k) => k.id === "length")?.value, 12);
  assert.deepEqual(back.modules[0].knobs.map((k) => k.id), c.modules[0].knobs.map((k) => k.id), "no knob made");
  const same = settingsInto(c, t, s);
  assert.equal(same.modules[0].knobs, c.modules[0].knobs, "a module as the settings are: its knobs untouched");
});

test("a slot pasted into a Turing or a Sequence takes its loop settings along", () => {
  for (const kind of ["turing", "sequence"] as const) {
    const c = addModule(stepped(emptyChain()), kind, 0);
    const t = c.modules[0].id;
    const settings = settingsOf(c.modules[0]);
    const { tapes } = pasteSlot(c, t, 3, { lanes: [], locks: [], masters: [], edges: null, settings });
    assert.ok(tapes.some((x) => x.op === "slotSettings" && x.slot === 3 && x.settings?.length === settings.length), kind);
  }
});

test("a Sequencer's editor has no follow, cue or slot lengths of its own: its node plays (follow off does not split the editor)", async () => {
  const { sequencerLive } = await import("../../src/modules/sequencer/live.ts");
  const c = addModule(stepped(emptyChain()), "sequencer", 0);
  const tn = sequencerLive(c, 0);
  assert.equal(tn.follow, undefined);
  assert.equal(tn.cue, undefined);
  assert.equal(tn.slotLengths, undefined);
});
