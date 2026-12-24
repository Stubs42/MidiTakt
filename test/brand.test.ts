import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { APP_NAME, fileFormat, isFormat, migrateKeys } from "../src/brand.ts";
import { serverProjectFile, takeOldProject } from "../src/server/projectfile.ts";
import { parseProject, PROJECT_FORMAT } from "../src/ui/project.ts";

test("the name is MidiTakt and new files are written with it", () => {
  assert.equal(APP_NAME, "MidiTakt");
  assert.equal(fileFormat("rack"), "miditakt-rack");
  assert.equal(PROJECT_FORMAT, "miditakt-rack");
});

test("a file of the old name is still read", () => {
  assert.ok(isFormat("miditakt-rack", "rack"));
  assert.ok(isFormat("berlin-rack", "rack"));
  assert.ok(!isFormat("other-rack", "rack"));
  assert.ok(!isFormat("berlin-strip", "rack"));
  assert.equal(typeof parseProject(JSON.stringify({ format: "berlin-rack", version: 1, strips: [] })), "object");
});

test("the server keeps its project in ~/.miditakt unless an env names one", () => {
  assert.equal(serverProjectFile({}, "/h"), join("/h", ".miditakt", "server-project.json"));
  assert.equal(serverProjectFile({ MIDITAKT_PROJECT: "/x.json" }, "/h"), "/x.json");
  assert.equal(serverProjectFile({ BERLIN_PROJECT: "/y.json" }, "/h"), "/y.json");
});

test("the project of ~/.berlin is copied once, the old file left as it is", () => {
  const home = mkdtempSync(join(tmpdir(), "brand-"));
  mkdirSync(join(home, ".berlin"));
  const old = join(home, ".berlin", "server-project.json");
  writeFileSync(old, "OLD");
  const file = serverProjectFile({}, home);
  assert.equal(takeOldProject(file, home), true);
  assert.equal(readFileSync(file, "utf8"), "OLD");
  assert.equal(readFileSync(old, "utf8"), "OLD");
  writeFileSync(file, "NEW");
  assert.equal(takeOldProject(file, home), false);
  assert.equal(readFileSync(file, "utf8"), "NEW");
});

test("no old project: nothing is made", () => {
  const home = mkdtempSync(join(tmpdir(), "brand-"));
  const file = serverProjectFile({}, home);
  assert.equal(takeOldProject(file, home), false);
  assert.equal(existsSync(file), false);
});

test("the browser keys of the old name are copied once, never over a new one", () => {
  const m = new Map<string, string>([["berlin.view", "a"], ["berlin.zoom", "2"], ["miditakt.zoom", "3"], ["other", "x"]]);
  const s = { get length() { return m.size; }, key: (i: number) => [...m.keys()][i] ?? null, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } };
  migrateKeys(s);
  assert.equal(m.get("miditakt.view"), "a");
  assert.equal(m.get("miditakt.zoom"), "3");
  assert.equal(m.get("berlin.view"), "a");
  assert.equal(m.has("miditakt.other"), false);
});
