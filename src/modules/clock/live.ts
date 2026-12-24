// clock: the Clock module in the live path: a listener on its device (the clock and the transport come in like the messages of MIDI in) and a node that writes its
// outputs at its place in the strip. Its state is a ClockRuntime, kept by the live path like the state of any module.

import { liveChoice, liveKnob } from "../../ui/chain.ts";
import type { LiveNode } from "../../platform/live.ts";
import { SIGNAL_MAX } from "../../platform/signal.ts";
import type { Chain } from "../types.ts";
import { BPM_MAX, ClockRuntime } from "./runtime.ts";
import type { ClockListener } from "./runtime.ts";

/** (one factory for every route: two routes of the same chain are equal) */
const makeRuntime = (): ClockRuntime => new ClockRuntime();

/** What the Clock at `at` listens to: the system messages of its device (channel 0); no device: the clock of its own, at the tempo of the knob. */
export function clockListener(c: Chain, at: number): ClockListener {
  const m = c.modules[at];
  const device = m.device ?? "";
  return {
    id: m.id,
    device,
    channel: 0,
    internal: device === "",
    // a device clock that ticks is NOT taken as running until its start (or continue) has been seen: a sequencer that is stopped may still send clock, and a page that is loaded must not
    // start a sequence by itself (the notes of a reload). (The switch stays for the development: `true` takes a ticking clock as running when the start was missed by a reload.)
    assume: false,
    make: makeRuntime,
  };
}

/** The Clock at its place in the strip: the ticks and the transport of this pass, whether it runs, the tempo and the position. */
export function clockNode(c: Chain, at: number): LiveNode {
  const l = clockListener(c, at);
  return {
    id: l.id,
    events: ["clock", "start", "stop", "continue"],
    eval: (ctx, write, _localOnly, timed) => {
      const rt = ctx.runtime?.(l.id, l.make) as ClockRuntime | undefined;
      if (!rt) return;
      const now = ctx.now ?? 0;
      rt.internal = l.internal;
      rt.at(now);
      // the run button takes a cable; the timer makes the ticks of the internal clock (a device clock makes none by itself)
      if (l.internal) rt.transport(liveChoice(c, at, "play", ctx) === 1);
      if (timed) rt.timer(now, l.internal, liveKnob(c, at, "tempo", ctx), ctx.stepBefore);
      const ev = rt.events();
      write("clock", ev.clock);
      write("start", ev.start);
      write("stop", ev.stop);
      write("continue", ev.cont);
      write("running", [rt.running(l.internal, now) ? SIGNAL_MAX : 0]);
      write("bpm", [Math.round((Math.min(BPM_MAX, rt.bpm) * SIGNAL_MAX) / BPM_MAX)]);
      write("position", [rt.position(l.internal)]);
    },
  };
}
