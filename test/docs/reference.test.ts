// User docs: a module's reference comes from its definition (names, ranges, options); what each does from the page's `## Reference notes`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { referenceHtml, referenceNames, referenceNotes } from "../../src/docs/reference.ts";
import { refAnchor } from "../../src/ui/help.ts";
import { MODULE_KINDS } from "../../src/modules/registry.ts";

test("the names of a module as the app shows them", () => {
  const r = referenceNames("midi-in");
  assert.ok(["gate", "pitch", "clock"].every((n) => r.outputs.includes(n)), r.outputs.join());
  assert.ok(r.controls.includes("device") && r.controls.includes("voices"), r.controls.join());
  assert.deepEqual(r.inputs, []);
});

test("a series is one name with n", () => {
  const r = referenceNames("turing");
  assert.equal(r.outputs.filter((n) => n === "cv n").length, 1);
  assert.ok(!r.outputs.includes("cv 1"));
  assert.ok(r.inputs.includes("sync n") && !r.inputs.includes("sync 2"));
});

test("the anchor of a name: ref- and its slug, a series by its n", () => {
  assert.equal(refAnchor("cv 3"), "ref-cv-n");
  assert.equal(refAnchor("bank msb"), "ref-bank-msb");
  assert.equal(refAnchor("cv n"), "ref-cv-n");
});

test("each row has its anchor; the notes fill the last column", () => {
  const html = referenceHtml("midi-in", new Map([["pitch", "the *key* that is down"]]));
  assert.match(html, /<tr id="ref-out-pitch"><td>pitch<\/td><td>[^<]*<\/td><td>the <em>key<\/em> that is down<\/td><\/tr>/);
});

test("an empty table is left out", () => {
  const html = referenceHtml("text", new Map());
  assert.ok(!html.includes("Input slots"));
  assert.ok(!html.includes("Outputs"));
  assert.ok(html.includes("Controls"), html);
});

test("a knob shows its range and default as the knob shows values; a choice its options", () => {
  const html = referenceHtml("attenuator", new Map());
  assert.match(html, /<tr id="ref-offset"><td>offset<\/td><td>-127 … 127, default 0<\/td>/);
  assert.match(html, /<tr id="ref-mode"><td>mode<\/td><td>unipolar, bipolar<\/td>/);
});

test("the reference notes of a page", () => {
  assert.deepEqual([...referenceNotes("# X\n\n## Reference notes\n- **pitch**: the note\n- **gate**: held\n\n## Other\n- **no**: not a note")], [["pitch", "the note"], ["gate", "held"]]);
});

test("an input, a control and an output of one name have their own anchors", () => {
  assert.equal(refAnchor("pitch", "in"), "ref-in-pitch");
  assert.equal(refAnchor("pitch", "out"), "ref-out-pitch");
  assert.equal(refAnchor("pitch"), "ref-pitch");
  assert.equal(refAnchor("cv 2", "out"), "ref-out-cv-n");
});

test("a sharp is not lost in the anchor: C and C♯ are two rows", () => {
  assert.notEqual(refAnchor("C♯"), refAnchor("C"));
  assert.equal(refAnchor("C♯"), "ref-c-sharp");
  assert.equal(refAnchor("a<=b", "out"), "ref-out-a-le-b");
  assert.notEqual(refAnchor("a<b", "out"), refAnchor("a>b", "out"));
});

test("no module's reference has an anchor twice", () => {
  for (const k of MODULE_KINDS) {
    const ids = [...referenceHtml(k.type, new Map()).matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
    const twice = ids.filter((id, i) => ids.indexOf(id) !== i);
    assert.deepEqual(twice, [], `${k.type}: ${twice.join()}`);
  }
});

test("a note can be for the input or the output of a name; a plain one is for every table", () => {
  const html = referenceHtml("range", new Map([["in pitch", "the note that comes"], ["out pitch", "the note in range"], ["gate", "held"]]));
  assert.match(html, /<tr id="ref-in-pitch"><td>pitch<\/td><td>[^<]*<\/td><td>the note that comes<\/td>/);
  assert.match(html, /<tr id="ref-out-pitch"><td>pitch<\/td><td>[^<]*<\/td><td>the note in range<\/td>/);
  assert.match(html, /<tr id="ref-in-gate"><td>gate<\/td><td>[^<]*<\/td><td>held<\/td>/);
  assert.match(html, /<tr id="ref-out-gate"><td>gate<\/td><td>[^<]*<\/td><td>held<\/td>/);
});

test("two controls of one name are one row with both kinds of values", () => {
  const html = referenceHtml("turing", new Map());
  assert.equal([...html.matchAll(/id="ref-length"/g)].length, 1);
});

test("a button that takes a cable says which value picks which option", async () => {
  const { referenceRows } = await import("../../src/docs/reference.ts");
  const long = referenceRows("gate").controls.find((r) => r.name === "long gates");
  assert.equal(long?.what, "retrigger, prolong, ignore; a cable: 0 retrigger, 1 prolong, 2 ignore");
  const heat = referenceRows("gate").controls.find((r) => r.name === "mode");
  assert.equal(heat?.what, "threshold, heat; a cable: 0 threshold, above 0 heat");
});
