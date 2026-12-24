// progress: what it does in the live path. It moves on the events of `step` (every div-th; the first after a reset is a step) round its length; `reset` goes back to before the first
// step. The chord that sounds is the one written on the step, or the last one written before it. Every evaluation it puts out what Harmony would put out for that chord, and the chord on the pair
// `pitch` / `gate` (the gates are high once it has stepped, or while a step is clicked in the chord row: then that step's chord is heard).

import { CUE_LEGATO, CUE_RESTART, PLAY_NOW, SlotCue, cueStepsOf } from "../slotcue.ts";
import type { SlotChange } from "../slotcue.ts";
import { liveChoice, liveKnob, liveSlot } from "../../ui/chain.ts";
import type { LiveNode, NodeCommand, StageRuntime } from "../../platform/live.ts";
import { SIGNAL_MAX, from7, pitchOf, ticksOf } from "../../platform/signal.ts";
import type { Chain, Module } from "../types.ts";
import { progressOutputs } from "./core.ts";
import { PROGRESS_SLOTS, areaKey, chordAt, heldPlanOf, homeOf, settingsKeyOf, lengthOf, lockAt, withSlot, writtenAt } from "./ops.ts";
import type { MemorySlot } from "../types.ts";
import { PLAN_JOB, planJob } from "./planjob.ts";
import type { PlanJobInput } from "./planjob.ts";
import { runJob } from "../../platform/jobs.ts";
import { signatureWeight, surpriseBackoff, temperatureOf, tensionWeight } from "./rank.ts";
import { corpusNow } from "./corpus.ts";
import { isFree, stylesOf } from "./ops.ts";
import { draw } from "../../core/hash.ts";
import { idOf } from "../helpers.ts";
import { firstAfter } from "../../platform/elapsed.ts";
import type { Chord, Home } from "./standard.ts";
import { stackedChord } from "./standard.ts";

/** What the page may show: the step that plays (-1: none yet), and whether it has stepped since the start or a reset. */
export interface ProgressViewState {
  step: number;
  running: boolean;
  /** the chord that sounds on each step in this round (null: nothing written), or null before the first plan */
  plan: (Chord | null)[] | null;
  /** Selected slot and the number of loads triggered by the memory input. */
  mem: { slot: number; loads: number; loadedSlot: number | null; plays?: boolean; tape?: number | null; pending?: number | null; left?: number | null };
  /** follow off: the plan of what the editor holds, drawn with the dice, not heard (null: follow on, or none yet) */
  editPlan?: (Chord | null)[] | null;
  /** follow: what the editor holds plays (false: offline editing; the module plays what it played when follow went off, or the slot `mem` switched to) */
  follow?: boolean;
}

/** How long what the plan is made from must be still before the plan is made again (ms). */
const PLAN_SETTLE_MS = 120;

/** What a plan is made from (a module as it plays, or the editor's): the key of it, the structure that is planned at once, a held plan it may take, and the plan made new. */
interface PlanInputs {
  n: number;
  structure: string;
  from: string;
  /** the settings and the loads (a change to the settings a held plan was drawn with plays it) */
  seen: string;
  held: () => (Chord | null)[] | null;
  /** what the plan is made from, as plain data (the job; worked out only when a plan is made) */
  job: () => PlanJobInput;
}

/** How often a module whose plan is being made elsewhere asks to be evaluated (ms; Progress plans in a thread of their own). */
const JOB_POLL_MS = 5;

/** The plan before with the chords written by hand on the fixed steps put in (what plays while a new plan is made elsewhere: a chord written is heard at once). */
function withWritten(plan: (Chord | null)[], job: PlanJobInput): (Chord | null)[] {
  return plan.map((c, s) => (!job.free[s] && job.written[s] ? job.written[s] : c));
}

