// echo: the display. The display is turned a quarter round: the repetitions at their real distances run down, the note is at the top. A line through the middle is the axis. The note is a bar across the whole width. Without a pan a line for each
// repetition, centred on the axis: as long as the echo is loud; with a pan (ping pong, random) the axis is the pan of the note and each line goes right or left from it as far as the echo is panned. The
// velocity is also the brightness (the module colour, dark: louder is brighter; an echo with no velocity is not drawn). A repetition that is played flashes in the bright colour, as bright as its velocity. A repetition that sounds now is lit. (Web code.)

import { cell, repaintOnResize } from "../../web/widgets/base.ts";
import { theme } from "../../web/widgets/theme.ts";
import { h } from "../../web/dom.ts";
import { setChoice } from "../../ui/chain.ts";
import type { ModuleDisplay, PopupItem, RowHost } from "../../web/moduleviews.ts";
import type { Module } from "../types.ts";
import { NO_LISTS, planEcho } from "./core.ts";
import { DISPLAY_WIDTH } from "./definition.ts";
import type { EchoViewState } from "./live.ts";

/** The menu of the module: the multitap slots (`velocities`, `pans`, `delays`) are only there when they are switched on, so they take no room while they are not used. */
export const echoMenu = (host: RowHost, _mi: number, m: Module): PopupItem[] => {
  const on = (m.choices?.find((x) => x.id === "multitap")?.value ?? 0) === 1;
  return [
    { label: `${on ? "\u2713 " : "    "}multitap inputs (velocities, pans, delays)`, key: "multitap inputs", enabled: true, run: () => {
      host.closePopup();
      host.apply(setChoice(host.chain(), m.id, "multitap", on ? 0 : 1), "");
    } },
  ];
};

export function echoActivity(state: unknown, displays: ModuleDisplay[]): void {
  const st = state as EchoViewState | undefined;
  if (!st) return;
  for (const d of displays) d.echo?.(st);
}

/** What the display shows before the live path says anything: the settings of the module. */
function settingsOf(m: Module): EchoViewState {
  const knob = (id: string): number => m.knobs.find((k) => k.id === id)?.value ?? 0;
  const choice = (id: string): number => m.choices?.find((x) => x.id === id)?.value ?? 0;
  const unit32 = choice("stepunit") === 1;
  const side = choice("panside");
  const pan = knob("pan") / 127;
  const plan = planEcho(
    {
      velocity: 100,
      count: Math.max(0, Math.round(knob("count"))),
      gap: Math.max(1, (knob("time") / (unit32 ? 2 : 1)) * 6),
      accel: knob("accel") / 100,
      falloff: knob("falloff") / 127,
      curve: knob("fallcurve") / 100,
      pan,
      side,
      panCurve: knob("pancurve") / 100,
      panShape: choice("panshape"),
      ticksPerUnit: unit32 ? 3 : 6,
      delayMin: 1,
      delayMax: m.knobs.find((k) => k.id === "time")?.max ?? 64,
    },
    NO_LISTS,
    () => 0.5,
  );
  return { starts: plan.starts, end: plan.end, velocity: 100, velocities: plan.velocities, offsets: plan.offsets, panned: pan > 0, lit: [], onsets: [], onsetAt: [] };
}

