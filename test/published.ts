// What the tests of published names share: what a chain publishes from a stream, and a Math whose r1 is a number.
import { Stream, handleOf } from "../src/engine/stream.ts";
import { from7 } from "../src/platform/signal.ts";
import { addModule, addPublishRow, emptyChain, publishedNames, publishedTypes, setChoice, setConn, setKnob, wiringOf } from "../src/ui/strip.ts";
import type { Chain } from "../src/modules/types.ts";

/** What a chain publishes from a stream, by published name (what a cable to the name reads). */
export function publishedValuesOf(c: Chain, s: Stream | undefined): Record<string, readonly number[]> {
  const to = new Stream();
  for (const p of wiringOf(c).publishes()) {
    const v = s?.read(handleOf(p.key));
    if (v) to.publish(handleOf(p.name), v);
  }
  return to.record();
}

/** The Math (id `math`) of a chain: r1 = `a` + 0 (or its a1 cable + 0). */
export const mathOf = (c: Chain, a: number): Chain => setChoice(setKnob(setKnob(c, "math", "a", from7(a)), "math", "b", 0), "math", "operation", 0);

/** Math `math` (a) → a second Math that takes its r1 on a1 (b = 0, add) */
export function twoMaths(a: number): { chain: Chain; second: string } {
  let c = mathOf(addModule(addModule({ ...emptyChain(), track: "T", published: [], publishedTypes: {} }, "math", 0), "math", 1), a);
  const second = c.modules[1].id;
  c = setChoice(setKnob(c, second, "b", 0), second, "operation", 0);
  c = setConn(c, second, { slot: "a1" }, { module: "math", out: "r1" });
  return { chain: c, second };
}

/** A Track `track` with these modules, left to right. */
export const makeTrack = (track: string, ...modules: string[]): Chain =>
  modules.reduce<Chain>((c, type, at) => addModule(c, type, at), { ...emptyChain(), track, published: [], publishedTypes: {} });

/** a Track that publishes `x` from a Math of `a` (null: from an Index with nothing on its input: no value) */
export function publisher(name: string, a: number | null): Chain {
  const c = a === null ? makeTrack(name, "index", "publish") : mathOf(makeTrack(name, "math", "publish"), a);
  const p = addPublishRow(c, "publish", a === null ? { module: "index", out: "out" } : { module: "math", out: "r1" });
  return { ...p, modules: p.modules.map((m) => (m.type !== "publish" ? m : { ...m, inputs: m.inputs.map((s) => ({ ...s, publishAs: "x" })) })) };
}

/** a Track whose Math takes `x` on a1 (r1 = a1) */
export const reader = (name: string, above: Chain[]): Chain => {
  const c = setConn(mathOf(makeTrack(name, "math"), 0), "math", { slot: "a1" }, { bus: "x" });
  return { ...c, published: [...new Set(above.flatMap(publishedNames))], publishedTypes: Object.assign({}, ...above.map(publishedTypes)) };
};
