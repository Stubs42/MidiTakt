// head: the lanes of a Head module: one head, several tapes. A lane is an input `tape n` and an output `value n`; the module always has one.

import { mapModule, removeSlotOutputs, setKnob } from "../../ui/chain.ts";
import { freeSlotId, numberedSlotIds } from "../slots.ts";
import type { Chain, Module } from "../types.ts";

/**
 * The linked loop range: with the choice `link` on, a change of `from` or `to` moves the other knob by the same amount, so the loop keeps its length (it slides over the tape). It stops where
 * one of them would leave 1..128. While `to` is 0 (the end of the tape) there is no length to keep and nothing is coupled. Every module with the choice and the two knobs (a Head, a Sequencer).
 */
export function coupleRange(old: Chain, next: Chain, id: string, knob: string): Chain {
  const m = next.modules.find((x) => x.id === id);
  const was = old.modules.find((x) => x.id === id);
  if (!m || !was || (knob !== "from" && knob !== "to")) return next;
  if ((m.choices?.find((x) => x.id === "link")?.value ?? 0) !== 1) return next;
  const val = (x: Module, k: string): number => x.knobs.find((y) => y.id === k)?.value ?? 0;
  const from = val(was, "from");
  const to = val(was, "to");
  if (to === 0) return next;
  const wanted = val(m, knob) - (knob === "from" ? from : to);
  // one step in the range 1..128 for both
  const d = Math.max(Math.max(-(from - 1), -(to - 1)), Math.min(Math.min(128 - from, 128 - to), wanted));
  return mapModule(next, id, (x) => ({ ...x, knobs: x.knobs.map((k) => (k.id === "from" ? { ...k, value: from + d } : k.id === "to" ? { ...k, value: to + d } : k)) }));
}

/**
 * A drag of a loop marker in a display: `marker` moved by `delta` steps, the loop now `lo`..`hi` (0 based) of `steps`. `from` stays in 1..to, `to` in from..steps (with `link`
 * the whole loop slides and stays on the tape). The chain with the knob set (and the other one coupled), or null where nothing changes.
 */
export function moveLoopMarker(c: Chain, id: string, marker: "from" | "to", lo: number, hi: number, steps: number, delta: number): Chain | null {
  const m = c.modules.find((x) => x.id === id);
  if (!m) return null;
  const rangeOf = (x: Module): [number, number] => [x.knobs.find((k) => k.id === "from")?.value ?? 1, x.knobs.find((k) => k.id === "to")?.value ?? 0];
  const from = lo + 1;
  const to = hi + 1;
  const origin = marker === "from" ? from : to;
  const link = m.choices?.find((ch) => ch.id === "link")?.value === 1 && rangeOf(m)[1] !== 0;
  const min = link ? origin - from + 1 : marker === "from" ? 1 : from;
  const max = Math.min(128, link ? steps - (to - origin) : marker === "from" ? to : steps);
  const target = Math.max(min, Math.min(max, origin + Math.round(delta)));
  if (target === origin) return null;
  const next = coupleRange(c, setKnob(c, id, marker, target), id, marker);
  const before = rangeOf(m);
  const after = rangeOf(next.modules.find((x) => x.id === id)!);
  return before[0] === after[0] && before[1] === after[1] ? null : next;
}

/** The most lanes a Head can have (as the Turing module). */
export const HEAD_LANES_MAX = 8;

/** The outputs of a Head with `n` lanes: the events, then the value of each lane. */
export const outputsFor = (n: number): string[] => ["step", "loop", "reset", ...Array.from({ length: n }, (_x, i) => `value ${i + 1}`)];

const isLaneIn = (name: string): boolean => /^tape \d+$/.test(name);

/** The number of lanes of a Head: its `tape n` inputs. */
export const laneCountOf = (m: { inputs: { name: string }[] }): number => m.inputs.filter((x) => isLaneIn(x.name)).length;

/** Add a lane: a new `tape n` input and a `value n` output (nothing is connected to the input). Not beyond HEAD_LANES_MAX. */
export function addHeadLane(c: Chain, id: string): Chain {
  const m = c.modules.find((x) => x.id === id);
  if (!m || m.type !== "head" || laneCountOf(m) >= HEAD_LANES_MAX) return c;
  const n = freeSlotId(numberedSlotIds(m, "tape"));
  return mapModule(c, id, (x) => ({
    ...x,
    inputs: [...x.inputs, { name: `tape ${n}`, type: "value" as const, conn: "auto" as const }],
    outputs: [...x.outputs, `value ${n}`],
  }));
}

