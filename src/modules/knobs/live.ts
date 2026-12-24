// knobs: the value of one of its knobs (with what is connected to it), for a CC row of MIDI out or any input that takes a value.

import { liveKnob, wiringOf } from "../../ui/chain.ts";
import type { LiveNode, StageRuntime } from "../../platform/live.ts";
import { SIGNAL_MAX, from7 } from "../../platform/signal.ts";
import type { Chain, InSlot, Module } from "../types.ts";

/** What the module keeps: for each click button whether it was on at the evaluation before, to send one pulse when it goes on. */
export class KnobsRuntime implements StageRuntime {
  wasOn = new Map<string, boolean>();
  /** a toggle button with a cable: its state, flipped by each rise of the cable, and the state of its own value at the evaluation before (a click sets the state) */
  toggled = new Map<string, { on: boolean; own: boolean }>();
  up(): void {
    this.wasOn.clear();
    this.toggled.clear();
  }
  /** what the page shows: the state of each toggle with a cable, by knob id (the button blinks with the events that flip it) */
  view(): KnobsView {
    return { toggles: Object.fromEntries([...this.toggled].map(([id, t]) => [id, t.on])) };
  }
}

export interface KnobsView {
  toggles: Record<string, boolean>;
}

/**
 * An output of a Knobs module: the value of its knob with the cable on it worked in; in 14 bit as it is, in 7 bit times 128. A knob drawn as a click button sends the top of its
 * range for one evaluation when it goes on (its value, or what a cable makes of it, comes into the upper half of the range), else the bottom: one press is one event.
 */
export function knobsNode(c: Chain, at: number): LiveNode {
  const m = c.modules[at];
  return {
    id: m.id,
    eval: (ctx, write) => {
      const cabled = (id: string): boolean => (wiringOf(c).knob(at, id)?.cable ?? null) !== null;
      const rt = m.knobs.some((k) => k.button?.mode === "click" || (k.button?.mode === "toggle" && cabled(k.id))) ? ctx.runtime?.(m.id, () => new KnobsRuntime()) : undefined;
      for (const k of m.knobs) {
        let value = Math.round(liveKnob(c, at, k.id, ctx));
        if (k.button?.mode === "toggle" && rt && cabled(k.id)) {
          // a toggle with a cable flips on each rise of it (an event toggles it); a click on it (its own value) sets the state
          const mid = (k.min + k.max) / 2;
          const own = k.value >= mid;
          // (the cable alone, on the bottom of the range: the knob's own value is the state)
          const high = liveKnob(c, at, k.id, ctx, k.min) >= mid;
          const rose = high && !(rt.wasOn.get(k.id) ?? false);
          rt.wasOn.set(k.id, high);
          const was = rt.toggled.get(k.id);
          const on = was === undefined || was.own !== own ? own !== rose : rose ? !was.on : was.on;
          rt.toggled.set(k.id, { on, own });
          value = on ? k.max : k.min;
        } else if (k.button?.mode === "click") {
          const on = value >= (k.min + k.max) / 2;
          const pulse = on && !(rt?.wasOn.get(k.id) ?? false);
          rt?.wasOn.set(k.id, on);
          value = pulse ? k.max : k.min;
        }
        write(k.label, [k.bits14 ? Math.max(0, Math.min(SIGNAL_MAX, value)) : from7(Math.max(0, Math.min(127, value)))]);
      }
    },
  };
}


