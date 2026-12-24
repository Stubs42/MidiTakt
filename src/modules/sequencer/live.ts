// sequencer: the live path. Its lanes are the editor: the live path keeps them as a Sequence's (`sequencerLive`), and
// `mem` and `load` do not touch them there. Its node plays: it reads `mem`, `load` and the loads of the page, keeps which slot plays and which is pending (core.ts), moves its head (the
// Head's player) and plays the playing slot from its tape (a copy taken when it lands), or the editor's lanes with follow on, with the lead and tail cells of the slot merged in. Freeze,
// goto, the queue and follow are read here too.

import { liveChoice, liveKnob, liveSlot, wiringOf } from "../../ui/chain.ts";
import type { LiveNode, NodeCommand, StageRuntime } from "../../platform/live.ts";
import { LoopRuntime, type LiveTuring } from "../turing/loops.ts";
import { SIGNAL_HALF, SIGNAL_MAX, ticksOf, to7 } from "../../platform/signal.ts";
import type { Chain } from "../types.ts";
import { idOf } from "../helpers.ts";
import { numberedSlotIds } from "../slots.ts";
import { SLOTS, copySettings, slotMarked, slotHoldsSteps } from "../turing/core.ts";
import { CUE_STEPS, sequencerDefinition } from "./definition.ts";
import { SyncMeter } from "../slotcue.ts";
import type { SlotSettings } from "../turing/core.ts";
import { sameSettings, settingsOf } from "./slotsettings.ts";
import { CONDITION_FORMAT, lanePlaces, laneVoice, lockedStep, snapStep } from "../turing/ops.ts";
import { sequenceLive } from "../sequence/live.ts";
import { HeadPlayer, readTape, stepOut } from "../head/player.ts";
import { loopRange } from "../head/core.ts";
import { headAhead, lanesAhead, type HeadPlace, type LaneAhead } from "./ahead.ts";
import { controlChoices, HeadControl } from "../head/control.ts";
import { edgeCells, PLAY_NOW, CUE_RESTART, CUE_LEGATO, IGNORE, loadNow, mergeCell, moveSwitch, newSwitch, request, restartSwitch, type EdgeAt, type LaneEdges, type SlotChange, type SwitchState } from "./core.ts";
import { editorEdges, edgesOf } from "./edges.ts";
import { conditionDot, conditionTrue, decides, decodeCondition } from "./conditions.ts";

/** The lanes as the live path keeps them (the editor): a Sequence's, but `mem` and `load` are the node's. */
export function sequencerLive(c: Chain, at: number): LiveTuring {
  const base = sequenceLive(c, at);
  // a condition lane (step conditions) is not recorded into, not randomized with the module's lanes, and has no step locks
  const cond = (i: number): boolean => c.modules[at].tables?.fmt?.[i] === CONDITION_FORMAT;
  const at2 = at;
  // (clear reaches a condition lane whose edit is on,: its steps become none, 0, whatever low the lane had before it was a condition lane)
  return { ...base, mem: () => null, memChange: 0, loadOn: null, edit: base.edit.map((e, i) => e && !cond(i)), clears: base.edit, low: base.low.map((v, i) => (cond(i) ? 0 : v)), stepLocks: base.stepLocks?.map((on, i) => on && !cond(i)),
    writeThrough: (ctx) => liveChoice(c, at2, "follow", ctx) === 1 && liveChoice(c, at2, "writethrough", ctx) === 1, settings: settingsOf(c.modules[at]),
    // (follow, the cue and the slot's lengths are the node's: the editor is the edit buffer, it records and is edited whatever plays)
    follow: undefined, cue: undefined, slotLengths: undefined };
}

/** What the page may show: the tapes that play, where the head is, the loop range, and which slot plays and which is pending. */
export interface SequencerViewState {
  tapes: readonly (readonly number[])[];
  pos: number;
  len: number;
  lo: number;
  hi: number;
  playing: number;
  pending: number | null;
  /** the slot the edit buffer holds, its lanes as stored (the page draws the steps that differ red); null with follow and `write through` on (the edits are in the slot) */
  stored: (readonly number[])[] | null;
  /** the editor differs from `stored` (a step, a lock, a master): what store would keep and revert drop; false without `stored` */
  changed: boolean;
  /** each condition lane's last decision of each step (-1 none yet, 0 false, 1 + the step select's dot true); null for the other lanes */
  decided: (readonly number[] | null)[];
  /** the step a goto waits to land on (null: none) */
  goto: number | null;
  /** the step each lane reads (a free lane runs over its own length) */
  at: readonly number[];
  /** how far the head is through its step (0 .. below 1; the events counted towards `div`): the page draws a line that runs through the step */
  phase: number;
  /** the div that plays (the knob with its cable): the page draws the line inside a step when it is above 1 */
  div: number;
  /** the `step` events (before div, as the `left` output counts) until the next cue point (the loop end, `cue steps`, a sync's expected rise, the `left` input as it is); null:
   * not known (in events) */
  cueLeft: number | null;
  /** the events of `step` until the pending slot lands, as `cueLeft` counts (null: none pending, or not known) */
  left: number | null;
  /** the events of `step` until a waiting goto lands (null: none waits, or not known) */
  gotoLeft: number | null;
  /** with `stored`: the slot's master of each lane (null: none stored): a step-lock lane's master cell is green when the knob is at it, red when not */
  storedMasters?: (number | null)[] | null;
  /** with `stored`: the loop settings the slot keeps (the page draws the markers that differ red); null: none (stored without them) */
  storedSettings: SlotSettings | null;
  /** follow and write through on: the edits are in the slot that plays, so all of it is as stored (the page paints it green) */
  through?: boolean;
  /** the lead or tail cell each lane is on (the slot whose cells they are), null in the loop: the page draws its cursor there */
  edgeAt?: readonly (EdgeAt | null)[];
}

/**
 * What the head plays: a copy of the slot that plays, taken when it lands; with follow off the edit buffer is apart from it. Not saved: after a load
 * it is the slot's copy again.
 */
