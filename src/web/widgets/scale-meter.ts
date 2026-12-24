import { h } from "../dom.ts";

/** Show input scale as a signed distance from the center of a horizontal line. */
export function scaleMeter(colour: string) {
  const bar = h("span", { class: "input-scale-fill" });
  bar.style.background = colour;
  const el = h("span", { class: "input-scale-meter", attrs: { "aria-hidden": "true" } }, bar);
  const set = (scale: number): void => {
    const width = Math.abs(scale) * 50;
    bar.style.left = `${scale < 0 ? 50 - width : 50}%`;
    bar.style.width = `${width}%`;
  };
  return { el, set };
}
