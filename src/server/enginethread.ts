// The engine's thread of the server: the host with MIDI in Node, its timers, the Progress chord corpus, its garbage collections and the
// metrics, behind the link to the main thread (src/server/relay.ts). Started by src/server/engine.ts as a worker; `workerData.projectFile` is the project it plays from its start.
import { appendFileSync } from "node:fs";
import { constants as perfConstants, performance, PerformanceObserver } from "node:perf_hooks";
import { workerData } from "node:worker_threads";
import type { FromEngine } from "../engine/protocol.ts";
import { NodeMidiIO } from "./midi.ts";
import { loadCorpus, parentThreadPort, runThreadHost } from "./threadhost.ts";
import { startJobWorker } from "./jobs.ts";
import { setJobRunner } from "../platform/jobs.ts";

loadCorpus();
// the modules' long jobs (a Progress plan made again) run in a worker of their own: the timer and the MIDI of this thread are not held up
setJobRunner(startJobWorker());
// the garbage collections of this thread, counted for the load message of each second (server processing, stage 1: the baseline)
const gc = { count: 0, worst: 0, total: 0, major: 0 };
new PerformanceObserver((list) => {
  for (const e of list.getEntries()) {
    gc.count++;
    gc.total += e.duration;
    if (e.duration > gc.worst) gc.worst = e.duration;
    if (((e as unknown as { detail?: { kind?: number } }).detail)?.kind === perfConstants.NODE_PERFORMANCE_GC_MAJOR) gc.major++;
  }
}).observe({ entryTypes: ["gc"] });
// MIDITAKT_METRICS=<file> (or the old BERLIN_METRICS): each load message as one line of JSON, with the time of day
let metrics = process.env.MIDITAKT_METRICS || process.env.BERLIN_METRICS || null;
const decorateLoad = (msg: Extract<FromEngine, { t: "load" }>): Extract<FromEngine, { t: "load" }> => {
  const m = { ...msg, gc: { count: gc.count, worst: Math.round(gc.worst * 10) / 10, total: Math.round(gc.total * 10) / 10, major: gc.major } };
  gc.count = gc.worst = gc.total = gc.major = 0;
  if (metrics) {
    try {
      appendFileSync(metrics, JSON.stringify({ at: new Date().toISOString(), ...m }) + "\n");
    } catch (e) {
      console.warn(`engine: no metrics (${metrics}): ${e instanceof Error ? e.message : String(e)}`);
      metrics = null;
    }
  }
  return m;
};
// the CPU of the whole process since the last question, as a share of one core
let cpuAt = { time: performance.now(), used: process.cpuUsage() };
const usage = (): { cpu: number; memory: number } => {
  const time = performance.now();
  const used = process.cpuUsage();
  const ms = (used.user + used.system - cpuAt.used.user - cpuAt.used.system) / 1000;
  const cpu = Math.round((ms / Math.max(1, time - cpuAt.time)) * 1000) / 10;
  cpuAt = { time, used };
  return { cpu, memory: Math.round(process.memoryUsage().rss / 1048576) };
};
runThreadHost(parentThreadPort(), new NodeMidiIO(() => performance.now()), {
  projectFile: (workerData as { projectFile: string }).projectFile,
  now: () => performance.now(),
  timeOrigin: performance.timeOrigin,
  usage,
  decorateLoad,
});
