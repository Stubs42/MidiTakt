// fence: the menu of the module: its settings, each a field to pick from (a submenu of options): mode, values (raw only), link, changed. The module has no display:
// its three knobs say what they are (notes while it quantizes). (Web code.)

import { setChoice } from "../../ui/chain.ts";
import type { PopupItem, RowHost } from "../../web/moduleviews.ts";
import type { Module } from "../types.ts";
import { rangeOf, setFenceSettings, settingsOf } from "./ops.ts";
import { OCTAVE } from "./core.ts";
import type { FenceSettings } from "./ops.ts";

export const fenceMenu = (host: RowHost, _mi: number, m: Module): PopupItem[] => {
  const s = settingsOf(m);
  const changedNow = m.choices?.find((x) => x.id === "changed")?.value ?? 0;
  const randomNow = (m.choices?.find((x) => x.id === "randomoct")?.value ?? 0) === 1;
  // random octave has something to choose only in a range wider than an octave (the range of the knobs, without their cables)
  const [lo, hi] = rangeOf(s, m.knobs.find((k) => k.id === "low")?.value ?? 0, m.knobs.find((k) => k.id === "high")?.value ?? 0);
  const wide = hi - lo > OCTAVE;
  const ck = (on: boolean): string => (on ? "✓ " : "    ");
  const set = (next: Partial<FenceSettings>) => (): void => {
    host.closePopup();
    host.apply(setFenceSettings(host.chain(), m.id, next), "");
  };
  const options = (it: { key: string; label: string }, names: string[], current: number, pick: (k: number) => () => void, enabled = true): PopupItem => ({
    label: it.label, key: it.key, enabled, sub: true, run: () => undefined,
    children: names.map((name, k) => ({ label: `${ck(current === k)}${name}`, key: "option", series: true, enabled: true, run: pick(k) })),
  });
  return [
    options({ key: "mode", label: "mode" }, ["quantized", "raw"], s.mode, (k) => set({ mode: k })),
    options({ key: "values", label: "values" }, ["7 bit", "14 bit"], s.bits, (k) => set({ bits: k }), s.mode === 1),
    options({ key: "link", label: "link" }, ["none", "range", "center"], s.link, (k) => set({ link: k })),
    options({ key: "changed", label: "changed" }, ["pulse", "gate dip"], changedNow, (k) => () => { host.closePopup(); host.apply(setChoice(host.chain(), m.id, "changed", k), ""); }),
    // random octave: a note goes to one of the octaves of its name in the range, each as likely; the `seed` input makes the draws repeat (quantized only, and dimmed while
    // the range is one octave or less: there is nothing to choose)
    { label: "random octave", key: "random octave", value: randomNow ? "on" : "off", enabled: s.mode === 0 && wide, run: () => { host.closePopup(); host.apply(setChoice(host.chain(), m.id, "randomoct", randomNow ? 0 : 1), ""); } },
  ];
};
