// cerberus: the button `pool` (web code): a toggle that says `pool`, lit while the pool filter is on, and dim and without effect while there is no pitch or no pool connected (the filter has nothing to work with).
// The menu of the module has the state the pool filter starts in.

import { resolve, setChoice } from "../../ui/chain.ts";
import type { ButtonLook, PopupItem, RowHost } from "../../web/moduleviews.ts";
import type { Chain, Module } from "../types.ts";
import type { CerberusViewState } from "./live.ts";

/** How the slot `toggle` is drawn: the text `pool` in the button (no name above it), dim while the pool filter cannot work, lit while it is on (the lit state follows the live path). */
export function cerberusButtonLook(host: RowHost, mi: number, m: Module, slot: string): ButtonLook | null {
  if (slot !== "toggle") return null;
  const chain = host.chain();
  const connected = (name: string): boolean => {
    const s = m.inputs.find((x) => x.name === name);
    return !!s && resolve(chain, mi, name, s.conn) !== null;
  };
  return {
    label: "",
    text: "pool",
    off: !(connected("pitch") && connected("pool")),
    live: (state, el) => el.classList.toggle("lit", (state as CerberusViewState).pool === "on"),
  };
}

/** The menu of the module: the state the pool filter starts in (the button and the toggle input change it while it runs). */
export const cerberusMenu = (host: RowHost, mi: number, m: Module): PopupItem[] => {
  const off = (m.choices?.find((x) => x.id === "start")?.value ?? 0) === 1;
  return [
    { label: "pool filter at start", key: "pool filter at start", value: off ? "off" : "on", title: "on: the pool filter is on when the transport starts", enabled: true, run: () => {
      host.closePopup();
      host.apply(setChoice(host.chain(), m.id, "start", off ? 0 : 1), "");
    } },
    // a switch whose input is connected is out of play: off and dimmed
    ...([{ id: "valuegate", label: "value from gate", key: "value from gate", input: "value" }, { id: "heatgate", label: "heat from gate", key: "heat from gate", input: "heat" }] as const).map(({ id, label, key, input }) => {
      const s = m.inputs.find((x) => x.name === input);
      const connected = !!s && resolve(host.chain(), mi, input, s.conn) !== null;
      const on = !connected && (m.choices?.find((x) => x.id === id)?.value ?? 0) === 1;
      return { label, key, value: on ? "on" : "off", title: `on: the level of the gate is the ${id === "valuegate" ? "value of the threshold" : "heat"}, and a gate is up above 0; off while ${input} is connected`, enabled: !connected, run: () => {
        host.closePopup();
        host.apply(setChoice(host.chain(), m.id, id, on ? 0 : 1), "");
      } };
    }),
  ];
};

/** What the page tells the module: the state of the pool filter (the lit button is a live display of the strip, see `buttonLook`). */
export function cerberusActivity(_state: unknown, _displays: unknown[]): void {
  // (the button follows the state through its own `live` function)
}