/** A plan and what it was made from: the one that plays, and with follow off the editor's (the dice draw it, the seed input does not). */
class Planner {
  /** whose plan it is (one job at a time per key) */
  private readonly key: string;
  constructor(key: string) {
    this.key = key;
  }
  plan: (Chord | null)[] | null = null;
  /** the plan being made elsewhere: what it is made from (null: none) */
  waiting: string | null = null;
  /** the plan as it was made or taken (what plays while a new one is made elsewhere is this with the chords written by hand put in) */
  base: (Chord | null)[] | null = null;
  planFrom = "";
  /** the structure the plan was made from (what is written, the locks …: a change of it is planned at once) */
  planStructure = "";
  /** a change of what the plan is made from that is not planned yet, and since when it is so (the plan waits until it is still a moment) */
  pendingFrom = "";
  pendingSince = 0;
  /** the settings of the evaluation before, and the held plan while it plays (null: drawn again since; a reset keeps it) */
  areaSeen: string | null = null;
  kept: (Chord | null)[] | null = null;
  /** make the plan again: at once when asked (the start of a round), when there is none or its length changed; else as a job (in the server: elsewhere, and until it is back the
   *  plan before plays, with the chords written by hand put in) */
  replan(p: PlanInputs, atOnce = false): void {
    this.kept = null;
    const job = p.job();
    const made = atOnce || !this.plan || this.plan.length !== p.n ? planJob(job) : runJob<(Chord | null)[]>(PLAN_JOB, this.key, job, p.from);
    if (made === undefined) {
      this.waiting = p.from;
      this.plan = withWritten(this.base ?? this.plan!, job);
      return;
    }
    this.waiting = null;
    this.plan = this.base = made;
    this.planFrom = p.from;
    this.planStructure = p.structure;
  }
  /** a plan taken as it is (held by the module, or handed over between the editor and what plays): kept until what it is made from changes */
  take(plan: (Chord | null)[], p: PlanInputs): void {
    this.waiting = null;
    this.plan = this.kept = this.base = plan;
    this.planFrom = this.pendingFrom = p.from;
    this.planStructure = p.structure;
    this.areaSeen = p.seen;
  }
  /** the plan the module holds (a slot loaded, by the page or `mem`, a project loaded): when the settings become those it was drawn with, it plays as it was */
  held(p: PlanInputs): void {
    if (p.seen === this.areaSeen) return;
    this.areaSeen = p.seen;
    const h = p.held();
    if (h) this.take(h, p);
  }
  /** what the plan is made from changed: made again at once when there is none (or the length or the structure changed); a change of the settings of the knobs once they have been
   * still for PLAN_SETTLE_MS (a knob that is dragged changes it at every evaluation: the plan is made once at the end, so the engine does not fall behind); without a
   * clock (tests): at once */
  settle(p: PlanInputs, now: number | undefined): void {
    // (a plan being made elsewhere for what it is made from now: taken when it is back)
    if (this.waiting !== null && this.waiting === p.from) {
      this.replan(p);
      return;
    }
    // (back to what the plan was made from, the change taken back while it was being made: the plan as it was, nothing waits)
    if (this.waiting !== null && p.from === this.planFrom) {
      this.waiting = null;
      this.pendingFrom = p.from;
      if (this.base) this.plan = this.base;
      return;
    }
    if (!this.plan || this.plan.length !== p.n || this.planStructure !== p.structure) this.replan(p);
    else if (this.planFrom !== p.from) {
      if (now === undefined) this.replan(p);
      else if (this.pendingFrom !== p.from) {
        this.pendingFrom = p.from;
        this.pendingSince = now;
      } else if (now - this.pendingSince >= PLAN_SETTLE_MS) this.replan(p);
    }
  }
  due(t: number): number | undefined {
    if (this.waiting !== null) return t + JOB_POLL_MS;
    return this.pendingFrom !== this.planFrom ? firstAfter(t, [this.pendingSince + PLAN_SETTLE_MS]) : undefined;
  }
}

let runtimes = 0;

