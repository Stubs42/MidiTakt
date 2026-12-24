// repeat: the + slot adds a pair, the menu of a pair's input takes it away (the last pair stays). No display in this version. (Web code.)

import { numberedSlotIds } from "../slots.ts";
import type { RowView } from "../../web/moduleviews.ts";
import { REPEAT_PAIRS_MAX } from "./definition.ts";
import { addRepeatPair, pairCountOf, removeRepeatPair } from "./ops.ts";

export const repeatRows: RowView = {
  addMenuLabel: "add pair",
  addTitle: "add a pair (an input and its output)",
  add(host, mi, m) {
    const c = host.chain();
    const next = addRepeatPair(c, m.id);
    host.cursorToLast(mi, next);
    host.apply(next, next === c ? `a Repeat has at most ${REPEAT_PAIRS_MAX} pairs` : "pair added");
  },
  menu(host, mi, m, slot) {
    const pair = /^in (\d+)$/.exec(slot);
    if (!pair) return [];
    const i = numberedSlotIds(m, "in").indexOf(Number(pair[1]));
    return [{ label: "remove this pair", key: "remove this pair", enabled: pairCountOf(m) > 1, run: () => {
      const c = host.chain();
      host.closePopup();
      host.cursorAfterRemove(mi);
      host.apply(removeRepeatPair(c, m.id, i), "pair removed");
    } }];
  },
};
