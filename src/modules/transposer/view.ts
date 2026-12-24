// transposer: the menu of the module. Web code.

import { setChoice } from "../../ui/chain.ts";
import type { PopupItem, RowHost } from "../../web/moduleviews.ts";
import type { Module } from "../types.ts";

/** Where zero is for "pitch matching": the root in the octave from C4 up (off), or in the octave of the root note (on). */
export const transposerMenu = (host: RowHost, _mi: number, m: Module): PopupItem[] => {
  const on = (m.choices?.find((x) => x.id === "zero")?.value ?? 0) === 1;
  return [
    { label: "zero follows the octave of the root note", key: "zero follows the octave of the root note", value: on ? "on" : "off", enabled: true, run: () => {
      host.closePopup();
      host.apply(setChoice(host.chain(), m.id, "zero", on ? 0 : 1), "");
    } },
  ];
};
