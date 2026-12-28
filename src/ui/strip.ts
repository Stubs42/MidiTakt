// The strip's model: the chain (chain.ts) and what needs the modules there are (the registry): adding a module,
// bringing an older chain up to date, the example chains, and the route of live MIDI through the strip.

import { handleOf, type Handle } from "../engine/stream.ts";
import { SIGNAL_HALF, noteOf, ticksOf, to7 } from "../platform/signal.ts";
import { rowsOf } from "../modules/midi-in/ops.ts";
import type { Signal } from "../platform/signal.ts";
import { MODULE_KINDS } from "../modules/registry.ts";
import { SCALE_NAMES } from "../modules/scale/definition.ts";
import { scaleOf, sortPairs } from "../modules/scale/pairs.ts";
import { upgradeScale } from "../modules/scale/ops.ts";
import { hashKey } from "../core/hash.ts";
import { upgradeKnobs } from "../modules/knobs/ops.ts";
import { upgradeIntegra } from "../modules/integra/model.ts";
import { upgradeMix } from "../modules/mix/ops.ts";
import { upgradeMathOperands } from "../modules/math/model.ts";
import { heldKnobRuntimeId, removeModule, hueOf, listDefault, modeOf, inputCanScale, liveSlot, mapModule, isEventType, providerType, outputsOf, outputsWithChoices, resolve, follow, providerKey, setConn as setConnPlain, withChoiceRanges, withUserRange, wiringOf, freezeChain, remapModuleConnections } from "./chain.ts";
import { fixFuncUnits } from "../modules/funcgen/ops.ts";
import { upgradeLaneGrids, upgradeLaneVoices } from "../modules/turing/ops.ts";
import { LANES_MAX, isStepless, keepsLoops } from "../modules/turing/core.ts";
import { autoSlot, mkSlot, savedKnobSettings } from "../modules/helpers.ts";
import { masterKnob } from "../modules/turing/ops.ts";
import type { Chain, Conn, InSlot, Knob, Module, ModuleKind } from "../modules/types.ts";
import { isSysExDevice } from "../modules/types.ts";
import type { LiveContext, LiveNode, LiveRoute, LiveVoice, LiveOutput } from "../platform/live.ts";
import { ccSpacingOf } from "../modules/midi-out/ops.ts";
import { clockConnOf, CLOCK_RENAMES } from "../modules/sync.ts";

// everything that was in this file is still reached from here
export * from "./chain.ts";

/** Connect an input or a knob (see chain.ts); a function generator that has lost its tempo goes to ms. */
export const setConn: typeof setConnPlain = (...args) => fixFuncUnits(setConnPlain(...args));
export * from "../modules/publish/ops.ts";
export * from "../modules/midi-out/ops.ts";
export * from "../modules/devices.ts";
export { notConnected } from "../modules/helpers.ts";
export { MODULE_KINDS, SCALE_NAMES, scaleOf, sortPairs };

/**
 * Add a module of a kind at position `at` (clamped to the strip; a Clip only if the strip has none).
 * It gets a free id and the first colour no module has. Nothing else changes: the auto connections
 * around it find their way by themselves, and the new module's inputs start on auto.
 */
export function addModule(c: Chain, type: string, at: number): Chain {
  const k = MODULE_KINDS.find((x) => x.type === type);
  if (!k || (k.single && c.modules.some((m) => m.type === type))) return c;
  const index = Math.max(0, Math.min(c.modules.length, at));
  const ids = new Set(c.modules.map((m) => m.id));
  let id = type;
  for (let n = 2; ids.has(id); n++) id = `${type}${n}`;
  const hues = new Set(c.modules.map((m) => m.hue));
  let hi = 0;
  while (hues.has(hueOf(hi))) hi++;
  const mods = [...c.modules];
  const made0 = k.make(id, hueOf(hi));
  const base = { ...made0, inputs: made0.inputs.map(autoSlot) };
  const made = { ...base, knobs: base.knobs.map((knob) => knob.defaultUserRange ? withChoiceRanges([knob], base.choices)[0] : knob) };
  // a module that draws random values gets an id of its own (random, so that modules of different Tracks differ unless the user wants them to be alike)
  mods.splice(index, 0, made.knobs.some((x) => x.id === "id") ? { ...made, knobs: made.knobs.map((x) => (x.id === "id" ? { ...x, value: 1 + Math.floor(Math.random() * 16383) } : x)) } : made);
  // a function generator without a tempo before it is in ms
  return fixFuncUnits({ ...c, modules: mods });
}

/**
 * The route of a chain, worked out once for it: a chain is immutable (every edit makes another one), and the engine asks for its route at every step of the timer.
 * (What the page shows of a route is the same route: the route does not keep anything that changes over time.)
 */
const routes = new WeakMap<Chain, LiveRoute | null>();

/** What the strip does at the moment (platform/live.ts). Every module that has something to do over time or works on signals is evaluated in the order of the strip; MIDI in
 * puts its voices, controllers and keys on its outputs, MIDI out plays what is on the cables of its inputs. A Track without a MIDI out still evaluates its modules (a Track that
 * makes seeds or a scale for the others); a Track with nothing live in it has no route. */
