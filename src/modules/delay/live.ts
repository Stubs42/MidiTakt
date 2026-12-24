import { follow, liveKnob, liveSlot, providerType, resolve } from "../../ui/chain.ts";
import type { LiveNode, StageRuntime } from "../../platform/live.ts";
import { to7, type Signal } from "../../platform/signal.ts";
import { bpmOfSignal } from "../clock/runtime.ts";
import type { Chain } from "../types.ts";

type Transition = { at: number; value: number | undefined };
type Event = { at: number; value: number; batch: number; voice: number };

class DelayEvents {
  private pending: Event[] = [];
  private batch = 0;
  private high = false;
  private lastEmission = 0;

  nextDeadline(): number | undefined {
    const next = this.pending[0];
    if (!next) return undefined;
    // Clear the previous high promptly if another event is waiting.
    return this.high ? this.lastEmission : next.at;
  }

  step(input: Signal, now: number, delay: (voice: number) => number): Signal {
    if (input.some((value) => value > 0)) {
      const batch = this.batch++;
      input.forEach((value, i) => {
        if (value > 0) this.pending.push({ at: now + delay(i), value, batch, voice: i });
      });
      this.pending.sort((a, b) => a.at - b.at);
    }
    // Step consumers may detect a rising edge. An edit-only evaluation cannot
    // provide the low pass because the downstream tracks do not run in it.
    if (this.high) {
      this.high = false;
      return [];
    }
    const next = this.pending[0];
    if (!next || next.at > now) return [];
    const output: number[] = [];
    this.pending = this.pending.filter((event) => {
      if (event.batch !== next.batch || event.at > now) return true;
      output[event.voice] = event.value;
      return false;
    });
    this.high = true;
    this.lastEmission = now;
    return Array.from(output, (value) => value ?? 0);
  }
}

function delayMs(controls: Signal, i: number, fallback: number, full: number): number {
  const control = controls[i] ?? controls.at(-1);
  return (control === undefined ? fallback : to7(control)) * full / 127;
}

class DelayVoice {
  input: number | undefined;
  output: number | undefined;
  pending: Transition[] = [];

  step(value: number | undefined, now: number, delay: number, deliver: boolean): void {
    if (value !== this.input) {
      this.input = value;
      // A shorter delay cannot put a release ahead of the event it releases.
      const previous = this.pending.at(-1)?.at ?? now;
      this.pending.push({ at: Math.max(previous, now + delay), value });
    }
    const next = this.pending[0];
    // Deliver even short pulses when two transitions are due on the same engine tick.
    if (deliver && next && next.at <= now) {
      this.output = next.value;
      this.pending.shift();
    }
  }
}

class DelayRuntime implements StageRuntime {
  pairs = new Map<string, { connection: string; voices: DelayVoice[]; events: DelayEvents }>();
  bpm = 120;

  up(): void {
    this.pairs.clear();
    this.bpm = 120;
  }

  retain(connections: ReadonlyMap<string, string>): void {
    for (const [name, pair] of this.pairs) if (connections.get(name) !== pair.connection) this.pairs.delete(name);
  }

  /** The next change a voice copies later (PASSES step 5, stage 2): the Delay runs at the first pass at or after it (the events have their exact deadline, `nextDeadline`). */
  dueAfter(_t: number): number | undefined {
    let earliest: number | undefined;
    for (const pair of this.pairs.values()) for (const v of pair.voices) {
      const at = v.pending[0]?.at;
      if (at !== undefined && (earliest === undefined || at < earliest)) earliest = at;
    }
    return earliest;
  }

  nextDeadline(): number | undefined {
    let earliest: number | undefined;
    for (const pair of this.pairs.values()) {
      const at = pair.events.nextDeadline();
      if (at !== undefined && (earliest === undefined || at < earliest)) earliest = at;
    }
    return earliest;
  }

  copy(name: string, connection: string, input: Signal, now: number, delay: (voice: number) => number, event: boolean, deliver: boolean): Signal {
    let pair = this.pairs.get(name);
    if (pair?.connection !== connection) {
      pair = { connection, voices: [], events: new DelayEvents() };
      this.pairs.set(name, pair);
    }
    if (event) return deliver ? pair.events.step(input, now, delay) : [];
    const { voices } = pair;
    for (let i = 0; i < Math.max(input.length, voices.length); i++) {
      const voice = voices[i] ?? (voices[i] = new DelayVoice());
      voice.step(input[i], now, delay(i), deliver);
    }
    while (voices.length) {
      const last = voices[voices.length - 1];
      if (last.input !== undefined || last.output !== undefined || last.pending.length) break;
      voices.pop();
    }
    const out = voices.map((voice) => voice.output);
    while (out.length && out.at(-1) === undefined) out.pop();
    // Pad voices that have not arrived yet so corresponding pitch and gate positions stay aligned.
    return out.map((value) => value ?? 0);
  }
}

export function delayNode(c: Chain, at: number): LiveNode {
  const m = c.modules[at];
  const pairs = m.inputs.filter((slot) => /^in \d+$/.test(slot.name)).flatMap((slot) => {
    const provider = follow(c, resolve(c, at, slot.name, slot.conn));
    if (!provider) return [];
    const output = slot.name.replace("in ", "out ");
    const event = providerType(c, provider) === "event";
    return [{ input: slot.name, output, event, connection: JSON.stringify([event, provider]) }];
  });
  const connections = new Map(pairs.map((pair) => [pair.input, pair.connection]));
  return {
    id: m.id,
    events: pairs.filter((pair) => pair.event).map((pair) => pair.output),
    syncRuntime(runtime) {
      if (runtime instanceof DelayRuntime) runtime.retain(connections);
    },
    eval(ctx, write, localOnly) {
      const rt = ctx.runtime?.(m.id, () => new DelayRuntime());
      if (!rt) return;
      const bpm = bpmOfSignal(liveSlot(c, at, "bpm", ctx));
      if (bpm === null) rt.bpm = 120;
      else if (bpm > 0) rt.bpm = bpm;
      const full = bpm === null ? 1000 : 15000 / rt.bpm;
      const now = ctx.now ?? 0;
      const fallback = liveKnob(c, at, "delay", ctx);
      const delays = liveSlot(c, at, "delays", ctx) ?? [];
      const delay = (voice: number) => delayMs(delays, voice, fallback, full);
      rt.retain(connections);
      for (const pair of pairs) {
        const input = liveSlot(c, at, pair.input, ctx);
        if (input === null) continue;
        write(pair.output, rt.copy(pair.input, pair.connection, input, now, delay, pair.event, !localOnly));
      }
    },
  };
}
