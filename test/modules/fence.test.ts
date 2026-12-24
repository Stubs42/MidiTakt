import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, renameInput, renameOutput, resolve, setConn, setKnob, upgradeChain } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";
import { MODULE_KINDS } from "../../src/modules/registry.ts";
import { OCTAVE, SEMITONE, fenceNote, fenceNoteRandom, fenceValue, octavesOf } from "../../src/modules/fence/core.ts";
import { setChoice } from "../../src/ui/strip.ts";
import { cfgOf, coupleFence, rangeOf, setFenceSettings, settingsOf } from "../../src/modules/fence/ops.ts";
import { setKnobBits } from "../../src/modules/knobs/ops.ts";

// Fence (after OrangeLine's FENCE): a value kept inside a range, by whole steps; a note by octaves, with a fallback note.

const n = (note: number): number => note * SEMITONE;

test("raw: above high the step comes off as often as it takes, below low it is added; a step wider than the range can leave it outside", () => {
  assert.equal(fenceValue(5000, 1000, 4000, 1000), 4000, "5000 - 1000");
  assert.equal(fenceValue(5500, 1000, 4000, 1000), 3500, "the last step at or under high");
  assert.equal(fenceValue(200, 1000, 4000, 1000), 1200, "the first step at or over low");
  assert.equal(fenceValue(2500, 1000, 4000, 1000), 2500, "inside: as it is");
  assert.equal(fenceValue(4500, 1000, 4000, 1), 4000, "a step of 1 is a clamp");
  assert.equal(fenceValue(3000, 0, 1000, 5000), 3000, "a step wider than the range: down past low (-2000), then up by a step: 3000 again, outside the range (FENCE says so)");
});

test("quantized: a note by octaves, so it keeps its name; the input and the range are notes", () => {
  assert.equal(fenceNote(n(84), n(60), n(71), 0), n(60), "C6 into C4 .. B4: C4");
  assert.equal(fenceNote(n(50), n(60), n(71), 0), n(62), "D3: D4");
  assert.equal(fenceNote(n(64) + 40, n(60), n(71), 0), n(64), "a value between two notes: the nearest note");
  assert.equal(fenceNote(n(65), n(60), n(71), 0), n(65), "inside: as it is");
});

test("quantized, a range narrower than an octave: a note that does not fit goes to the nearest note of the fallback pitch class", () => {
  // C4 .. E4 (60 .. 64): A4 (69) comes down to A3 (57), below the range, and up again to A4: it does not fit, so the fallback G (7) is taken
  const out = fenceNote(n(69), n(60), n(64), 7);
  assert.equal(out % OCTAVE, n(7), "a G");
  assert.ok(out === n(55) || out === n(67), `${out / SEMITONE}`);
  assert.equal(fenceNote(n(62), n(60), n(64), 7), n(62), "a note that fits is not touched by the fallback");
});

test("a Fence: pitch in and out (auto, can be renamed: a bus), step in (auto, keeps its name), changed out; three knobs and the salt; quantized and linked by range to begin with", () => {
  const k = MODULE_KINDS.find((x) => x.type === "fence")!;
  assert.ok(k && k.node && k.renameSlots);
  const m = k.make("fence", 0);
  assert.deepEqual(m.inputs.map((s) => [s.name, s.conn, !!s.keepName]), [["pitch", "auto", false], ["step", "auto", true], ["seed", "none", true]]);
  assert.equal(m.inputs.find((s) => s.name === "seed")?.optional, "randomoct", "the seed is a slot only while random octave is on");
  assert.deepEqual(m.outputs, ["pitch", "changed"]);
  assert.deepEqual(m.knobs.map((x) => [x.id, x.label, x.value, x.format]), [["low", "low", 60, "note"], ["high", "high", 71, "note"], ["step", "fallback", 0, "pc"], ["id", "salt", 0, undefined]]);
  assert.deepEqual(settingsOf(m), { mode: 0, bits: 0, link: 1 });
  let c = addModule(addModule(addModule(emptyChain(), "midi-in", 0), "fence", 1), "midi-out", 2);
  assert.deepEqual(resolve(c, 1, "pitch", "auto"), { module: "midi-in", out: "pitch" }, "in the pitch bus by itself");
  assert.deepEqual(resolve(c, 2, "pitch", "auto"), { module: "fence", out: "pitch" });
  c = renameOutput(renameInput(c, "fence", "pitch", "velocity"), "fence", "pitch", "velocity");
  assert.deepEqual(resolve(c, 1, "pitch", "auto"), { module: "midi-in", out: "velocity" }, "renamed: the velocity bus");
});