export function echoDisplay(mi: number, m: Module, id: string, _state: unknown, _host: RowHost): ModuleDisplay {
  const unit = theme.grid.unit;
  const c = cell(DISPLAY_WIDTH * unit.w, 6 * unit.h, "display echo", { display: id, m: mi });
  const cv = h("canvas", { class: "hd-tape", title: "the repetitions of a note: the note at the top, then each echo; the brighter a line, the louder the echo; without a pan the length of a line, centred on the middle line, is the velocity of the echo, with a pan the middle line is the pan of the note and a line shows how far the echo is panned; a repetition that is played flashes" }) as HTMLCanvasElement;
  c.area.append(h("div", { class: "ec-frame" }, cv));
  let last: EchoViewState = settingsOf(m);
  let key = "";
  // a repetition flashes bright for a moment after it began to sound (the live path says when, in the time of the page) and fades back to the dark colour of the module: the display keeps no memory of
  // its own, so it shows the same after it was drawn again
  let animating = false;
  const FLASH_MS = 160;
  // how bright the line of a repetition with the full velocity is while nothing sounds (the darker colour of the module)
  const REST_ALPHA = 0.45;
  const flash = (n: number, now: number): number => (last.onsetAt[n] === undefined ? 0 : Math.max(0, Math.min(1, 1 - (now - last.onsetAt[n]) / FLASH_MS)));

  const paint = (): void => {
    const width = cv.clientWidth;
    const height = cv.clientHeight;
    if (width < 2 || height < 2) return;
    const dpr = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(width * dpr) || cv.height !== Math.round(height * dpr)) {
      cv.width = Math.round(width * dpr);
      cv.height = Math.round(height * dpr);
    }
    const g = cv.getContext("2d");
    if (!g) return;
    g.clearRect(0, 0, cv.width, cv.height);
    const colour = getComputedStyle(c.el).getPropertyValue("--c").trim() || "#7cf";
    const st = last;
    const panned = st.panned;
    // the lines are as thick as the frame around the display (2 pixels)
    const lw = Math.max(1, Math.round(2 * dpr));
    const left = lw;
    const right = cv.width - lw;
    const centre = cv.width / 2;
    // the line in the middle: the pan of the note, or the axis the lengths are centred on
    g.globalAlpha = 0.28;
    g.fillStyle = "#ffffff";
    g.fillRect(Math.round(centre), 0, Math.max(1, Math.round(dpr)), cv.height);
    // the vertical axis is the repetitions at their real distances (equal ones with a plain time): the note at the top, the end of the display one more gap after the last echo
    const span = Math.max(1, st.end);
    const now = performance.now();
    let flashing = false;
    for (let n = 0; n <= st.starts.length; n++) {
      const y = (n === 0 ? 0 : st.starts[n - 1] / span) * cv.height + lw / 2;
      const velocity = n === 0 ? st.velocity : st.velocities[n - 1] ?? 0;
      // an echo that has no velocity (a rest, or one that rounds to 0) is not played and not drawn
      if (n > 0 && velocity === 0) continue;
      const factor = n === 0 ? 1 : Math.min(1, velocity / Math.max(1, st.velocity));
      const f = flash(n, now);
      if (f > 0) flashing = true;
      // the line: the dark colour of the module, the dimmer the quieter the repetition is (the velocity is the brightness); when the repetition occurs it flashes in the bright colour (as bright as its
      // velocity lets it be), fading back
      const draw = (): void => {
        if (n === 0) {
          // the note is a bar across the whole width, with or without a pan
          g.fillRect(left, y - lw / 2, right - left, lw);
        } else if (!panned) {
          // as long as the velocity says, centred on the line in the middle
          const len = Math.max(2, factor * (right - left));
          g.fillRect(centre - len / 2, y - lw / 2, len, lw);
        } else {
          // right is right, left is left: how far the echo is panned from the note (the full side is the whole half of the display)
          const reach = ((st.offsets[n - 1] ?? 0) / 63) * (centre - left);
          const x0 = reach >= 0 ? centre : centre + reach;
          g.fillRect(x0, y - lw / 2, Math.max(2, Math.abs(reach)), lw);
        }
      };
      const rest = REST_ALPHA * factor;
      g.fillStyle = colour;
      g.globalAlpha = rest + (factor - rest) * f;
      draw();
      if (f > 0) {
        g.fillStyle = "#ffffff";
        g.globalAlpha = 0.4 * f * factor;
        draw();
      }
    }
    g.globalAlpha = 1;
    // a flash fades over some frames
    if (flashing && !animating) {
      animating = true;
      requestAnimationFrame(() => {
        animating = false;
        paint();
      });
    }
  };

  requestAnimationFrame(() => paint());
  repaintOnResize(cv, paint);
  return {
    el: c.el,
    set: () => undefined,
    echo: (st) => {
      const next = `${st.starts.join(",")}|${st.end}|${st.panned}|${st.velocity}|${st.velocities.join(",")}|${st.offsets.join(",")}|${st.onsets.join(",")}`;
      if (next === key) return;
      key = next;
      last = st;
      paint();
    },
  };
}
