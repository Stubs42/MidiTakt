// A `write` for a node evaluated by hand in a test: what it is given goes to `fn`; its buffer is a new list each time.
import type { Write } from "../src/platform/live.ts";
import type { Signal } from "../src/platform/signal.ts";

export const writeTo = (fn: (out: string, signal: Signal) => void): Write =>
  Object.assign((out: string, signal: Signal) => fn(out, signal), { buffer: (_out: string, from?: Signal | null): number[] => [...(from ?? [])] });
