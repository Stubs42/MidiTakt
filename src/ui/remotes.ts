// Remote devices: the project's list of them, made, renamed and removed. Each is one edit (one step of the history). A rename takes the MIDI In, MIDI Out and Clock
// modules on it along; a removal leaves them on the name, shown as not connected (as an unplugged device).

import type { ProjectCore } from "../engine/units.ts";

const withList = (p: ProjectCore, remotes: string[]): ProjectCore => {
  const { remotes: _r, ...rest } = p.settings;
  return { ...p, settings: remotes.length > 0 ? { ...rest, remotes } : rest };
};

export function addRemote(p: ProjectCore, name: string): ProjectCore {
  return withList(p, [...(p.settings.remotes ?? []), name.trim()]);
}

export function renameRemote(p: ProjectCore, from: string, to: string): ProjectCore {
  const n = to.trim();
  const renamed = withList(p, (p.settings.remotes ?? []).map((x) => (x === from ? n : x)));
  return { ...renamed, tracks: p.tracks.map((t) => (t.chain.modules.some((m) => m.device === from) ? { ...t, chain: { ...t.chain, modules: t.chain.modules.map((m) => (m.device === from ? { ...m, device: n } : m)) } } : t)) };
}

export function removeRemote(p: ProjectCore, name: string): ProjectCore {
  return withList(p, (p.settings.remotes ?? []).filter((x) => x !== name));
}