export class ProgressRuntime implements StageRuntime {
  /** the step that plays (-1: before the first) */
  at = -1;
  /** the events of `step` since the reset (for div) */
  count = 0;
  running = false;
  scaleKey: string | null = null;
  chordKey: string | null = null;
  /** the plan that plays (`played`), the rounds since the reset (the place of a seeded draw); with follow off the editor's plan (`edit`) */
  /** (each runtime its own jobs: the same module id is in many Tracks) */
  private readonly uid = ++runtimes;
  played = new Planner(`progress#${this.uid}.played`);
  edit = new Planner(`progress#${this.uid}.edit`);
  round = 0;
  /** follow at the evaluation before (null: not yet); with follow off the module that plays (what played when follow went off, or the slot `mem` switched to) */
  followWas: boolean | null = null;
  tape: Module | null = null;
  /** with follow off, the slot the tape is (null: what the editor held when follow went off) */
  tapeSlot: number | null = null;
  /** the cue of a slot change (the Sequencer's switch), and the slot that landed last (what it switches from; -1: none yet) */
  cue = new SlotCue();
  landedSlot = -1;
  /** the slot the page asked for (the slot menu, shift-click, the Sequencer's `queue`): how it plays is the page's, not `slot change`'s */
  pageAsk: { slot: number; mode: SlotChange } | null = null;
  /** a slot landed to start on its first step: the step of this evaluation is the first */
  firstStep = false;
  /** the memory: the slot on `mem` (null: none seen), the loads made; a slot it loaded plays until the editing area changes (the page has loaded it, or it was edited) */
  memSeen: number | null = null;
  selected = 0;
  manualSelection?: Module["memorySelection"];
  loads = 0;
  loadedSlot: number | null = null;
  playing: { snap: MemorySlot; from: string } | null = null;
  /** the step held to hear it at the last evaluation (0: none), and whether the pair is silent until the next step (after one was heard) */
  lastListen = 0;
  quiet = false;
  /** what plays, taken at the last step: the chord, the home and the center */
  held: { chord: Chord | null; home: Home; center: number; out: ReturnType<typeof progressOutputs> | null } | null = null;
  get plan(): (Chord | null)[] | null {
    return this.played.plan;
  }
  /** A change of what the plan is made from that waits to be still is planned PLAN_SETTLE_MS after it came. */
  dueAfter(t: number): number | undefined {
    const ds = [this.played.due(t), this.followWas === false ? this.edit.due(t) : undefined].filter((d): d is number => d !== undefined);
    return ds.length ? Math.min(...ds) : undefined;
  }
  view(): ProgressViewState {
    return { step: this.at, running: this.running, plan: this.played.plan, mem: { slot: this.selected, loads: this.loads, loadedSlot: this.loadedSlot, plays: this.playing !== null, tape: this.tapeSlot, pending: this.cue.pending, left: this.cue.pending !== null ? this.cue.left : null }, follow: this.followWas !== false,
      editPlan: this.followWas === false ? this.edit.plan : null };
  }
  reset(): void {
    this.at = -1;
    this.count = 0;
    this.running = false;
    this.round = 0;
    this.played.plan = this.played.base = this.played.kept;
    this.held = null;
  }
  /** A page's command: a slot to play (`queue`, as the Sequencer's): asked of the cue at the next evaluation. */
  command(cmd: NodeCommand): void {
    if (cmd.op !== "queue" || cmd.slot === null) return;
    this.pageAsk = { slot: Math.max(0, Math.min(PROGRESS_SLOTS - 1, Math.round(cmd.slot))), mode: cmd.at === "now" ? PLAY_NOW : cmd.at === "legato" ? CUE_LEGATO : CUE_RESTART };
  }
  up(): void {
    this.reset();
    this.cue.clear();
    this.scaleKey = null;
    this.chordKey = null;
  }
}

