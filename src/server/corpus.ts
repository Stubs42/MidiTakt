// The Progress chord corpus for the server's threads (the engine's and the job worker); the page loads its own.
import { readFileSync } from "node:fs";
import { setCorpus } from "../modules/progress/corpus.ts";

/** The chord corpus of the Progress modules, for a thread of the server (the page loads its own). */
export function loadCorpus(): void {
  try {
    setCorpus(JSON.parse(readFileSync(new URL("../modules/progress/corpus.json", import.meta.url), "utf8")));
  } catch (e) {
    console.error("engine: could not load the Progress chord corpus", e);
  }
}