test("the settings convert the knobs, so the fence stays where it was; the knobs say what they are", () => {
  let c = addModule(emptyChain(), "fence", 0);
  const m = () => c.modules[0];
  const knob = (id: string) => m().knobs.find((x) => x.id === id)!;
  const range = () => rangeOf(settingsOf(m()), knob("low").value, knob("high").value);
  assert.deepEqual(range(), [n(60), n(71)]);
  c = setFenceSettings(c, "fence", { link: 2 });
  assert.deepEqual([knob("low").label, knob("low").value, knob("high").label, knob("high").value, knob("high").format], ["spread", 6, "center", 66, "note"], "center: C4 .. B4 is F#4 ± 6 (rounded)");
  c = setFenceSettings(c, "fence", { link: 1, mode: 1 });
  assert.deepEqual([knob("low").label, knob("low").format, knob("step").label, knob("step").value], ["low", undefined, "step", 12], "raw 7 bit: values; the fallback becomes a step of an octave (12 * 128)");
  const r7 = range();
  c = setFenceSettings(c, "fence", { bits: 1 });
  assert.deepEqual(range(), r7, "7 to 14 bit: the same range");
  assert.equal(knob("step").value, OCTAVE, "and the same step");
  assert.equal(knob("high").max, 16383);
  assert.equal(cfgOf(settingsOf(m())), 4);
  // a project of before: what the knobs are comes back with it (the hidden choice says)
  const loaded = upgradeChain(JSON.parse(JSON.stringify(c))).modules[0];
  assert.deepEqual([loaded.knobs[1].max, loaded.knobs[2].label, loaded.knobs[2].value], [16383, "step", OCTAVE]);
});

test("link range: a turn of low or high moves the other by as much; it stops at the end of a range", () => {
  let c = addModule(emptyChain(), "fence", 0);
  const val = (id: string) => c.modules[0].knobs.find((x) => x.id === id)!.value;
  const turn = (id: string, v: number): void => {
    c = coupleFence(c, setKnob(c, "fence", id, v), "fence", id);
  };
  turn("low", 62);
  assert.deepEqual([val("low"), val("high")], [62, 73]);
  turn("high", 127);
  assert.deepEqual([val("low"), val("high")], [116, 127], "the width stays");
  turn("high", 200);
  assert.deepEqual([val("low"), val("high")], [116, 127], "the end of the range");
  c = setFenceSettings(c, "fence", { link: 0 });
  turn("low", 0);
  assert.deepEqual([val("low"), val("high")], [0, 127], "none: the other stays");
});

/** Knobs (14 bit: the number as it is) → the Fence; a second Knobs that turns makes, through a Change, the trigger. */
function rig(over: (c: Chain, ids: { value: string; fence: string; change: string; beat: string }) => Chain = (c) => c) {
  let c = addModule(addModule(addModule(addModule(emptyChain(), "knobs", 0), "knobs", 1), "change", 2), "fence", 3);
  const [value, beat, change, fence] = c.modules.map((x) => x.id);
  c = setKnobBits(setKnobBits(c, value, "k1", 14), beat, "k1", 14);
  c = setConn(setConn(c, fence, { slot: "pitch" }, { module: value, out: "knob 1" }), change, { slot: "in" }, { module: beat, out: "knob 1" });
  c = over(c, { value, fence, change, beat });
  const lp = new LivePath();
  let n0 = 0;
  const run = (v: number, triggered = false): { out: number; changed: number } => {
    c = setKnob(c, value, "k1", v);
    if (triggered) c = setKnob(c, beat, "k1", ++n0 * 10);
    lp.frame(liveRouteOf(c)!);
    const vals = lp.liveContext().stream?.record()!;
    const r = { out: vals[`${fence}.pitch`]?.[0] ?? -1, changed: vals[`${fence}.changed`]?.[0] ?? -1 };
    lp.endFrame();
    return r;
  };
  lp.frame(liveRouteOf(c)!);
  lp.endFrame();
  return { run, ids: { value, fence, change, beat } };
}

test("in the live path: notes are fenced; changed pulses when the output changes; with a trigger the input is held between triggers", () => {
  const r = rig();
  assert.equal(r.run(n(84)).out, n(60), "C6 → C4");
  assert.equal(r.run(n(84)).changed, 0, "the same output: no pulse");
  const next = r.run(n(86));
  assert.deepEqual([next.out, next.changed], [n(62), 16383], "a new note: a pulse");
  const held = rig((c, ids) => setConn(c, ids.fence, { slot: "step" }, { module: ids.change, out: "change" }));
  held.run(n(84), true);
  held.run(n(86), true);
  assert.equal(held.run(n(88)).out, n(62), "no trigger: the note of the last one is held");
  assert.equal(held.run(n(88), true).out, n(64), "a trigger: the input now");
});