export function liveRouteOf(c: Chain): LiveRoute | null {
  const known = routes.get(c);
  if (known !== undefined) return known;
  freezeChain(c);
  const route = routeOf(c);
  routes.set(c, route);
  return route;
}

/** Whether a module kind has live code of its own (it is evaluated by the live path). One answer for the route and for what may stand between MIDI in and MIDI out. */
const hasLiveCode = (k: ModuleKind | undefined): boolean => !!k?.node;

function routeOf(c: Chain): LiveRoute | null {
  const o = c.modules.findIndex((m) => m.type === "midi-out");
  const kindOf = (m: Module) => MODULE_KINDS.find((k) => k.type === m.type);
  const list = <T>(pick: (k: ModuleKind) => ((c: Chain, at: number) => T) | undefined): T[] => c.modules.flatMap((m, at) => { const f = pick(kindOf(m) ?? ({} as ModuleKind)); return f ? [f(c, at)] : []; });
  if (o < 0 && !c.modules.some((m) => hasLiveCode(kindOf(m)))) return null;
  const heldKnobIds = c.modules.flatMap((m, mi) => m.knobs
    .filter((k) => k.holdOnChange && wiringOf(c).knob(mi, k.id)?.cable)
    .map((k) => heldKnobRuntimeId(m.id, k.id)));
  const sysexInputs = c.modules.flatMap((m, at) => isSysExDevice(m) && wiringOf(c).input(at, "sysex")
    ? [{ module: m.id, read: (ctx: LiveContext) => liveSlot(c, at, "sysex", ctx) }] : []);
  const nodes = c.modules.flatMap((m, at) => {
      const f = kindOf(m)?.node;
      if (!f) return [];
      const node = f(c, at);
      // (the outputs that are events: those of an event type, and those the node says are, the controllers that came in to a MIDI in)
      const events = [...new Set([...Object.entries(m.outTypes ?? {}).filter(([, t]) => isEventType(t)).map(([out]) => out), ...(node.events ?? [])])];
      return [events.length > 0 ? { ...node, events } : node];
    });
  const common = {
    nodes,
    ...(heldKnobIds.length ? { heldKnobIds: new Set(heldKnobIds) } : {}),
    // the modules that take MIDI from a port
    listens: list((k) => k.listener),
    // who reads each output and each published name: a change marks them (PASSES step 5, stage 2)
    readers: readersOf(c),
    busReads: [...wiringOf(c).liveKeys().buses].map(handleOf),
    eventReads: eventReadsOf(c, nodes, false),
    eventWaits: [...eventReadsOf(c, nodes, true).values()].flat(),
    outIds: c.modules.filter((m) => m.type === "midi-out").map((m) => m.id),
    ...(sysexInputs.length ? { sysexInputs } : {}),
  };
  if (o < 0) {
    return { outChannel: 1, outDevice: "", fixedVelocity: null, ccRows: [], ...common };
  }
  const [first, ...more] = c.modules.flatMap((m, at) => (m.type === "midi-out" ? [outputOf(c, at)] : []));
  return {
    ...first,
    // every further MIDI out plays its own cables on its own channel and device
    ...(more.length > 0 ? { more } : {}),
    ...common,
  };
}

/**
 * The cables of the event inputs of each module (by id): while one carries a list, the module runs in every pass (it counts what is there, as it did in every evaluation).
 * `eventsOnly`: without the cables from a level (a value, a gate: an output or a published name of such a type; one of a type not known stays in): only an event makes a pass of its
 * own, a list that is always there would keep the Track from ever being quiet (PASSES step 5, stage 3).
 */
function eventReadsOf(c: Chain, nodes: readonly LiveNode[], eventsOnly: boolean): Map<string, Handle[]> {
  const w = wiringOf(c);
  const out = new Map<string, Handle[]>();
  // (an output is an event as the route takes it: its node lists it; else by the type of what the slot reads, a published name, also one read late, by the type it is published with)
  const level = (mi: number, slot: InSlot): boolean => {
    const p = follow(c, resolve(c, mi, slot.name, slot.conn));
    if (!p) return false;
    const node = p.module !== null ? nodes.find((n) => n.id === p.module) : undefined;
    if (node) return !node.events?.includes(p.out);
    return !isEventType(providerType(c, p));
  };
  c.modules.forEach((m, mi) => {
    const hs = m.inputs.filter((s) => s.type === "event").flatMap((s) => { const cable = w.input(mi, s.name); return cable?.h === undefined || (eventsOnly && level(mi, s)) ? [] : [cable.h]; });
    if (hs.length) out.set(m.id, hs);
  });
  return out;
}

/**
 * The modules that read each handle (an output of the strip, a published name), in the order of the strip: only those that run in a pass (a node, and MIDI out, whose mark its
 * sending takes); a Publish module, whose rows the engine reads, would keep a mark that no run takes away, and its Track would never be quiet (PASSES step 5, stage 3).
 */
