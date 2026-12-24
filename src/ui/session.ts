// The session of a project: the one place where user changes become steps of the undo history. No browser code.
//
// A change of the project that a user makes (a knob, a module, a step drawn in a Turing loop) is a **transaction**: the scopes it touches are told before (`begin`) and after (`changed`), or it is
// done inside `run`. The state of the project is split in **scopes** (the chains with the settings; the loops of the Turing modules ...), each of which can write itself down as text and put
// itself back from that text. A **step** of the history holds, for each scope that the transaction touched, the text before and the text after. So
// - an undo puts back exactly the scopes that the step touched (the loops of a Turing module are not turned back by the undo of a knob: they change by themselves, and what the sequencer does is
//   no transaction: it never comes through here);
// - changes that follow one another within a moment are one step (the drag of a knob, a burst of steps drawn in a tape): the `delay` of quiet closes a step;
// - one **snapshot** of all scopes can be kept and recalled; a recall is a step like any other, so an undo goes back to where it was made.
// A scope that is **volatile** changes by itself, so its state before a change is taken when the change begins (`begin`), not from the last step.
// A scope that is not **settled** (the loops of an engine elsewhere: its answer is on its way) gives its state after a change when it is (`settle`), and the step waits for it.

/** One part of the state of a project. */
export interface Scope {
  /** the state, as text (two equal states give equal text) */
  capture(): string;
  /** put the state back */
  restore(text: string): void;
  /** the state changes by itself (the loops of a Turing module): `begin` must come before a change, and the state after is taken at `changed` */
  volatile?: boolean;
  /** a volatile scope: false while a change is on its way to what holds the state (the engine has not answered yet); its state after is taken at `settle` then */
  settled?(): boolean;
}

interface Part {
  before: string;
  after: string;
}

interface Step {
  label: string;
  parts: Record<string, Part>;
}

interface Pending {
  before: string;
  /** a volatile scope: the state after the last change (a stable scope is read when the step closes) */
  after?: string;
  /** a volatile scope that was not settled at its last change: its state after comes at `settle` */
  waiting?: boolean;
}

/** How long a step waits at most for a scope to settle (an answer that never comes): then it takes the state as it is. */
const SETTLE_MAX_MS = 2000;

export interface SessionOptions {
  /** the number of steps that are kept: the oldest go first */
  limit?: number;
  /** a step is closed when nothing changed for this long (ms) */
  delay?: number;
  /** the timer (a test brings its own) */
  timer?: { set(fn: () => void, ms: number): unknown; clear(handle: unknown): void };
  /** the buttons and displays: the state of the history changed */
  onChange?: () => void;
}

export class Session {
  private readonly scopes = new Map<string, Scope>();
  private steps: Step[] = [];
  /** the number of steps that are applied (the steps after it can be redone) */
  private at = 0;
  /** what each scope was when the last step closed (the state before a change, for a scope that does not change by itself) */
  private base = new Map<string, string>();
  private pending = new Map<string, Pending>();
  private pendingLabel = "";
  private handle: unknown = null;
  private snap: Record<string, string> | null = null;
  private busy = false;
  /** the step was to close while a scope was not settled: it closes when the scope is */
  private due = false;
  private readonly limit: number;
  private readonly delay: number;
  private readonly timer: NonNullable<SessionOptions["timer"]>;
  private readonly onChange: () => void;

  constructor(opts: SessionOptions = {}) {
    this.limit = opts.limit ?? 200;
    this.delay = opts.delay ?? 350;
    this.timer = opts.timer ?? { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };
    this.onChange = opts.onChange ?? ((): void => undefined);
  }

  /** Add a scope (all scopes before the first step). */
  add(name: string, scope: Scope): void {
    this.scopes.set(name, scope);
  }

  /** True while an undo, a redo or a recall puts states back: what that changes is no transaction. */
  get restoring(): boolean {
    return this.busy;
  }

  /** Start over with the state now (a project was loaded, made new or saved: there is nothing to go back to before it); the snapshot is dropped. */
  reset(): void {
    this.cancel();
    this.pending.clear();
    this.due = false;
    this.steps = [];
    this.at = 0;
    this.snap = null;
    this.base = new Map([...this.scopes].map(([name, s]) => [name, s.capture()]));
    this.onChange();
  }

  /** A change is about to be made to these scopes (needed for a volatile scope: its state before the change is taken now; a stable scope may also be told afterwards, with `changed`). */
  begin(names: readonly string[]): void {
    if (this.busy) return;
    for (const name of names) {
      const s = this.scopes.get(name);
      if (s && !this.pending.has(name)) this.pending.set(name, { before: s.volatile ? s.capture() : this.base.get(name) ?? s.capture() });
    }
  }

  /** These scopes were changed by the user: a step of the history is closed when nothing changes for a moment. */
  changed(names: readonly string[], label = ""): void {
    if (this.busy) return;
    this.begin(names);
    for (const name of names) {
      const s = this.scopes.get(name);
      const p = this.pending.get(name);
      if (!s?.volatile || !p) continue;
      if (s.settled && !s.settled()) p.waiting = true;
      else if (!p.waiting) p.after = s.capture();
    }
    if (this.pending.size === 0) return;
    if (!this.pendingLabel) this.pendingLabel = label;
    this.cancel();
    this.handle = this.timer.set(() => this.flush(), this.delay);
  }