test("random octave: a note goes to one of the octaves of its name in the range, each as likely; without one in the range the fallback as before", () => {
  // C2 .. B5: four C (36, 48, 60, 72)
  assert.deepEqual(octavesOf(n(0), n(36), n(83)).map((x) => x / SEMITONE), [36, 48, 60, 72]);
  assert.equal(fenceNoteRandom(n(0), n(36), n(83), 0, 0), n(36));
  assert.equal(fenceNoteRandom(n(0), n(36), n(83), 0, 0.99), n(72));
  assert.equal(fenceNoteRandom(n(69), n(60), n(64), 7, 0.5), fenceNote(n(69), n(60), n(64), 7), "no A in C4 .. E4: the fallback");
});

test("random octave in the live path: notes over every octave fill a range at the low end evenly; a seed repeats the octaves; a held note keeps its octave", () => {
  // the range C1 .. B2 (24 .. 47) at the low end: by octaves a note of C3 .. G9 always lands in the upper octave; at random both are as likely
  const r = rig((c, ids) => setChoice(setKnob(setKnob(c, ids.fence, "low", 24), ids.fence, "high", 47), ids.fence, "randomoct", 1));
  const counts = [0, 0];
  for (let i = 0; i < 400; i++) {
    const note = 48 + ((i * 7) % 72);
    const out = r.run(n(note)).out / SEMITONE;
    counts[out < 36 ? 0 : 1]++;
  }
  assert.ok(counts[0] > 140 && counts[1] > 140, `both octaves: ${counts}`);
  const kept = r.run(n(60)).out;
  assert.equal(r.run(n(60)).out, kept, "the same note: the same octave");
  // a seed: the same octaves from every start
  const seeded = () => {
    const s = rig((c, ids) => {
      let x = setChoice(setKnob(setKnob(c, ids.fence, "low", 24), ids.fence, "high", 47), ids.fence, "randomoct", 1);
      x = addModule(x, "knobs", 0);
      const k = x.modules[0].id;
      // (a fixed salt: a new module gets a random one)
      x = setKnob(setKnob(setKnobBits(x, k, "k1", 14), k, "k1", 1234), ids.fence, "id", 500);
      return setConn(x, ids.fence, { slot: "seed" }, { module: k, out: "knob 1" });
    });
    return Array.from({ length: 12 }, (_x, i) => s.run(n(48 + i * 5)).out);
  };
  assert.deepEqual(seeded(), seeded(), "seed 1234 twice: the same octaves");
});

test("the step of a Fence finds the step of a Turing on its left by itself; a Fence saved with a trigger cable keeps it on step", () => {
  let c = addModule(addModule(emptyChain(), "turing", 0), "fence", 1);
  assert.deepEqual(resolve(c, 1, "step", "auto"), { module: "turing", out: "step" });
  const saved = JSON.parse(JSON.stringify(c));
  const f = saved.modules[1];
  f.inputs = f.inputs.map((s: { name: string }) => (s.name === "step" ? { name: "trigger", type: "event", conn: { module: "turing", out: "step" }, keepName: true } : s));
  c = upgradeChain(saved);
  assert.deepEqual(c.modules[1].inputs.find((s) => s.name === "step")?.conn, { module: "turing", out: "step" });
  assert.equal(c.modules[1].inputs.some((s) => s.name === "trigger"), false);
});

test("the link button on the face: a choice set through the module's kind converts the knobs as the menu does; fallback is a number field beside it", () => {
  let c = addModule(emptyChain(), "fence", 0);
  const kind = MODULE_KINDS.find((k) => k.type === "fence")!;
  assert.ok(kind.choiceSet, "the Fence sets its own choices");
  const viaButton = kind.choiceSet!(c, "fence", "link", 2);
  const viaMenu = setFenceSettings(c, "fence", { link: 2 });
  assert.deepEqual(viaButton.modules[0], viaMenu.modules[0], "center: the knobs are converted (spread and center), cfg follows");
  // another choice: as setChoice
  c = kind.choiceSet!(c, "fence", "changed", 1);
  assert.equal(c.modules[0].choices?.find((x) => x.id === "changed")?.value, 1);
  // the face: high and low knobs, then the fallback as a field and the link as a button, all in the slim column
  const layout = addModule(emptyChain(), "fence", 0).modules[0].layout ?? [];
  // (the link belongs to the knobs above it, the fallback stands for itself)
  assert.ok(layout.some((it) => it.button === "link" && it.at[0] === 0 && it.at[1] === 4), "link button under the knobs");
  assert.ok(layout.some((it) => it.value === "step" && it.at[0] === 0 && it.at[1] === 5), "fallback field under it");
  assert.ok(layout.every((it) => it.at[0] + (it.span?.[0] ?? 2) <= 2), "no wider than before");
});
