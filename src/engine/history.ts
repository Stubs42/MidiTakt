// The one history of all screens: the engine's host records what each screen changed as steps and takes them back.
// A step is the units of the project it changed (with what was there before) and the units of what the modules keep that a user command changed. Each screen has its own open step; it
// enters the list when it closes (after a quiet time, at the screen's step end, or when an undo comes). Pure: the host applies the steps.

import type { Unit } from "./units.ts";

/** what the modules keep that a user command changed: the units of the module's saves, before → after */
export interface ContentPart { track: string; id: string; units: Unit[] }
export interface HistoryStep {
  screen: string;
  label: string;
  units: Unit[];
  content: ContentPart[];
  /** taken back by its screen (a redo does it again) */
  undone: boolean;
  /** its number: rises with each step that closes, never twice (a snapshot's mark is one) */
  seq: number;
}

/** where the history was when a snapshot was taken: the number of its newest step, and how each step stood (a Recall brings them back so) */
export interface HistoryMark { seq: number; steps: { step: HistoryStep; undone: boolean; units: Unit[]; content: ContentPart[] }[] }

/** Undo of one's own: the steps of all screens in the order they closed; each screen undoes and redoes only its own. */
export class History {
  private steps: HistoryStep[] = [];
  private open = new Map<string, HistoryStep>();
  private lastSeq = 0;

  private readonly limit: number;

  constructor(limit = 200) {
    this.limit = limit;
  }

  /** add to the open step of `screen` (opened if none) */
  record(screen: string, part: { units?: Unit[]; content?: ContentPart; label?: string }): void {
    let s = this.open.get(screen);
    if (!s) {
      s = { screen, label: part.label ?? "", units: [], content: [], undone: false, seq: 0 };
      this.open.set(screen, s);
    }
    if (part.label && !s.label) s.label = part.label;
    if (part.units) s.units.push(...part.units);
    if (part.content && part.content.units.length > 0) s.content.push(part.content);
  }

  /** close the open step of `screen` (none or empty: nothing); the screen's own redo steps go */
  close(screen: string): void {
    const s = this.open.get(screen);
    if (!s) return;
    this.open.delete(screen);
    if (s.units.length === 0 && s.content.length === 0) return;
    this.steps = this.steps.filter((x) => x.screen !== screen || !x.undone);
    s.seq = ++this.lastSeq;
    this.steps.push(s);
    if (this.steps.length > this.limit) this.steps.splice(0, this.steps.length - this.limit);
  }

  closeAll(): void {
    for (const screen of [...this.open.keys()]) this.close(screen);
  }

  /** the screen's newest step that is done, marked undone (its open step closes first; another screen's open step, a drag going on, stays open) */
  undo(screen: string): HistoryStep | null {
    this.close(screen);
    for (let i = this.steps.length - 1; i >= 0; i--) {
      const s = this.steps[i];
      if (s.screen === screen && !s.undone) {
        s.undone = true;
        return s;
      }
    }
    return null;
  }

  /** the screen's oldest undone step, done again (its open step closes first, as for `undo`) */
  redo(screen: string): HistoryStep | null {
    this.close(screen);
    const s = this.steps.find((x) => x.screen === screen && x.undone);
    if (!s) return null;
    s.undone = false;
    return s;
  }

  canUndo(screen: string): boolean {
    return this.steps.some((x) => x.screen === screen && !x.undone);
  }

  canRedo(screen: string): boolean {
    return this.steps.some((x) => x.screen === screen && x.undone);
  }

  /** the screens that have steps */
  screens(): string[] {
    return [...new Set(this.steps.map((x) => x.screen))];
  }

  /** where the history is now (the open steps closed): a snapshot keeps it, a Recall cuts what came after */
  mark(): HistoryMark {
    this.closeAll();
    // (an undo or redo replaces a step's units and content, never changes them in place: the arrays as they are now are how the step stood)
    return { seq: this.steps.length > 0 ? this.steps[this.steps.length - 1].seq : 0, steps: this.steps.map((step) => ({ step, undone: step.undone, units: step.units, content: step.content })) };
  }

  /** every screen's steps after `mark`, done and undone, go, and every open step; the steps before stand again as they stood at the mark (the project is back to then) */
  cutAfter(mark: HistoryMark): void {
    this.open.clear();
    this.steps = this.steps.filter((x) => x.seq <= mark.seq);
    for (const m of mark.steps) {
      m.step.undone = m.undone;
      m.step.units = m.units;
      m.step.content = m.content;
    }
  }

  /** whether `screen` has a step open */
  isOpen(screen: string): boolean {
    return this.open.has(screen);
  }

  clear(): void {
    this.steps = [];
    this.open.clear();
  }
}
