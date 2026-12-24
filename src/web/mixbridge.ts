// The way from the pages of a Mix module to its bank in the live path (which the app owns, Track by Track). Set by the app. (Web code.)

import type { MixCommand } from "../modules/mix/live.ts";

export type { MixCommand };

export interface MixBridge {
  /** run a command on the bank of the module `id` of the Track `track` (a module id is unique in a chain, not in a project: every Track may have its own `mix`) */
  command(track: string, id: string, cmd: MixCommand): void;
}

export const mixBridge: { current: MixBridge | null } = { current: null };
