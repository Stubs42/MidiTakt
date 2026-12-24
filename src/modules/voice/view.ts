// voice: the editor (web code). One display: the 16 memory slots on top, 8 by 2 (like the memory of the Turing module: a click selects the voicing that plays and that is shown), and under them, as wide, the
// rows of the selected voicing in one frame round two columns of 8, each row as in the chord of the Harmony module: its place in the scale (counted from the tonic; – is no row), its octave and the pitch that comes out now (empty while the place is not in the chord).
// A cable on `voicing` makes the selection; the editor then shows the slot that the cable selects.

import { cell } from "../../web/widgets/base.ts";
import { theme } from "../../web/widgets/theme.ts";
import { valueFieldWidget } from "../../web/widgets/valuefield.ts";
import { h } from "../../web/dom.ts";
import { noteName } from "../../ui/edit.ts";
import { setKnob } from "../../ui/chain.ts";
import type { ModuleDisplay, RowHost } from "../../web/moduleviews.ts";
import type { Module } from "../types.ts";
import { OCTAVE_MAX, PLACE_MAX, VOICE_ROWS, VOICINGS } from "./core.ts";
import { VOICE_WIDTH } from "./definition.ts";
import type { VoiceViewState } from "./live.ts";
import { setVoiceRow, voicingRows, voicingUsed } from "./ops.ts";

const ROWS_PER_SECTION = VOICE_ROWS / 2;

