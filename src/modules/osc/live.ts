import type { LiveNode, StageRuntime } from "../../platform/live.ts";
import type { Signal } from "../../platform/signal.ts";
import { follow, liveSlot, providerType, resolve } from "../../ui/chain.ts";
import type { Chain } from "../types.ts";
import { oscSlotIndex } from "./ops.ts";

export const OSC_SAMPLE_MS = 10;
const RECENT_FRAMES = 12;
const CAPTURE_GAP_MS = 2.5 * OSC_SAMPLE_MS;

export interface OscInputSample {
  slot: string;
  source: string;
  signal: Signal | null;
  event: boolean;
}

export interface OscPoint {
  slot: string;
  source: string;
  voice: number;
  value: number;
}
export type OscChange = Omit<OscPoint, "value"> & { value: number | null };

export interface OscFrame {
  at: number;
  seq: number;
  gap?: boolean;
  changes: OscChange[];
  marks: OscPoint[];
}

export interface OscViewState {
  epoch: string;
  baseline: OscPoint[];
  baselineAt?: number;
  frames: OscFrame[];
}

let nextEpoch = 0;
const epoch = (): string => `${globalThis.performance.timeOrigin}/${++nextEpoch}`;
export const oscVoiceKey = (point: Pick<OscPoint, "slot" | "voice">): string => `${point.slot}:${point.voice}`;

function applyChanges(held: Map<string, OscPoint>, changes: OscChange[]): void {
  for (const change of changes) {
    const key = oscVoiceKey(change);
    if (change.value === null) held.delete(key);
    else held.set(key, { ...change, value: change.value });
  }
}

export class OscCapture implements StageRuntime {
  private epoch = epoch();
  private seq = 0;
  private baselineAt: number | undefined;
  private marks = new Map<string, OscPoint>();
  private held = new Map<string, OscPoint>();
  private baseline = new Map<string, OscPoint>();
  /** the last frames as a ring: frame `seq` at `(seq - 1) % RECENT_FRAMES`, so a view a step later differs in one place and a patch carries one frame */
  private frames: OscFrame[] = [];
  /** the newest frame */
  private last: OscFrame | undefined;

  up(): void {
    this.epoch = epoch();
    this.seq = 0;
    this.baselineAt = undefined;
    this.marks.clear();
    this.held.clear();
    this.baseline.clear();
    this.frames = [];
    this.last = undefined;
  }

  /** a scope draws the time: every step */
  dueAfter(): number {
    return -Infinity;
  }

  observe(now: number, inputs: readonly OscInputSample[], timed: boolean): void {
    const previous = this.last;
    if (previous && now < previous.at) this.up();
    for (const [key, mark] of this.marks) {
      if (!inputs.some((input) => input.event && input.slot === mark.slot && input.source === mark.source)) this.marks.delete(key);
    }
    if (timed) this.finish(now, inputs);
    for (const input of inputs) {
      if (!input.event) continue;
      input.signal?.forEach((value, voice) => {
        if (value <= 0) return;
        const point = { slot: input.slot, source: input.source, voice, value };
        this.marks.set(oscVoiceKey(point), point);
      });
    }
  }

  private finish(at: number, inputs: readonly OscInputSample[]): void {
    const previous = this.last;
    const gap = previous !== undefined && at - previous.at > CAPTURE_GAP_MS;
    if (gap) this.held.clear();
    const next = new Map<string, OscPoint>();
    for (const input of inputs) {
      if (input.event) continue;
      input.signal?.forEach((value, voice) => {
        const point = { slot: input.slot, source: input.source, voice, value };
        next.set(oscVoiceKey(point), point);
      });
    }
    const changes: OscChange[] = [];
    for (const [key, point] of this.held) if (!next.has(key)) changes.push({ ...point, value: null });
    for (const [key, point] of next) {
      const old = this.held.get(key);
      if (old?.source !== point.source || old.value !== point.value) changes.push(point);
    }
    this.held = next;
    const frame: OscFrame = { at, seq: ++this.seq, ...(gap ? { gap: true } : {}), changes, marks: [...this.marks.values()] };
    this.marks.clear();
    const index = (frame.seq - 1) % RECENT_FRAMES;
    // (the ring is full: the frame it replaces is the oldest, and it goes into the baseline)
    const first = this.frames.length === RECENT_FRAMES ? this.frames[index] : undefined;
    if (first) {
      this.baselineAt = first.at;
      if (first.gap) this.baseline.clear();
      applyChanges(this.baseline, first.changes);
    }
    this.frames[index] = frame;
    this.last = frame;
  }

  view(): OscViewState {
    return { epoch: this.epoch, baseline: [...this.baseline.values()], baselineAt: this.baselineAt, frames: this.frames.slice() };
  }
}

export function oscNode(c: Chain, at: number): LiveNode {
  const m = c.modules[at];
  const inputs = m.inputs.map((input) => {
    const provider = follow(c, resolve(c, at, input.name, input.conn));
    const token = m.tables?.token?.[oscSlotIndex(input.name)] ?? 0;
    return {
      slot: input.name,
      source: `${token}:${JSON.stringify(provider)}`,
      event: providerType(c, provider) === "event",
    };
  });
  return {
    id: m.id,
    eval(ctx, _write, localOnly, timed) {
      if (localOnly || ctx.now === undefined) return;
      ctx.runtime?.(m.id, () => new OscCapture()).observe(ctx.now, inputs.map((input) => ({
        ...input, signal: liveSlot(c, at, input.slot, ctx),
      })), timed === true);
    },
  };
}
