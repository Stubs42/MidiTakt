// User docs: the real pages in docs/user/ — no link to a page or place that is not there, the reference notes of a written module page match the module. What is not
// written yet is listed (todo) until the modules round.
import { test } from "node:test";
import assert from "node:assert/strict";
import { siteProblems, unwrittenModules } from "../../src/docs/site.ts";
import { readPictures, readSources } from "../../src/docs/files.ts";

const sources = readSources();
const pictures = readPictures();

test("the pages link only to pages and places that are there, and the module notes match the modules", () => {
  const problems = siteProblems(sources, pictures).filter((p) => !p.endsWith(": no picture"));
  assert.deepEqual(problems, []);
});

test("every module has a picture (npm run docs:pictures)", () => {
  assert.deepEqual(siteProblems(sources, pictures).filter((p) => p.endsWith(": no picture")), []);
});

test("every module has a written page", { todo: `not yet: ${unwrittenModules(sources).join(", ")}` }, () => {
  assert.deepEqual(unwrittenModules(sources), []);
});
