// text: the changes of the module (pure): its text. (Its name is the name any module can be given: `setLabel` in ui/chain.ts.)

import { mapModule } from "../../ui/chain.ts";
import type { Chain } from "../types.ts";

/** The text of the module `id` (as typed: line breaks and spaces are kept). */
export function setText(c: Chain, id: string, text: string): Chain {
  const m = c.modules.find((x) => x.id === id);
  if (!m || (m.text ?? "") === text) return c;
  return mapModule(c, id, (x) => ({ ...x, text }));
}