function readersOf(c: Chain): Map<Handle, string[]> {
  const w = wiringOf(c);
  const out = new Map<Handle, string[]>();
  c.modules.forEach((m, mi) => {
    if (m.type !== "midi-out" && !hasLiveCode(MODULE_KINDS.find((k) => k.type === m.type))) return;
    for (const h of w.readsOf(mi)) {
      const list = out.get(h);
      if (list) list.push(m.id);
      else out.set(h, [m.id]);
    }
  });
  return out;
}

/** What the MIDI out at place `o` sends. */
function outputOf(c: Chain, o: number): LiveOutput {
  const out = c.modules[o];
  const connected = (name: string): boolean => {
    const s = out.inputs.find((x) => x.name === name);
    return !!s && follow(c, resolve(c, o, s.name, s.conn)) !== null;
  };
  // the cable a CC row reads, as any slot: `module.output`, or a published name (null: not connected)
  const cableOf = (s: InSlot): string | null => {
    const p = follow(c, resolve(c, o, s.name, s.conn));
    if (!p) return null;
    return providerKey(p);
  };
  const notes = connected("gate") && connected("pitch") ? (ctx: LiveContext): LiveVoice[] => notesOf(c, o, ctx) : undefined;
  const preset = out.inputs.find((s) => s.name === "program change");
  const presetSource = preset && follow(c, resolve(c, o, preset.name, preset.conn))?.module;
  // the module that sends the program changes: a CC row fed by one of its knobs is sent again after a program change, since the device resets its controllers then
  const presetModule = c.modules.find((m) => m.id === presetSource);
  return {
    outChannel: Math.round(out.knobs.find((k) => k.id === "ch")?.value ?? 1),
    outDevice: out.device ?? "",
    ...(notes ? { notes } : {}),
    ...(connected("sysex") ? { sysex: (ctx: LiveContext) => liveSlot(c, o, "sysex", ctx) } : {}),
    // what it sends besides the notes comes from its cables
    ...(connected("pitchbend") ? { bend: (ctx: LiveContext) => liveSlot(c, o, "pitchbend", ctx) } : {}),
    ...(connected("aftertouch") ? { pressure: (ctx: LiveContext) => liveSlot(c, o, "aftertouch", ctx) } : {}),
    ...(connected("modwheel") ? { mod: (ctx: LiveContext) => liveSlot(c, o, "modwheel", ctx) } : {}),
    ...(connected("controllers") ? { controllers: (ctx: LiveContext) => liveSlot(c, o, "controllers", ctx) } : {}),
    // the system messages, the clock and the transport it forwards
    ...(connected("system") ? { system: (ctx: LiveContext) => liveSlot(c, o, "system", ctx) } : {}),
    ...(["clock", "start", "stop", "continue"].some(connected) ? { beat: (ctx: LiveContext) => ({ clock: connected("clock") ? liveSlot(c, o, "clock", ctx) : null, start: connected("start") ? liveSlot(c, o, "start", ctx) : null, stop: connected("stop") ? liveSlot(c, o, "stop", ctx) : null, cont: connected("continue") ? liveSlot(c, o, "continue", ctx) : null }) } : {}),
    // an event on it sends the CC values the spacing holds back at once (it forwards nothing)
    ...(connected("sync") ? { sync: (ctx: LiveContext) => liveSlot(c, o, "sync", ctx) } : {}),
    polyPressure: (out.choices?.find((x) => x.id === "atmode")?.value ?? 0) === 1,
    fixedVelocity: connected("velocity") ? null : 100,
    ...(connected("program") && connected("program change") ? {
      programChange: (ctx: LiveContext) => {
        const count = ticksOf(liveSlot(c, o, "program change", ctx)) ?? 0;
        const program = liveSlot(c, o, "program", ctx)?.[0];
        if (count === 0 || program === undefined) return null;
        return {
          count,
          program,
          msb: liveSlot(c, o, "bank msb", ctx)?.[0],
          lsb: liveSlot(c, o, "bank lsb", ctx)?.[0],
        };
      },
    } : {}),
    ccRows: out.inputs.filter((x) => x.cc !== undefined).map((x) => {
      const key = cableOf(x);
      return {
        cc: x.cc as number,
        key,
        // (the row reads its cable as every slot does, with its scaling)
        read: (ctx: LiveContext) => liveSlot(c, o, x.name, ctx),
        spacing: ccSpacingOf(out, x),
        sync: x.sync !== false,
        ...(presetModule && presetModule.knobs.some((k) => key === `${presetModule.id}.${k.id}`) ? { refreshOnProgram: true } : {}),
      };
    }),
  };
}

