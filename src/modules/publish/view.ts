// publish: the drawing and the menu of its rows. A row is the slot of an output on the left and the name other Tracks use for it.
// (Web code: it is only imported by the page.)

import { candidates, colourOf } from "../../ui/chain.ts";
import { h } from "../../web/dom.ts";
import type { RowHost, RowView } from "../../web/moduleviews.ts";
import type { Chain } from "../types.ts";
import { addPublishRow, movePublishRow, removePublishRow, renamePublishRow, rowSource, setPublishLate } from "./ops.ts";

const publishedLast = (c: Chain, mi: number): string => {
  const rows = c.modules[mi].inputs;
  return rows[rows.length - 1]?.publishAs ?? "";
};

function rename(host: RowHost, mi: number, slot: string, text: string): void {
  const c = host.chain();
  const next = renamePublishRow(c, c.modules[mi].id, slot, text);
  host.closePopup();
  host.apply(next, next === c ? "that name is empty or already published" : `published as ${text.trim()}`);
}

function remove(host: RowHost, mi: number, slot: string): void {
  const c = host.chain();
  host.closePopup();
  host.cursorAfterRemove(mi);
  host.apply(removePublishRow(c, c.modules[mi].id, slot), "row removed");
}

/** Drag between row targets without changing the chain until the drop. */
function dragRow(host: RowHost, moduleId: string, grip: HTMLButtonElement, ev: PointerEvent): void {
  if (ev.button !== 0) return;
  const row = grip.closest<HTMLElement>(".pubrow");
  const parent = row?.parentElement;
  if (!row || !parent) return;
  const rows = Array.from(parent.querySelectorAll<HTMLElement>(":scope > .pubrow"));
  const from = rows.indexOf(row);
  if (from < 0 || rows.length < 2) return;
  ev.preventDefault();
  ev.stopPropagation();
  if (ev.isTrusted) grip.setPointerCapture(ev.pointerId);

  const boxes = rows.map((item) => item.getBoundingClientRect());
  let destination = from;
  const show = (e: PointerEvent): void => {
    if (e.pointerId !== ev.pointerId) return;
    rows[destination].classList.remove("pub-drop-before", "pub-drop-after");
    destination = from;
    if (Math.hypot(e.clientX - ev.clientX, e.clientY - ev.clientY) < 4) return;
    row.classList.add("pub-dragging");
    // Publish rows can wrap into columns. Find the closest column first,
    // then the row closest to the pointer's height.
    let bestX = Infinity;
    let bestY = Infinity;
    for (const [index, box] of boxes.entries()) {
      const x = Math.max(box.left - e.clientX, e.clientX - box.right, 0);
      const y = Math.abs(e.clientY - (box.top + box.bottom) / 2);
      if (x < bestX || (x === bestX && y < bestY)) {
        bestX = x;
        bestY = y;
        destination = index;
      }
    }
    if (destination !== from) rows[destination].classList.add(destination < from ? "pub-drop-before" : "pub-drop-after");
  };
  const end = (e: PointerEvent): void => {
    if (e.pointerId !== ev.pointerId) return;
    if (e.type === "pointerup") show(e);
    grip.removeEventListener("pointermove", show);
    grip.removeEventListener("pointerup", end);
    grip.removeEventListener("pointercancel", end);
    grip.removeEventListener("lostpointercapture", end);
    row.classList.remove("pub-dragging");
    rows[destination].classList.remove("pub-drop-before", "pub-drop-after");
    if (e.type !== "pointerup" || destination === from || !grip.isConnected) return;
    const chain = host.chain();
    const module = chain.modules.find((item) => item.id === moduleId);
    if (!module) return;
    const at = module.inputs.findIndex((input) => input.name === row.dataset.slot);
    const to = module.inputs.findIndex((input) => input.name === rows[destination].dataset.slot);
    if (at < 0 || to < 0 || at === to) return;
    host.apply(movePublishRow(chain, moduleId, module.inputs[at].name, to - at), "Publish row moved");
  };
  grip.addEventListener("pointermove", show);
  grip.addEventListener("pointerup", end);
  grip.addEventListener("pointercancel", end);
  grip.addEventListener("lostpointercapture", end);
}

