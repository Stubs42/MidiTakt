import { test } from "node:test";
import assert from "node:assert/strict";
import { countSong } from "../scripts/corpus/count.ts";

test("corpus count: a song that plays G forty times counts G once; two songs with G count 2; the separators do not count", () => {
  const t = { uni: {} as Record<string, number>, uniG: new Map<string, number[]>() };
  countSong(t, ["0.0", "7.0", "|", ...new Array(40).fill("7.0")], [1], 3);
  countSong(t, ["7.0"], [], 3);
  assert.equal(t.uni["7.0"], 2);
  assert.equal(t.uni["0.0"], 1);
  assert.equal(t.uni["|"], undefined);
  assert.deepEqual(t.uniG.get("7.0"), [0, 1, 0], "by genre: once for the song's genre");
});
