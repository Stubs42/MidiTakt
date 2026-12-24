import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../src/platform/live.ts";
import type { LiveRoute } from "../src/platform/live.ts";
import { handleOf } from "../src/engine/stream.ts";
import { legacyRoute } from "./legacy.ts";

const route = (ccs: number[]): LiveRoute => legacyRoute({ outChannel: 2, passNotes: false, inCcs: ccs });

test("the values of a Track are on its stream; a key the next build of the step values has no more reads undefined at once (stage 2a)", () => {
  const p = new LivePath();
  const with74 = route([74]);
  p.handle(with74, [0xb0, 74, 100]);
  p.frame(with74);
  const cc = handleOf("midi-in.cc 74");
  assert.equal((p.liveContext().stream!.read(cc) ?? [])[0] >> 7, 100);
  p.frame(route([]));
  assert.equal(p.liveContext().stream!.read(cc), undefined);
});

test("asking for the context twice in a step gives the same stream, and nothing changes on it", () => {
  const p = new LivePath();
  const r = route([74]);
  p.handle(r, [0xb0, 74, 5]);
  p.frame(r);
  const a = p.liveContext();
  const changes = a.stream!.changes;
  const b = p.liveContext();
  assert.equal(a.stream, b.stream);
  assert.equal(b.stream!.changes, changes);
});
