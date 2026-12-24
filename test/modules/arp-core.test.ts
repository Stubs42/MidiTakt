import { test } from "node:test";
import assert from "node:assert/strict";
import { arpNote, baseList, cycleLength, traversal, userStepsUsed, type ArpSettings, type Held } from "../../src/modules/arp/core.ts";

const chord = (...pitches: number[]): Held[] => pitches.map((pitch, i) => ({ pitch, velocity: 100 + i }));
const settings = (over: Partial<ArpSettings> = {}): ArpSettings => ({ direction: 0, wrap: 0, octaves: 0, steps: 0, order: [1, 2, 3, 4, 5, 6, 7, 8, ...new Array(8).fill(0)], stepOctaves: new Array(16).fill(0), ...over });
/** the pitches of `n` steps from step 0 (null: a rest) */
const play = (held: Held[], n: number, s: ArpSettings, rand?: (pos: number) => number): (number | null)[] => Array.from({ length: n }, (_x, pos) => arpNote(held, pos, s, rand)?.pitch ?? null);

test("the directions order the held notes: up, down, as played; the velocity belongs to its note", () => {
  const held = chord(64, 60, 67); // played E C G
  assert.deepEqual(baseList(held, 0).map((h) => h.pitch), [60, 64, 67]);
  assert.deepEqual(baseList(held, 1).map((h) => h.pitch), [67, 64, 60]);
  assert.deepEqual(baseList(held, 4).map((h) => h.pitch), [64, 60, 67]);
  assert.deepEqual(play(held, 6, settings()), [60, 64, 67, 60, 64, 67]);
  assert.deepEqual(play(held, 6, settings({ direction: 1 })), [67, 64, 60, 67, 64, 60]);
  assert.deepEqual(play(held, 3, settings({ direction: 4 })), [64, 60, 67]);
  assert.equal(arpNote(held, 0, settings({ direction: 4 }))!.velocity, 100, "the first key that was played has its own velocity");
  assert.equal(arpNote(held, 1, settings({ direction: 4 }))!.velocity, 101);
});

test("a pendulum goes up and down: with the first and last note once or twice", () => {
  const held = chord(60, 64, 67);
  assert.deepEqual(traversal(3, 2, []), [0, 1, 2, 1]);
  assert.deepEqual(traversal(3, 3, []), [0, 1, 2, 2, 1, 0]);
  assert.deepEqual(play(held, 8, settings({ direction: 2 })), [60, 64, 67, 64, 60, 64, 67, 64]);
  assert.deepEqual(play(held, 6, settings({ direction: 3 })), [60, 64, 67, 67, 64, 60]);
  // one or two notes have no inner notes to go back over
  assert.deepEqual(traversal(1, 2, []), [0]);
  assert.deepEqual(traversal(2, 2, []), [0, 1]);
});

test("the octaves make copies of the chord, a virtual chord the order plays over; auto is as long as it", () => {
  const held = chord(60, 64, 67);
  assert.deepEqual(play(held, 6, settings({ octaves: 0 })), [60, 64, 67, 60, 64, 67], "0: the chord as played");
  // +1: the chord and a copy an octave higher: C4 E4 G4 C5 E5 G5, twice as long
  assert.deepEqual(play(held, 7, settings({ octaves: 1 })), [60, 64, 67, 72, 76, 79, 60]);
  assert.equal(cycleLength(3, settings({ octaves: 1 })), 6);
  // -1: a copy an octave lower: from C3 up
  assert.deepEqual(play(held, 6, settings({ octaves: -1 })), [48, 52, 55, 60, 64, 67]);
  // +2: three octaves
  assert.equal(cycleLength(3, settings({ octaves: 2 })), 9);
  // the order works on all of it: down from the top, a pendulum over the whole range
  assert.deepEqual(play(held, 6, settings({ octaves: 1, direction: 1 })), [79, 76, 72, 67, 64, 60]);
  assert.deepEqual(play(held, 10, settings({ octaves: 1, direction: 2 })), [60, 64, 67, 72, 76, 79, 76, 72, 67, 64]);
  assert.equal(cycleLength(3, settings({ octaves: 1, direction: 2 })), 10);
  // as played: the played order in every copy, the lowest copy first
  assert.deepEqual(play(chord(64, 60, 67), 6, settings({ octaves: 1, direction: 4 })), [64, 60, 67, 76, 72, 79]);
  // a chord wider than an octave: the copies interleave, up is up
  assert.deepEqual(play(chord(60, 76), 4, settings({ octaves: 1 })), [60, 72, 76, 88]);
  // four at most
  assert.equal(cycleLength(3, settings({ octaves: 12 })), 15);
  // a pitch never leaves 0..127: it goes back by whole octaves
  assert.equal(arpNote(chord(120), 1, settings({ octaves: 1 }))!.pitch, 120, "132 comes back to 120");
});

test("a cycle with a length of its own: the same length whatever the chord; more notes than steps: the first notes; fewer: wrapped around by the step number", () => {
  const s = settings({ steps: 8 });
  assert.deepEqual(play(chord(60, 64, 67), 8, s), [60, 64, 67, 60, 64, 67, 60, 64]);
  // another chord takes over at once, the position goes on
  assert.deepEqual(play(chord(62, 65), 8, s), [62, 65, 62, 65, 62, 65, 62, 65]);
  // the cycle starts again after N steps
  assert.deepEqual([8, 9, 10].map((pos) => arpNote(chord(60, 64, 67), pos, s)!.pitch), [60, 64, 67]);
  // more notes than steps are ignored
  assert.deepEqual(play(chord(60, 62, 64, 65, 67), 8, settings({ steps: 4 })), [60, 62, 64, 65, 60, 62, 64, 65]);
});

