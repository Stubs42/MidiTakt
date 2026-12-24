// MIDI in and MIDI out: the devices they remember, and the lists of ports they offer.

import { indexOf } from "../ui/chain.ts";
import { NO_INPUT, NO_OUTPUT, notConnected } from "./helpers.ts";
import type { Chain } from "./types.ts";

/**
 * The device choices of the MIDI in modules list the input ports that exist, those of the MIDI out
 * modules the output ports, after "(no input)" / "(no output)". The device a module has is kept by name;
 * while its port is away the list shows it in brackets as not connected (and the module takes the port again when it comes back).
 * Returns the same chain when nothing changed.
 */
export function syncDevices(c: Chain, inputs: string[], outputs: string[]): Chain {
  let changed = false;
  const modules = c.modules.map((m) => {
    const kind = m.type === "midi-in" || m.type === "clock" ? "in" : m.type === "midi-out" ? "out" : null;
    const ch = m.choices?.find((x) => x.id === "device");
    if (!kind || !ch) return m;
    const ports = kind === "in" ? inputs : outputs;
    const device = m.device ?? "";
    // a remembered device whose port is away stays in the list, in brackets (it may be plugged in later), and stays chosen
    const at = device === "" ? -1 : ports.indexOf(device);
    const options = [m.type === "clock" ? "internal" : kind === "in" ? NO_INPUT : NO_OUTPUT, ...ports, ...(device !== "" && at < 0 ? [notConnected(device)] : [])];
    const value = device === "" ? 0 : at >= 0 ? at + 1 : options.length - 1;
    if (value === ch.value && options.length === ch.options.length && options.every((o, i) => o === ch.options[i])) return m;
    changed = true;
    return { ...m, choices: m.choices!.map((x) => (x.id === "device" ? { ...x, options, value } : x)) };
  });
  return changed ? { ...c, modules } : c;
}
