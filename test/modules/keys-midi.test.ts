// Keys played into MIDI out: whatever order three or four keys go down and up in, every note that starts ends (a note hung after a chord of three fingers).
import { test } from "node:test";
import assert from "node:assert/strict";
import { LivePath } from "../../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf } from "../../src/ui/strip.ts";
import { setKey } from "../../src/modules/keys/ops.ts";
import type { Chain } from "../../src/ui/strip.ts";

function build() {
  let c: Chain = { ...addModule(addModule(emptyChain(), "keys", 0), "midi-out", 1), track: "T" };
  let t = 0;
  const live = new LivePath(() => t);
  live.restart(liveRouteOf(c)!);
  const sounding = new Map<number, number>();
  const take = (ms: number[][]): void => {
    for (const m of ms) {
      const kind = m[0] & 0xf0;
      if (kind === 0x90 && m[2] > 0) sounding.set(m[1], (sounding.get(m[1]) ?? 0) + 1);
      else if (kind === 0x80 || (kind === 0x90 && m[2] === 0)) sounding.set(m[1], Math.max(0, (sounding.get(m[1]) ?? 0) - 1));
    }
  };
  function frame(): void { t += 10; take(live.tick(liveRouteOf(c)!, t)); live.endFrame(); }
  const key = (n: number, vel: number, frames = 2): void => { c = setKey(c, "keys", "held", n, vel); for (let i = 0; i < frames; i++) frame(); };
  // (the first frames after the start play nothing yet)
  for (let i = 0; i < 5; i++) frame();
  const hanging = (): number[] => [...sounding].filter(([, k]) => k > 0).map(([n]) => n);
  return { key, frame, hanging, sounding };
}

const perms = <T>(xs: T[]): T[][] => (xs.length <= 1 ? [xs] : xs.flatMap((x, i) => perms([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p])));

for (const notes of [[60, 64, 67], [60, 62, 64, 67]]) {
  test(`keys into MIDI out: ${notes.length} keys down and up in every order, no note is left hanging`, () => {
    for (const down of perms(notes)) {
      for (const up of perms(notes)) {
        const k = build();
        for (const n of down) k.key(n, 100);
        assert.deepEqual(k.hanging().sort(), [...notes].sort(), "all the keys sound");
        for (const n of up) k.key(n, 0);
        for (let i = 0; i < 5; i++) k.frame();
        assert.deepEqual(k.hanging(), [], `down ${down.join(" ")} · up ${up.join(" ")}: ${JSON.stringify([...k.sounding])}`);
      }
    }
  });
}

test("keys into MIDI out: keys that change in the same frame (quick fingers) leave no note hanging", () => {
  for (const down of perms([60, 64, 67, 71])) {
    for (const up of perms([60, 64, 67, 71])) {
      for (const gaps of [[0, 0, 0, 1], [1, 0, 1, 0], [0, 1, 0, 0]]) {
        const k = build();
        down.forEach((n, i) => k.key(n, 100, gaps[i]));
        up.forEach((n, i) => k.key(n, 0, gaps[i]));
        for (let i = 0; i < 5; i++) k.frame();
        assert.deepEqual(k.hanging(), [], `down ${down.join(" ")} · up ${up.join(" ")} · frames ${gaps.join("")}`);
      }
    }
  }
});

test("keys into MIDI out: wild playing (random keys down and up, slides, several in one frame) never leaves a note hanging, and what sounds is what is down", () => {
  let seed = 7;
  const rnd = (n: number): number => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed % n;
  };
  for (let round = 0; round < 40; round++) {
    const k = build();
    const down = new Set<number>();
    for (let step = 0; step < 300; step++) {
      const n = 48 + rnd(12);
      const slide = rnd(4) === 0 && down.size > 0;
      if (slide) {
        // a finger slides from a key it holds onto another one, in the same frame
        const from = [...down][rnd(down.size)];
        down.delete(from);
        k.key(from, 0, 0);
        if (!down.has(n)) { down.add(n); k.key(n, 100, rnd(2)); }
      } else if (down.has(n)) { down.delete(n); k.key(n, 0, rnd(2)); }
      else if (down.size < 8) { down.add(n); k.key(n, 100, rnd(2)); }
    }
    k.frame();
    k.frame();
    assert.deepEqual(k.hanging().sort(), [...down].sort(), `round ${round}: what sounds is what is down`);
    for (const n of [...down]) k.key(n, 0, rnd(2));
    for (let i = 0; i < 5; i++) k.frame();
    assert.deepEqual(k.hanging(), [], `round ${round}: nothing hangs`);
  }
});
