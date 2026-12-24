// publish: the description of the module (what it has and how it looks); its code is next to this file.

import type { ModuleKind } from "../types.ts";
import { kind, valuesOnly } from "../helpers.ts";

// (values only: it names values for the Tracks below, the page reads them; the notes of a route do not pass through it, so it may stand anywhere)
export const publishDefinition: ModuleKind = valuesOnly(kind("publish", "Publish", "output", "give outputs a name other Tracks can use", () => ({ inputs: [], outputs: [], knobs: [] })));
