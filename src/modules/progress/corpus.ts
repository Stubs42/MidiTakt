// progress: the table of the corpus, loaded once where it is needed — in the page (the menu of a step) and in the engine (the plan) — and shared by every
// Progress there. Until it is loaded the plan plays what is written. The Node server and tests provide it with `setCorpus`.

import type { CorpusTable } from "./rank.ts";

let table: CorpusTable | null = null;
let loading: Promise<CorpusTable | null> | null = null;

/** Load the table (once; null when it cannot be: no fetch, or not served). */
export function loadCorpus(): Promise<CorpusTable | null> {
  loading ??=
    typeof fetch === "function" && typeof location !== "undefined"
      ? fetch(new URL("./corpus.json", import.meta.url))
          .then((r) => (r.ok ? (r.json() as Promise<CorpusTable>) : null))
          .then((t) => (table = t))
          .catch(() => null)
      : Promise.resolve(null);
  return loading;
}

/** The table if it is loaded; else starts loading it and gives null. */
export function corpusNow(): CorpusTable | null {
  if (!table) void loadCorpus();
  return table;
}

/** Provide the table when running outside the browser. */
export function setCorpus(t: CorpusTable | null): void {
  table = t;
  loading = Promise.resolve(t);
}