/** The voices MIDI out plays: one for each value on the cable of its gate; the pitch and the velocity of a voice are the values at the same place (the last one when the list is shorter). */
function notesOf(c: Chain, o: number, ctx: LiveContext): LiveVoice[] {
  const gate = liveSlot(c, o, "gate", ctx) ?? [];
  const pitch = liveSlot(c, o, "pitch", ctx) ?? [];
  const velocity = liveSlot(c, o, "velocity", ctx);
  // the pan of each voice, when the input `pan` is connected: the value at the same place (the last one when the list is shorter); the pressure the same way
  const pan = liveSlot(c, o, "pan", ctx);
  const pressure = liveSlot(c, o, "aftertouch", ctx);
  return gate.map((g, i) => {
    const note = noteOf(pitch[i] ?? pitch[pitch.length - 1] ?? 0);
    const v = velocity ? to7(velocity[i] ?? velocity[velocity.length - 1] ?? 0) : 100;
    return { key: i, pitch: note, gate: g >= SIGNAL_HALF, velocity: Math.max(1, Math.min(127, v)), ...(pan && pan.length > 0 ? { pan: to7(pan[i] ?? pan[pan.length - 1]) } : {}), ...(pressure && pressure.length > 0 ? { pressure: to7(pressure[i] ?? pressure[pressure.length - 1]) } : {}) };
  });
}

/** Why a Track has a module that does nothing yet: a module between MIDI in and MIDI out that has no live behaviour at all. Null if there is nothing to say. */
export function liveRouteProblem(c: Chain): string | null {
  const i = c.modules.findIndex((m) => m.type === "midi-in");
  const o = c.modules.findIndex((m) => m.type === "midi-out");
  if (i < 0 || o < 0 || o < i) return null;
  const live = (type: string): boolean => {
    const k = MODULE_KINDS.find((x) => x.type === type);
    return !!k?.valuesOnly || hasLiveCode(k);
  };
  // (further MIDI outs may stand anywhere: only what is behind the last one does nothing)
  const last = c.modules.reduce((found, m, at) => (m.type === "midi-out" ? at : found), o);
  for (let at = i + 1; at < last; at++) if (c.modules[at].type !== "midi-out" && !live(c.modules[at].type)) return `${c.modules[at].title} has no live behaviour yet`;
  // a module that works on the notes behind MIDI out does nothing: the notes have gone out before it (one that only makes values may stand anywhere)
  for (const m of c.modules.slice(last + 1)) {
    const k = MODULE_KINDS.find((x) => x.type === m.type);
    if (m.outputs.length && k?.node && !k.valuesOnly) return `${m.title} is behind MIDI out and does nothing there: move it in front of MIDI out`;
  }
  return null;
}



/** The strip a new Track starts from when asked for an example: keys into a scale, up an octave if wanted, out. */
/**
 * Bring a chain that an older version saved up to the current definition of its modules: inputs,
 * knobs, choices and outputs the module has now are added, those it no longer has are dropped (a MIDI out
 * that still has the old delay input), values and connections are kept. The old per-controller outputs
 * of MIDI in become connections to its output `cc` with the controller number as the property.
 * The parked and the row-based modules (Clip, Sequencer, Publish) only get their connections fixed.
 */
/** The tables of a module (the Drums module) as saved, on the shape the module has now: the same names, the same number of values, numbers only. */
/** The names of the channels as saved, on the shape the module has now: a text of up to 5 characters for each channel. */
function mergeNames(template: string[], saved: unknown): string[] {
  return template.map((d, i) => (Array.isArray(saved) && typeof saved[i] === "string" ? (saved[i] as string).slice(0, 5) : d));
}

function mergeTables(template: Record<string, number[]>, saved: unknown): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  const have = typeof saved === "object" && saved !== null ? (saved as Record<string, unknown>) : {};
  for (const [id, def] of Object.entries(template)) {
    const v = have[id];
    out[id] = def.map((d, i) => (Array.isArray(v) && typeof v[i] === "number" && Number.isFinite(v[i]) ? (v[i] as number) : d));
  }
  return out;
}

/**
 * A Scale in the old format (a choice for each key) did not have the notes of the bus on its outputs. So that a patch keeps working: the inputs `gate` and `pitch` of the modules to its right that are on auto
 * are pinned to the module they read from before (when there is one: else they stay on auto, and find what is there now). The Scale takes nothing from the bus itself.
 */
function pinPastOldScales(c: Chain): Chain {
  const old = c.modules.map((m, i) => (m.type === "scale" && !m.tables?.latched && (m.choices ?? []).some((x) => /^k\d+$/.test(x.id)) ? i : -1)).filter((i) => i >= 0);
  if (old.length === 0) return c;
  const notes = (j: number, name: string): boolean => !old.includes(j) && c.modules[j].outputs.includes(name);
  return {
    ...c,
    modules: c.modules.map((m, i) => {
      let next = m;
      if (!old.some((s) => s < i)) return next;
      return {
        ...next,
        inputs: next.inputs.map((x) => {
          if (x.conn !== "auto" || (x.name !== "gate" && x.name !== "pitch")) return x;
          // the nearest module on the left that is not an old Scale and has the output
          for (let j = i - 1; j >= 0; j--) if (notes(j, x.name)) return { ...x, conn: { module: c.modules[j].id, out: x.name } };
          return x;
        }),
      };
    }),
  };
}