/** Set `gated` of lane `lane` (0 based): a lane that is gated gives a new gate at every step with a high value. */
export function setHeadGated(c: Chain, id: string, lane: number, on: boolean): Chain {
  const m = c.modules.find((x) => x.id === id);
  if (!m || m.type !== "head" || !Number.isInteger(lane) || lane < 0 || lane >= HEAD_LANES_MAX) return c;
  return mapModule(c, id, (x) => {
    const list = Array.from({ length: HEAD_LANES_MAX }, (_x, k) => x.tables?.gated?.[k] ?? 0);
    list[lane] = on ? 1 : 0;
    return { ...x, tables: { ...(x.tables ?? {}), gated: list } };
  });
}

/** The tables with a setting for each lane. */
export const LANE_TABLES = ["gated", "fmt", "overlay", "fit", "bipolar", "style", "hidden", "showvalues"] as const;
const LANE_DEFAULT: Record<(typeof LANE_TABLES)[number], number> = { gated: 0, fmt: -1, overlay: -1, fit: -1, bipolar: -1, style: -1, hidden: 0, showvalues: -1 };

/** Lane `to` gets the settings of lane `from` (every lane table but `hidden`). */
function settingsInto(c: Chain, id: string, from: number, to: number): Chain {
  const m = c.modules.find((x) => x.id === id);
  if (!m) return c;
  let next = c;
  for (const t of LANE_TABLES) if (t !== "hidden") next = setHeadLaneTable(next, id, t, to, m.tables?.[t]?.[from] ?? LANE_DEFAULT[t]);
  return next;
}

/** `add lane`: a lane with the settings of the last lane (as the lane modules). */
export function addHeadLaneLike(c: Chain, id: string): Chain {
  const m = c.modules.find((x) => x.id === id);
  if (!m) return c;
  const last = laneCountOf(m) - 1;
  const next = addHeadLane(c, id);
  return next === c || last < 0 ? next : settingsInto(next, id, last, last + 1);
}

/** `duplicate lane`: a lane at the end with the settings and the cable of lane `lane` (it shows the same tape). */
export function duplicateHeadLane(c: Chain, id: string, lane: number): Chain {
  const m = c.modules.find((x) => x.id === id);
  if (!m || lane < 0 || lane >= laneCountOf(m)) return c;
  const conn = m.inputs.filter((x) => /^tape \d+$/.test(x.name))[lane]?.conn;
  const next = addHeadLane(c, id);
  if (next === c) return c;
  const name = `tape ${numberedSlotIds(next.modules.find((x) => x.id === id)!, "tape").at(-1)}`;
  const wired = conn === undefined ? next : mapModule(next, id, (x) => ({ ...x, inputs: x.inputs.map((s) => (s.name === name ? { ...s, conn: JSON.parse(JSON.stringify(conn)) as typeof conn } : s)) }));
  return settingsInto(wired, id, lane, laneCountOf(m));
}

/** Set one setting of lane `lane` (0 based) of the display or of `gated`. */
export function setHeadLaneTable(c: Chain, id: string, table: (typeof LANE_TABLES)[number], lane: number, value: number): Chain {
  const m = c.modules.find((x) => x.id === id);
  if (!m || m.type !== "head" || !Number.isInteger(lane) || lane < 0 || lane >= HEAD_LANES_MAX || !LANE_TABLES.includes(table)) return c;
  return mapModule(c, id, (x) => {
    const list = Array.from({ length: HEAD_LANES_MAX }, (_x, k) => x.tables?.[table]?.[k] ?? LANE_DEFAULT[table]);
    list[lane] = value;
    return { ...x, tables: { ...(x.tables ?? {}), [table]: list } };
  });
}

/**
 * Remove lane `lane` (0 based): its input and output go, the lanes after it move up one place, and whatever other modules had connected to a `value` of the module follows its lane (the
 * connection to the removed lane is dropped). The last lane cannot be removed.
 */
export function removeHeadLane(c: Chain, id: string, lane: number): Chain {
  const m = c.modules.find((x) => x.id === id);
  if (!m || m.type !== "head" || laneCountOf(m) <= 1 || !Number.isInteger(lane) || lane < 0 || lane >= laneCountOf(m)) return c;
  const number = numberedSlotIds(m, "tape")[lane];
  return mapModule(removeSlotOutputs(c, id, [`value ${number}`]), id, (x) => {
    const inputs = x.inputs.filter((slot) => slot.name !== `tape ${number}`);
    const moved: Record<string, number[]> = {};
    for (const t of LANE_TABLES) moved[t] = Array.from({ length: HEAD_LANES_MAX }, (_x, i) => (i < lane ? x.tables?.[t]?.[i] : x.tables?.[t]?.[i + 1]) ?? LANE_DEFAULT[t]);
    return { ...x, inputs, tables: { ...(x.tables ?? {}), ...moved } };
  });
}
