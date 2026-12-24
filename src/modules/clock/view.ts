// clock: what it shows besides its knob and button (web code): with a device, a read-only field with the tempo and the state of the clock of the device.

import { fieldWidget } from "../../web/widgets/field.ts";
import type { ModuleDisplay } from "../../web/moduleviews.ts";
import type { Module } from "../types.ts";
import type { ClockView } from "./runtime.ts";

/** The status field of a Clock module that has a device (none for the internal clock, which has its knob and button). */
export function clockDisplay(_mi: number, m: Module, id: string): ModuleDisplay | null {
  if ((m.choices?.find((x) => x.id === "device")?.value ?? 0) === 0) return null;
  const f = fieldWidget({ id, label: "clock", value: "…", editable: false, info: true, active: true, title: "the tempo and the state of the clock of the device (read only)" }, { commit: () => {}, open: () => {} });
  return { el: f.el, set: () => undefined };
}

/** The text of the status field: the text of the module's view (ClockView). */
export function clockActivity(state: unknown, displays: ModuleDisplay[]): void {
  const input = displays[0]?.el.querySelector<HTMLInputElement>("input");
  const text = (state as Partial<ClockView> | undefined)?.text;
  if (input && typeof text === "string") input.value = text;
}
