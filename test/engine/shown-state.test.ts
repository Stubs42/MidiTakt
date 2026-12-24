// PASSES step 6: what the page shows is built only where something ran. A Track where no module ran keeps its last state (the
// same object, so the comparison stops there); in a Track that ran, only the modules that ran are asked for their view again; nothing ran, nothing is built.

import { test } from "node:test";
import assert from "node:assert/strict";
import { Engine } from "../../src/engine/engine.ts";
import { ShownState } from "../../src/engine/shown.ts";
import type { TrackState } from "../../src/engine/protocol.ts";
import type { ClockView } from "../../src/modules/clock/runtime.ts";
import { addModule, emptyChain, setChoice, setConn, setKnob } from "../../src/ui/strip.ts";
import type { Chain } from "../../src/ui/strip.ts";

/** An engine on a fake clock whose wake-ups run at their moments, with the 10 ms check (as the host runs it). */
function rig() {
  let now = 0;
  const wakeups: { at: number; run: () => void; off: boolean }[] = [];
  const engine = new Engine({ sendTo: () => true }, { sent() {}, received() {}, learned() {}, error: (_t, text) => assert.fail(text), clock() {} }, () => now,
    (run, delayMs) => { const w = { at: now + Math.max(0, delayMs), run, off: false }; wakeups.push(w); return () => { w.off = true; }; });
  const wakeTo = (until: number): void => {
    for (;;) {
      let next: (typeof wakeups)[number] | undefined;
      for (const w of wakeups) if (!w.off && w.at <= until && (!next || w.at < next.at)) next = w;
      if (!next) break;
      next.off = true;
      now = Math.max(now, next.at);
      next.run();
    }
    now = Math.max(now, until);
  };
  /** time goes on to `to`: the wake-ups at their moments, the check every 10 ms */
  const run = (to: number): void => {
    for (let t = Math.floor(now) + 1; t <= to; t++) {
      wakeTo(t);
      if (t % 10 === 0) engine.tick(t);
    }
  };
  return { engine, run, now: () => now };
}

const internal = (c: Chain): Chain => ({ ...c, modules: c.modules.map((m) => (m.type === "clock" ? { ...m, device: "" } : m)) });

/** Track A: an internal Clock that plays, a Random it steps, and a Math nothing reaches. */
function playing(play = 1): Chain {
  let c = internal(addModule(addModule(addModule({ ...emptyChain(), track: "A" }, "clock", 0), "random", 1), "math", 2));
  c = setChoice(setKnob(c, "clock", "tempo", 120), "clock", "play", play);
  return setConn(c, "random", { slot: "step" }, { module: "clock", out: "clock" });
}

/** Track B: a stopped internal Clock and a Turing (quiet). */
function quiet(): Chain {
  const c = internal(addModule(addModule({ ...emptyChain(), track: "B" }, "clock", 0), "turing", 1));
  return setChoice(c, "clock", "run", 0);
}

const chainsOf = (...cs: Chain[]): Map<string, Chain> => new Map(cs.map((c) => [c.track!, c]));

function start(...cs: Chain[]) {
  const r = rig();
  r.engine.setTracks(cs.map((c) => ({ id: c.track!, chain: c })));
  const chains = chainsOf(...cs);
  const shown = new ShownState(r.engine);
  return { ...r, chains, shown, build: () => shown.build(chains) };
}

test("a quiet engine builds nothing after the first build", () => {
  const s = start(playing(0), quiet());
  s.run(200);
  assert.ok(s.build(), "a first state");
  const views = s.shown.stats.views;
  for (let t = 233; t <= 1200; t += 33) {
    s.run(t);
    assert.equal(s.build(), undefined, `nothing at ${t}`);
  }
  assert.equal(s.shown.stats.views, views);
});

test("a pass that runs one Track rebuilds only that Track", () => {
  const s = start(playing(), quiet());
  s.run(100);
  const first = s.build()!;
  s.run(400);
  const next = s.build()!;
  assert.ok(next, "a state");
  assert.equal(next.B, first.B, "B kept");
  assert.notEqual(next.A, first.A, "A rebuilt");
});

test("a module that did not run keeps its view object", () => {
  const s = start(playing(), quiet());
  s.run(100);
  const first = s.build()!;
  s.run(400);
  const next = s.build()!;
  assert.equal(next.A.views.math, first.A.views.math, "the Math kept");
  assert.notDeepEqual(next.A.views.random, first.A.views.random, "the Random changed");
});

test("touch rebuilds the Track whole", () => {
  const s = start(playing(0), quiet());
  s.run(200);
  const first = s.build()!;
  s.run(300);
  assert.equal(s.build(), undefined);
  let views = s.shown.stats.views;
  s.shown.touch("B");
  const next = s.build()!;
  assert.ok(next, "a state");
  assert.notEqual(next.B, first.B);
  assert.equal(next.A, first.A);
  assert.equal(s.shown.stats.views - views, s.chains.get("B")!.modules.length);
  views = s.shown.stats.views;
  s.shown.touch();
  const all = s.build()!;
  assert.notEqual(all.A, next.A);
  assert.notEqual(all.B, next.B);
  assert.equal(s.shown.stats.views - views, s.chains.get("A")!.modules.length + s.chains.get("B")!.modules.length);
});

test("a device clock's ticks reach its view", () => {
  const c = { ...addModule({ ...emptyChain(), track: "D" }, "clock", 0), modules: addModule({ ...emptyChain(), track: "D" }, "clock", 0).modules.map((m) => ({ ...m, device: "DEV" })) };
  const s = start(c);
  s.run(20);
  s.build();
  s.engine.midi([0xfa], 21, "DEV");
  let sent = 0;
  for (let batch = 1; batch <= 4; batch++) {
    for (let k = 0; k < 6; k++) s.engine.midi([0xf8], 21 + batch * 100 + k * 20, "DEV");
    sent += 6;
    s.run(21 + batch * 100 + 120);
    const st = s.build();
    const view = (st ?? {}).D?.views.clock as ClockView | undefined;
    assert.equal(view?.ticks, sent, `batch ${batch}`);
  }
});

test("the incremental build equals a full build", () => {
  const s = start(playing(), quiet());
  const full = new ShownState(s.engine);
  let last: Record<string, TrackState> | undefined;
  for (let t = 33; t <= 2000; t += 33) {
    s.run(t);
    last = s.build() ?? last;
    full.touch();
    assert.equal(JSON.stringify(last), JSON.stringify(full.build(s.chains)), `at ${t}`);
  }
  assert.ok(s.shown.stats.views < full.stats.views, `${s.shown.stats.views} views against ${full.stats.views}`);
});
