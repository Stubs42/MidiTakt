// What the tests of the engine's host share (small edits): a project opened with these Tracks, a chain or a Track changed by an edit, as a screen sends them.
import type { ToEngine } from "../../src/engine/protocol.ts";
import type { Chain } from "../../src/modules/types.ts";

type Receiver = { receive(msg: ToEngine): void };
export interface TestTrack { id: string; chain: Chain; saves?: Record<string, unknown> }

let seq = 0;
/** Open a project of these Tracks (each named by its chain's name, else its id). */
export function openTracks(host: Receiver, tracks: readonly TestTrack[], screen = "test"): void {
  host.receive({ t: "open", screen, seq: ++seq, project: { name: "Test", settings: {}, strips: tracks.map((t) => ({ id: t.id, name: t.chain.track || t.id, chain: t.chain, ...(t.saves ? { saves: t.saves } : {}) })) } });
}
/** A Track's chain replaced by an edit (`evaluate`: the Track is evaluated at once). */
export function editChain(host: Receiver, id: string, chain: Chain, evaluate = false, screen = "test"): void {
  host.receive({ t: "edit", screen, seq: ++seq, units: [{ at: ["tracks", { k: id }, "chain"], set: chain }, { at: ["tracks", { k: id }, "name"], set: chain.track || id }], ...(evaluate ? { evaluate: [id] } : {}) });
}
/** A Track removed by an edit. */
export function removeTrack(host: Receiver, id: string, screen = "test"): void {
  host.receive({ t: "edit", screen, seq: ++seq, units: [{ at: ["tracks", { k: id }], was: {} }] });
}
/** A Track added at the end by an edit. */
export function addTrack(host: Receiver, t: TestTrack, screen = "test"): void {
  host.receive({ t: "edit", screen, seq: ++seq, units: [{ at: ["tracks", { k: t.id }], set: { id: t.id, name: t.chain.track || t.id, chain: t.chain, ...(t.saves ? { saves: t.saves } : {}) } }] });
}
