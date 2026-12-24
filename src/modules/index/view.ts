// index: the + slot adds a channel, the menu of a channel's input takes it away (the last channel stays), and the module's own menu adds one too.
// No display in this version. (Web code.)

import { numberedSlotIds } from "../slots.ts";
import type { RowView } from "../../web/moduleviews.ts";
import type { Module } from "../types.ts";
import { INDEX_PAIRS_MAX } from "./definition.ts";
import { addIndexPair, pairCountOf, removeIndexPair } from "./ops.ts";

const maxPairs = (m: Module): number => m.laneSlots?.max ?? INDEX_PAIRS_MAX;

export const indexRows: RowView = {
  addMenuLabel: (m) => `add a channel (${pairCountOf(m)} of ${maxPairs(m)})`,
  addTitle: "add a channel (an input and its output)",
  add(host, mi, m) {
    const c = host.chain();
    const next = addIndexPair(c, m.id);
    host.cursorToLast(mi, next);
    host.apply(next, next === c ? `${m.title} has at most ${maxPairs(m)} channels` : "channel added");
  },
  menu(host, mi, m, slot) {
    const pair = /^in (\d+)$/.exec(slot);
    if (!pair) return [];
    const i = numberedSlotIds(m, "in").indexOf(Number(pair[1]));
    return [{ label: "remove this channel", key: "remove this channel", enabled: pairCountOf(m) > 1 && (m.type !== "delay" || Number(pair[1]) !== 1), run: () => {
      const c = host.chain();
      host.closePopup();
      host.cursorAfterRemove(mi);
      host.apply(removeIndexPair(c, m.id, i), "channel removed");
    } }];
  },
};
