// A test's engine thread: the server's wiring with fake MIDI ports (one output, "Out", that sends nowhere). Never real MIDI.
import { performance } from "node:perf_hooks";
import { workerData } from "node:worker_threads";
import { parentThreadPort, runThreadHost } from "../../src/server/threadhost.ts";
import type { HostIO } from "../../src/engine/hostcore.ts";

const io: HostIO = { connected: true, error: "", inputs: () => [], outputs: () => [{ id: "o1", name: "Out" }], connect: async () => null, recheck() {}, onPorts: null, onMessage: null, sendTo: () => true };
runThreadHost(parentThreadPort(), io, { projectFile: (workerData as { projectFile: string | null }).projectFile, now: () => performance.now(), timeOrigin: performance.timeOrigin });
