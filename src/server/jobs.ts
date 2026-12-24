// The server's job worker, started by the engine's thread (Progress plans in a thread of their own): its runner sends the jobs there (src/platform/jobs.ts).
import { Worker } from "node:worker_threads";
import { threadedRunner } from "../platform/jobs.ts";
import type { JobRunner } from "../platform/jobs.ts";

/** Start the job worker: the runner for `setJobRunner`, and how to end it (a test's). */
export function startJobWorker(): JobRunner & { stop(): Promise<void> } {
  const worker = new Worker(new URL("./jobthread.ts", import.meta.url));
  // (it does not keep the process alive by itself)
  worker.unref();
  worker.on("error", (e) => console.error("jobs: the job worker failed", e));
  const runner = threadedRunner({
    post: (m) => worker.postMessage(m),
    onMessage: (fn) => void worker.on("message", fn),
    onExit: (fn) => void worker.on("exit", fn),
  });
  return { run: runner.run, stop: async () => void (await worker.terminate()) };
}
