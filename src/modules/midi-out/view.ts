// midi-out: the menu and the + slot of its CC rows. A row is a plain slot named after its controller. (Web code: it is only imported by the page.)

import type { RowHost, RowView } from "../../web/moduleviews.ts";
import { fieldItem } from "../../web/menufield.ts";
import { addCcIn, ccSpacingOf, passedThroughCcs, removeCcIn, setCcInNumber, setCcRowSpacing, setCcRowSync, setCcSpacing } from "./ops.ts";
import type { PopupItem } from "../../web/moduleviews.ts";
import type { Module } from "../types.ts";
import { CC_SPACING_MS } from "../../platform/live.ts";

const CC_HINT = "0 … 127: this controller no longer passes through";

/** What a typed controller number of a row does: the row sends that controller (a problem, or null: taken). */
function ccCommit(host: RowHost, mi: number, name: string, cc: number): (text: string) => string | null {
  return (text) => {
    const m = host.chain().modules[mi];
    if (!m) return null;
    const n = Number(text.trim());
    if (text.trim() === "" || !Number.isInteger(n) || n < 0 || n > 127) return "a whole number from 0 to 127";
    const now = host.chain();
    const next = setCcInNumber(now, m.id, name, n);
    if (next === now && n !== cc) return `controller ${n} has a row already`;
    host.closePopup();
    host.apply(next, `controller ${n}`);
    return null;
  };
}

/** A small popup at a new row asks for the controller number it sends (its menu has the field). */
function askNumber(host: RowHost, mi: number, name: string): void {
  const row = host.chain().modules[mi]?.inputs.find((x) => x.name === name && x.cc !== undefined);
  if (!row || row.cc === undefined) return;
  host.entry(mi, name, "controller to send", String(row.cc), CC_HINT, true, ccCommit(host, mi, name, row.cc));
}

/** A typed spacing in ms (0 … 1000): the number, or a problem. */
const spacingOf = (text: string): number | string => {
  const n = Number(text.trim());
  return Number.isInteger(n) && n >= 0 && n <= 1000 ? n : "a whole number of ms from 0 to 1000 (0: none)";
};

/** The menu of the module: the spacing of its CC rows that have none of their own (a 5-pin MIDI cable takes 40 ms; a USB port may take less). */
export const midiOutMenu = (host: RowHost, _mi: number, m: Module): PopupItem[] => [
  fieldItem({ key: "CC spacing", label: "CC spacing" }, String(m.ccSpacing ?? CC_SPACING_MS), "ms between two messages of a CC row (0: none); a row may have its own", (text) => {
    const n = spacingOf(text);
    if (typeof n === "string") return n;
    host.closePopup();
    host.apply(setCcSpacing(host.chain(), m.id, n), `CC spacing ${n} ms`);
    return null;
  }),
];

export const midiOutRows: RowView = {
  addMenuLabel: "add CC row",
  canAdd: (m) => passedThroughCcs(m).length > 0,
  addTitle: "add a CC row: it sends its controller from what it is connected to; a controller with a row no longer passes through",
  menu(host, mi, m, slot) {
    const row = m.inputs.find((s) => s.name === slot && s.cc !== undefined);
    if (!row) return [];
    return [
      fieldItem({ key: "controller it sends", label: "controller it sends" }, String(row.cc), CC_HINT, ccCommit(host, mi, row.name, row.cc!)),
      // its spacing (empty: that of the MIDI out) and whether an event on `sync` sends a value the spacing holds back
      fieldItem({ key: "spacing", label: "spacing" }, String(ccSpacingOf(m, row)), `ms between two of its messages (0: none; empty: the MIDI out's, ${m.ccSpacing ?? CC_SPACING_MS})`, (text) => {
        const n = text.trim() === "" ? undefined : spacingOf(text);
        if (typeof n === "string") return n;
        host.closePopup();
        host.apply(setCcRowSpacing(host.chain(), m.id, row.name, n), n === undefined ? `${row.name}: the spacing of the MIDI out` : `${row.name}: spacing ${n} ms`);
        return null;
      }),
      { label: `${row.sync !== false ? "\u2713 " : "    "}sync`, key: "sync", enabled: true, run: () => {
        host.closePopup();
        host.apply(setCcRowSync(host.chain(), m.id, row.name, row.sync === false), `${row.name}: sync ${row.sync === false ? "on" : "off"}`);
      } },
      { label: "send the value now", key: "send the value now", enabled: host.canResend(), run: () => {
        host.closePopup();
        host.resend(row.cc as number);
        host.apply(host.chain(), `controller ${row.cc} sent again`);
      } },
      { label: "remove this row", key: "remove this row", enabled: true, run: () => {
        const c = host.chain();
        host.closePopup();
        host.stopConnecting();
        host.cursorAfterRemove(mi);
        host.apply(removeCcIn(c, c.modules[mi].id, slot), `${slot} removed; its controller passes through again`);
      } },
    ];
  },
  /** A new row is not connected (it blocks its controller); a CC row reads the controller of the same number from MIDI in by itself. */
  add(host, mi, m) {
    const before = host.chain();
    const next = addCcIn(before, m.id);
    host.select(mi);
    host.stopConnecting();
    host.closePopup();
    const added = next.modules[mi].inputs.at(-1);
    if (added) host.cursorToSlot(mi, next, added.name);
    host.apply(next, next === before ? "no free controller number" : `CC row ${added?.name}: connect it to send controller ${added?.cc}; it no longer passes through`);
    // the number can be changed at once: a small popup at the new slot
    if (next !== before && added) askNumber(host, mi, added.name);
  },
};
