// A stand-in for the pitch modules in tests of the live path: each "stage" is a function of the pitch of a voice that is on (null switches it off), and becomes a node on the
// note cables, in the order given, with MIDI out playing the cables of the last one. The real modules (Range, Quantizer, Transposer) are tested with real chains.

import { LivePath } from "../src/platform/live.ts";
import type { LiveContext, LiveNode, LiveRoute, LiveVoice } from "../src/platform/live.ts";
import { addModule, emptyChain, liveRouteOf, setKnob } from "../src/ui/strip.ts";
import { midiInListener, midiInNode } from "../src/modules/midi-in/live.ts";
import { addMidiInRow } from "../src/modules/midi-in/ops.ts";
import type { Chain } from "../src/modules/types.ts";
import { SIGNAL_HALF, noteOf, pitchOf, to7 } from "../src/platform/signal.ts";
import { handleOf } from "../src/engine/stream.ts";

export interface LegacyStage {
  title?: string;
  pitch(p: number, ctx?: LiveContext): number | null;
}

export function legacyRoute(over: Partial<LiveRoute> & { stages?: LegacyStage[]; passNotes?: boolean; inChannel?: number; inDevice?: string; voices?: number; inCcs?: number[]; inKeys?: number[] } = {}): LiveRoute {
  const { stages = [], passNotes = true, inChannel = 1, inDevice = "", voices = 1, inCcs = [], inKeys = [], ...rest } = over;
  // the MIDI in the stages read from (a node and a listener like any MIDI in)
  const inChain = setKnob(setKnob({ ...addModule(emptyChain(), "midi-in", 0), track: "T" }, "midi-in", "ch", inChannel), "midi-in", "voices", voices);
  const withKeys = inKeys.reduce<Chain>((c, n) => addMidiInRow(c, "midi-in", "key", n), inChain);
  const input: Chain = inCcs.reduce<Chain>((c, n) => addMidiInRow(c, "midi-in", "cc", n), { ...withKeys, modules: withKeys.modules.map((m) => ({ ...m, device: inDevice })) });
  let prev = "midi-in";
  const nodes: LiveNode[] = stages.map((s, i) => {
    const from = prev;
    const id = `s${i}`;
    prev = id;
    return {
      id,
      eval: (ctx, write) => {
        const g = ctx.stream?.read(handleOf(`${from}.gate`)) ?? [];
        const p = ctx.stream?.read(handleOf(`${from}.pitch`)) ?? [];
        const v = ctx.stream?.read(handleOf(`${from}.velocity`)) ?? [];
        const outG = g.slice();
        const outP = p.slice();
        g.forEach((x, k) => {
          if (x < SIGNAL_HALF) return;
          const q = s.pitch(noteOf(p[k] ?? 0), ctx);
          if (q === null) outG[k] = 0;
          else outP[k] = pitchOf(q);
        });
        write("gate", outG);
        write("pitch", outP);
        write("velocity", v);
      },
    };
  });
  const last = prev;
  const notes = (ctx: LiveContext): LiveVoice[] => {
    const g = ctx.stream?.read(handleOf(`${last}.gate`)) ?? [];
    const p = ctx.stream?.read(handleOf(`${last}.pitch`)) ?? [];
    const v = ctx.stream?.read(handleOf(`${last}.velocity`)) ?? [];
    return g.map((x, i) => ({ key: i, pitch: noteOf(p[i] ?? 0), gate: x >= SIGNAL_HALF, velocity: Math.max(1, to7(v[i] ?? 0)) }));
  };
  const allNodes = [midiInNode(input, 0), ...nodes, ...(rest.nodes ?? [])];
  // (the MIDI in comes first, as in a strip: what is after it reads its outputs)
  // MIDI out has its controllers, bend, aftertouch and mod wheel inputs connected to the MIDI in, as a new one right of it; a test takes one away with `undefined`
  const cable = (slot: string) => (ctx: LiveContext) => ctx.stream?.read(handleOf(`midi-in.${slot}`)) ?? null;
  const cables = { controllers: cable("controllers"), bend: cable("pitchbend"), pressure: cable("aftertouch"), mod: cable("modwheel") };
  return { outChannel: 1, listens: [midiInListener(input, 0)], ...cables, ...rest, nodes: allNodes, ...(passNotes ? { notes } : {}) };
}

/** The pitch a chain plays for one key (null: no note); the key is released again. A path of its own can be given to keep what the modules remember. */
export function played(c: Chain, note: number, live: LivePath = new LivePath()): number | null {
  const route = liveRouteOf(c)!;
  const out = live.handle(route, [0x90, note, 100]);
  live.handle(route, [0x80, note, 0]);
  const on = out.find((m) => (m[0] & 0xf0) === 0x90);
  return on ? on[1] : null;
}
