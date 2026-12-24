// turing: its settings for the live path (the lanes themselves are kept and stepped by its runtime, see LoopRuntime in loops.ts).

import { numberedSlotIds } from "../slots.ts";
import { liveChoice, liveKnob, liveSlot } from "../../ui/chain.ts";
import { triggerOf } from "../trigger.ts";
import type { LiveContext } from "../../platform/live.ts";
import type { LiveTuring } from "./loops.ts";
import { ticksOf } from "../../platform/signal.ts";
import type { Chain, Module } from "../types.ts";
import { LANES_MAX, VALUE_MAX } from "./core.ts";
import { lanePlaces, snapStep } from "./ops.ts";
import { cueStepsOf } from "../slotcue.ts";
import { settingsOf } from "../sequencer/slotsettings.ts";

export function turingLive(c: Chain, at: number): LiveTuring {
  const m = c.modules[at];
  const laneIds = numberedSlotIds(m, "in");
  const lanes = laneIds.length;
  const table = (id: string, def: number): number[] => Array.from({ length: LANES_MAX }, (_, i) => m.tables?.[id]?.[i] ?? def);
  const knob = (id: string) => (ctx: LiveContext): number => liveKnob(c, at, id, ctx);
  return {
    id: m.id,
    lanes,
    laneIds,
    // which lane stands at which place of `all` and of each group; a module that plays its lanes with its own head (a Sequencer) puts out its groups itself
    ...(m.laneSlots?.gated ? {} : lanePlaces(m)),
    // what a lane with `snap` puts out
    snapSteps: table("fmt", 0).slice(0, lanes).map((fmt, i) => snapStep(fmt, table("snap", 0)[i])),
    // the step in sixteenth notes (in 32nd notes the knob counts halves)
    // the module steps on every div-th event of `step`
    div: (ctx) => Math.max(1, Math.min(128, Math.round(knob("div")(ctx)))),
    // the knob is the lock: 100 % nothing is replaced, 0 % every step
    mutate: (ctx) => 1 - knob("lock")(ctx) / 127,
    balance: (ctx) => knob("balance")(ctx) / 127,
    // a step that reads the input waits this long (ms) after its tick
    delay: (ctx) => Math.max(0, knob("delay")(ctx)),
    // the range of the random values of each lane
    low: table("low", 0).slice(0, lanes),
    high: table("high", 16383).slice(0, lanes),
    // a lane set to 0 (main) follows the length knob of the module
    length: (ctx) => table("length", 0).slice(0, lanes).map((v) => (v > 0 ? v : Math.max(1, Math.round(knob("length")(ctx))))),
    locked: table("lock", 0).slice(0, lanes).map((v) => v > 0),
    gated: table("gated", 0).slice(0, lanes).map((v) => v > 0),
    edit: table("edit", 1).slice(0, lanes).map((v) => v > 0),
    // the source button takes a cable
    extOn: (ctx: LiveContext) => liveChoice(c, at, "source", ctx) === 1,
    // the external source of each lane as a 14 bit value (null: the slot is not connected)
    ext: (ctx) =>
      laneIds.map((id) => {
        const v = liveSlot(c, at, `in ${id}`, ctx);
        return v === null || v.length === 0 ? null : Math.max(0, Math.min(VALUE_MAX, Math.round(v[0])));
      }),
    resetOn: triggerOf(c, at, "reset"),
    // the number on `pos` (null: not connected; undefined: connected, nothing on it) and the rise of `set pos`
    pos: (ctx) => {
      const v = liveSlot(c, at, "pos", ctx);
      return v === null ? null : v.length > 0 && Number.isFinite(v[0]) ? Math.round(v[0]) : undefined;
    },
    setPosOn: triggerOf(c, at, "set pos"),
    recallOn: triggerOf(c, at, "recall"),
    loadOn: triggerOf(c, at, "load"),
    // the number on `mem` (1..16, the number itself); null while the slot is not connected
    mem: (ctx) => {
      const v = liveSlot(c, at, "mem", ctx);
      return v === null || v.length === 0 ? null : v[0];
    },
    memChange: m.choices?.find((x) => x.id === "memchange")?.value ?? 0,
    // the cue point of a cue on `mem` (the Sequencer's): `cue at`, `cue steps`, the sync inputs, and the pass (the steps of the main loop)
    cue: { at: (ctx) => Math.round(liveChoice(c, at, "cueat", ctx)), every: (ctx) => cueStepsOf(liveChoice(c, at, "cuesteps", ctx)), sync: (ctx, n) => liveSlot(c, at, `sync ${n}`, ctx), span: (ctx) => Math.max(1, Math.round(knob("length")(ctx))) },
    // follow off: the tape plays on apart from the editor; freeze: the steps are ignored
    follow: (ctx) => liveChoice(c, at, "follow", ctx) !== 0,
    frozen: (ctx) => liveChoice(c, at, "freeze", ctx) === 1,
    step: (ctx) => ticksOf(liveSlot(c, at, "step", ctx)),
    // the loop settings a slot keeps, and the lengths the lanes play with a slot's (as the Sequencer's): a lane on `main` follows the `length` knob, the slot's
    // value as the knob's own (a cable drives it); a lane the settings do not know keeps the module's length
    settings: settingsOf(m),
    slotLengths: (ctx, s) => {
      const main = Math.max(1, Math.round(liveKnob(c, at, "length", ctx, s.length)));
      return { main, lanes: laneIds.map((_id, i) => { const own = s.lanes[i]?.length ?? table("length", 0)[i]; return own > 0 ? own : main; }) };
    },
  };
}