  /** Do a change inside a transaction. */
  run<T>(names: readonly string[], fn: () => T, label = ""): T {
    this.begin(names);
    try {
      return fn();
    } finally {
      this.changed(names, label);
    }
  }

  /** These scopes may have settled (the engine answered): a scope that waited takes its state after now, and a step that was due closes. */
  settle(names: readonly string[]): void {
    for (const name of names) {
      const s = this.scopes.get(name);
      const p = this.pending.get(name);
      if (!s || !p?.waiting || (s.settled && !s.settled())) continue;
      p.after = s.capture();
      p.waiting = false;
    }
    if (this.due && ![...this.pending.values()].some((p) => p.waiting)) this.flush();
  }

  /**
   * Close the step that is open (the page does this a moment after a change; a test does not wait). While a scope is not settled the step waits for it (`settle` closes it), at most
   * SETTLE_MAX_MS; `force` (an undo, a redo, a snapshot) takes the state as it is now.
   */
  flush(force = false): void {
    this.cancel();
    if (this.pending.size === 0) return;
    if (!force && [...this.pending.values()].some((p) => p.waiting)) {
      this.due = true;
      this.handle = this.timer.set(() => this.flush(true), SETTLE_MAX_MS);
      return;
    }
    this.due = false;
    const parts: Record<string, Part> = {};
    for (const [name, p] of this.pending) {
      const s = this.scopes.get(name);
      if (!s) continue;
      const after = s.volatile ? (p.waiting ? s.capture() : p.after ?? s.capture()) : s.capture();
      this.base.set(name, s.volatile ? this.base.get(name) ?? after : after);
      if (after !== p.before) parts[name] = { before: p.before, after };
    }
    const label = this.pendingLabel;
    this.pending.clear();
    this.pendingLabel = "";
    if (Object.keys(parts).length === 0) return;
    this.steps.length = this.at;
    this.steps.push({ label, parts });
    if (this.steps.length > this.limit) this.steps.splice(0, this.steps.length - this.limit);
    this.at = this.steps.length;
    this.onChange();
  }

  get canUndo(): boolean {
    return this.at > 0 || this.pending.size > 0;
  }

  get canRedo(): boolean {
    return this.at < this.steps.length;
  }

  /** The label of the step that an undo would take back ("" when it has none). */
  get undoLabel(): string {
    return this.steps[this.at - 1]?.label ?? "";
  }

  /** Take the last step back: each scope it touched is put back as it was before. False: nothing to undo. */
  undo(): boolean {
    this.flush(true);
    if (this.at === 0) return false;
    const step = this.steps[this.at - 1];
    this.apply(step, "before");
    this.at -= 1;
    this.onChange();
    return true;
  }

  /** Do the step again that was undone. False: nothing to redo. */
  redo(): boolean {
    this.flush(true);
    if (this.at >= this.steps.length) return false;
    this.apply(this.steps[this.at], "after");
    this.at += 1;
    this.onChange();
    return true;
  }

  /**
   * The state of these scopes was changed by the engine, not by the user (a morph of the Crossfader that comes from a cable): it is what the scopes were when the last step closed, so that the next step
   * does not put the old state back. A scope with a change that is open (a user is working on it) is left alone: its step takes the state when it closes.
   */
  rebase(names: readonly string[]): void {
    for (const name of names) {
      const s = this.scopes.get(name);
      if (s && !this.pending.has(name) && !s.volatile) this.base.set(name, s.capture());
    }
  }

  /** Keep the state of all scopes now (there is one snapshot: it replaces the one before). */
  snapshot(): void {
    this.flush(true);
    this.snap = Object.fromEntries([...this.scopes].map(([name, s]) => [name, s.capture()]));
    this.onChange();
  }

  get hasSnapshot(): boolean {
    return this.snap !== null;
  }

  /** Go back to the snapshot as a step of its own (an undo goes back to where the recall was made). False: no snapshot. */
  recall(): boolean {
    this.flush(true);
    if (!this.snap) return false;
    const parts: Record<string, Part> = {};
    for (const [name, s] of this.scopes) {
      const now = s.capture();
      if (this.snap[name] !== undefined && this.snap[name] !== now) parts[name] = { before: now, after: this.snap[name] };
    }
    const step: Step = { label: "recall", parts };
    this.apply(step, "after");
    this.steps.length = this.at;
    this.steps.push(step);
    if (this.steps.length > this.limit) this.steps.splice(0, this.steps.length - this.limit);
    this.at = this.steps.length;
    this.onChange();
    return true;
  }

  /** The number of steps (for tests). */
  get size(): number {
    return this.steps.length;
  }

  private apply(step: Step, side: "before" | "after"): void {
    this.busy = true;
    try {
      // in the order the scopes were added (the Tracks first, then what runs in them)
      for (const [name, s] of this.scopes) {
        const part = step.parts[name];
        if (!part) continue;
        s.restore(part[side]);
        // what the scope is now (the state before the next change): read back, so that a restore that normalizes the text does not look like a change
        this.base.set(name, s.volatile ? part[side] : s.capture());
      }
    } finally {
      this.busy = false;
    }
  }

  private cancel(): void {
    if (this.handle !== null) {
      this.timer.clear(this.handle);
      this.handle = null;
    }
  }
}
