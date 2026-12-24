// A page as the tests of the proxy need it (small edits): its project follows what is given to the proxy (setTracks, addTrack, removeTrack, setChain), and every change is
// compared and sent at once (the page's tick, without waiting for it).
import type { EngineProxy } from "../../src/web/engineproxy.ts";
import type { ProjectCore } from "../../src/engine/units.ts";
import type { EngineTrack } from "../../src/engine/engine.ts";
import type { Chain } from "../../src/modules/types.ts";

export function fakePage(proxy: EngineProxy): { core(): ProjectCore } {
  let core: ProjectCore = { name: "Test", settings: {}, tracks: [] };
  const saves = new Map<string, Record<string, unknown>>();
  const trackOf = (t: EngineTrack) => ({ id: t.id, name: t.chain.track || t.id, chain: t.chain });
  proxy.setSource(() => core);
  const flush = (): void => (proxy as unknown as { flush(): void }).flush();
  const setTracks = proxy.setTracks.bind(proxy);
  const addTrack = proxy.addTrack.bind(proxy);
  const removeTrack = proxy.removeTrack.bind(proxy);
  const setChain = proxy.setChain.bind(proxy);
  proxy.setTracks = (list: readonly EngineTrack[]) => {
    core = { ...core, tracks: list.map(trackOf) };
    for (const t of list) if (t.saves) saves.set(t.id, t.saves);
    setTracks(list);
    flush();
  };
  proxy.addTrack = (t: EngineTrack, at: number) => {
    core = { ...core, tracks: [...core.tracks, trackOf(t)] };
    addTrack(t, at);
    flush();
  };
  proxy.removeTrack = (id: string) => {
    core = { ...core, tracks: core.tracks.filter((t) => t.id !== id) };
    removeTrack(id);
    flush();
  };
  proxy.setChain = (id: string, chain: Chain, evaluate = false) => {
    core = { ...core, tracks: core.tracks.map((t) => (t.id === id ? { ...t, name: chain.track || id, chain } : t)) };
    setChain(id, chain, evaluate);
    flush();
  };
  return { core: () => core };
}
