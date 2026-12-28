// User docs: a module's reference. Its input slots, controls and outputs come from its definition (MODULE_KINDS), so the docs list exactly what the module has; what
// each does is written in the module's page, `## Reference notes`, one item per name (`- **pitch**: …`).
import { MODULE_KINDS } from "../modules/registry.ts";
import type { Knob, Module, SlotType } from "../modules/types.ts";
import { typeOfName } from "../modules/types.ts";
import { knobDisplay } from "../ui/knob-display.ts";
import { noteName } from "../ui/edit.ts";
import { PC_NAMES } from "../modules/harmony/core.ts";
import { refAnchor, seriesName } from "../ui/help.ts";
import type { RefPart } from "../ui/help.ts";
import { inline } from "./markdown.ts";

const made = new Map<string, Module>();
/** a module of the kind as it is added */
export function sample(type: string): Module {
  let m = made.get(type);
  if (!m) {
    const k = MODULE_KINDS.find((x) => x.type === type);
    if (!k) throw new Error(`no module kind ${type}`);
    made.set(type, (m = k.make("doc", 0)));
  }
  return m;
}

const distinct = (names: string[]): string[] => [...new Set(names.map(seriesName))];

/** the names of a module's input slots, controls and outputs, as the app shows them (a series once, with n) */
export function referenceNames(type: string): { inputs: string[]; controls: string[]; outputs: string[] } {
  const m = sample(type);
  return {
    inputs: distinct(m.inputs.map((s) => s.name)),
    controls: distinct([...m.knobs.map((k) => k.label), ...(m.choices ?? []).map((c) => c.label)]),
    outputs: distinct(m.outputs),
  };
}

/** a knob's value as the knob shows it */
function valueText(k: Knob, v: number): string {
  const d = knobDisplay(k, [k.min, k.max]);
  if (d) return d.format(v);
  if (k.format === "note") return noteName(v);
  if (k.format === "pc") return PC_NAMES[Math.round(v)] ?? String(v);
  return `${v}${k.unit ? ` ${k.unit}` : ""}`;
}

/** which value of a cable picks which option of a button (as `liveChoice` reads it: two options switch above 0, more take the value in 7 bit; offset and locked: the page on knobs) */
function cableText(options: readonly string[]): string {
  return options.length === 2 ? `a cable: 0 ${options[0]}, above 0 ${options[1]}` : `a cable: ${options.map((o, i) => `${i} ${o}`).join(", ")}`;
}

const TYPE_TEXT: Record<SlotType, string> = { gate: "gate", pitch: "pitch", event: "event", value: "value", sysex: "SysEx", midi: "MIDI" };

/** the `## Reference notes` of a page: key → text. A key is a name (for each table the name is in) or `in name` / `out name` (only its input slot or output) */
export function referenceNotes(markdownText: string): Map<string, string> {
  const notes = new Map<string, string>();
  let inNotes = false;
  for (const line of markdownText.replace(/\r\n?/g, "\n").split("\n")) {
    if (/^#{1,3}\s/.test(line)) inNotes = /^##\s+Reference notes\s*$/.test(line);
    else if (inNotes) {
      const m = /^\s*-\s+\*\*(.+?)\*\*:\s*(.*)$/.exec(line);
      if (m) notes.set(m[1].trim(), m[2].trim());
    }
  }
  return notes;
}

/** a row of a module's reference */
export interface RefRow {
  part?: RefPart;
  name: string;
  /** the kind of a slot, the values of a control */
  what: string;
  anchor: string;
}

/** the note keys that can fill a row: its own (`in pitch`) before the plain name */
export const noteKeys = (r: { part?: RefPart; name: string }): string[] => (r.part ? [`${r.part} ${r.name}`, r.name] : [r.name]);

/** the rows of a module's reference by table; a series once (with n); two controls of one name one row with the values of both */
export function referenceRows(type: string): { inputs: RefRow[]; controls: RefRow[]; outputs: RefRow[] } {
  const m = sample(type);
  const rows = (part: RefPart | undefined, list: { name: string; what: string }[]): RefRow[] => {
    const by = new Map<string, string[]>();
    for (const x of list) {
      const n = seriesName(x.name);
      const w = by.get(n);
      if (!w) by.set(n, [x.what]);
      else if (!w.includes(x.what)) w.push(x.what);
    }
    return [...by].map(([name, what]) => ({ ...(part ? { part } : {}), name, what: what.join("; or "), anchor: refAnchor(name, part) }));
  };
  return {
    inputs: rows("in", m.inputs.map((s) => ({ name: s.name, what: TYPE_TEXT[s.type ?? typeOfName(s.name)] }))),
    controls: rows(undefined, [
      ...m.knobs.map((k) => ({ name: k.label, what: `${valueText(k, k.min)} … ${valueText(k, k.max)}, default ${valueText(k, k.value)}` })),
      ...(m.choices ?? []).map((c) => ({ name: c.label, what: c.id === "device" ? "a MIDI port" : `${c.options.join(", ")}${c.connectable ? `; ${cableText(c.options)}` : ""}` })),
    ]),
    outputs: rows("out", m.outputs.map((o) => ({ name: o, what: TYPE_TEXT[m.outTypes?.[o] ?? typeOfName(o)] }))),
  };
}

/** the reference tables of a module: input slots, controls, outputs (an empty one left out); each row has its anchor */
export function referenceHtml(type: string, notes: Map<string, string>, link: (href: string) => string = (h) => h): string {
  const note = (r: RefRow): string => noteKeys(r).map((k) => notes.get(k)).find((x) => x !== undefined) ?? "";
  const row = (r: RefRow): string => `<tr id="${r.anchor}"><td>${inline(r.name, link)}</td><td>${inline(r.what, link)}</td><td>${inline(note(r), link)}</td></tr>`;
  const table = (title: string, second: string, rows: RefRow[]): string => (rows.length === 0 ? "" : `<h3>${title}</h3>\n<table class="reference"><thead><tr><th>name</th><th>${second}</th><th>what it does</th></tr></thead><tbody>${rows.map(row).join("")}</tbody></table>`);
  const r = referenceRows(type);
  return [table("Input slots", "kind", r.inputs), table("Controls", "values", r.controls), table("Outputs", "kind", r.outputs)].filter(Boolean).join("\n");
}
