// The job worker of the server's engine thread (Progress plans in a thread of their own): it runs the modules' jobs (src/modules/jobs.ts) with
// the Progress chord corpus, so the engine's timer and MIDI are not held up. Each message is one job; the answer has its key and id, with the value or the error.
import { parentPort } from "node:worker_threads";
import { jobFn } from "../platform/jobs.ts";
import { loadCorpus } from "./corpus.ts";
import "../modules/jobs.ts";

loadCorpus();
parentPort?.on("message", (m: { key: string; id: string; name: string; input: unknown }) => {
  const fn = jobFn(m.name);
  try {
    if (!fn) throw new Error(`no job ${m.name}`);
    parentPort?.postMessage({ key: m.key, id: m.id, value: fn(m.input) });
  } catch (e) {
    parentPort?.postMessage({ key: m.key, id: m.id, error: e instanceof Error ? e.message : String(e) });
  }
});