/** Existing auto velocity cables keep their source when an older Gate or Scale gains a velocity output. */
function pinPastOldGates(c: Chain): Chain {
  const old = new Set(c.modules.filter((m) => (m.type === "gate" || m.type === "scale") && !m.outputs.includes("velocity")).map((m) => m.id));
  if (!old.size) return c;
  const withVelocity = { ...c, modules: c.modules.map((m) => old.has(m.id)
    ? { ...m, outputs: [...m.outputs, "velocity"] } : m) };
  return { ...c, modules: c.modules.map((m, i) => ({
    ...m,
    inputs: m.inputs.map((input) => {
      if (input.conn !== "auto" || (input.alias ?? input.name) !== "velocity") return input;
      const next = resolve(withVelocity, i, input.name, "auto");
      if (!next?.module || !old.has(next.module)) return input;
      const previous = resolve(c, i, input.name, "auto");
      return { ...input, conn: previous?.module ? { module: previous.module, out: previous.out } : previous?.bus ? { bus: previous.bus } : "none" };
    }),
  })) };
}

/** The Switch of the first version (inputs `a` and `b`, events, `state`; the side it started on) is a Select with two inputs (0 and 1), on the input it started on. */
function upgradeSwitch(m: Module): Module {
  if (m.type !== "switch") return m;
  const start = (m.choices?.find((x) => x.id === "start")?.value ?? 0) === 1 ? 1 : 0;
  const ins = ["a", "b"].map((n, i) => ({ name: `in ${i}`, type: "value" as const, conn: m.inputs.find((x) => x.name === n)?.conn ?? ("none" as const) }));
  const knob = MODULE_KINDS.find((k) => k.type === "select")!.make(m.id, m.hue).knobs[0];
  return { ...m, type: "select", title: "Select", inputs: ins, outputs: ["out"], choices: undefined, knobs: [{ ...knob, value: start }] };
}

/** The output `all` of a Turing or Sequence is `group 0`: the cables that read it go with it. */
function renameGroupZero(c: Chain): Chain {
  const ids = new Set(c.modules.filter((m) => keepsLoops(m)).map((m) => m.id));
  const fix = (cn: Conn): Conn => (typeof cn === "object" && "module" in cn && ids.has(cn.module) && cn.out === "all" ? { ...cn, out: "group 0" } : cn);
  return ids.size === 0 ? c : { ...c, modules: c.modules.map((m) => remapModuleConnections(m, fix)) };
}

/**
 * A chain read from a file: every module gets what its definition has now, with the user's values and connections. `tickBus`: for a project, the bus that publishes the ticks of
 * the Clock whose tempo a bus published (a saved `bpm` cable on a bus moves to it). `playing`: the chain is the one that plays now (a screen given the server's project,
 * ): a choice that starts with its first option keeps its value (the run of a Clock that runs).
 */
