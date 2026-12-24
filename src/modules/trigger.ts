// What a slot of a module is connected to as a trigger: the name of its cable (`module.output`, or a name a Track above publishes); the module watches it for a rise (a
// trigger input is nothing but the rise of the value it reads). An output that passes an input on is what that input is connected to.

import { providerKey, follow, resolve } from "../ui/chain.ts";
import type { LiveTrigger } from "../platform/live.ts";
import type { Chain } from "./types.ts";

export function triggerOf(c: Chain, at: number, name: string): LiveTrigger | null {
  const slot = c.modules[at].inputs.find((x) => x.name === name);
  if (!slot) return null;
  const p = follow(c, resolve(c, at, slot.name, slot.conn));
  if (!p) return null;
  return { key: providerKey(p) };
}
