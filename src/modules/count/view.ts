// count: its display (web code). One row per pair, half a cell high: the name (a field, empty: the pair's number), `count / cycles` and a row of boxes,
// the first `count` lit in the row's colour (more than 32 cycles: a bar instead). The right mouse button on a row: its colour. The + of the slot side adds a pair, the menu of a
// pair's slot takes it away.

import { numberedSlotIds } from "../slots.ts";
import { cell } from "../../web/widgets/base.ts";
import { theme } from "../../web/widgets/theme.ts";
import { h } from "../../web/dom.ts";
import { colourOf } from "../../ui/chain.ts";
import type { ModuleDisplay, RowHost, RowView } from "../../web/moduleviews.ts";
import type { Module } from "../types.ts";
import { COUNT_PAIRS_MAX, COUNT_WIDTH } from "./definition.ts";
import type { CountViewState } from "./live.ts";
import { addCountPair, countPairsOf, removeCountPair, setCountHue, setCountName } from "./ops.ts";

/** Up to this many cycles a row has a box for each; above, a bar. */
const BOXES_MAX = 32;

export function countDisplay(mi: number, m: Module, id: string, _state: unknown, host: RowHost): ModuleDisplay {
  const unit = theme.grid.unit;
  const c = cell((m.width ?? COUNT_WIDTH) * unit.w, 6 * unit.h, "display count", { display: id, m: mi });
  const ids = numberedSlotIds(m, "count").slice(0, COUNT_PAIRS_MAX);
  const pairs = ids.length;
  const hueOf = (i: number): number => m.tables?.hue?.[i] ?? -1;
  const colour = (i: number): string => (hueOf(i) >= 0 ? colourOf(hueOf(i)) : "var(--c)");
  const rows: { el: HTMLElement; count: HTMLElement; cycles: HTMLElement; boxes: HTMLElement; shown: string }[] = [];
  const box = h("div", { class: "ct-rows" });
  for (let i = 0; i < pairs; i++) {
    const name = h("input", { class: "ct-name", attrs: { type: "text", maxlength: "12", value: m.names?.[i] ?? "", placeholder: String(ids[i]), spellcheck: "false", title: `the name of row ${ids[i]} (empty: its number)` } }) as HTMLInputElement;
    name.addEventListener("change", () => host.apply(setCountName(host.chain(), m.id, i, name.value), ""));
    name.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" || ev.key === "Escape") name.blur();
      ev.stopPropagation();
    });
    // the row as a lane: the name cell, a grey line, the counter (the cycles small in its upper right corner, the count large under them), a grey line, the boxes
    const nameCell = h("div", { class: "ct-namecell", title: `row ${ids[i]}: its name (type it in), its colour (the right mouse button)` }, name);
    const cyclesEl = h("span", { class: "ct-cycles", text: "∞" });
    const countEl = h("span", { class: "ct-count", text: "–" });
    const counter = h("div", { class: "ct-counter" }, cyclesEl, countEl);
    const boxes = h("div", { class: "ct-boxes" });
    const row = h("div", { class: "ct-row", data: { row: i }, style: `--row:${colour(i)}` }, nameCell, h("div", { class: "ct-sep" }), counter, h("div", { class: "ct-sep" }), boxes);
    // the colour of the row (the right mouse button anywhere in the row, the name cell too): the page's row of colours in the menu itself, and the module's colour
    row.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      const paint = (hue: number): void => {
        host.closePopup();
        host.apply(setCountHue(host.chain(), m.id, i, hue), "");
      };
      host.menu(mi, `row ${ids[i]}`, `.mod[data-id="${m.id}"] .ct-row[data-row="${i}"]`, [
        { label: "colour", key: "colour", enabled: false, swatches: { current: hueOf(i), pick: paint }, run: () => undefined },
        { label: "the colour of the module", key: "the colour of the module", enabled: hueOf(i) >= 0, run: () => paint(-1) },
      ]);
    });
    rows.push({ el: row, count: countEl, cycles: cyclesEl, boxes, shown: "" });
    box.append(row);
  }
  c.area.append(box);
  // what the live path says: the text and the boxes of each row, drawn again only when they changed
  const show = (st: CountViewState): void => {
    rows.forEach((r, i) => {
      const { count, cycles, progress } = st.rows[i] ?? { count: null, cycles: null, progress: null };
      // (the progress of the count in 1/100 steps: the box is drawn again only when it moved visibly)
      const part = progress === null ? null : Math.max(0, Math.min(1, progress / 16383));
      const key = `${count}|${cycles}|${part === null ? "-" : Math.round(part * 100)}`;
      if (key === r.shown) return;
      r.shown = key;
      r.count.textContent = String(count ?? "–");
      r.cycles.textContent = cycles && cycles > 0 ? String(cycles) : "∞";
      r.boxes.replaceChildren();
      if (!cycles || cycles <= 0) return;
      const lit = Math.max(0, Math.min(cycles, count ?? 0));
      // the box of the count fills up with its progress; without a progress it is lit whole
      const done = part === null || lit === 0 ? lit : lit - 1 + part;
      if (cycles > BOXES_MAX) {
        r.boxes.append(h("div", { class: "ct-bar" }, h("div", { class: "ct-fill", style: `width:${(done / cycles) * 100}%` })));
        return;
      }
      for (let k = 0; k < cycles; k++) {
        if (part !== null && k === lit - 1) r.boxes.append(h("div", { class: "ct-box part" }, h("div", { class: "ct-fill", style: `width:${part * 100}%` })));
        else r.boxes.append(h("div", { class: `ct-box${k < lit ? " on" : ""}` }));
      }
    });
  };
  return { el: c.el, set: () => undefined, count: show };
}

export function countActivity(state: unknown, displays: ModuleDisplay[]): void {
  const st = state as CountViewState | undefined;
  if (!st) return;
  for (const d of displays) d.count?.(st);
}

/** The + of the slot side adds a pair; the menu of a pair's slot takes the pair away (the last one stays). */
export const countRows: RowView = {
  addMenuLabel: "add pair",
  addTitle: "add a pair (count and cycles)",
  add(host, mi, m) {
    const c = host.chain();
    const next = addCountPair(c, m.id);
    host.cursorToLast(mi, next);
    host.apply(next, next === c ? `a Count has at most ${COUNT_PAIRS_MAX} rows` : "pair added");
  },
  menu(host, mi, m, slot) {
    const pair = /^(?:count|cycles|progress) (\d+)$/.exec(slot);
    if (!pair) return [];
    const i = numberedSlotIds(m, "count").indexOf(Number(pair[1]));
    return [{ label: "remove this pair", key: "remove this pair", enabled: countPairsOf(m) > 1, run: () => {
      const c = host.chain();
      host.closePopup();
      host.cursorAfterRemove(mi);
      host.apply(removeCountPair(c, m.id, i), "pair removed");
    } }];
  },
};