/** The source of a row: the module and its output, in the module's colour; the whole text in its tooltip. */
function source(host: RowHost, mi: number, slot: string): HTMLElement {
  const src = rowSource(host.chain(), mi, slot);
  const el = h("span", { class: "pubsrc", text: src?.text ?? "", title: src ? `publishes ${src.text}` : "not connected" });
  if (src?.hue !== null && src?.hue !== undefined) el.style.color = colourOf(src.hue, 65);
  return el;
}

export const publishRows: RowView = {
  providerRows: true,
  addMenuLabel: "publish an output",
  addTitle: "publish an output: pick it like connecting an input",
  /** One row of a Publish module: the input (colour of its provider) and the editable name that other Tracks use. */
  row(host, mi, m, s, selected) {
    const input = h("input", { class: "pubinput", attrs: { type: "text", value: s.publishAs ?? "", spellcheck: "false" }, title: "the name other Tracks use to find this output" });
    input.addEventListener("change", () => rename(host, mi, s.name, input.value));
    const grip = m.inputs.length > 1 ? h("button", {
      class: "pubgrip", text: "⠿", title: "Drag to reorder this Publish row",
      attrs: { type: "button", "aria-label": "Reorder Publish row" },
    }) as HTMLButtonElement : null;
    grip?.addEventListener("pointerdown", (ev) => dragRow(host, m.id, grip, ev));
    grip?.addEventListener("click", (ev) => { if (ev.detail === 0) host.openMenu(mi, s.name); });
    // the right mouse button anywhere on the row (the name field as well as the dot) opens the menu of the row, not the one of the module
    return h("div", { class: `pubrow${s.publishLate ? " publish-late" : ""}`, data: { slot: s.name }, on: { contextmenu: (ev) => {
      if (ev.defaultPrevented) return;
      ev.preventDefault();
      host.openMenu(mi, s.name);
    } } }, host.slot(mi, m, s, selected), source(host, mi, s.name), grip, input);
  },
  menu(host, mi, m, slot) {
    const index = m.inputs.findIndex((s) => s.name === slot);
    const row = m.inputs[index];
    const move = (direction: -1 | 1): void => {
      host.closePopup();
      host.apply(movePublishRow(host.chain(), m.id, slot, direction), "Publish row moved");
    };
    return [
      // (typed in the menu itself)
      { label: "published as", key: "published as", enabled: true, run: () => undefined, input: { value: row?.publishAs ?? "", hint: "the name other Tracks use for this output (unique in the project); Enter takes it", commit: (text: string) => {
        const c = host.chain();
        if (renamePublishRow(c, c.modules[mi].id, slot, text) === c && text.trim() !== (row?.publishAs ?? "")) return "that name is empty or already published";
        rename(host, mi, slot, text);
        return null;
      } } },
      { label: "late", key: "late", value: row?.publishLate ? "on" : "off", enabled: !!row,
        title: "Offer this row as a late source to earlier modules and tracks",
        run: () => {
          const c = host.chain();
          host.closePopup();
          host.apply(setPublishLate(c, m.id, slot, !row?.publishLate), "late publish visibility changed");
        } },
      ...(m.inputs.length > 1 ? [
        { label: "move up", key: "move up", enabled: index > 0, run: () => move(-1) },
        { label: "move down", key: "move down", enabled: index >= 0 && index < m.inputs.length - 1, run: () => move(1) },
      ] : []),
      { label: "remove this row", key: "remove this row", enabled: true, run: () => remove(host, mi, slot) },
    ];
  },
  candidates: (host, mi) => candidates(host.chain(), mi),
  add: (host, mi) => host.startPick(mi, candidates(host.chain(), mi)),
  picked(host, mi, p) {
    const c = host.chain();
    const next = addPublishRow(c, c.modules[mi].id, p);
    host.cursorToLast(mi, next);
    host.apply(next, next === c ? "that output cannot be published" : `published as ${publishedLast(next, mi)}`);
  },
};