export function voiceDisplay(mi: number, m: Module, id: string, _state: unknown, host: RowHost): ModuleDisplay {
  const unit = theme.grid.unit;
  const c = cell(VOICE_WIDTH * unit.w, 6 * unit.h, "display voice", { display: id, m: mi });
  const page = h("div", { class: "vc-page" });
  c.area.append(page);
  let cur = m;
  let live: VoiceViewState | null = null;
  let busy = false;
  let shown = "";

  const mine = (): Module => host.chain().modules.find((x) => x.id === m.id) ?? cur;
  /** The slot that is shown: the one the cable selects, else the knob. */
  const slotNow = (): number => Math.max(0, Math.min(VOICINGS - 1, live && live.cable ? live.slot : Math.round(mine().knobs.find((k) => k.id === "slot")?.value ?? 1) - 1));

  const signature = (): string => JSON.stringify([slotNow(), live?.cable ?? false, live?.rows ?? [], Array.from({ length: VOICINGS }, (_x, s) => voicingUsed(mine(), s)), voicingRows(mine(), slotNow())]);

  const slotsGroup = (slot: number): HTMLElement => {
    const grid = h("div", { class: "tu-mem" });
    for (let s = 0; s < VOICINGS; s++) {
      const b = h("button", {
        class: `tu-slot${voicingUsed(mine(), s) ? " filled" : ""}${s === slot ? " sel active" : ""}`,
        text: String(s + 1),
        data: { slot: s },
        title: `voicing ${s + 1}: a click selects it (it plays, and the rows are shown)${live?.cable ? "; the number on the voicing input selects the slot while a cable is connected" : ""}`,
        on: { click: () => host.apply(setKnob(host.chain(), m.id, "slot", s + 1), "") },
      });
      grid.append(b);
    }
    return h("div", { class: "tu-group hm-group vc-slots" }, h("div", { class: "tu-grouptitle", text: "voicings" }), grid);
  };

  const num = (text: string): number | null => {
    const v = Number(text.trim().replace(/^\+/, ""));
    return text.trim() !== "" && Number.isInteger(v) ? v : null;
  };

  /** The 8 rows from `from` under their own label, centred over the column (the frame is the one of the whole section). */
  const rowsColumn = (slot: number, from: number): HTMLElement => {
    const rows = h("div", { class: "hm-rows hm-chord-rows" });
    const data = voicingRows(mine(), slot);
    for (let n = from; n < from + ROWS_PER_SECTION; n++) {
      const r = data[n];
      // the row follows a drag of its place at once: it is dimmed while the place is – (no row)
      let rowEl: HTMLElement | null = null;
      const field = (table: "vpos" | "voct", min: number, max: number, toText: (v: number) => string, parse: (text: string) => number | null, def: number, title: string): HTMLElement =>
        valueFieldWidget(
          { id: `${table}${n}`, value: table === "vpos" ? r.pos : r.oct, min, max, toText, toEdit: toText, step: 0.25, fine: 0.05, title },
          {
            change: (v) => {
              host.setSilently(setVoiceRow(host.chain(), m.id, table, slot, n, v));
              if (table === "vpos") rowEl?.classList.toggle("off", v < 0);
            },
            release: () => host.apply(host.chain(), ""),
            reset: () => host.apply(setVoiceRow(host.chain(), m.id, table, slot, n, def), ""),
            commit: (text) => {
              const v = parse(text);
              if (v === null || v < min || v > max) host.apply(host.chain(), `a whole number: ${toText(min)} … ${toText(max)}`);
              else host.apply(setVoiceRow(host.chain(), m.id, table, slot, n, v), "");
            },
          },
        ).el;
      const place = field("vpos", -1, PLACE_MAX, (v) => (v < 0 ? "–" : String(v + 1)),
        (text) => (["", "-", "–"].includes(text.trim()) ? -1 : num(text) === null ? null : (num(text) as number) - 1), -1,
        `row ${n + 1}: the place in the scale counted from the tonic (1 is the tonic, 3 the third, 9 the ninth; – is no row). The row sounds when the chord has this place. Drag, tap and type, double click for none`);
      const octave = field("voct", -OCTAVE_MAX, OCTAVE_MAX, (v) => (v > 0 ? `+${v}` : String(v)), num, 0, `row ${n + 1}: its octave (-${OCTAVE_MAX} to +${OCTAVE_MAX}, 0 is the octave of the scale list); drag, tap and type, double click for 0`);
      const out = live?.rows[n] ?? -1;
      const pitch = valueFieldWidget({ id: `p${n}`, value: out, min: -1, max: 127, toText: (v) => (v < 0 ? "–" : noteName(v)), readOnly: true, title: `row ${n + 1}: the pitch that comes out now (empty while the place is not in the chord)` }, { change: () => undefined, release: () => undefined, commit: () => undefined }).el;
      rowEl = h("div", { class: `hm-row${r.pos >= 0 ? "" : " off"}`, data: { row: n } }, place, octave, pitch);
      rows.append(rowEl);
    }
    return h("div", { class: "vc-col" }, h("div", { class: "tu-grouptitle", text: `rows ${from + 1}–${from + ROWS_PER_SECTION}` }), rows);
  };

  /** The rows of the voicing: one frame round both columns (rows 1..8 and 9..16, each with its label) with a thin line between them from the top to the bottom of the frame. */
  const rowsGroup = (slot: number): HTMLElement =>
    h("div", { class: "tu-group hm-group hm-chord vc-rows" }, h("div", { class: "vc-rows-body" }, rowsColumn(slot, 0), rowsColumn(slot, ROWS_PER_SECTION)), h("div", { class: "vc-sep" }));

  const render = (): void => {
    const slot = slotNow();
    page.replaceChildren(slotsGroup(slot), rowsGroup(slot));
    shown = signature();
  };
  render();

  // a drag on a field: no redraw from the live state until it is up
  page.addEventListener("pointerdown", () => {
    busy = true;
    const up = (): void => {
      busy = false;
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", up);
    };
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", up);
  });

  const follow = (): void => {
    if (busy || page.contains(document.activeElement)) return;
    if (signature() === shown) return;
    render();
  };

  return {
    el: c.el,
    set: () => undefined,
    voice: (st: VoiceViewState) => {
      live = st;
      follow();
    },
  };
}

export function voiceActivity(state: unknown, displays: ModuleDisplay[]): void {
  const st = state as VoiceViewState | undefined;
  if (!st) return;
  for (const d of displays) d.voice?.(st);
}
