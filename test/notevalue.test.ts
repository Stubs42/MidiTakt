import { test } from "node:test";
import assert from "node:assert/strict";
import { fractionText, parseFraction, timeText } from "../src/ui/notevalue.ts";

test("a time in 128ths of a whole note is shown as a fraction in its lowest terms", () => {
  assert.equal(fractionText(64), "1/2");
  assert.equal(fractionText(32), "1/4");
  assert.equal(fractionText(16), "1/8");
  assert.equal(fractionText(8), "1/16");
  assert.equal(fractionText(2), "1/64");
  assert.equal(fractionText(1), "1/128");
  assert.equal(fractionText(96), "3/4");
  assert.equal(fractionText(12), "3/32");
  assert.equal(fractionText(128), "1/1", "one bar");
  assert.equal(fractionText(256), "2/1");
  assert.equal(fractionText(160), "5/4");
  assert.equal(fractionText(1024), "8/1", "eight bars");
  assert.equal(fractionText(3), "3/128");
});

test("a typed time is a fraction of a whole note, or a plain number of 128ths", () => {
  assert.equal(parseFraction("1/4"), 32);
  assert.equal(parseFraction("3/8"), 48);
  assert.equal(parseFraction(" 1 / 16 "), 8);
  assert.equal(parseFraction("2/1"), 256);
  assert.equal(parseFraction("1/128"), 1);
  assert.equal(parseFraction("48"), 48, "a plain number is a number of 128ths, as before");
  assert.equal(parseFraction("1/0"), null);
  assert.equal(parseFraction("abc"), null);
  assert.equal(parseFraction(""), null);
  for (const n of [1, 2, 3, 8, 12, 64, 96, 128, 160, 1024]) assert.equal(parseFraction(fractionText(n)), n, `${n} survives a round trip`);
});

test("the length of a Gate with a tempo: units of 1/512 of a quarter note shown as a fraction of a whole note, and typed the same way", () => {
  assert.equal(fractionText(128, 2048), "1/16");
  assert.equal(fractionText(256, 2048), "1/8");
  assert.equal(fractionText(512, 2048), "1/4");
  assert.equal(fractionText(192, 2048), "3/32");
  assert.equal(fractionText(2048, 2048), "1/1");
  assert.equal(parseFraction("1/8", 2048), 256);
  assert.equal(parseFraction("300", 2048), 300, "a plain number is a number of units");
});

test("the slow synced times of the function generator count quarter notes: shown as a fraction of a whole note, 4 units are 1/1, 1024 are 256 bars", () => {
  assert.equal(fractionText(1, 4), "1/4");
  assert.equal(fractionText(2, 4), "1/2");
  assert.equal(fractionText(4, 4), "1/1");
  assert.equal(fractionText(6, 4), "3/2");
  assert.equal(fractionText(1024, 4), "256/1");
  assert.equal(parseFraction("2/1", 4), 8);
});

test("a time on a knob shows its real number always: over its units when that is all, with the fraction in its lowest terms in brackets when it is simpler", () => {
  assert.equal(timeText(17, "/1024"), "17/1024");
  assert.equal(timeText(256, "/1024"), "256 (1/4)");
  assert.equal(timeText(1024, "/1024"), "1024 (1/1)");
  assert.equal(timeText(4, "/128"), "4 (1/32)");
  assert.equal(timeText(3, "/128"), "3/128");
  assert.equal(timeText(48, "/128"), "48 (3/8)");
  assert.equal(timeText(1, "/4"), "1/4");
  assert.equal(timeText(4, "/4"), "4 (1/1)");
  assert.equal(timeText(256, "/2048"), "256 (1/8)", "the Gate: units of 1/2048 of a whole note");
  assert.equal(timeText(17, "/2048"), "17/2048");
  assert.equal(timeText(1024, "/2048"), "1024 (1/2)");
  assert.equal(timeText(0, "/1024"), "0", "0 is 0 (a Slew without slew)");
  assert.equal(parseFraction("256 (1/4)", 1024), 256, "what the field shows is taken back as it is");
});