export function progressNode(c0: Chain, mi: number): LiveNode {
  const m0 = c0.modules[mi];
  const key0 = areaKey(m0);
  // (a module is a value: what depends on it alone is worked out once — the module of a loaded slot, what is written and its tables for the plan's structure)
  const slotModules = new WeakMap<object, Module>();
  const fixed = new WeakMap<Module, { written: ReturnType<typeof writtenAt>[]; tables: string }>();
  const settingsOf = new WeakMap<Module, string>();
  return {
    id: m0.id,
    eval: (ctx, write) => {
      const rt = ctx.runtime?.(m0.id, () => new ProgressRuntime());
      if (!rt) return;
      // follow: on, what the editor holds plays; off, offline editing — the module plays on what played (the tape), the editor's plan is drawn with the dice
      const follow = liveChoice(c0, mi, "follow", ctx) !== 0;
      // the memory: a change of the number on `mem` loads the slot. It plays at once; the page loads it into the editing area (the engine does not change the chain), and once the
      // editing area changed (that load, or an edit) the module plays what it holds again. With follow off it plays the slot and the editor keeps what it holds
      const manual = m0.memorySelection;
      if (manual?.slot !== rt.manualSelection?.slot || manual?.revision !== rt.manualSelection?.revision) {
        rt.manualSelection = manual;
        const slot = manual?.slot ?? 0;
        rt.selected = Number.isFinite(slot) ? Math.max(0, Math.min(PROGRESS_SLOTS - 1, Math.round(slot))) : 0;
      }
      const slotModule = (sn: MemorySlot): Module => slotModules.get(sn) ?? slotModules.set(sn, withSlot(m0, sn)).get(sn)!;
      /** A slot plays (a `mem` change now, or a cue that lands): follow on, the page loads it into the editor; off, it is the tape. Its plan plays (the settings are taken as new). */
      const land = (slot: number): void => {
        const snap = m0.memory?.[slot];
        if (!snap) return;
        rt.landedSlot = slot;
        rt.played.areaSeen = null;
        if (follow) {
          rt.playing = { snap, from: key0 };
          rt.loadedSlot = slot;
          rt.loads++;
        } else {
          rt.tape = slotModule(snap);
          rt.tapeSlot = slot;
        }
      };
      // (the first number too, as the Sequencer, `mem` names the slot that plays; asked after the module moved, so a change on the first step counts as on the 1)
      let asked: number | null = null;
      const memSig = liveSlot(c0, mi, "mem", ctx);
      if (!memSig || memSig.length === 0 || !Number.isFinite(memSig[0])) rt.memSeen = null;
      else {
        const slot = Math.max(0, Math.min(PROGRESS_SLOTS - 1, Math.round(memSig[0]) - 1));
        if (slot !== rt.memSeen) {
          rt.memSeen = slot;
          rt.selected = slot;
          if (m0.memory?.[slot]) asked = slot;
        }
      }
      // the cue (the Sequencer's switch on the progression): what this evaluation's steps do, worked out before they are made (on the module that plays now), so a
      // slot that lands at the end of the progression plays its first step
      {
        const mode = Math.round(liveChoice(c0, mi, "slotchange", ctx)) as SlotChange;
        const pre = follow ? (rt.playing && rt.playing.from === key0 ? slotModule(rt.playing.snap) : m0) : (rt.tape ?? (rt.playing && rt.playing.from === key0 ? slotModule(rt.playing.snap) : m0));
        const cPre = pre !== m0 ? { ...c0, modules: c0.modules.map((x, i) => (i === mi ? pre : x)) } : c0;
        const nPre = lengthOf(pre);
        const resetNow = (ticksOf(liveSlot(c0, mi, "reset", ctx)) ?? 0) > 0;
        const divPre = Math.max(1, Math.round(liveKnob(cPre, mi, "div", ctx)));
        const ticksPre = liveChoice(c0, mi, "freeze", ctx) === 1 ? 0 : (ticksOf(liveSlot(c0, mi, "step", ctx)) ?? 0);
        const count = resetNow ? 0 : rt.count;
        let steps = 0;
        for (let k = 0; k < ticksPre; k++) if ((count + k) % divPre === 0) steps++;
        const atNow = resetNow ? -1 : rt.at;
        const index = steps > 0 ? (((atNow + steps) % nPre) + nPre) % nPre : Math.max(0, atNow);
        const cueAt = Math.round(liveChoice(c0, mi, "cueat", ctx));
        const moved = rt.cue.move({ playing: rt.landedSlot, index, span: nPre, steps, reset: resetNow, cueAt, every: cueStepsOf(liveChoice(c0, mi, "cuesteps", ctx)),
          sync: (n) => liveSlot(c0, mi, `sync ${n}`, ctx), events: ticksPre });
        if (moved.landed !== null) {
          land(moved.landed);
          // (at the end of the progression, or a cue restart at another cue point: the slot starts on its first step; legato keeps the step)
          if (moved.restart || index === 0) rt.firstStep = true;
        }
        // (a slot the page asked for: as the page says, whatever `slot change` says)
        const page = rt.pageAsk && m0.memory?.[rt.pageAsk.slot] ? rt.pageAsk : null;
        rt.pageAsk = null;
        for (const a of [...(asked !== null ? [{ slot: asked, mode }] : []), ...(page ? [page] : [])]) {
          const r = rt.cue.ask(rt.landedSlot, a.slot, a.mode);
          if (r.r === "now") {
            land(a.slot);
            if (r.restart) rt.firstStep = true;
          }
        }
      }
      write("mem", [rt.selected + 1]);
      if (rt.playing && rt.playing.from !== key0) rt.playing = null;
      const snap = rt.playing?.snap;
      const following = snap ? slotModule(snap) : m0;
      // (follow going off: what plays now is the tape)
      if (follow) {
        rt.tape = null;
        rt.tapeSlot = null;
      }
      else rt.tape ??= following;
      const m = rt.tape ?? following;
      const c = m !== m0 ? { ...c0, modules: c0.modules.map((x, i) => (i === mi ? m : x)) } : c0;
      const n = lengthOf(m);
      // (the mode takes a cable)
      const homeOfModule = (mm: Module, cc: Chain): Home => ({ ...homeOf(mm), mode: liveChoice(cc, mi, "mode", ctx) });
      const home = homeOfModule(m, c);
      if ((ticksOf(liveSlot(c, mi, "reset", ctx)) ?? 0) > 0) rt.reset();
      const div = Math.max(1, Math.round(liveKnob(c, mi, "div", ctx)));
      // freeze (the Head's): the step events are ignored and none goes out; the module writes `step` itself (no thru)
      const stepIn = liveSlot(c, mi, "step", ctx);
      const frozen = liveChoice(c0, mi, "freeze", ctx) === 1;
      write("step", frozen ? [0] : stepIn ? [...stepIn] : [0]);
      const ticks = frozen ? 0 : (ticksOf(stepIn) ?? 0);
      // (the locks are part of what the plan is made from: a new lock is heard in this round)
      // (and the styles chosen; and whether the table of the corpus is there: once it is loaded the plan is made with it)
      const table = corpusNow();
      /** What a plan of module `mm` (in chain `cc`, drawn with `seed`) is made from. */
      const inputsOf = (mm: Module, cc: Chain, seed: number): PlanInputs => {
        const nn = lengthOf(mm);
        const hm = mm === m ? home : homeOfModule(mm, cc);
        let f = fixed.get(mm);
        if (!f || f.written.length !== nn) {
          f = { written: Array.from({ length: nn }, (_x, s) => writtenAt(mm, s)), tables: JSON.stringify(Object.entries(mm.tables ?? {}).filter(([k]) => k.startsWith("lock ") || k === "styles" || k === "free")) };
          fixed.set(mm, f);
        }
        const written = [...f.written];
        // with nothing written the plan starts from the tonic chord of the home on the first step: it is not written, the plan assumes it
        if (!written.some((w) => w)) written[0] = stackedChord(hm, 0, 3);
        // a lock on the step of a chord overrides the knob, and its cable
        const knob = (id: string, s: number): number => lockAt(mm, id, s) ?? liveKnob(cc, mi, id, ctx);
        // (and the settings of the plan at every step, as they are now, and the seed: a change of them makes the plan again at once, also while a knob is dragged)
        const settingsKey = Array.from({ length: nn }, (_x, s) => ["span", "rise", "style", "signature", "complexity", "colour", "tension", "surprise", "substitute", "borrow", "lead", "cadence", "turnaround", "temperature"].map((id) => knob(id, s)));
        // (the structure: what is written, the home, the locks, the styles, the free steps, the table, the seed — a change of it is planned at once; the settings of the knobs wait until
        // they are still:)
        // (the root of the home is not part of it: the chords are written as intervals from it, so a new root is the same plan a few semitones away)
        const structure = `${JSON.stringify([written, hm.mode])}${f.tables}${JSON.stringify([table !== null, seed])}`;
        const chosen = stylesOf(mm);
        const settingsAt = (s: number) => {
          const weight = knob("style", s) / 127;
          return { span: knob("span", s), rise: knob("rise", s), style: chosen.length > 0 && weight > 0 ? { genres: chosen, weight } : null, signature: signatureWeight(knob("signature", s)), complexity: Math.round(knob("complexity", s)), colour: knob("colour", s), tension: tensionWeight(knob("tension", s)), backoff: surpriseBackoff(knob("surprise", s)), temperature: temperatureOf(knob("temperature", s)), methods: { substitute: knob("substitute", s), borrow: knob("borrow", s), lead: knob("lead", s), cadence: knob("cadence", s), turnaround: knob("turnaround", s) } };
        };
        const settings = settingsOf.get(mm) ?? settingsOf.set(mm, settingsKeyOf(mm)).get(mm)!;
        return {
          n: nn,
          structure,
          from: JSON.stringify([structure, settingsKey]),
          seen: `${settings}|${mm.tables?.planload?.[0] ?? 0}`,
          held: () => heldPlanOf(mm, nn, settings),
          /** a plan from what is there now; a seed: the same plan for the same settings; 0: a new draw, made only when something changes */
          job: () => ({ written, home: hm, settings: Array.from({ length: nn }, (_x, s) => settingsAt(s)), free: Array.from({ length: nn }, (_x, s) => isFree(mm, s)), seed, rid: `progress.${idOf(mm)}` }),
        };
      };
      const seedSig = liveSlot(c, mi, "seed", ctx);
      const played = inputsOf(m, c, seedSig && seedSig.length > 0 ? Math.round(seedSig[0]) : 0);
      rt.played.held(played);
      // the editor's plan with follow off: drawn with the dice (the knob `dice`, a throw on the page; 0 free), never with the seed input — that one draws what plays
      const edit = follow ? null : inputsOf(m0, c0, Math.round(m0.knobs.find((k) => k.id === "dice")?.value ?? 0));
      if (edit) {
        // (follow going off: the editor starts from the plan that plays)
        if (rt.followWas !== false && rt.played.plan) rt.edit.take(rt.played.plan, edit);
        rt.edit.held(edit);
      } else if (rt.followWas === false && rt.edit.plan && rt.edit.plan.length === played.n) rt.played.take(rt.edit.plan, played);
      rt.followWas = follow;
      // (whether it stepped in this evaluation: the gate of the pair goes low for it, so every step is a new note)
      let stepped = false;
      for (let k = 0; k < ticks; k++) {
        if (rt.count % div === 0) {
          stepped = true;
          rt.at = (rt.at + 1) % n;
          rt.running = true;
          // the start of a round makes no plan when nothing changed: the plan changes only when what it is made from changes (the seed among it); without a seed it
          // is drawn once, and kept until something changes (variation from round to round: a seed that changes, e.g. a counter on its cable)
          if (rt.at === 0 && rt.played.plan) {
            rt.round++;
            // (a change that was waiting to be still is planned at the start of a round at the latest)
            if (rt.played.planFrom !== played.from) rt.played.replan(played, true);
          }
        }
        rt.count++;
      }
      if (rt.at >= n) rt.at %= n;
      if (rt.firstStep) {
        if (stepped) rt.at = 0;
        rt.firstStep = false;
      }
      rt.played.settle(played, ctx.now);
      if (edit) rt.edit.settle(edit, ctx.now);
      const step = Math.max(0, rt.at);
      const centerNow = Math.max(0, Math.min(127, Math.round(liveKnob(c, mi, "center", ctx))));
      const chordNow = rt.plan?.[step] ?? chordAt(m, step);
      // what plays is taken at a step and kept until the next one: a plan made again or a new root in the middle of a step is heard from the next step on, with its
      // gate — the notes never change under a gate that is held; before the first step (and while it is not running) what is there now
      if (stepped || !rt.running || !rt.held) {
        const same = rt.held && rt.held.center === centerNow && rt.held.home.root === home.root && rt.held.home.mode === home.mode && rt.held.chord?.root === chordNow?.root && rt.held.chord?.type === chordNow?.type;
        if (!same) rt.held = { chord: chordNow, home, center: centerNow, out: null };
      }
      const held = rt.held!;
      const { chord, center } = held;
      const homeHeld = held.home;
      if (!chord) {
        for (const o of ["mother scale", "mother weights", "child scale", "child weights", "child chord", "chord gates", "chord positions", "pitch", "gate"]) write(o, []);
        write("center", [pitchOf(center)]);
        write("scale change", [0]);
        write("chord change", [0]);
        return;
      }
      // (the outputs of what plays are worked out once and kept with it: the mode a chord is drawn from searches all the modes)
      const out = (held.out ??= progressOutputs(chord, homeHeld, center));
      write("mother scale", out.motherScale.map(pitchOf));
      write("mother weights", out.motherWeights.map(from7));
      write("child scale", out.childScale.map(pitchOf));
      write("child weights", out.childWeights.map(from7));
      write("child chord", out.childChord.map(pitchOf));
      write("chord gates", out.childChord.map(() => SIGNAL_MAX));
      write("chord positions", out.chordPositions);
      write("center", [pitchOf(center)]);
      // the events: the scale changed, the chord changed (not at the first evaluation)
      const scaleKey = out.childScale.join(",");
      const chordKey = out.childChord.join(",");
      write("scale change", [rt.scaleKey !== null && rt.scaleKey !== scaleKey ? SIGNAL_MAX : 0]);
      write("chord change", [rt.chordKey !== null && rt.chordKey !== chordKey ? SIGNAL_MAX : 0]);
      rt.scaleKey = scaleKey;
      rt.chordKey = chordKey;
      // the pair to hear it: the chord of a step that is clicked, else the chord that plays once it has stepped
      const listen = Math.round(m0.knobs.find((k) => k.id === "listen")?.value ?? 0);
      // (a pressed step is heard as it is written: what is being written is heard)
      // (a step let go after it was heard: the pair is silent until the next step, so the release is no second note)
      if (rt.lastListen > 0 && listen === 0) rt.quiet = true;
      if (stepped) rt.quiet = false;
      // (a step pressed to hear it is a new note: its gate goes low for this evaluation, as at a step — while it runs the gate is high already, the pitch alone would change under it)
      // (only where the gate was open already: while it runs; stopped, the press opens it at once — a short click must sound)
      const pressed = listen > 0 && listen !== rt.lastListen && rt.running && !rt.quiet;
      rt.lastListen = listen;
      // the pitch always carries a chord: the step held to hear it, else the chord that plays (also before the first step and while stopped); the gate says whether it sounds:
      // high while it runs or while a step is held, low for the one evaluation of a step or of a press (a new note), and low after a step was heard until the next step
      // the step held to hear it: its chord written, else the chord the plan plays there, else the chord that goes on there (with nothing written on it the dot was silent)
      // (the step pressed is the editor's: with follow off the chord its plan shows)
      const heard = listen > 0 ? (writtenAt(m0, listen - 1) ?? (follow ? rt.plan : rt.edit.plan)?.[listen - 1] ?? chordAt(m0, listen - 1)) : chord;
      const notes = heard ? (heard === chord ? out.childChord : progressOutputs(heard, home, center).childChord) : [];
      const sounding = listen > 0 || (rt.running && !rt.quiet);
      write("pitch", notes.map(pitchOf));
      const gateHigh = sounding && !(stepped && listen === 0) && !pressed;
      write("gate", notes.map(() => (gateHigh ? SIGNAL_MAX : 0)));
    },
  };
}
