// head: freeze and goto of a module that moves a head with the HeadPlayer: the Head and the Sequencer share this ("do not copy paste so when we have to fix things in
// one it will also fix the other").

import { liveChoice } from "../../ui/chain.ts";
import type { LiveContext, NodeCommand } from "../../platform/live.ts";
import type { Chain } from "../types.ts";
import type { HeadInputs, HeadOutcome } from "./player.ts";

/** The choices of the two: `freeze` (the steps are ignored) and `goto lands` (next step, loop end). */
export function controlChoices(c: Chain, mi: number, ctx: LiveContext): { frozen: boolean; atPassEnd: boolean } {
  return { frozen: liveChoice(c, mi, "freeze", ctx) === 1, atPassEnd: liveChoice(c, mi, "gotolands", ctx) === 1 };
}

/** The step a goto waits to land on (playback: no undo step, not saved), and what the player is told of freeze and goto. */
export class HeadControl {
  goto: number | null = null;
  /** a Sequencer's goto: at the head's next step (now) or at the cue point (cue) */
  gotoAt: "now" | "cue" = "now";
  /** a cue point that comes as an event (a sync's rise, `left` running out) came for the waiting goto: it lands on the next event of `step` (that one, or a later one) */
  cueCame = false;

  /** A page's command (the engine's `nodeCommand`): a goto (null takes it back; a new one replaces it). Returns false for a command that is not its own. */
  command(cmd: NodeCommand): boolean {
    if (cmd.op !== "goto") return false;
    this.goto = cmd.pos === null || !Number.isFinite(cmd.pos) ? null : Math.max(0, Math.round(cmd.pos));
    this.gotoAt = cmd.at ?? "now";
    this.cueCame = false;
    return true;
  }

  /**
   * What the player takes: freeze holds the steps; a goto lands at the next step (frozen: the next event of `step`) or where the pass would end; moved markers take the head along at its
   * next step. `cue` (a Sequencer): a goto cued lands where the pass would end when the cue point is the loop end, else at the next step only when the cue point comes with it; frozen
   * too (the frozen head counts on).
   */
  inputs(frozen: boolean, atPassEnd: boolean, cue?: { loopEnd: boolean; now: boolean; event?: boolean }): Pick<HeadInputs, "hold" | "land" | "rangeOnStep"> {
    if (this.goto === null) return { hold: frozen, land: null, rangeOnStep: true };
    // (a Sequencer, its goto lands on an event of `step`, not after its div: a song's step lasts bars. A cue point that is an event is kept until a `step` event
    // comes; `cue steps` is a point on the head's own steps)
    if (cue && this.gotoAt === "cue") {
      if (cue.event && cue.now) this.cueCame = true;
      const at = cue.loopEnd ? { pos: this.goto, at: "pass" as const } : cue.event ? (this.cueCame ? { pos: this.goto, at: "step" as const, event: true } : null) : cue.now ? { pos: this.goto, at: "step" as const } : null;
      return { hold: frozen, land: at, rangeOnStep: true };
    }
    const at = frozen || !atPassEnd ? "step" : "pass";
    return { hold: frozen, land: { pos: this.goto, at, ...(cue && at === "step" ? { event: true } : {}) }, rangeOnStep: true };
  }

  /** After the player moved: a goto that landed is done; a reset drops a waiting one. */
  after(o: HeadOutcome): void {
    if (o.landed || o.reset) {
      this.goto = null;
      this.cueCame = false;
    }
  }

  /** A start of the transport, panic, another route: no goto waits. */
  clear(): void {
    this.goto = null;
    this.gotoAt = "now";
    this.cueCame = false;
  }
}
