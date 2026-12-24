// Sums up a metrics file of the server (MIDITAKT_METRICS: one `load` message a second, server processing stage 1: the baseline).
//   node --experimental-strip-types scripts/metrics-report.ts <file.jsonl>
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export interface MetricsSummary {
  seconds: number;
  worstLate: number;
  over4: number;
  over4PerMin: number;
  worstInOut: number;
  gcMajor: number;
  worstGc: number;
  /** seconds in which a tick ran more than 4 ms late and a major GC ran */
  lateWithGc: number;
}

interface Line { late?: number; over4?: number; inOut?: number; gc?: { worst?: number; major?: number } }

export function summarize(lines: string[]): MetricsSummary {
  const s: MetricsSummary = { seconds: 0, worstLate: 0, over4: 0, over4PerMin: 0, worstInOut: 0, gcMajor: 0, worstGc: 0, lateWithGc: 0 };
  for (const text of lines) {
    let l: Line;
    try {
      l = JSON.parse(text) as Line;
    } catch {
      continue;
    }
    if (!l || typeof l !== "object") continue;
    s.seconds++;
    s.worstLate = Math.max(s.worstLate, l.late ?? 0);
    s.over4 += l.over4 ?? 0;
    s.worstInOut = Math.max(s.worstInOut, l.inOut ?? 0);
    s.gcMajor += l.gc?.major ?? 0;
    s.worstGc = Math.max(s.worstGc, l.gc?.worst ?? 0);
    if ((l.over4 ?? 0) > 0 && (l.gc?.major ?? 0) > 0) s.lateWithGc++;
  }
  s.over4PerMin = s.seconds ? Math.round((s.over4 / s.seconds) * 60 * 10) / 10 : 0;
  return s;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = process.argv[2];
  if (!file) {
    console.error("usage: metrics-report <file.jsonl>");
    process.exit(2);
  }
  console.log(summarize(readFileSync(file, "utf8").split("\n").filter((l) => l.trim())));
}
