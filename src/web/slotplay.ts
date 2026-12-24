// slotplay: how a memory slot is played from the page, the same on every module with a slot switch ("lets make all of our modules work as uniform as possible"):
// the right mouse button offers play now, cue legato and cue restart, a shift-click cues it (restart). Each is the module's `queue` (the Sequencer's switch: `cue at` says when).

import type { MenuItem, RowHost } from "./moduleviews.ts";

type QueueHost = Pick<RowHost, "nodeCommand" | "closePopup">;

/** The entries of a slot's menu that play it: at once (the head plays on), at the cue point keeping the position (legato), or at the cue point from its first step (restart). */
export function slotPlayItems(host: QueueHost, id: string, s: number): MenuItem[] {
  const queue = (at: "now" | "legato" | "loopEnd") => (): void => { host.closePopup(); host.nodeCommand(id, { op: "queue", slot: s, at }); };
  return [
    { label: "play now", key: "play now", run: queue("now") },
    { label: "cue legato", key: "cue legato", run: queue("legato") },
    { label: "cue restart", key: "cue restart", run: queue("loopEnd") },
  ];
}

/** A shift-click on a slot cues it (restart, at the cue point); true when it did, so the click does nothing else. */
export function cueOnShift(host: QueueHost, id: string, s: number, ev: MouseEvent | undefined): boolean {
  if (!ev?.shiftKey) return false;
  host.nodeCommand(id, { op: "queue", slot: s, at: "loopEnd" });
  return true;
}

/** What the title of a slot says about it. */
export const SLOT_PLAY_HINT = "shift-click to cue it (it plays at the cue point); the right mouse button plays it now or cues it";
