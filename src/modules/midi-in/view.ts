// midi-in: what its menu offers besides the usual (web code): the rows. A controller row carries one controller of the Track's channel, a key row is high while a key is held;
// they appear as outputs (in connect mode, and in the Publish module) and can be added by learning (move a controller, play a key) or by typing the number.

import { fieldItem } from "../../web/menufield.ts";
import { noteName, parseNote } from "../../ui/edit.ts";
import type { PopupItem, RowHost } from "../../web/moduleviews.ts";
import type { Module } from "../types.ts";
import { addMidiInRow, removeMidiInRow, rowsOf } from "./ops.ts";

/** The entries that add a row: learning (move a controller, play a key) or typing the number. */
export function midiInAddItems(host: RowHost, mi: number, m: Module): PopupItem[] {
  const add = (kind: "cc" | "key", n: number): void => {
    const c = host.chain();
    const next = addMidiInRow(c, m.id, kind, n);
    host.closePopup();
    host.apply(next, next === c ? `${kind === "cc" ? "controller" : "key"} ${kind === "cc" ? n : noteName(n)} is there already, or is not a number from 0 to 127` : `row added: ${kind === "cc" ? `controller ${n}` : `key ${noteName(n)}`}`);
  };
  // a number typed: a field
  const typed = (kind: "cc" | "key"): PopupItem => fieldItem(kind === "cc" ? { key: "controller", label: "controller" } : { key: "key", label: "key" }, "", kind === "cc" ? "a controller number, 0 to 127" : "a note (C3, F#4) or a number, 0 to 127", (text) => {
      const n = kind === "key" ? (parseNote(text.trim()) ?? Number(text.trim())) : Number(text.trim());
      if (text.trim() === "" || !Number.isInteger(n) || n < 0 || n > 127) return kind === "cc" ? "a controller number from 0 to 127" : "a note like C3, or a number from 0 to 127";
      add(kind, n);
      return null;
    });
  return [
    { label: "controller: learn", key: "controller: learn", enabled: !!host.learn, run: () => host.learn?.("cc", (n) => add("cc", n), m.id) },
    typed("cc"),
    { label: "key: learn", key: "key: learn", enabled: !!host.learn, run: () => host.learn?.("pitch", (n) => add("key", n), m.id) },
    typed("key"),
  ];
}

/** The entry that removes one row (the name of an output: `cc 74`, `key 24`). */
export function midiInRemoveItem(host: RowHost, m: Module, name: string): PopupItem {
  const hit = /^(cc|key) (\d+)$/.exec(name);
  const what = hit ? (hit[1] === "cc" ? `controller ${hit[2]}` : `key ${noteName(Number(hit[2]))}`) : name;
  return { label: `remove the row of ${what}`, key: "remove the row of n", series: true, enabled: true, run: () => { host.closePopup(); host.apply(removeMidiInRow(host.chain(), m.id, name), "row removed"); } };
}

export function midiInMenu(host: RowHost, mi: number, m: Module): PopupItem[] {
  const rows = rowsOf(m);
  const items: PopupItem[] = [
    ...midiInAddItems(host, mi, m).map((it) => ({ ...it, label: `add a row: ${it.label}` })),
  ];
  for (const n of rows.ccs) items.push(midiInRemoveItem(host, m, `cc ${n}`));
  for (const n of rows.keys) items.push(midiInRemoveItem(host, m, `key ${n}`));
  return items;
}
