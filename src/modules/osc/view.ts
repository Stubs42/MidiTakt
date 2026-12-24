import { colourOf } from "../../ui/chain.ts";
import { h } from "../../web/dom.ts";
import type { ModuleDisplay, PopupItem, RowHost, RowView } from "../../web/moduleviews.ts";
import { cell, repaintOnResize } from "../../web/widgets/base.ts";
import { theme } from "../../web/widgets/theme.ts";
import type { Module } from "../types.ts";
import { OSC_WIDTH } from "./definition.ts";
import { OscHistory, traceHeight, traceHue, visibleMs } from "./history.ts";
import type { OscPoint, OscViewState } from "./live.ts";
import { addOscInput, oscScrollStep, oscSlotIndex, oscTrace, removeOscInput, setOscScrollStep, setOscTrace } from "./ops.ts";

const histories = new WeakMap<RowHost, Map<string, OscHistory>>();

export function pruneOscHistories(host: RowHost): void {
  const scopes = histories.get(host);
  if (!scopes) return;
  for (const key of scopes.keys()) if (!host.chain().modules.some((m) => m.id === key && m.type === "osc")) scopes.delete(key);
}

function historyOf(host: RowHost, id: string): OscHistory {
  let scopes = histories.get(host);
  if (!scopes) {
    scopes = new Map();
    histories.set(host, scopes);
  }
  let history = scopes.get(id);
  if (!history) {
    history = new OscHistory();
    scopes.set(id, history);
  }
  return history;
}

export function oscActivity(state: unknown, displays: ModuleDisplay[], host: RowHost, id: string): void {
  const view = state as OscViewState | undefined;
  if (view?.frames && historyOf(host, id).accept(view)) for (const display of displays) display.oscPaint?.();
}

export function oscDisplay(mi: number, m: Module, id: string, _state: unknown, host: RowHost): ModuleDisplay {
  const history = historyOf(host, m.id);
  const width = m.width ?? OSC_WIDTH;
  const plot = cell(width * theme.grid.unit.w, 6 * theme.grid.unit.h, "display osc", { display: id, m: mi });
  const canvas = h("canvas", { class: "osc-roll", attrs: { "aria-label": "Oscilloscope traces" } });
  plot.area.append(canvas);
  const slots = new Map(m.inputs.map((input) => [
    input.name, { ...oscTrace(m, input.name, host.outputHue(mi, input.name)), token: m.tables?.token?.[oscSlotIndex(input.name)] ?? 0 },
  ]));
  // the hue of each input's trace (its own, else its source's), as the display uses them
  canvas.dataset.hues = [...slots.values()].map((x) => x.hue).join(",");
  let pending = false;
  // held down with the mouse, the display stands still: what comes in meanwhile is kept, and it runs on from now when it is let go
  let frozen = false;
  const paint = (): void => {
    pending = false;
    if (!canvas.isConnected || frozen) return;
    const bounds = canvas.getBoundingClientRect();
    if (bounds.width < 2 || bounds.height < 2) return;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(bounds.width * dpr)) canvas.width = Math.round(bounds.width * dpr);
    if (canvas.height !== Math.round(bounds.height * dpr)) canvas.height = Math.round(bounds.height * dpr);
    const g = canvas.getContext("2d");
    if (!g) return;
    const w = canvas.width, height = canvas.height;
    g.clearRect(0, 0, w, height);
    g.strokeStyle = "rgba(255, 255, 255, .12)";
    g.lineWidth = dpr;
    g.beginPath();
    g.moveTo(0, height / 2);
    g.lineTo(w, height / 2);
    g.stroke();
    const through = history.through;
    if (through === undefined) return;
    const zoom = (parseFloat(getComputedStyle(canvas).getPropertyValue("--u")) || 8) / 8;
    const span = visibleMs(oscScrollStep(m), bounds.width / zoom);
    const from = through - span;
    const x = (at: number): number => (at - from) / span * w;
    const paths = new Map<number, Path2D>();
    const trace = (point: OscPoint) => {
      const settings = slots.get(point.slot);
      if (!settings || !point.source.startsWith(`${settings.token}:`)) return null;
      const hue = traceHue(settings.hue, point.voice, slots.size);
      let path = paths.get(hue);
      if (!path) {
        path = new Path2D();
        paths.set(hue, path);
      }
      return { path, y: (value: number) => height - 0.5 - traceHeight(value, settings.offset, settings.scale) * (height - 1) };
    };
    history.scan(from, (point, next, start, end) => {
      const line = trace(point);
      if (!line) return;
      const y = line.y(point.value);
      line.path.moveTo(x(start), y);
      line.path.lineTo(x(end), y);
      if (next !== point.value) line.path.lineTo(x(end), line.y(next));
    }, (point, at) => {
      const line = trace(point);
      if (!line) return;
      const px = Math.min(w - dpr, x(at));
      line.path.moveTo(px, line.y(0));
      line.path.lineTo(px, line.y(point.value));
    });
    for (const [hue, path] of paths) {
      g.strokeStyle = colourOf(hue, 65);
      g.stroke(path);
    }
  };
  const requestPaint = (): void => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(paint);
  };
  repaintOnResize(canvas, requestPaint);
  canvas.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0) return;
    // (the press is the display's: the Track does not pan under it)
    ev.preventDefault();
    ev.stopPropagation();
    frozen = true;
    canvas.dataset.frozen = "1";
    const release = (): void => {
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
      frozen = false;
      delete canvas.dataset.frozen;
      requestPaint();
    };
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
  });
  // the right mouse button on the display: the speed of the paper
  canvas.addEventListener("contextmenu", (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    host.menu(mi, "speed", `.mod[data-id="${m.id}"] canvas.osc-roll`, speedItems(host, m));
  });
  requestPaint();
  return { el: plot.el, set: () => undefined, oscPaint: requestPaint };
}