export function upgradeChain(saved: Chain, tickBus?: (bus: string) => string | null, playing = false): Chain {
  const c = renameGroupZero(saved);
  // a Scale saved before it had `gate` and `pitch` outputs: what read the notes of the Track to the right of it went on reading them from before it (or nothing), not from its keys
  // the Swing module is gone (swing and groove are done with the Delay module and the clock): a saved one goes, with the cables to it
  const withoutGone = c.modules.filter((m) => m.type === "swing").reduce((acc, m) => removeModule(acc, m.id), c);
  const pinned = pinPastOldGates(pinPastOldScales(withoutGone));
  // a Turing module saved with several `all` outputs (the choice `all outputs`, lanes dealt out into `all 1` .. `all n` in turn) gets groups with the same lanes instead: the module id
  // and the number of them, to move the cables from `all k` to `group k` once every module is brought up to date
  const dealt = new Map<string, number>();
  const modules0 = pinned.modules.map((old0, at) => {
    // (the lanes of a Turing or Sequence of before get a group and a voice each)
    const old = upgradeSwitch(upgradeLaneVoices(upgradeLaneGrids(old0)));
    // (a Math operand's cable moves from its knob to its slot)
    const m = upgradeMathOperands(upgradeScale(old));
    const base = m;
    const kind = MODULE_KINDS.find((k) => k.type === m.type);
    // (the rows of a Publish module pass their values on as they are: they cannot be scaled)
    if (m.type === "publish") return { ...base, inputs: base.inputs.map((s) => (s.scalable === false ? s : { ...s, scalable: false })) };
    if (!kind) return base;
    const t0 = kind.make(m.id, m.hue);
    // a Sequence has a master for each lane it was saved with: the template gets them, so a saved master keeps its value, cable and scale and a missing one is made
    const t = isStepless(t0) ? { ...t0, knobs: [...t0.knobs.filter((k) => !/^master \d+$/.test(k.id)), ...base.inputs.filter((x) => /^in \d+$/.test(x.name)).map((slot) => masterKnob(Number(slot.name.slice(3)) - 1))] } : t0;
    // the knobs of a Knobs module are its own (any number, each with its settings): they are kept, not taken from the template
    if (m.type === "knobs") return upgradeKnobs(base, t);
    if (m.type === "integra") return upgradeIntegra(base, t);
    // a Mix has a column for each channel: its slots, faders, names and memory come from what it was saved with
    if (m.type === "mix") return upgradeMix(base, t);
    // what the module defines now (the type, a button) with the connection the user made
    // a knob that became an input slot of the same name (the seed of an Arp) keeps its cable
    const asSlot = (name: string): InSlot["conn"] | undefined => {
      const k = t.knobs.some((y) => y.id === name) ? undefined : base.knobs.find((y) => y.id === name);
      return k && typeof k.conn !== "string" ? k.conn : undefined;
    };
    // (a saved `bpm` that is `clock` now: its cable goes to the ticks)
    // (on auto it found the nearest `bpm` above, or a published `bpm`: it keeps that Clock, whatever `clock` is nearer now — a MIDI in's; it found none: none, sync off as it was)
    const connOf = (e: InSlot, x: InSlot): InSlot["conn"] => {
      if (e.name === x.name || kind.slotRenames !== CLOCK_RENAMES) return e.conn;
      const above = pinned.modules.slice(0, at).reverse().find((y) => y.outputs.includes("bpm"));
      const was: InSlot["conn"] = e.conn !== "auto" ? e.conn : above ? { module: above.id, out: "bpm" } : tickBus?.("bpm") ? { bus: "bpm" } : "none";
      return clockConnOf(was, (id) => pinned.modules.find((y) => y.id === id)?.outputs, tickBus);
    };
    const inputs = [...t.inputs.map((x) => { const e = base.inputs.find((y) => y.name === x.name) ?? base.inputs.find((y) => kind.slotRenames?.[y.name] === x.name); const was = e ? undefined : asSlot(x.name); return e ? { ...x, conn: connOf(e, x), ...(e.alias ? { alias: e.alias } : {}), ...(e.bus !== undefined ? { bus: e.bus } : {}), ...(e.scaling ? { scaling: e.scaling } : {}) } : was ? { ...x, conn: was } : x.addedConn ? { ...x, conn: x.addedConn } : x; }), ...base.inputs.filter((e) => e.cc !== undefined)];
    // the knob `select` has the range of the inputs the module was saved with
    const selectN = m.type === "select" ? Math.max(1, base.inputs.filter((x) => /^in \d+$/.test(x.name)).length - 1) : m.type === "route" ? Math.max(1, base.outputs.filter((o) => /^out \d+$/.test(o)).length - 1) : 0;
    const knobs = t.knobs.map((x0) => {
      const x = (m.type === "select" || m.type === "route") && x0.id === "select" ? { ...x0, max: selectN } : x0;
      const e = base.knobs.find((k) => k.id === x.id);
      // the octaves of an Arp saved before counted the octaves of the cycle (2: the chord in two octaves): now the copies of the chord (+1); 0, 1 and -1 were all the chord alone
      const oldOct = m.type === "arp" && x.id === "oct" && !e ? base.knobs.find((k) => k.id === "octaves") : undefined;
      if (oldOct) {
        const v = Math.round(oldOct.value);
        return { ...x, value: Math.max(x.min, Math.min(x.max, Math.sign(v) * Math.max(0, Math.abs(v) - 1))), conn: oldOct.conn, locks: oldOct.locks };
      }
      // a knob that was its input while connected (the cable was the value) and whose cable is a number with a mode now (the cycle and length of a Random): a cable that is
      // connected keeps sending the same: the knob goes to what its mode adds nothing with (offset: its lowest value)
      if (e && (e as { external?: boolean }).external && x.input && modeOf(x) !== 0 && typeof e.conn !== "string") return { ...x, value: listDefault(x, modeOf(x)) ?? x.value, conn: e.conn, locks: e.locks };
      // a module saved before it had an id gets one that follows from what its draws were made from (the Track and the module name), and keeps it
      if (!e && x.id === "id") return { ...x, value: hashKey(`${c.track}.${m.id}`) % 16384 };
      if (!e) return x;
      const kept: Knob = { ...x, value: x.rangeByChoice ? e.value : Math.max(x.min, Math.min(x.max, e.value)), conn: e.conn, locks: e.locks, ...(e.scale !== undefined ? { scale: e.scale } : {}), ...(e.listMode !== undefined ? { listMode: e.listMode } : {}), ...savedKnobSettings(e), userRange: undefined };
      // the range the user gave it, inside the limits of the module as it is now (a knob whose range follows a choice gets it there: withChoiceRanges)
      const ur = e.userRange;
      const withRange = Array.isArray(ur) && ur.length === 2 && ur.every((n) => typeof n === "number" && Number.isFinite(n)) ? { ...kept, userRange: [ur[0], ur[1]] as [number, number] } : kept;
      return withRange.userRange && !x.rangeByChoice ? withUserRange(withRange, x.min, x.max) : withRange;
    });
    const choices = t.choices?.map((x) => {
      const e = base.choices?.find((k) => k.id === x.id);
      // (a choice that starts with its first option keeps its cable: the run of a Clock on a sequencer)
      if (!e) return x;
      if (x.startsFirst && !playing) return x.connectable && e.conn && typeof e.conn !== "string" ? { ...x, conn: e.conn, ...(e.listMode !== undefined ? { listMode: e.listMode } : {}) } : x;
      const options = x.id === "device" ? e.options : x.options;
      // (a connectable choice keeps its cable and its mode)
      const cable = x.connectable && e.conn && typeof e.conn !== "string" ? { conn: e.conn, ...(e.listMode !== undefined ? { listMode: e.listMode } : {}) } : {};
      // (an option the choice has gained before others: a saved value keeps its option by name, `cue at` sync 2 stays sync 2)
      const named = e.options?.[e.value];
      const kept = x.id !== "device" && named !== undefined && e.options.length !== options.length ? options.indexOf(named) : -1;
      return { ...x, options, value: kept >= 0 ? kept : Math.max(0, Math.min(options.length - 1, e.value)), ...cable };
    });
    // the choices are the template's (with the user's values): one that the module no longer has is gone
    const { info: _i, infoLabel: _l, choices: _c, ...rest } = base;
    void _i;
    void _l;
    void _c;
    // a module with lanes keeps the lane slots it was saved with (the + slot adds one), and an output for each
    const lanes = t.laneSlots;
    // (a lane may have more inputs than one, the `cycles n` beside a Count's `count n`)
    const isLane = (n: string): boolean => !!lanes && [lanes.input, ...(lanes.extraInputs ?? [])].some((prefix) => n.startsWith(`${prefix} `));
    const keptLanes = lanes ? base.inputs.filter((x) => isLane(x.name)) : [];
    // (a lane with more than one input, a kind of input the module gained since it was saved is added to every lane, in its place, unconnected — a Count saved before
    // `progress` gets a `progress n` in each row)
    const savedLanes = lanes?.extraInputs?.length
      ? keptLanes.filter((x) => x.name.startsWith(`${lanes.input} `)).flatMap((first) => {
          const n = first.name.slice(lanes.input.length + 1);
          return [lanes.input, ...lanes.extraInputs!].map((prefix) => keptLanes.find((x) => x.name === `${prefix} ${n}`) ?? { ...(inputs.find((x) => x.name === `${prefix} 1`) ?? { type: "value" as const }), name: `${prefix} ${n}`, conn: "none" as const });
        })
      : keptLanes;
    // the lanes go where the template has them: after the fixed slots (a Turing, a Head), or before them (the pairs of a Repeat come first, so input i and output i are a pair)
    const lanesFirst = lanes !== undefined && inputs.length > 0 && isLane(inputs[0].name);
    const fixedInputs = inputs.filter((x) => !isLane(x.name));
    const finalInputs = lanes && savedLanes.length > 0 ? (lanesFirst ? [...savedLanes, ...fixedInputs] : [...fixedInputs, ...savedLanes]) : inputs;
    const keepRows = m.type === "midi-in" ? base.outputs.filter((o) => /^(cc|key) \d+$/.test(o)) : [];
    const laneNumbers = lanes ? finalInputs.filter((x) => x.name.startsWith(`${lanes.input} `)).map((x) => x.name.slice(lanes.input.length)) : [];
    const fixedNames = lanes ? lanes.fixedOutputs : [];
    // the outputs the module keeps as it was saved (the groups of a Turing module), after the others; an old Turing with `all 1` .. `all n` gets n groups
    const oldDealt = m.type === "turing" ? (base.choices?.find((x) => x.id === "allouts")?.value ?? 0) + 1 : 1;
    if (oldDealt > 1) dealt.set(m.id, oldDealt);
    const keptNames = lanes?.keptOutputs
      ? oldDealt > 1
        ? Array.from({ length: oldDealt }, (_x, j) => `${lanes.keptOutputs} ${j + 1}`)
        : base.outputs.filter((o) => new RegExp(`^${lanes.keptOutputs} [1-9]\\d*$`).test(o)).sort((a, z) => Number(a.split(" ").pop()) - Number(z.split(" ").pop()))
      : [];
    // (a kept output's twin right after it: a Sequencer's `next n` beside `group n`)
    if (lanes?.twinOutputs) keptNames.splice(0, keptNames.length, ...keptNames.flatMap((o) => [o, `${lanes.twinOutputs} ${o.split(" ").pop()}`]));
    // (a module whose lanes come first, a Repeat, has its fixed outputs after the lanes too: its pairs are by place)
    const laneOuts = lanes ? [...(lanes.output ? laneNumbers.map((n) => `${lanes.output}${n}`) : []), ...(lanes.extraOutputs ?? []).flatMap((prefix) => laneNumbers.map((n) => `${prefix}${n}`))] : [];
    const finalOutputs = lanes ? (lanesFirst ? [...laneOuts, ...fixedNames, ...keptNames] : [...fixedNames, ...laneOuts, ...keptNames]) : [...(outputsOf({ knobs, outputsFromKnob: t.outputsFromKnob }) ?? (t.optionalOutputs ? outputsWithChoices(t.outputs, t.optionalOutputs, choices) : t.outputs)), ...keepRows];
    const title = rest.title;
    // a Route keeps the outputs it was saved with (the + button adds one, the menu takes the last one away)
    const savedWays = m.type === "route" ? base.outputs.filter((o) => /^out \d+$/.test(o)) : [];
    const outputsNow = savedWays.length >= 2 ? savedWays : finalOutputs;
    const outTypes = t.outTypes && { ...t.outTypes };
    if (outTypes) for (const out of laneOuts) {
      const type = outTypes[out.replace(/\d+$/, "1")];
      if (type) outTypes[out] = type;
    }
    const upgraded: Module = { ...rest, title, inputs: finalInputs, knobs: withChoiceRanges(knobs, choices), outputs: outputsNow, ...(t.laneSlots ? { laneSlots: t.laneSlots } : {}), ...(t.thru ? { thru: t.thru } : {}), ...(t.nameFrom ? { nameFrom: t.nameFrom } : {}), ...(t.tables ? { tables: mergeTables(t.tables, base.tables) } : {}), ...(t.names ? { names: mergeNames(t.names, base.names) } : {}), ...(t.outputsFromKnob ? { outputsFromKnob: t.outputsFromKnob } : {}), ...(t.optionalOutputs ? { optionalOutputs: t.optionalOutputs } : {}), ...(t.layout ? { layout: t.layout } : {}), ...(outTypes ? { outTypes } : {}), ...(t.fill ? { fill: true } : {}), ...(choices ? { choices } : {}), ...(t.info !== undefined ? { info: t.info } : {}), ...(t.infoLabel !== undefined ? { infoLabel: t.infoLabel } : {}) };
    // a key that was held when the project was saved (the page went away with the mouse down) is not held now; the latched keys stay
    return (m.type === "keys" || m.type === "scale") && upgraded.tables ? { ...upgraded, tables: { ...upgraded.tables, held: upgraded.tables.held?.map(() => 0) ?? [] } } : upgraded;
  });
  // the dealt `all` outputs of before: lane i into group (i mod n) + 1, and what read `all k` reads `group k`
  const modules = dealt.size === 0 ? modules0 : modules0.map((x) => {
    const fix = (cn: Conn): Conn => {
      if (typeof cn === "string" || !("module" in cn) || !dealt.has(cn.module)) return cn;
      const j = /^all (\d+)$/.exec(cn.out);
      return j ? { ...cn, out: `group ${j[1]}` } : cn;
    };
    const n = dealt.get(x.id);
    const own = n === undefined ? {} : { tables: { ...(x.tables ?? {}), group: Array.from({ length: LANES_MAX }, (_x, i) => (i % n) + 1), voice: Array.from({ length: LANES_MAX }, (_x, i) => Math.floor(i / n) + 1) } };
    return { ...x, ...own, inputs: x.inputs.map((s) => ({ ...s, conn: fix(s.conn) })), knobs: x.knobs.map((k) => ({ ...k, conn: fix(k.conn) })) };
  });
  // a chain is plain data: this also drops the fields the templates leave undefined
  // a function generator without a tempo is in ms
  return fixFuncUnits(JSON.parse(JSON.stringify({ ...c, modules })) as Chain);
}

