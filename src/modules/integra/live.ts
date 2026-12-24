// integra: what it does in the engine: it sends the selected tone as one program change, forwards the upstream preset otherwise, and on a matching trigger sends a local preset's tone and
// then its saved controller values.

import { firstAfter } from "../../platform/elapsed.ts";
import type { LiveContext, LiveNode, StageRuntime } from "../../platform/live.ts";
import { from7, SIGNAL_MAX, ticksOf, to7, type Signal } from "../../platform/signal.ts";
import { liveKnob, liveSlot } from "../../ui/chain.ts";
import { handleOf } from "../../engine/stream.ts";
import type { Chain } from "../types.ts";
import { bankAvailable, hasToneControl, presetAddress, presetAvailable, type IntegraPreset, type IntegraRecall } from "./model.ts";

import { pinControls, type PinControl } from "./pins.ts";

export class IntegraRuntime implements StageRuntime {
  pending = false;
  sent = "";
  private revision = 0;
  private recall?: IntegraRecall;
  private readonly pinValues = new Map<string, number>();
  private pinCursor = 0;
  private pinAt = -Infinity;
  /** a pin value that changed waits for its turn (the 20 ms spacing; -Infinity: for the next step, a SysEx is on the way) */
  private pinWaits: number | undefined;

  dueAfter(t: number): number | undefined {
    return this.pinWaits === -Infinity ? -Infinity : firstAfter(t, [this.pinWaits]);
  }

  /** An evaluation without time saw the pins (a controller came in a MIDI pass): a value that moved is sent at the next timer step. */
  pinsMoved(controls: PinControl[], ctx: LiveContext): void {
    if (this.pinWaits !== undefined) return;
    if (controls.some((control) => this.pinValues.has(control.id) && control.read(ctx) !== this.pinValues.get(control.id))) this.pinWaits = -Infinity;
  }

  pinMessage(controls: PinControl[], ctx: LiveContext, queued: boolean): number[] | undefined {
    const values = controls.map((control) => control.read(ctx));
    for (const [i, control] of controls.entries()) {
      if (!this.pinValues.has(control.id)) this.pinValues.set(control.id, values[i]);
    }
    const now = ctx.now ?? 0;
    this.pinWaits = undefined;
    if (queued || now < this.pinAt + 20) {
      if (controls.some((control, i) => values[i] !== this.pinValues.get(control.id))) this.pinWaits = queued ? -Infinity : this.pinAt + 20;
      return;
    }
    for (let step = 0; step < controls.length; step++) {
      const index = (this.pinCursor + step) % controls.length;
      const control = controls[index];
      const value = values[index];
      if (value === this.pinValues.get(control.id)) continue;
      this.pinValues.set(control.id, value);
      this.pinCursor = index + 1;
      this.pinAt = now;
      return control.write(value);
    }
  }

  press(): void { this.pending = true; }
  up(): void { this.pending = false; this.sent = ""; this.recall = undefined; this.pinWaits = undefined; }
  take(): boolean {
    const pending = this.pending;
    this.pending = false;
    return pending;
  }
  acknowledge(revision: number): void {
    this.revision = Math.max(this.revision, revision);
    if (this.recall && revision >= this.recall.revision) this.recall = undefined;
  }
  clearRecall(): void { this.recall = undefined; }
  load(preset: IntegraPreset): void {
    this.recall = { preset, revision: ++this.revision };
  }
  view(): IntegraRecall | undefined { return this.recall; }
}

export function integraNode(c: Chain, mi: number): LiveNode {
  const m = c.modules[mi];
  const pins = pinControls(c, mi);
  return {
    id: m.id,
    eval: (ctx, write, _localOnly, timed) => {
      const runtime = ctx.runtime?.(m.id, () => new IntegraRuntime());
      if (timed && pins.length) {
        const packet = runtime?.pinMessage(pins, ctx, !!ctx.stream?.read(handleOf(`${m.id}.sysex`))?.length);
        if (packet) write("sysex", packet);
      } else if (pins.length) runtime?.pinsMoved(pins, ctx);
      runtime?.acknowledge(m.tables?.presetRecall?.[0] ?? 0);
      const triggered = runtime?.take();
      if (triggered) runtime?.clearRecall();
      const incoming = liveSlot(c, mi, "program change", ctx) ?? [];
      const msb = liveSlot(c, mi, "bank msb", ctx);
      const lsb = liveSlot(c, mi, "bank lsb", ctx);
      const program = liveSlot(c, mi, "program", ctx);
      const event = !!ticksOf(incoming);
      const bankPresets = event && msb?.length && lsb?.length
        ? m.integraPresets?.filter((p) => p.trigger[0] === to7(msb[0]) && p.trigger[1] === to7(lsb[0]))
        : undefined;
      const match = program?.length ? bankPresets?.find((p) => p.trigger[2] === to7(program[0]) + 1) : undefined;
      const local = !triggered && match && presetAvailable(m, match) ? match : undefined;
      if (local) runtime?.load(local);
      const recall = runtime?.view()?.preset;
      const names = recall?.toneNames ?? m.names;
      const address = recall?.destination ?? m.tables?.address;
      const available = presetAddress(address) && !!names?.[0] && bankAvailable(m, names[2]);
      const key = available ? address.join(":") : "";
      const own = available && (triggered || local);
      if (runtime) {
        if (own) runtime.sent = key;
        else if (event && !bankPresets?.length) runtime.sent = "";
      }
      const applied = key !== "" && runtime?.sent === key;
      const value = (upstream: Signal | null, selected: number): Signal => {
        if (own) return [from7(selected)];
        if (bankPresets?.length) return [];
        if (upstream !== null) return upstream;
        return applied && !event ? [from7(selected)] : [];
      };
      write("bank msb", value(msb, address?.[0] ?? 0));
      write("bank lsb", value(lsb, address?.[1] ?? 0));
      write("program", value(program, (address?.[2] ?? 1) - 1));
      write("program change", own ? [SIGNAL_MAX] : bankPresets?.length ? [] : incoming);
      for (const knob of m.knobs) {
        const active = applied && hasToneControl(names, knob.id);
        const base = recall && Object.hasOwn(recall.values, knob.id) ? recall.values[knob.id] : undefined;
        const v = active ? liveKnob(c, mi, knob.id, ctx, base) : 0;
        write(knob.id, active ? [from7(knob.button ? (v >= 64 ? 127 : 0) : v)] : []);
      }
    },
  };
}
