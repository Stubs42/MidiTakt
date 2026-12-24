// integra: the device editor (web code): the part and device ID, and the Part, EQ and MFX parameters, read from the device and written to it through the SysEx cables.

import type { Module } from "../types.ts";
import type { RowHost } from "../../web/moduleviews.ts";
import { h } from "../../web/dom.ts";
import { pinParameter } from "./pins.ts";
import { mapModule, wiringOf } from "../../ui/chain.ts";
import { addressNumber, addressPlus, dataRequest, dataSet, parseDataSet, type Address } from "./sysex.ts";
import { mfxAddress, PARAMETER_BLOCKS, partAddress, partEqAddress, readParameter, writeParameter, type ParameterGroup } from "./parameters.ts";

export interface IntegraDeviceSettings { part: number; device: number }
export const outputAfter = (host: RowHost, module: Module): Module | undefined => {
  const modules = host.chain().modules;
  return modules.slice(modules.findIndex((m) => m.id === module.id) + 1).find((m) => m.type === "midi-out");
};

export function deviceSettings(host: RowHost, module: Module): IntegraDeviceSettings {
  const output = outputAfter(host, module);
  const channel = output?.knobs.find((k) => k.id === "ch")?.value ?? 1;
  return module.integraDevice ?? { part: channel, device: 17 };
}

export interface EditorState {
  group: ParameterGroup;
  data?: { address: Address; bytes: number[] };
  message: string;
  busy: boolean;
}

export function deviceEditor(host: RowHost, module: Module, state: EditorState, done: () => void): HTMLElement {
  const target = deviceSettings(host, module);
  const body = h("div", { class: "integra-device-editor" });
  const updateTarget = (change: Partial<IntegraDeviceSettings>): void => {
    state.data = undefined;
    state.message = "";
    host.apply(mapModule(host.chain(), module.id, (m) => ({ ...m, integraDevice: { ...target, ...change } })), "Integra device target changed");
  };

  const read = async (address: Address, size: number): Promise<number[]> => {
    const chain = host.chain();
    const at = chain.modules.findIndex((m) => m.id === module.id);
    if (!wiringOf(chain).input(at, "sysex")) throw new Error("Connect MIDI In to Integra's SysEx input");
    const result = await host.deviceSysEx(module.id, [dataRequest(target.device, address, size)], {
      match: (bytes) => {
        const decoded = parseDataSet(bytes, target.device);
        return !!decoded && addressNumber(decoded.address) === addressNumber(address) && decoded.data.length === size;
      },
    });
    if ("error" in result) throw new Error(result.error);
    const decoded = result.bytes && parseDataSet(result.bytes, target.device);
    if (!decoded) throw new Error("The device returned an invalid block");
    return decoded.data;
  };

  const readGroup = async (): Promise<void> => {
    const part = partAddress(target.part);
    let address: Address;
    if (state.group === "mfx") {
      const partBytes = await read(part, PARAMETER_BLOCKS.part.size);
      const mfx = mfxAddress(target.part, partBytes[6]);
      if (!mfx) throw new Error("This part does not report a recognized tone family");
      address = mfx;
    } else address = state.group === "eq" ? partEqAddress(target.part) : part;
    state.data = { address, bytes: await read(address, PARAMETER_BLOCKS[state.group].size) };
    state.message = `Read part ${target.part}`;
  };

  const perform = async (operation: () => Promise<void>): Promise<void> => {
    if (state.busy) return;
    state.busy = true;
    state.message = "Waiting for INTEGRA-7…";
    draw();
    try {
      await operation();
    } catch (e) {
      state.message = e instanceof Error ? e.message : String(e);
    } finally {
      state.busy = false;
      if (body.isConnected) draw();
    }
  };

  function draw(): void {
    const group = state.group;
    const pickNumber = (label: string, key: "part" | "device", first: number, count: number): HTMLElement => {
      const pick = h("select", { attrs: { "aria-label": label, ...(state.busy ? { disabled: "" } : {}) },
        on: { change: () => updateTarget({ [key]: Number(pick.value) }) } },
      ...Array.from({ length: count }, (_, i) => h("option", { text: String(first + i), attrs: { value: String(first + i) } })));
      pick.value = String(target[key]);
      return h("label", {}, `${label} `, pick);
    };
    const blocked = state.busy ? { attrs: { disabled: "" } } : {};
    const bars = [
      h("div", { class: "integra-bar" },
        pickNumber("Part", "part", 1, 16), pickNumber("Device ID", "device", 17, 16),
        h("button", { text: "Done", ...blocked, on: { click: done } })),
      h("div", { class: "integra-bar" },
        ...([["part", "Part"], ["eq", "Part EQ"], ["mfx", "MFX"]] as const).map(([key, label]) =>
          h("button", { class: group === key ? "on" : "", text: label, ...blocked, on: { click: () => {
            if (state.group === key) return;
            state.group = key;
            state.data = undefined;
            state.message = "";
            draw();
          } } })),
        h("button", { text: "Read", ...blocked, on: { click: () => { state.data = undefined; void perform(readGroup); } } }),
        h("span", { class: "integra-device-status", text: state.message, attrs: { role: "status" } })),
    ];
    const data = state.data;
    const list = h("div", { class: "integra-parameter-list" });
    if (!data) list.append(h("p", { text: "Read the part before changing its temporary settings." }));
    else for (const p of PARAMETER_BLOCKS[group].fields) {
      const current = readParameter(p, data.bytes);
      if (current === undefined) continue;
      const edit = p.options ? h("select", { attrs: { "aria-label": p.label } },
        ...p.options.map((name, i) => h("option", { text: name, attrs: { value: String(p.min + i) } })))
        : h("input", { attrs: { type: "number", min: String(p.min), max: String(p.max), step: "1", "aria-label": p.label } });
      edit.disabled = state.busy;
      edit.value = String(current);
      edit.addEventListener("change", () => {
        if (edit.value === "") { edit.value = String(current); return; }
        const value = Number(edit.value);
        if (value === current) return;
        void perform(async () => {
          const payload = writeParameter(p, value);
          const result = await host.deviceSysEx(module.id, [dataSet(target.device, addressPlus(data.address, p.offset), payload)]);
          if ("error" in result) throw new Error(result.error);
          data.bytes.splice(p.offset, payload.length, ...payload);
          if (group === "mfx" && p.offset === 0) {
            state.data = undefined;
            await readGroup();
          } else state.message = `Sent ${p.label}`;
        });
      });
      const address = addressPlus(data.address, p.offset);
      const pinId = `sysex-${target.device}-${addressNumber(address)}`;
      const pin = group !== "mfx" ? h("button", {
        text: "Pin", title: `Pin ${p.label} to the control grid`,
        ...(state.busy || module.knobs.some((k) => k.id === pinId) ? { attrs: { disabled: "" } } : {}),
        on: { click: () => host.apply(pinParameter(host.chain(), module.id, `P${target.part} ${p.label}`,
          { id: pinId, device: target.device, address, bias: p.bias ?? 0, nibbles: p.nibbles },
          p.min, p.max, current), `pinned ${p.label}`) },
      }) : null;
      list.append(h("div", { class: "integra-parameter" }, h("span", { text: p.label }), edit, pin));
    }
    body.replaceChildren(...bars, list);
  }

  draw();
  return body;
}
