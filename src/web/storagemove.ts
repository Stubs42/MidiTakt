// The browser's keys of the old name (berlin.*) copied to the new one (miditakt.*) once, before anything reads them: the first import of the page (src/brand.ts).

import { migrateKeys } from "../brand.ts";

for (const s of [() => window.localStorage, () => window.sessionStorage]) {
  try {
    migrateKeys(s());
  } catch {
    // (no storage: the app works without it)
  }
}
