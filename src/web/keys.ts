// Which letter keys are held down right now, so that a mouse drag can mean something else while a
// key is held (the scale of a knob's input). The keys are physical (KeyboardEvent.code).

const held = new Set<string>();
let started = false;

export const isHeld = (code: string): boolean => held.has(code);

/** Start tracking (once). Keys pressed in an entry field do not count, and nothing is held after the window loses focus. */
export function trackKeys(): void {
  if (started) return;
  started = true;
  window.addEventListener("keydown", (ev) => {
    if ((ev.target as HTMLElement | null)?.closest?.("input, textarea, select")) return;
    held.add(ev.code);
  }, true);
  window.addEventListener("keyup", (ev) => held.delete(ev.code), true);
  window.addEventListener("blur", () => held.clear());
}