test("the notes that went round: in the same octave, an octave up or down for every round", () => {
  const held = chord(60, 64);
  assert.deepEqual(play(held, 6, settings({ steps: 6, wrap: 0 })), [60, 64, 60, 64, 60, 64]);
  assert.deepEqual(play(held, 6, settings({ steps: 6, wrap: 1 })), [60, 64, 72, 76, 84, 88]);
  assert.deepEqual(play(held, 6, settings({ steps: 6, wrap: 2 })), [60, 64, 48, 52, 36, 40]);
  // a length of its own works on the virtual chord: shorter, it starts again; longer, the notes go round as wrap says
  assert.deepEqual(play(held, 6, settings({ steps: 3, octaves: 1 })), [60, 64, 72, 60, 64, 72]);
  assert.deepEqual(play(held, 6, settings({ steps: 6, octaves: 1, wrap: 1 })), [60, 64, 72, 76, 72, 76]);
});

test("the user's order: the number of the note and the octave for each step, 0 is a rest; a number above the number of notes goes round by modulo", () => {
  const held = chord(60, 64, 67);
  const order = [1, 3, 0, 2, 2, 0, 0, 0, ...new Array(8).fill(0)];
  // the order is as long as its last note number: 5 steps; with the length auto the cycle is as long as the chord (3 notes: the first 3 steps)
  assert.deepEqual(traversal(3, 6, order), [0, 2, null, 1, 1]);
  assert.deepEqual(play(held, 7, settings({ direction: 6, order })), [60, 67, null, 60, 67, null, 60]);
  assert.equal(cycleLength(3, settings({ direction: 6, order })), 3);
  // more notes than the order has steps: it goes round
  assert.deepEqual(play(chord(60, 64, 67, 71, 74, 77, 79), 7, settings({ direction: 6, order: [1, 2, ...new Array(14).fill(0)] })), [60, 64, 60, 64, 60, 64, 60]);
  // a fixed cycle of 7 steps: the order goes round robin
  assert.deepEqual(play(held, 7, settings({ direction: 6, order, steps: 7 })), [60, 67, null, 64, 64, 60, 67]);
  // note number 4 of a chord of 3 is the first note again (modulo), 5 the second, 6 the third
  const high = [1, 4, 5, 6, ...new Array(12).fill(0)];
  assert.deepEqual(play(held, 4, settings({ direction: 6, order: high, steps: 4 })), [60, 60, 64, 67]);
  // the octave of each step: the note an octave up or two down (the same note twice in different octaves)
  const stepOctaves = [0, 1, -2, 3, ...new Array(12).fill(0)];
  assert.deepEqual(play(held, 4, settings({ direction: 6, order: [1, 1, 2, 3, ...new Array(12).fill(0)], stepOctaves, steps: 4 })), [60, 72, 40, 103]);
  // the octave of a step belongs to the user's order only
  assert.deepEqual(play(held, 3, settings({ direction: 0, stepOctaves })), [60, 64, 67]);
  // the octaves knob does not apply to the user's order (its steps have octaves of their own)
  assert.deepEqual(play(held, 4, settings({ direction: 6, order: [1, 3, ...new Array(14).fill(0)], octaves: 2, steps: 2 })), [60, 67, 60, 67]);
});

test("the random direction is the draw of the step: the same draws give the same notes", () => {
  const held = chord(60, 64, 67);
  const draws = [0.1, 0.5, 0.9, 0.34, 0.67];
  assert.deepEqual(play(held, 5, settings({ direction: 5 }), (pos) => draws[pos]), [60, 64, 67, 64, 67]);
});

test("the steps of the user's order a cycle uses: the first as many as its length (auto: the number of notes), all of them when it goes round", () => {
  const order = [1, 2, 0, 3, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  assert.equal(userStepsUsed(order, 0, 4), 4);
  assert.equal(userStepsUsed(order, 0, 7), 5);
  assert.equal(userStepsUsed(order, 3, 7), 3);
  assert.equal(userStepsUsed(order, 5, 2), 5);
  assert.equal(userStepsUsed(order, 12, 2), 5);
  assert.equal(userStepsUsed(new Array(16).fill(0), 0, 4), 0);
});

test("note numbers above 8 are the note within 8 (the user's order has notes 1 to 8)", () => {
  assert.deepEqual(traversal(3, 6, [9, 10, 16, ...new Array(13).fill(0)]), [0, 1, 7]);
  assert.deepEqual(play(chord(60, 64, 67), 3, settings({ direction: 6, order: [9, 10, 11, ...new Array(13).fill(0)], steps: 3 })), [60, 64, 67]);
});

test("the order's note numbers are kept in 1 to 8", async () => {
  const { setArpTable } = await import("../../src/modules/arp/ops.ts");
  const { addModule, emptyChain } = await import("../../src/ui/strip.ts");
  const c = setArpTable(addModule(emptyChain(), "arp", 0), "arp", "order", 0, 12);
  assert.equal(c.modules[0].tables!.order[0], 8);
});
