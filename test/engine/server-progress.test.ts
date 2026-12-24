// The engine's thread of the server loads the chord corpus of the Progress modules (src/server/enginethread.ts calls loadCorpus; no test starts that thread: it has the real MIDI).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { corpusNow } from "../../src/modules/progress/corpus.ts";
import { loadCorpus } from "../../src/server/threadhost.ts";

test("the server engine loads the corpus used for Progress plans", () => {
  loadCorpus();
  assert.ok(corpusNow()?.major, "Progress has its chord corpus in the engine's thread");
  assert.match(readFileSync(new URL("../../src/server/enginethread.ts", import.meta.url), "utf8"), /^loadCorpus\(\);$/m, "the engine's thread loads it");
});
