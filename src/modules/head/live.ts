// head: what it does with its inputs. Every evaluation it reads the tapes (lists, one for each lane), counts the events of its `step` input, and on every div-th of them it moves its one head along
// the loop range and gives the value of each tape at the head (a tape that is shorter than the position is read by the position modulo its length). The first lane is the master: its length is the end of
// the loop when `to` is `end`. A rise of `reset` sends the head to the start of the loop: its values are given at once and the events go off.

import { liveChoice, liveKnob, liveSlot } from "../../ui/chain.ts";
import type { LiveNode, NodeCommand, StageRuntime } from "../../platform/live.ts";
import { SIGNAL_MAX } from "../../platform/signal.ts";
import type { Chain, Module } from "../types.ts";
import { idOf } from "../helpers.ts";
import { firstAfter } from "../../platform/elapsed.ts";
import { HeadPlayer, readTape, stepOut } from "./player.ts";
import { controlChoices, HeadControl } from "./control.ts";

/** What the page may show: the tape of every lane (the lists the cables carry now; they are not changed), where the head is, how long the loop is. `len` is the length of the first lane's tape. */
export interface HeadViewState {
  tapes: readonly (readonly number[])[];
  pos: number;
  len: number;
  lo: number;
  hi: number;
  /** the step a goto waits to land on (null: none) */
  goto: number | null;
  /** how far the head is through its step and the div that plays (the knob with its cable): the page draws the line inside a step when the div is above 1 */
  phase: number;
  div: number;
}

/** The state of a Head over time: its head (the player) and what the page may show. */
export class HeadRuntime implements StageRuntime {
  player = new HeadPlayer();
  /** freeze and goto (shared with the Sequencer) */
  control = new HeadControl();
  shown: HeadViewState = { tapes: [], pos: 0, len: 0, lo: 0, hi: 0, goto: null, phase: 0, div: 1 };

  view(): HeadViewState {
    return this.shown;
  }

  /** A gated lane's dip ends at its moment. */
  dueAfter(t: number): number | undefined {
    return firstAfter(t, this.player.dipUntil);
  }

  /** a page's playback command (`nodeCommand`): a goto */
  command(cmd: NodeCommand): void {
    this.control.command(cmd);
  }

  reset(): void {
    this.player.started = false;
    this.control.clear();
  }

  up(): void {
    this.player.up();
    this.control.clear();
  }
}

const choice = (m: Module, id: string): number => m.choices?.find((x) => x.id === id)?.value ?? 0;

export function headNode(c: Chain, mi: number): LiveNode {
  const m = c.modules[mi];
  const hashKey = `head.${idOf(m)}`;
  // the lanes: the `tape n` inputs, in order
  const lanes = m.inputs.filter((x) => /^tape \d+$/.test(x.name)).map((x) => x.name);
  return {
    id: m.id,
    eval: (ctx, write) => {
      const rt = ctx.runtime?.(m.id, () => new HeadRuntime());
      if (!rt) return;
      const tapes = lanes.map((name) => liveSlot(c, mi, name, ctx) ?? []);
      // the first lane is the master: the end of the loop is the end of its tape
      const len = tapes[0]?.length ?? 0;
      const { frozen, atPassEnd } = controlChoices(c, mi, ctx);
      const o = rt.player.play({ len, from: liveKnob(c, mi, "from", ctx), to: liveKnob(c, mi, "to", ctx), direction: liveChoice(c, mi, "direction", ctx), play: liveChoice(c, mi, "play", ctx),
        stride: liveKnob(c, mi, "stride", ctx), ends: liveChoice(c, mi, "ends", ctx), weights: liveSlot(c, mi, "weights", ctx) ?? [], seed: liveKnob(c, mi, "seed", ctx), hashKey,
        div: liveKnob(c, mi, "div", ctx), step: liveSlot(c, mi, "step", ctx), reset: liveSlot(c, mi, "reset", ctx), pos: liveSlot(c, mi, "pos", ctx), setPos: liveSlot(c, mi, "set pos", ctx),
        // freeze, goto and the markers that take the head along at its next step (shared with the Sequencer)
        ...rt.control.inputs(frozen, atPassEnd) });
      rt.control.after(o);
      const { step, loop } = o;
      const div = Math.max(1, Math.round(liveKnob(c, mi, "div", ctx)));
      rt.shown = { tapes, pos: o.pos, len, lo: o.lo, hi: o.hi, goto: rt.control.goto, phase: rt.player.phase(div), div };
      const now = ctx.now ?? 0;
      const gated = m.tables?.gated ?? [];
      tapes.forEach((tape, i) => {
        const number = Number(lanes[i].slice(5));
        const value = rt.player.laneValue(number, readTape(tape, o.pos), step, (gated[i] ?? 0) > 0, now);
        write(`value ${number}`, value === null ? [] : [value]);
      });
      write("step", [stepOut(o) ? SIGNAL_MAX : 0]);
      write("loop", [loop ? SIGNAL_MAX : 0]);
    },
  };
}
