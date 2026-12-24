// What the page shows of the Tracks: built only where something ran. A Track where no module ran, nothing was sent and nothing it keeps
// changed keeps its last state, the same object, so the comparison with what was sent stops there; in a Track that ran, only the modules that ran are asked for their view again.
// The counts are read, not taken: several builders may look at one engine. A call of the page touches its Track (`touch`): it is built whole at the next build.

import type { Engine } from "./engine.ts";
import type { TrackState } from "./protocol.ts";
import type { Signal } from "../platform/signal.ts";
import { handleOf } from "./stream.ts";
import { wiringOf } from "../ui/chain.ts";
import type { Chain } from "../ui/strip.ts";
import { groupSaves } from "../ui/saves.ts";
import { keepsLoops } from "../modules/turing/core.ts";
import type { TuringSaved } from "../ui/project.ts";

/** What was built of one Track, and the counts it was built at. */
interface Built {
  chain: Chain;
  runs: number;
  sent: number;
  kept: number;
  moduleRuns: Map<string, number>;
  /** the loops of the modules that keep them, by module id, with the savedRev they were built at (they are big: built again only when it moved) */
  loops: Map<string, { rev: number; data: TuringSaved }>;
  state: TrackState;
}

export class ShownState {
  readonly #engine: Engine;
  readonly #built = new Map<string, Built>();
  #all = true;
  readonly #touched = new Set<string>();
  /** builds that gave a state, Tracks built again, views asked for (since it was made) */
  readonly stats = { builds: 0, tracks: 0, views: 0 };

  constructor(engine: Engine) {
    this.#engine = engine;
  }

  /** Track `track` (no name: every Track) is built whole at the next build: a call of the page may have changed what no count shows. */
  touch(track?: string): void {
    if (track === undefined) this.#all = true;
    else this.#touched.add(track);
  }

  /** Track `track` (no name: every Track) is built whole and its loops built new at the next build: a call that may change them without counting (an undo, a preset, a file). */
  forget(track?: string): void {
    for (const [name, b] of this.#built) if (track === undefined || name === track) b.loops.clear();
    this.touch(track);
  }

  /** The Tracks as the page shows them now; undefined when nothing changed since the last build (no Track built again, none came or went). */
  build(chains: ReadonlyMap<string, Chain>): Record<string, TrackState> | undefined {
    const e = this.#engine;
    let changed = false;
    const tracks: Record<string, TrackState> = {};
    for (const [name, chain] of chains) {
      const prev = this.#built.get(name);
      const whole = this.#all || this.#touched.has(name) || !prev || prev.chain !== chain;
      const runs = e.trackRuns(name), sent = e.sentCount(name), kept = e.keptRev(name);
      if (!whole && prev.runs === runs && prev.sent === sent && prev.kept === kept) {
        tracks[name] = prev.state;
        continue;
      }
      changed = true;
      this.stats.tracks++;
      const views: Record<string, unknown> = {};
      const moduleRuns = new Map<string, number>();
      for (const m of chain.modules) {
        const r = e.runsOf(name, m.id);
        moduleRuns.set(m.id, r);
        if (!whole && prev.moduleRuns.get(m.id) === r) {
          if (m.id in prev.state.views) views[m.id] = prev.state.views[m.id];
          continue;
        }
        this.stats.views++;
        const v = e.stageView(name, m.id);
        if (v !== undefined) views[m.id] = v;
      }
      // what the page can look at: the cables of the chain (the arcs of the knobs, the probes), not every value the Track works out (a Turing tape is 128 values for every lane)
      const live = e.liveContext(name);
      const want = wiringOf(chain).liveKeys();
      const values: Record<string, Signal> = {};
      for (const key of want.keys) {
        // (copies: the stream reuses its lists, and what was sent is kept to compare the next state with)
        const v = live.stream?.read(handleOf(key));
        if (v) values[key] = v.slice();
      }
      const buses: Record<string, Signal> = {};
      for (const b of want.buses) {
        const v = live.buses?.read(handleOf(b));
        if (v) buses[b] = v.slice();
      }
      // (a copy too: the live path changes its held knobs in place, and the comparison would see the same object)
      const ctx = { values, buses, ...(live.heldKnobs ? { heldKnobs: { ...live.heldKnobs } } : {}) };
      // the loops of a module built again only when it counted a change (they are big): the same object otherwise, so the patch does not carry them; the banks of the Mixes are
      // small and always there (grouped here from what the modules keep: the engine knows no kinds)
      const loops = new Map(prev?.loops);
      const turings: Record<string, TuringSaved> = {};
      const mixIds: string[] = [];
      for (const m of chain.modules) {
        if (m.type === "mix") mixIds.push(m.id);
        if (!keepsLoops(m)) continue;
        const rev = e.savedRev(name, m.id);
        let known = loops.get(m.id);
        if (!known || known.rev !== rev) {
          const data = groupSaves(chain, e.saves(name, [m.id])).turings[m.id];
          if (data) loops.set(m.id, (known = { rev, data }));
          else loops.delete(m.id);
        }
        if (known) turings[m.id] = known.data;
      }
      for (const id of loops.keys()) if (!(id in turings)) loops.delete(id);
      const state: TrackState = { views, ctx, keptRev: kept, sent, saved: { mixes: groupSaves(chain, mixIds.length > 0 ? e.saves(name, mixIds) : {}).mixes, turings } };
      this.#built.set(name, { chain, runs, sent, kept, moduleRuns, loops, state });
      tracks[name] = state;
    }
    for (const name of this.#built.keys()) {
      if (chains.has(name)) continue;
      this.#built.delete(name);
      changed = true;
    }
    this.#all = false;
    this.#touched.clear();
    if (!changed) return undefined;
    this.stats.builds++;
    return tracks;
  }
}
