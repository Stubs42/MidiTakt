// Units: what the tests of units share — a project's core, a deep copy edited, a round trip of its units, random edits, and a project with a module of every kind.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { apply, comparable, diffProject, reverse } from "../../src/engine/units.ts";
import type { ProjectCore, Unit } from "../../src/engine/units.ts";
import { MODULE_KINDS } from "../../src/modules/registry.ts";
import { parseProject, newStrip } from "../../src/ui/project.ts";
import type { Project } from "../../src/ui/project.ts";
import { addModule } from "../../src/ui/strip.ts";

export const coreOf = (p: Project): ProjectCore => ({ name: p.name, settings: p.settings, ...(p.scenes ? { scenes: p.scenes } : {}), tracks: p.strips.map(({ saves: _s, ...t }) => t) });
export const load = (file: string): ProjectCore => {
  const p = parseProject(readFileSync(file, "utf8"));
  if (typeof p === "string") throw new Error(`${file}: ${p}`);
  return coreOf(p);
};
export type M = Record<string, any>;
/** a deep copy changed by `fn` */
export const edited = (a: ProjectCore, fn: (b: M) => void): ProjectCore => {
  const b = structuredClone(a) as unknown as M;
  fn(b);
  return b as unknown as ProjectCore;
};
export const roundTrip = (a: ProjectCore, b: ProjectCore, what: string): Unit[] => {
  const units = diffProject(a, b);
  for (const u of units) assert.ok(!("set" in u && "was" in u && (u.at.length === 0 || (u.at.length === 1 && u.at[0] === "tracks"))), `${what}: no whole project or Track list as one value`);
  const there = apply(comparable(a), units);
  assert.ok("value" in there, `${what}: ${"refused" in there ? there.refused : ""}`);
  assert.deepEqual(there.value, comparable(b), `${what}: apply(diff) is the edited project`);
  const back = apply(there.value, reverse(units));
  assert.ok("value" in back, what);
  assert.deepEqual(back.value, comparable(a), `${what}: the reverse takes it back`);
  return units;
};

/** a project with a module of every kind, four to a Track */
export function everyKind(): ProjectCore {
  const strips = [];
  for (let at = 0; at < MODULE_KINDS.length; at += 4) {
    const s = newStrip(`Track ${at / 4 + 1}`, (at * 37) % 360, `t${at / 4 + 1}`);
    let chain = s.chain;
    MODULE_KINDS.slice(at, at + 4).forEach((k, i) => (chain = addModule(chain, k.type, i)));
    strips.push({ ...s, chain });
  }
  return coreOf({ name: "Every kind", settings: {}, strips });
}

/** twelve random edits, one after the other, each a round trip */
export function randomEdits(start: ProjectCore, what: string): void {
  let a = start;
  let seed = 7;
  const rnd = (n: number): number => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % n;
  };
  for (let i = 0; i < 12; i++) {
    const b = edited(a, (b) => {
      const t = b.tracks[rnd(b.tracks.length)];
      const ms = t.chain.modules;
      switch (rnd(4)) {
        case 0: { const m = ms[rnd(Math.max(1, ms.length))]; if (m?.knobs.length) m.knobs[rnd(m.knobs.length)].value += 1; break; }
        case 1: if (ms.length) ms.splice(rnd(ms.length), 1); break;
        case 2: if (ms.length > 1) { const x = rnd(ms.length), y = rnd(ms.length); [ms[x], ms[y]] = [ms[y], ms[x]]; } break;
        default: { const [m] = b.tracks.splice(rnd(b.tracks.length), 1); b.tracks.splice(rnd(b.tracks.length + 1), 0, m); }
      }
    });
    roundTrip(a, b, `${what} #${i}`);
    a = b;
  }
}
