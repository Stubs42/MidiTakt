// The published names of each Track, worked out by one shared function (small edits, task 1): the page and the project store use the same.
import { test } from "node:test";
import assert from "node:assert/strict";
import { withDerived } from "../src/ui/publishing.ts";
import { makeTrack, publisher } from "./published.ts";

test("a Track sees what the Tracks above it publish, with their types", () => {
  const [a, b] = withDerived([publisher("A", 10), makeTrack("B", "math")]);
  assert.deepEqual(b.published, ["x"]);
  assert.equal(b.publishedTypes?.["x"], "value");
  assert.deepEqual(a.published, []);
  assert.equal(b.laterPublished, undefined);
});

test("a lower Track's names reach an upper one as laterPublished", () => {
  const [a, b] = withDerived([makeTrack("A", "math"), publisher("B", 10)]);
  assert.deepEqual(Object.keys(a.laterPublished ?? {}), ["x"]);
  assert.equal(b.laterPublished, undefined);
  assert.deepEqual(a.published, []);
});

test("a chain whose derived fields do not change is the same object", () => {
  const once = withDerived([publisher("A", 10), makeTrack("B", "math"), makeTrack("C", "math")]);
  const twice = withDerived(once);
  assert.ok(twice.every((c, i) => c === once[i]));
});