/** Set the width (in grid columns of the item that grows) of a module that can be resized, inside the limits of its kind; `undefined` is the width of the layout again. */
export function setModuleWidth(c: Chain, id: string, width: number | undefined): Chain {
  const m = c.modules.find((x) => x.id === id);
  const r = MODULE_KINDS.find((k) => k.type === m?.type)?.resize;
  if (!m || !r) return c;
  const w = width === undefined || !Number.isFinite(width) ? undefined : Math.max(r.min, Math.min(r.max, Math.round(width)));
  if (w === m.width) return c;
  return mapModule(c, id, (x) => {
    const { width: _was, ...rest } = x;
    void _was;
    return w === undefined ? rest : { ...rest, width: w };
  });
}

export function exampleChain(track = "Track"): Chain {
  let c: Chain = { track, modules: [], published: [], publishedTypes: {} };
  // the Scale first: its gate and pitch would be what the modules to its right read, and the notes come from the MIDI in
  c = addModule(c, "scale", 0);
  c = addModule(c, "midi-in", 1);
  c = addModule(c, "quantizer", 2);
  c = addModule(c, "transposer", 3);
  c = addModule(c, "midi-out", 4);
  // the keys of the Scale module (C major to begin with) are the scale of the Quantizer
  c = setConn(c, "quantizer", { slot: "scale" }, { module: "scale", out: "pitch" });
  return c;
}

export function demoChain(): Chain {
  const make = (type: string, id: string, hue: number): Module => MODULE_KINDS.find((x) => x.type === type)!.make(id, hue);
  const att = make("attenuator", "att", hueOf(8));
  const mods: Module[] = [
    make("midi-in", "in", hueOf(0)),
    make("quantizer", "quant", hueOf(1)),
    make("random", "rnd", hueOf(2)),
    make("transposer", "trans", hueOf(3)),
    make("math", "math", hueOf(4)),
    // the Attenuator reads the Random module
    { ...att, inputs: att.inputs.map((slot) => slot.name === "in" ? { ...slot, conn: { module: "rnd", out: "value" } } : slot) },
    make("publish", "pub", hueOf(5)),
    make("midi-out", "out", hueOf(6)),
  ];
  return { track: "bass", modules: mods, published: ["lead.notes", "drums.gates", "pad.chords"], publishedTypes: { "lead.notes": "pitch", "drums.gates": "gate", "pad.chords": "pitch" } };
}
