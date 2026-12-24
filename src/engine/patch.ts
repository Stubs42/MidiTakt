// The difference of two states and its apply (the light link, stage 1 "Patches").
// The engine host sends a page only what changed since what it sent last; the page applies it copy-on-write, so what did not change keeps its identity (and its views need not repaint).

export type PatchNode =
  | { set: unknown } // the whole value at this place is new
  | { del: true } // the key is gone
  | { keys: Record<string, PatchNode> } // a plain object: these keys changed
  | { items: [number, PatchNode][]; len: number }; // an array: these indices changed, its new length

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** What changed from `prev` to `next`; undefined when they are equal. */
export function diff(prev: unknown, next: unknown): PatchNode | undefined {
  if (prev === next) return undefined;
  if (next === undefined) return { del: true };
  if (Array.isArray(prev) && Array.isArray(next)) {
    const items: [number, PatchNode][] = [];
    const common = Math.min(prev.length, next.length);
    for (let i = 0; i < common; i++) {
      const d = diff(prev[i], next[i]);
      if (d) items.push([i, "del" in d ? { set: null } : d]);
    }
    for (let i = common; i < next.length; i++) items.push([i, { set: next[i] ?? null }]);
    const changed = items.length + Math.max(0, prev.length - next.length);
    if (changed === 0) return undefined;
    if (changed * 2 > Math.max(prev.length, next.length)) return { set: next };
    return { items, len: next.length };
  }
  if (isObject(prev) && isObject(next)) {
    const keys: Record<string, PatchNode> = {};
    let any = false;
    for (const k of Object.keys(next)) {
      const d = diff(prev[k], next[k]);
      if (d) {
        keys[k] = d;
        any = true;
      }
    }
    for (const k of Object.keys(prev)) {
      if (!(k in next) && prev[k] !== undefined) {
        keys[k] = { del: true };
        any = true;
      }
    }
    return any ? { keys } : undefined;
  }
  if (isObject(prev) || Array.isArray(prev) || isObject(next) || Array.isArray(next)) return { set: next };
  return Object.is(prev, next) ? undefined : { set: next };
}

/** The next state: `prev` with `node` applied. Changed paths are new objects; the rest keeps its identity; `prev` is not changed. */
export function apply<T>(prev: T, node: PatchNode): T {
  if ("set" in node) return node.set as T;
  if ("del" in node) return undefined as T;
  if ("keys" in node) {
    const out: Record<string, unknown> = isObject(prev) ? { ...prev } : {};
    for (const [k, d] of Object.entries(node.keys)) {
      if ("del" in d) delete out[k];
      else out[k] = apply(out[k], d);
    }
    return out as T;
  }
  const out: unknown[] = Array.isArray(prev) ? prev.slice(0, node.len) : [];
  out.length = node.len;
  for (const [i, d] of node.items) out[i] = apply(out[i], d);
  return out as T;
}

/** What a host sent last, and the count of patches that changed something. */
export class StateStream<S> {
  #rev = 0;
  #sent: S | undefined;

  get rev(): number {
    return this.#rev;
  }

  /** The difference to what was sent last; when there is one it becomes what was sent (rev + 1). `state` is kept as is, not copied: the host builds a new one each time. */
  next(state: S): PatchNode | undefined {
    const d = diff(this.#sent, state);
    if (!d) return undefined;
    this.#sent = state;
    this.#rev++;
    return d;
  }

  /** What was sent last, for a page that comes or resyncs. */
  full(): { rev: number; state: S | undefined } {
    return { rev: this.#rev, state: this.#sent };
  }
}
