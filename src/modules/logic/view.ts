// logic: the + slot and the menu of an input. (Web code.)

import type { RowView } from "../../web/moduleviews.ts";
import { addLogicInput, logicInputs, removeLogicInput } from "./ops.ts";

export const logicRows: RowView = {
  addMenuLabel: "add input",
  addTitle: "add an input (up to six)",
  menu(host, mi, m, slot) {
    return [{ label: "remove this input", key: "remove this input", enabled: logicInputs(host.chain(), m.id).length > 2, run: () => {
      host.closePopup();
      host.apply(removeLogicInput(host.chain(), m.id, slot), "input removed");
    } }];
  },
  add(host, mi, m) {
    const next = addLogicInput(host.chain(), m.id);
    host.cursorToSlot(mi, next, next.modules[mi].inputs[next.modules[mi].inputs.length - 1].name);
    host.apply(next, next === host.chain() ? "six inputs at most" : "input added");
  },
};
