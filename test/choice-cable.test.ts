import { test } from "node:test";
import assert from "node:assert/strict";
import { addModule, emptyChain, setChoice, upgradeChain } from "../src/ui/strip.ts";
import { liveChoice, setChoiceConn, setChoiceMode } from "../src/ui/chain.ts";
import type { LiveContext } from "../src/platform/live.ts";
import type { Chain } from "../src/modules/types.ts";
import { Stream } from "../src/engine/stream.ts";

// a Math module feeding an Arp: its `order` (10 options) and its `restart` (3 options), and a toggle made of `wrap` (as a two-option choice for the test)
const base = (): Chain => addModule(addModule(emptyChain(), "math", 0), "arp", 1);
const ctxOf = (v: number): LiveContext => ({ stream: Stream.from({ "math.r1": [v] }) }) as unknown as LiveContext;
const wired = (choice: string, mode: number, own: number): Chain => {
  let c = setChoice(base(), "arp", choice, own);
  c = setChoiceConn(c, "arp", choice, { module: "math", out: "r1" });
  return setChoiceMode(c, "arp", choice, mode);
};
const two = (c: Chain): Chain => ({ ...c, modules: c.modules.map((m) => (m.type !== "arp" ? m : { ...m, choices: m.choices!.map((x) => (x.id === "restart" ? { ...x, options: ["off", "on"] } : x)) })) });

test("no cable: the stored option", () => {
  const c = setChoice(base(), "arp", "direction", 4);
  assert.equal(liveChoice(c, 1, "direction", ctxOf(0)), 4);
});

test("a toggle: locked follows the cable (above 0 on); offset flips the own setting while the cable is above 0", () => {
  const locked = two(wired("restart", 0, 0));
  assert.deepEqual([0, 1, 16383].map((v) => liveChoice(locked, 1, "restart", ctxOf(v))), [0, 1, 1]);
  const offset = two(wired("restart", 1, 1));
  assert.deepEqual([0, 1, 16383].map((v) => liveChoice(offset, 1, "restart", ctxOf(v))), [1, 0, 0]);
});

test("a multivalue button: the 7 bit value is the index; locked absolute, offset round the end; above the last option the last", () => {
  const locked = wired("direction", 0, 0);
  assert.equal(liveChoice(locked, 1, "direction", ctxOf(3 * 128)), 3);
  assert.equal(liveChoice(locked, 1, "direction", ctxOf(200 * 128)), 9);
  const offset = wired("direction", 1, 8);
  assert.equal(liveChoice(offset, 1, "direction", ctxOf(3 * 128)), 1);
});

test("a new cable on a choice is in offset; the connection and the mode are kept by the upgrade of a saved chain", () => {
  const c = setChoiceConn(base(), "arp", "direction", { module: "math", out: "r1" });
  assert.equal(c.modules[1].choices!.find((x) => x.id === "direction")!.listMode ?? 1, 1);
  const saved = JSON.parse(JSON.stringify(wired("direction", 0, 2))) as Chain;
  const up = upgradeChain(saved);
  const ch = up.modules[1].choices!.find((x) => x.id === "direction")!;
  assert.deepEqual([ch.conn, ch.listMode], [{ module: "math", out: "r1" }, 0]);
});