export interface SequencerTape {
  /** the slot it was taken from, and the switch's landings then (a new landing takes it again) */
  slot: number;
  lands: number;
  steps: (readonly number[] | undefined)[];
  locks: (readonly number[] | undefined)[];
  /** each lane's master (null: none kept, the knob's) and whether the lane has step locks */
  masters: (number | null)[];
  stepLocks: number[];
  settings: SlotSettings | null;
}

/** The state of a Sequencer over time. */
export class SequencerRuntime implements StageRuntime {
  player = new HeadPlayer();
  /** the editor: the module's lanes, their memory and what is done to them (a Sequence's) */
  lanes = new LoopRuntime();

  /** quiet steps: a gated dip ends at a moment in ms, or what the editor waits for */
  dueAfter(t: number): number | undefined {
    let due = this.lanes.dueAfter(t);
    for (const d of this.player.dipUntil) if (d !== undefined && d > t && (due === undefined || d < due)) due = d;
    return due;
  }
  /** counts the changes of the lanes and of the slot that plays (the page saves then) */
  get savedRev(): number {
    return this.lanes.turingRev;
  }
  save(): unknown {
    return this.lanes.save();
  }
  load(data: unknown): void {
    this.lanes.load(data);
  }
  sw: SwitchState = newSwitch(0);
  /** the switch has been set to the slot the editor holds (the first evaluation) */
  started = false;
  /** the slot on `mem` at the evaluation before (null: not connected, or not seen yet); `load` was high */
  memSeen: number | null = null;
  /** the slot on `next` at the evaluation before (null: not connected, or not seen yet) */
  nextSeen: number | null = null;
  loadHigh = false;
  /** the cue point a sync input: which one is read, whether it is high, the head's advances since its last rise and between the two rises before */
  /** the `left` input: the pending slot was asked by a `mem` change with a countdown (it lands when the countdown runs out); the value read at the evaluation before */
  leftArmed = false;
  leftPrev: number | null = null;
  /** the sync inputs, measured (shared with the Turing and the Progress, src/modules/slotcue.ts) */
  syncs = new SyncMeter();
  shown: SequencerViewState = { tapes: [], pos: 0, len: 0, lo: 0, hi: 0, playing: 0, pending: null, stored: null, changed: false, decided: [], goto: null, at: [], storedSettings: null, phase: 0, div: 1, cueLeft: null, left: null, gotoLeft: null };
  /** freeze and goto (shared with the Head), and the page's queue commands that wait for the next evaluation */
  control = new HeadControl();
  queued: { slot: number | null; at: "loopEnd" | "now" | "legato" }[] = [];
  /** step conditions: the pass of each lane in the slot that plays (from 1; empty: all start at 1), the step of each lane at the evaluation before, and `fill` and `pre` (each lane's
   * voice) as read when the head stepped, held for the step */
  lanePass: number[] = [];
  laneAt: number[] = [];
  /** the count of each free lane: the head's advances since it was last in line with the head (undefined: a main lane) */
  free: (number | undefined)[] = [];
  fill = false;
  /** the pre flag of each lane: what `pre` and `!pre` read; null: unknown (both true). Not part of the lanes' content: a slot change keeps it */
  pre: (boolean | null)[] = [];
  /** the last decision of each step of each condition lane, for the page (-1: none yet, 0: false, 1 + the step select's dot: true); a slot change or a reset forgets them */
  decided: number[][] = [];
  /** the module's loop settings at the evaluation before (a change is an edit of the editor's) */
  chainSettings: SlotSettings | null = null;
  /** what the head plays while follow is off (null: not taken yet), and follow at the evaluation before (null: not read yet) */
  tape: SequencerTape | null = null;
  followBefore: boolean | null = null;

  /** the lanes as the editor shows them, with what the node shows as `node` */
  view(): unknown {
    const lanes = this.lanes.view();
    return lanes === undefined ? this.shown : { ...(lanes as object), node: this.shown };
  }

  /** a page's command (`nodeCommand`): one on the lanes (`own`), a goto (the shared control), a queue */
  command(cmd: NodeCommand): void {
    if (cmd.op === "own") return this.lanes.command(cmd);
    if (this.control.command(cmd)) return;
    if (cmd.op === "queue") this.queued.push({ slot: cmd.slot, at: cmd.at });
  }

  /** a start of the transport: the head starts again; a lead or tail that a stop cut off does not play on */
  reset(): void {
    this.lanes.reset();
    this.player.started = false;
    restartSwitch(this.sw);
    this.lanePass = [];
    this.decided = [];
    this.free = [];
    this.control.clear();
  }

  /** panic, a change of the route: the head lets go; the slot that plays and the number on `mem` stay (only `mem` decides what plays) */
  up(): void {
    this.player.up();
    restartSwitch(this.sw);
    this.loadHigh = false;
    this.leftArmed = false;
    this.leftPrev = null;
    this.syncs.clear();
    this.lanePass = [];
    this.decided = [];
    this.free = [];
    this.control.clear();
  }
}

