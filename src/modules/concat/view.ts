// concat: the + slot and the menu of an input. (Web code.)

import type { RowView } from "../../web/moduleviews.ts";
import { CONCAT_INPUTS_MAX, CONCAT_INPUTS_MIN } from "./definition.ts";
import { addConcatInput, concatInputs, removeConcatInput } from "./ops.ts";

export const concatRows: RowView = {
  addMenuLabel: "add input",
  addTitle: `add an input (up to ${CONCAT_INPUTS_MAX})`,
  menu(host, _mi, m, slot) {
    return [{ label: "remove this input", key: "remove this input", enabled: concatInputs(host.chain(), m.id).length > CONCAT_INPUTS_MIN, run: () => {
      host.closePopup();
      host.apply(removeConcatInput(host.chain(), m.id, slot), "input removed");
    } }];
  },
  add(host, mi, m) {
    const next = addConcatInput(host.chain(), m.id);
    host.cursorToSlot(mi, next, next.modules[mi].inputs[next.modules[mi].inputs.length - 1].name);
    host.apply(next, next === host.chain() ? `${CONCAT_INPUTS_MAX} inputs at most` : "input added");
  },
};