/** The speeds of the paper, in px per 10 ms at the normal zoom (1, 2, 4 and 8; 1 to begin with), the one now ticked. */
const SPEEDS = [1, 2, 4, 8];
function speedItems(host: RowHost, m: Module): PopupItem[] {
  const now = oscScrollStep(m);
  return SPEEDS.map((px) => ({ label: `${px === now ? "✓ " : "   "}${px} px`, key: "option", series: true, enabled: true, run: () => {
    host.closePopup();
    host.apply(setOscScrollStep(host.chain(), m.id, px), "");
  } }));
}

function numberField(it: { key: string; label: string }, value: number, min: number, max: number, units: string, save: (n: number) => void): PopupItem {
  return { label: it.label, key: it.key, enabled: true, run: () => undefined, input: {
    value: String(value), hint: `${min} to ${max} ${units}`,
    commit(text) {
      const entry = text.trim();
      const n = Number(entry);
      if (!entry || !Number.isFinite(n) || n < min || n > max) return `Enter a number from ${min} to ${max}.`;
      save(n);
      return null;
    },
  } };
}

export const oscRows: RowView = {
  addMenuLabel: "add input",
  addTitle: "add an Osc input",
  add(host, mi, m) {
    const next = addOscInput(host.chain(), m.id);
    const slot = next.modules[mi].inputs.at(-1);
    if (slot) host.cursorToSlot(mi, next, slot.name);
    host.apply(next, "input added");
  },
  menu(host, mi, m, slot) {
    if (!m.inputs.some((input) => input.name === slot)) return [];
    const settings = oscTrace(m, slot, host.outputHue(mi, slot));
    const set = (key: keyof typeof settings, value: number): void => {
      host.closePopup();
      host.apply(setOscTrace(host.chain(), m.id, slot, { [key]: value }), "");
    };
    return [
      { label: "colour", key: "colour", enabled: false, swatches: { current: settings.hue, pick: (hue) => set("hue", hue) }, run: () => undefined },
      numberField({ key: "offset", label: "offset" }, settings.offset, -100, 100, "%", (value) => set("offset", value)),
      numberField({ key: "scale", label: "scale" }, settings.scale, 1, 400, "%", (value) => set("scale", value)),
      { label: "remove this input", key: "remove this input", enabled: m.inputs.length > 1, run: () => {
        host.closePopup();
        host.cursorAfterRemove(mi);
        host.apply(removeOscInput(host.chain(), m.id, slot), "input removed");
      } },
    ];
  },
};

export function oscMenu(host: RowHost, _mi: number, m: Module): PopupItem[] {
  return [{ label: "speed", key: "speed", enabled: true, sub: true, children: speedItems(host, m), run: () => undefined }];
}