export function sequencerNode(c: Chain, mi: number): LiveNode {
  const m = c.modules[mi];
  const hashKey = `sequencer.${idOf(m)}`;
  const laneIds = numberedSlotIds(m, "in");
  const lowOf = (i: number): number => m.tables?.low?.[i] ?? 0;
  const gated = (i: number): boolean => (m.tables?.gated?.[i] ?? 0) > 0;
  const cond = (i: number): boolean => m.tables?.fmt?.[i] === CONDITION_FORMAT;
  const edgeMemo = new Map<number, LaneEdges[]>();
  const lanes = sequencerLive(c, mi);
  // the loop settings of a fresh Sequencer with these lanes: a slot whose settings differ is marked
  const fresh = settingsOf(sequencerDefinition.make(m.id, m.hue));
  const defaults = { ...fresh, lanes: laneIds.map((_id, i) => ({ ...(fresh.lanes[i] ?? fresh.lanes[0] ?? { length: 0, loop: 0, from: 0, to: 0 }) })) };
  const lows = laneIds.map((_id, i) => lowOf(i));
  return {
    id: m.id,
    events: ["step"],
    eval: (ctx, write) => {
      const rt = ctx.runtime?.(m.id, () => new SequencerRuntime());
      if (!rt) return;
      // the editor steps first (it records, it keeps the memory); what the node writes after it on the same outputs is what plays
      for (const [out, v] of rt.lanes.step(lanes, ctx)) write(out, v);
      const store = rt.lanes.lanesView();
      if (!store) return;
      const st = store.state;
      if (!sameSettings(st.defaultSettings, defaults)) {
        st.defaultSettings = defaults;
        st.filled = st.filled.map((_x, k) => slotMarked(st, k, lows));
      }
      const mode = liveChoice(c, mi, "slotchange", ctx) as SlotChange;
      const follow = liveChoice(c, mi, "follow", ctx) === 1;
      // write through: with follow on an edit of the tape goes into the slot that plays too; with follow off the edit buffer is offline
      const through = follow && liveChoice(c, mi, "writethrough", ctx) === 1;
      const { frozen, atPassEnd } = controlChoices(c, mi, ctx);
      if (!rt.started) {
        // (the slot that played before a restart, saved with the lanes; else the editor's)
        rt.sw = newSwitch(st.playing ?? st.active);
        rt.started = true;
      }
      // what this evaluation asks for: it is applied after the head has moved, so a request on the pass's first step counts as on the 1 and one with the second step does not
      // (`next`: an ask of the slot that comes, with the countdown on `left`)
      const asks: { slot: number; kind: "mem" | "load"; mode?: SlotChange; now?: boolean; next?: boolean; unlessPlaying?: boolean }[] = [];
      const slotOf = (v: number): number => Math.max(0, Math.min(SLOTS - 1, Math.round(v) - 1));
      const nextCable = liveSlot(c, mi, "next", ctx);
      // `mem`: the first number only names the slot (a loaded project keeps what plays); a change asks for it
      const memCable = liveSlot(c, mi, "mem", ctx);
      if (memCable === null || memCable.length === 0 || !Number.isFinite(memCable[0])) {
        if (memCable === null) rt.memSeen = null;
      } else {
        const slot = slotOf(memCable[0]);
        if (slot !== rt.memSeen) {
          const first = rt.memSeen === null;
          rt.memSeen = slot;
          // (with `next` patched `mem` is the slot that plays now: a change to another slot, the first number too, lands at once — a song's goto or its start. The song's step lands
          // the slot `next` armed, so `mem` agrees then and nothing more happens)
          if (nextCable !== null) {
            asks.push({ slot, kind: "load", now: true, unlessPlaying: true });
          } else if (!first) asks.push({ slot, kind: "mem" });
        }
      }
      // `next`: the slot that comes (a song's `next n`); a change asks for it, the first number too. With `left` it lands when the countdown runs out, else at `cue at`
      if (nextCable === null || nextCable.length === 0 || !Number.isFinite(nextCable[0])) {
        if (nextCable === null) rt.nextSeen = null;
      } else {
        const slot = slotOf(nextCable[0]);
        if (slot !== rt.nextSeen) {
          rt.nextSeen = slot;
          asks.push({ slot, kind: "mem", next: true });
        }
      }
      // a rise on `load`: the slot `mem` names (without a `mem` cable, the slot the editor holds)
      const loadCable = liveSlot(c, mi, "load", ctx);
      const loadHigh = !!loadCable && loadCable.some((v) => v >= SIGNAL_HALF);
      if (loadHigh && !rt.loadHigh) asks.push({ slot: memCable === null ? st.active : (rt.memSeen ?? st.active), kind: "load", now: true });
      rt.loadHigh = loadHigh;
      // the queue of the page (playback): at the end of the pass or now, whatever `on slot change` says; the playing slot takes the waiting one back. With a `mem` cable too: the next
      // change on `mem` asks again as always
      for (const q of rt.queued.splice(0)) asks.push({ slot: q.slot ?? rt.sw.playing, kind: "load", mode: q.at === "now" ? PLAY_NOW : q.at === "legato" ? CUE_LEGATO : CUE_RESTART });
      // the loop settings: a change of the module's is an edit of the editor's. With follow and write through on it goes into the slot that
      // plays too, as a step does
      const chainSettings = settingsOf(m);
      if (rt.chainSettings && !sameSettings(chainSettings, rt.chainSettings)) {
        st.editorSettings = copySettings(chainSettings);
        if (through && st.active === st.playing && !sameSettings(st.memSettings[st.active], chainSettings)) {
          st.memSettings[st.active] = copySettings(chainSettings);
          st.filled[st.active] = slotMarked(st, st.active, lows);
          store.settingsChanged?.();
        }
      }
      rt.chainSettings = chainSettings;
      // a slot with steps but no settings (stored before slots kept them) takes the module's once: a later change of the editor's does not spread to it
      for (let k = 0; k < st.memSettings.length; k++) if (!st.memSettings[k] && st.memory[k] && slotHoldsSteps(st, k, lows)) st.memSettings[k] = copySettings(chainSettings);
      // the tape: a slot's copy, or the edit buffer's as it is (follow going off: the tape plays its edits on)
      const slotTape = (slot: number): SequencerTape => {
        const mem = st.memory[slot];
        return { slot, lands: rt.sw.lands ?? 0, steps: laneIds.map((_id, i) => mem?.[i]?.slice()), locks: laneIds.map((_id, i) => st.memLocks[slot]?.[i]?.slice()),
          masters: laneIds.map((_id, i) => st.memMasters[slot]?.[i] ?? null),
          // (the slot's own step locks: its settings', none in a slot nobody stored into)
          stepLocks: laneIds.map((_id, i) => (mem ? (st.memSettings[slot]?.lanes[i]?.locks ?? m.tables?.steplocks?.[i] ?? 0) : 0)),
          // (a slot without settings: the module's as it lands, so an edit of the knobs is not heard with follow off)
          settings: copySettings(st.memSettings[slot] ?? chainSettings) };
      };
      const editorTape = (slot: number): SequencerTape => ({ slot, lands: rt.sw.lands ?? 0, steps: laneIds.map((_id, i) => st.lanes[i]?.steps.slice()), locks: laneIds.map((_id, i) => st.lanes[i]?.locks?.slice()),
        // (a master knob with a cable: the cable plays on, as it did while the editor played)
        masters: laneIds.map((id) => (wiringOf(c).knob(mi, `master ${id}`)?.cable ? null : m.knobs.find((k) => k.id === `master ${id}`)?.value ?? null)), stepLocks: laneIds.map((_id, i) => m.tables?.steplocks?.[i] ?? 0),
        settings: copySettings(st.editorSettings ?? chainSettings) });
      // follow on: the tape is the editor, taken at every evaluation, so it keeps the edits when follow goes off and the editor loads another slot before the next one (a click on a
      // slot)
      if (rt.tape && rt.followBefore === true && st.active === rt.sw.playing) rt.tape = editorTape(rt.sw.playing);
      // (at the start the tape is what the editor holds when it holds the slot that plays: a project plays as it did when it was saved, one stored by an older version too)
      if (!rt.tape) rt.tape = st.active === rt.sw.playing ? editorTape(rt.sw.playing) : slotTape(rt.sw.playing);
      else if (rt.tape.slot !== rt.sw.playing) rt.tape = slotTape(rt.sw.playing);
      // follow going on: the editor shows the tape (what plays; its edits red against the slot)
      if (rt.followBefore === false && follow) {
        const tape = rt.tape;
        store.show?.(rt.sw.playing);
        st.lanes.forEach((l, i) => {
          if (tape.steps[i]) l.steps = tape.steps[i]!.slice();
          l.locks = tape.locks[i]?.slice();
        });
        st.loadedMasters = laneIds.map((_id, i) => tape.masters[i] ?? m.knobs.find((k) => k.id === `master ${laneIds[i]}`)?.value ?? 0);
        st.editorSettings = tape.settings ? copySettings(tape.settings) : null;
        st.takenEmpty = tape.stepLocks.every((x) => !(x > 0)) && !st.filled[rt.sw.playing];
      }
      rt.followBefore = follow;
      // what a slot plays with: the slot that plays the editor's with follow on (a load's until the page has put them into the knobs), else the tape's; another slot its own; a slot
      // without: the module's
      const settingsFor = (slot: number): SlotSettings => (slot === rt.sw.playing && follow ? st.editorSettings ?? chainSettings
        : slot === rt.sw.playing && rt.tape?.slot === slot ? rt.tape.settings ?? chainSettings : st.memSettings[slot] ?? chainSettings);
      // the lengths of the lanes (a lane set to 0 follows the length knob; a lane the settings do not know: its own); the first lane is the master. A cable on a knob drives the
      // slot's value as it drives the knob's own
      const loopOf = (s: SlotSettings) => {
        const knobLen = Math.max(1, Math.round(liveKnob(c, mi, "length", ctx, s.length)));
        const lanes = laneIds.map((_id, i) => s.lanes[i] ?? chainSettings.lanes[i]);
        const lengths = lanes.map((l) => (l.length > 0 ? l.length : knobLen));
        return { s, lanes, lengths, len: lengths[0] ?? 0, from: liveKnob(c, mi, "from", ctx, s.from), to: liveKnob(c, mi, "to", ctx, s.to), play: liveChoice(c, mi, "play", ctx, s.play) };
      };
      // the lanes of a loop for the steps ahead: a free lane (a lane loop on a lane of its own length) counts the head's advances
      const aheadOf = (l: ReturnType<typeof loopOf>): LaneAhead[] => l.lanes.map((x, i) => ({ len: l.lengths[i], free: x.loop > 0 && x.length > 0, from: x.from, to: x.to }));
      const slotBefore = rt.sw.playing;
      let loop = loopOf(settingsFor(slotBefore));
      // the `left` input as it stands (a countdown, read before the head moves: a goto cued lands when it runs out)
      // the whole division of the `step` events: `pre div` times `div`
      const preDiv = (): number => Math.max(1, Math.round(liveKnob(c, mi, "prediv", ctx)));
      const divOf = (): number => preDiv() * Math.max(1, Math.round(liveKnob(c, mi, "div", ctx)));
      const leftCable = liveSlot(c, mi, "left", ctx);
      const leftNow = leftCable && leftCable.length > 0 && Number.isFinite(leftCable[0]) ? Math.max(0, Math.round(leftCable[0])) : null;
      // (it runs out when it reads 0, or on a `step` event when it came up or the value before was 1: the song stepped. An evaluation without a step event — a gated lane's dip, a knob
      // — runs nothing out. A frozen song counts on: its `left` runs out as it would)
      const eventsNow = ticksOf(liveSlot(c, mi, "step", ctx)) ?? 0;
      const stepEvents = eventsNow > 0;
      const leftRan = leftNow !== null && (leftNow === 0 || (stepEvents && rt.leftPrev !== null && (leftNow > rt.leftPrev || rt.leftPrev === 1)));
      // (a goto cued that lands now at a cue point other than the loop end: a slot pending for the same point lands with it)
      const gotoCued = rt.control.goto !== null && rt.control.gotoAt === "cue";
      // a goto cued lands at the cue point: the loop end; the step on which the next advance reaches the `cue steps` grid; the rise of the sync;
      // the `left` input running out
      const cueAtNow = Math.round(liveChoice(c, mi, "cueat", ctx));
      const gotoCue = ((): { loopEnd: boolean; now: boolean; event?: boolean } => {
        if (leftNow !== null) return { loopEnd: false, now: leftRan, event: true };
        if (cueAtNow === 0) return { loopEnd: true, now: false };
        if (cueAtNow === 1) {
          const every = CUE_STEPS[Math.round(liveChoice(c, mi, "cuesteps", ctx))] ?? 16;
          const [lo, hi] = loopRange(loop.len, loop.from, loop.to);
          return { loopEnd: false, now: ((rt.player.st.passAdvances + 1) % (hi - lo + 1)) % every === 0 };
        }
        const k = cueAtNow - 2;
        const cable = liveSlot(c, mi, `sync ${k + 1}`, ctx);
        return { loopEnd: false, now: rt.syncs.risesNow(k, cable), event: true };
      })();
      // forward only, one step at a time: no direction, stride, bounce ends, seed or weights
      let o = rt.player.play({ len: loop.len, from: loop.from, to: loop.to, direction: 0, play: loop.play,
        stride: 1, ends: 0, weights: [], seed: 0, hashKey,
        div: divOf(), prediv: preDiv(), step: liveSlot(c, mi, "step", ctx), reset: liveSlot(c, mi, "reset", ctx), pos: liveSlot(c, mi, "pos", ctx), setPos: liveSlot(c, mi, "set pos", ctx),
        // freeze, goto and the markers that take the head along at its next step (shared with the Head)
        ...rt.control.inputs(frozen, atPassEnd, gotoCue) });
      rt.control.after(o);
      // the slot that plays: the editor with follow on, else the tape; another slot its memory. The lead and tail cells are the slot's; with follow on the slot that plays has the
      // editor's (its edits not stored), as its steps
      const sourceOf = (slot: number): "editor" | "tape" | "memory" => (slot !== rt.sw.playing ? "memory" : follow && st.active === slot ? "editor" : "tape");
      // (the module is a value: an edit makes a new one and a new node, so a slot's cells are worked out once for the node; the editor's under a key of their own)
      const edges = (slot: number) => {
        const key = sourceOf(slot) === "editor" ? -1 - slot : slot;
        return edgeMemo.get(key) ?? edgeMemo.set(key, key < 0 ? editorEdges(m, slot) : edgesOf(m, slot)).get(key)!;
      };
      // a goto that lands where the pass would end is a pass start for the switch (a pending slot lands), but no whole pass ended (no tail)
      const passLanding = o.landed === "pass";
      // the sync inputs, every one that is patched, measured all the time: a rise now, the head's advances since the last rise and between
      // the two before (its next rise is expected as many advances after the last)
      const syncs = rt.syncs.measure((n) => liveSlot(c, mi, `sync ${n}`, ctx), o.advances + o.held, eventsNow);
      // the cue point (`cue at`): the loop end (none here), every `cue steps` steps of the pass (counted from its start: the loop end too), or a sync input
      const cueAt = cueAtNow;
      let sync: { rose: boolean; left: number | null } | undefined;
      if (cueAt === 1) {
        const every = CUE_STEPS[Math.round(liveChoice(c, mi, "cuesteps", ctx))] ?? 16;
        const index = rt.player.st.passAdvances;
        const span = o.hi - o.lo + 1;
        sync = { rose: (o.advances > 0 || o.held > 0 || passLanding) && index % every === 0, left: Math.min(every - (index % every), span - index) };
      } else if (cueAt >= 2) sync = syncs[cueAt - 2];
      // (the steps until `cue at`'s point: what a slot cued on the page counts down to, also while `left` is patched)
      const cueAtLeft = sync ? sync.left : (o.hi - o.lo + 1) - rt.player.st.passAdvances;
      // the `left` input: a change on `mem` by cable comes with a countdown (a song Sequencer's `left`, in `step` events); the switch it asks
      // for lands when it runs out: the value read is 0, or not lower than the one before (the song stepped). This Sequencer's steps are as many events divided by its div. The page's
      // and `load`'s requests keep `cue at`
      if (leftNow === null) rt.leftArmed = false;
      // (only an ask that can arm: with `slot change` ignore, or naming the slot that plays, `next` leaves the cue point as it is — the pass's end decides the tail)
      const memAsk = mode !== IGNORE && asks.some((a) => a.next === true && a.slot !== rt.sw.playing);
      const byLeft = leftNow !== null && (rt.leftArmed || memAsk);
      if (byLeft) {
        const ran = leftNow === 0 || (rt.leftArmed && leftRan);
        sync = { rose: ran, left: leftNow === 0 ? 0 : Math.ceil(leftNow / divOf()) };
      }
      // (remembered at every evaluation: a song whose step length comes by a late cable corrects its `left` between two step events, 16 then 48: the next step's 47 is no rise.
      // Without a step event nothing runs out, so this loses no landing)
      rt.leftPrev = leftNow;
      // a cue legato that lands in `left` advances: which lanes it puts on their first step (only those play its lead)
      const landsOnFirst = (left: number | null): boolean[] | undefined => {
        const pending = rt.sw.pending;
        if (pending === null || !rt.sw.pendingLegato || left === null) return undefined;
        const tl = loopOf(settingsFor(pending));
        const [lo, hi] = loopRange(tl.len, tl.from, tl.to);
        const p = Math.min(hi, Math.max(lo, headAhead(left, { pos: o.pos, lo: o.lo, hi: o.hi, oneShot: loop.play === 1, fresh: rt.player.fresh })));
        const lanesT = aheadOf(tl);
        const inLine = (q: number) => tl.lanes.map((l) => (l.from > 0 || l.to > 0 ? q - lo : q));
        const first = lanesAhead(0, { pos: lo, lo, hi, oneShot: false, fresh: false }, lanesT, inLine(lo));
        const there = lanesAhead(0, { pos: p, lo, hi, oneShot: false, fresh: false }, lanesT, inLine(p));
        return there.map((k, i) => k === first[i]);
      };
      const cueLanding = gotoCued && o.landed === "step";
      if (cueLanding && sync) sync = { ...sync, rose: true };
      const ev = { index: rt.player.st.passAdvances, span: o.hi - o.lo + 1, moved: o.advances > 0 || o.held > 0 || passLanding,
        passStart: passLanding || (o.loop && (o.advances > 0 || o.held > 0) && !o.jumped && !o.reset), reset: o.reset,
        jumped: o.jumped && !cueLanding, jumpedToStart: o.jumped && o.pos === o.lo, wholeRange: !passLanding && !o.posOnly && o.lo === 0 && o.hi === loop.len - 1, ...(sync ? { cue: sync, landsOnFirst: landsOnFirst(sync.left) } : {}) };
      const before = rt.sw.playing;
      const landsBefore = rt.sw.lands ?? 0;
      moveSwitch(rt.sw, ev);
      // (a slot that lands with a goto: the goto's step is where the head goes)
      if (cueLanding) rt.sw.restart = false;
      for (const a of asks) {
        // (a change with a countdown is armed, not played at once: play now keeps the places as cue legato does)
        const withLeft = byLeft && a.next === true;
        if (withLeft && leftNow! > 0) {
          rt.sw.onOne = false;
          rt.sw.cueOne = false;
        }
        // (decided after the head moved: the slot the song's step landed is the one `mem` names then)
        if (a.unlessPlaying && (a.slot === rt.sw.playing || mode === IGNORE)) continue;
        if (a.now) {
          loadNow(rt.sw, a.slot);
          rt.leftArmed = false;
          continue;
        }
        // (`next` naming the slot that plays: nothing switches, the pattern runs on; a switch armed before is taken back)
        const asked = a.next === true && a.slot === rt.sw.playing ? CUE_LEGATO : a.mode ?? mode;
        const r = request(rt.sw, a.slot, withLeft && asked === PLAY_NOW ? CUE_LEGATO : asked, a.kind);
        if (r !== "ignored") rt.leftArmed = withLeft && r === "pending";
      }
      if (rt.sw.pending === null) rt.leftArmed = false;
      const playing = rt.sw.playing;
      // a slot that landed (the slot that plays landing again too): its copy is the tape now
      if (rt.tape.slot !== playing || rt.tape.lands !== (rt.sw.lands ?? 0)) {
        rt.tape = slotTape(playing);
        // (follow on, the slot that plays landing again: the editor drops its temporary edits, the slot as stored)
        if (follow && st.active === playing) store.show?.(playing);
      }
      // a slot that lands plays its own loop: at a pass start the head starts it on its first step (now), else it follows the new loop from its next step
      // (frozen,: the head stays on its step; a restart starts the pass count again)
      const startOver = (l: ReturnType<typeof loopOf>): void => {
        if (frozen) {
          rt.player.st.passAdvances = 0;
          return;
        }
        const r = rt.player.startPass(l.len, l.from, l.to, l.play);
        o = { ...o, pos: r.lo, lo: r.lo, hi: r.hi };
      };
      if (playing !== before) {
        const next = loopOf(settingsFor(playing));
        // (a cue that lands at a sync with restart: the head starts the new slot on its first step now)
        if (!o.reset && (rt.sw.restart || (ev.passStart && !sync && (next.len !== loop.len || next.from !== loop.from || next.to !== loop.to || next.play !== loop.play)))) {
          startOver(next);
          if (rt.sw.restart) ev.index = 0;
        }
        loop = next;
      } else if (rt.sw.restart && !o.reset) {
        // (a cue restart of the slot that plays: it starts again on its first step)
        startOver(loop);
        ev.index = 0;
      }
      const { lengths, len } = loop;
      store.setPlaying?.(playing);
      // follow: the editor shows the slot that plays (playback: no load counted, no undo step; the edits of the slot before are gone)
      if (follow && st.active !== playing) store.show?.(playing);
      // the passes of each lane (step conditions): a lane's pass ends when it wraps to its first step (an advance that does not move its step on: also a lane of one step, and a shorter
      // lane that starts again with the master); every lane is on pass 1 when a slot lands, at a start and a reset
      // the step each lane reads: a main lane the step at the head; a free lane counts the head's advances over its own length and does not start again with the main
      // loop; it comes back in line with the head on a reset, when a slot lands, on a jump or a landing goto and with a number on `pos`
      const inLine = o.reset || rt.sw.playing !== before || rt.sw.restart || o.jumped || o.posOnly || o.landed !== null;
      // a lane loop with steps of its own runs round them; in line it counts the head's steps into the main loop, so a reset is its start
      // the div that plays (the knob with its cable), for the line inside a step
      const div = divOf();
      lengths.forEach((_n, i) => {
        // (a lane of `main` length always plays the main loop)
        if (!(loop.lanes[i].loop > 0) || !(loop.lanes[i].length > 0)) { rt.free[i] = undefined; return; }
        const own = loop.lanes[i].from > 0 || loop.lanes[i].to > 0;
        rt.free[i] = inLine || rt.free[i] === undefined ? (own ? o.pos - o.lo : o.pos) : rt.free[i]! + o.advances;
      });
      // the step each lane reads now (and, the same function, at the next step: `next n`)
      const place: HeadPlace = { pos: o.pos, lo: o.lo, hi: o.hi, oneShot: loop.play === 1, fresh: rt.player.fresh };
      const at = lanesAhead(0, place, aheadOf(loop), rt.free);
      if (o.reset || rt.sw.playing !== before || rt.sw.restart || rt.lanePass.length === 0) rt.lanePass = at.map(() => 1);
      if (o.reset || rt.sw.playing !== before || rt.sw.restart) rt.decided = [];
      // (also a new number on `pos` alone and a jump by `set pos`: steps of the head that are no advances)
      else if (o.advances > 0 || (o.step && (o.posOnly || o.jumped))) rt.lanePass = at.map((k, i) => (k <= (rt.laneAt[i] ?? 0) ? (rt.lanePass[i] ?? 1) + 1 : rt.lanePass[i] ?? 1));
      rt.laneAt = at;
      // `fill` and `pre` are read when the head steps and held for the step
      if (o.step || rt.pre.length !== laneIds.length) {
        const fill = liveSlot(c, mi, "fill", ctx);
        rt.fill = !!fill && fill.some((v) => v >= SIGNAL_HALF);
        const pre = liveSlot(c, mi, "pre", ctx);
        // the random decision of the step before on the lane's voice: 127 played, 0 dropped: the flag takes it; 64 (none) or no value: the flag stays
        if (rt.pre.length !== laneIds.length) rt.pre = laneIds.map(() => null);
        laneIds.forEach((_id, i) => {
          const v = pre?.[laneVoice(m, i) - 1];
          if (v === undefined || !Number.isFinite(v)) return;
          const seven = to7(v);
          if (seven !== 64) rt.pre[i] = seven > 64;
        });
      }
      const r = edgeCells(rt.sw, ev, edges);
      // a lane with step locks: an unlocked step plays the master, the knob's (with its cable) for the editor, the stored one for a slot
      const tapesOf = (slot: number, lens: readonly number[], source = sourceOf(slot)): number[][] => laneIds.map((id, i) => {
        const editor = source === "editor";
        const tape = source === "tape" ? rt.tape! : null;
        const steps = editor ? st.lanes[i]?.steps : tape ? tape.steps[i] : st.memory[slot]?.[i];
        const raw = Array.from({ length: Math.min(lens[i], 128) }, (_x, k) => steps?.[k] ?? lowOf(i));
        // (the slot's own step locks: the editor's lane table, a stored slot's settings, none in a slot nobody stored into)
        const slotLocks = editor ? (m.tables?.steplocks?.[i] ?? 0) : tape ? tape.stepLocks[i] ?? 0 : st.memory[slot] ? (st.memSettings[slot]?.lanes[i]?.locks ?? m.tables?.steplocks?.[i] ?? 0) : 0;
        if (!(slotLocks > 0) || cond(i)) return raw;
        const locks = editor ? st.lanes[i]?.locks : tape ? tape.locks[i] : st.memLocks[slot]?.[i];
        const knob = liveKnob(c, mi, `master ${id}`, ctx);
        const master = editor ? knob : tape ? tape.masters[i] ?? knob : st.memMasters[slot]?.[i] ?? knob;
        const snap = snapStep(m.tables?.fmt?.[i] ?? 0, m.tables?.snap?.[i] ?? 0);
        return raw.map((v, k) => lockedStep(v, (locks?.[k] ?? 0) > 0, master, snap));
      });
      const tapes = tapesOf(playing, lengths);
      const now = ctx.now ?? 0;
      const values: number[] = [];
      laneIds.forEach((id, i) => {
        const loop = readTape(tapes[i], at[i]);
        const merged = loop === null ? null : mergeCell(loop, r.cells[i] ?? null);
        // a condition lane: high where the step's condition is true on the lane's pass
        const truth = merged === null || !cond(i) ? null : conditionTrue(merged, { pass: rt.lanePass[i] ?? 1, fill: rt.fill, pre: rt.pre[i] ?? null });
        const out = truth === null ? merged : truth ? SIGNAL_MAX : 0;
        // a step that decides (step select, fill, first and their opposites; not pre and !pre, they read the flag) sets the flag to its result; a random decision of its hit in Drums,
        // read at the next step, sets it again: the flag is the latest decision
        if (truth !== null && decides(merged!)) rt.pre[i] = truth;
        // the step's last decision, for the page (a loop step, not a lead or tail cell; a step without a condition decides nothing)
        if (truth !== null && o.step && (r.cells[i] ?? null) === null && decodeCondition(merged!).kind !== 0 && tapes[i].length > 0) {
          const k = at[i] % tapes[i].length;
          const row = (rt.decided[i] ??= []);
          while (row.length < tapes[i].length) row.push(-1);
          row[k] = truth ? 1 + conditionDot(merged!, rt.lanePass[i] ?? 1) : 0;
        }
        const value = rt.player.laneValue(id, out, o.step, gated(i), now);
        write(`value ${id}`, value === null ? [] : [value]);
        values[i] = value ?? 0;
      });
      // `group g`: the value of each lane at the head at the place of its voice, 0 where no lane is (as a Turing's groups; the loops are on `tape n`). A group of only
      // condition lanes is high where no lane is: a voice without a condition plays, so a Math `min` with a velocity group lets the voices without a condition through
      // `next g`: the value each lane gives at the next step: of the slot that lands on it (a pending slot at the loop end, or at a cue point one
      // advance away), at the place it lands (restart: the start of its loop; legato: the head's next place). No lead or tail cells (they belong to the switch as it happens).
      // Frozen: the step that plays (a goto or a slot that lands at the next step: there).
      // the steps until the next cue point: the `left` input as it stands (patched), the cue point's, or the loop end's; a waiting goto: 1 (now) or as many
      const cueLeft = leftNow !== null ? Math.ceil(leftNow / div) : sync ? sync.left : (o.hi - o.lo + 1) - rt.player.st.passAdvances;
      const gotoLeft = rt.control.goto === null ? null : rt.control.gotoAt === "now" ? 1 : cueLeft;
      // the events of `step` until the head's next advance (the div counts them): the `left` output, and the field's count of the steps before div
      const untilAdvance = rt.player.div.started ? Math.max(1, div - rt.player.div.skip) : 1;
      // (cue at a sync: its measured events, when known)
      const syncEvents = leftNow === null && cueAtNow >= 2 ? syncs[cueAtNow - 2].events : null;
      // (steps of this Sequencer as events of `step`: what the page counts)
      const asEvents = (steps: number | null): number | null => (steps === null ? null : steps <= 0 ? 0 : (steps - 1) * div + untilAdvance);
      const cueEvents = leftNow !== null ? leftNow : syncEvents !== null ? syncEvents : asEvents(cueLeft);
      // the page's countdowns in events too: a pending slot (to `cue at`'s point, or `left` running out) and a waiting goto (now: the next `pre div` step)
      const pre = preDiv();
      const untilPre = rt.player.div.started ? pre - (rt.player.div.skip % pre) : 1;
      const cueAtEvents = cueAtNow >= 2 && syncs[cueAtNow - 2].events !== null ? syncs[cueAtNow - 2].events : asEvents(cueAtLeft);
      const pendingLeft = rt.sw.pending === null ? null : rt.leftArmed ? cueEvents : cueAtEvents;
      const gotoLeftShown = rt.control.goto === null ? null : rt.control.gotoAt === "now" ? untilPre : cueEvents;
      const nextValues = ((): number[] => {
        const span = o.hi - o.lo + 1;
        // (a goto that lands on the next step: the lanes at its step, the slot that plays)
        if (rt.control.goto !== null && gotoLeft === 1) {
          const p = Math.min(o.hi, Math.max(o.lo, rt.control.goto));
          const there = lanesAhead(0, { ...place, pos: p, fresh: false }, aheadOf(loop), loop.lanes.map((l) => (l.from > 0 || l.to > 0 ? p - o.lo : p)));
          return laneIds.map((_id, i) => {
            const v = readTape(tapes[i], there[i]);
            if (v === null) return 0;
            return !cond(i) ? v : conditionTrue(v, { pass: rt.lanePass[i] ?? 1, fill: rt.fill, pre: rt.pre[i] ?? null }) ? SIGNAL_MAX : 0;
          });
        }
        const pending = rt.sw.pending;
        const landsNext = pending !== null && (sync ? sync.left === 1 : !(loop.play === 1) && rt.player.st.passAdvances >= span - 1);
        // (frozen: the step that plays, or the slot that lands at the frozen step)
        if (frozen && !landsNext) return values;
        const target = landsNext ? pending! : playing;
        const tl = target === playing ? loop : loopOf(settingsFor(target));
        const lanesT = aheadOf(tl);
        let nextAt: number[];
        if (!landsNext) nextAt = lanesAhead(1, place, lanesT, rt.free);
        else {
          // (restart: the new loop's first step; legato: the head's next place; a free lane comes in line with the head when a slot lands)
          const [lo, hi] = loopRange(tl.len, tl.from, tl.to);
          const p = frozen ? Math.min(hi, Math.max(lo, o.pos)) : !sync || !rt.sw.pendingLegato ? lo : Math.min(hi, Math.max(lo, headAhead(1, place)));
          nextAt = lanesAhead(0, { pos: p, lo, hi, oneShot: tl.play === 1, fresh: false }, lanesT, tl.lanes.map((l) => (l.from > 0 || l.to > 0 ? p - lo : p)));
        }
        const tapesT = target === playing ? tapes : tapesOf(target, tl.lengths);
        const moves = headAhead(1, place) !== o.pos || (span === 1 && !(loop.play === 1) && !place.fresh);
        return laneIds.map((_id, i) => {
          const v = readTape(tapesT[i], nextAt[i]);
          if (v === null) return 0;
          if (!cond(i)) return v;
          const pass = landsNext ? 1 : moves && nextAt[i] <= at[i] ? (rt.lanePass[i] ?? 1) + 1 : rt.lanePass[i] ?? 1;
          return conditionTrue(v, { pass, fill: rt.fill, pre: rt.pre[i] ?? null }) ? SIGNAL_MAX : 0;
        });
      })();
      lanePlaces(m).places.forEach((places, g) => {
        const lanesIn = places.filter((i) => i >= 0);
        const gap = lanesIn.length > 0 && lanesIn.every(cond) ? SIGNAL_MAX : 0;
        write(`group ${g}`, places.map((i) => (i < 0 ? gap : (values[i] ?? 0))));
        write(`next ${g}`, places.map((i) => (i < 0 ? gap : (nextValues[i] ?? 0))));
      });
      // `left`: the events of `step` until the head's next advance (the div counts them)
      write("left", [untilAdvance]);
      write("step", [stepOut(o) ? SIGNAL_MAX : 0]);
      write("loop", [o.loop ? SIGNAL_MAX : 0]);
      // `landed`: a slot landed in this evaluation (the slot that plays again too), or a reset: what a Sequencer down the stream can take as its reset
      write("landed", [(rt.sw.lands ?? 0) !== landsBefore || o.reset ? SIGNAL_MAX : 0]);
      write("mem", [playing + 1]);
      // what the page compares the edit buffer with: the slot it holds as stored; none with follow and write through on (the edits are in the
      // slot). The editor's own lengths: its loop settings
      const sel = st.active;
      const edLoop = sel === playing && follow ? loop : loopOf(st.editorSettings ?? chainSettings);
      const edLengths = edLoop.lengths;
      const stored = through ? null : laneIds.map((_id, i) => Array.from({ length: Math.min(edLengths[i], 128) }, (_x, k) => st.memory[sel]?.[i]?.[k] ?? lowOf(i)));
      // (a step-lock lane's unlocked steps at the slot's master)
      const storedShown = stored === null ? null : tapesOf(sel, edLengths, "memory");
      // the editor's edits that store would keep and revert would drop (the page dims the two without): a step, a lock or a master of a lane with locks that is not as stored
      const changed = stored !== null && laneIds.some((id, i) => {
        const n = Math.min(edLengths[i], 128);
        const lane = st.lanes[i];
        for (let k = 0; k < n; k++) {
          if ((lane?.steps[k] ?? lowOf(i)) !== stored[i][k]) return true;
          if (((lane?.locks?.[k] ?? 0) > 0) !== ((st.memLocks[sel]?.[i]?.[k] ?? 0) > 0)) return true;
        }
        const master = st.memMasters[sel]?.[i];
        // (a slot stored before the lane had step locks keeps no master for it: store would keep one)
        // (the knob's own value: a store keeps that, not what its cable makes of it)
        return (m.tables?.steplocks?.[i] ?? 0) > 0 && (master === undefined || master !== (m.knobs.find((k) => k.id === `master ${id}`)?.value ?? 0));
      }) || (stored !== null && !!st.memSettings[sel] && !sameSettings(edLoop.s, st.memSettings[sel]));
      const decided = laneIds.map((_id, i) => (cond(i) ? Array.from({ length: tapes[i].length }, (_x, k) => rt.decided[i]?.[k] ?? -1) : null));
      rt.shown = { tapes, pos: o.pos, len, lo: o.lo, hi: o.hi, playing, pending: rt.sw.pending, stored: storedShown, changed, decided, goto: rt.control.goto, at,
        storedSettings: stored === null ? null : st.memSettings[sel] ?? null, phase: rt.player.phase(div), div, cueLeft: cueEvents, left: pendingLeft, gotoLeft: gotoLeftShown,
        storedMasters: stored === null ? null : laneIds.map((_id, i) => st.memMasters[sel]?.[i] ?? null), through: !!through, edgeAt: r.at };
    },
  };
}

