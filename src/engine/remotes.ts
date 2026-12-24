// Remote devices: named devices of the project that the screens play. With the engine in the server the host
// lists them as ports of both directions; a send to one goes to the screens that play it, what a screen feeds in comes in as from that port. The engine does not know them.

import type { HostIO, HostPort } from "./hostcore.ts";
import type { RackSettings } from "../ui/project.ts";

/** The project's remote devices, without a name a port of the server has (the server's port wins). */
export function remoteNames(settings: RackSettings, ports: readonly string[]): string[] {
  return (settings.remotes ?? []).filter((n) => !ports.includes(n));
}

/** Why a name cannot be a new remote device, or null. */
export function remoteNameProblem(name: string, ports: readonly string[], remotes: readonly string[]): string | null {
  const n = name.trim();
  if (n === "") return "a remote device needs a name";
  if (ports.includes(n)) return "a port of the server has this name";
  if (remotes.includes(n)) return "there is a remote device of this name";
  return null;
}

/** A SysEx message (not passed to or from a screen, now). */
export const isSysex = (bytes: ArrayLike<number>): boolean => bytes[0] === 0xf0;

/** The server's io with the remote devices as ports of both directions: a send to one is `out`'s (SysEx dropped); `changed()` says the list changed (as a port that came or went). */
export function withRemotes(io: HostIO, names: () => string[], out: (name: string, bytes: number[]) => void): HostIO & { changed(): void } {
  const real = (): string[] => [...io.inputs().map((p) => p.name), ...io.outputs().map((p) => p.name)];
  const remote = (): string[] => {
    const taken = real();
    return names().filter((n) => !taken.includes(n));
  };
  const asPorts = (): HostPort[] => remote().map((name) => ({ id: `remote:${name}`, name }));
  let onPorts: (() => void) | null = null;
  const wrapped: HostIO & { changed(): void } = {
    get connected() {
      return io.connected;
    },
    get error() {
      return io.error;
    },
    inputs: () => [...io.inputs(), ...asPorts()],
    outputs: () => [...io.outputs(), ...asPorts()],
    connect: () => io.connect(),
    ...(io.enableSysEx ? { enableSysEx: () => io.enableSysEx!() } : {}),
    recheck: () => io.recheck(),
    get onPorts() {
      return onPorts;
    },
    set onPorts(fn) {
      onPorts = fn;
      io.onPorts = fn;
    },
    get onMessage() {
      return io.onMessage;
    },
    set onMessage(fn) {
      io.onMessage = fn;
    },
    sendTo(port, bytes) {
      if (!remote().includes(port)) return io.sendTo(port, bytes);
      if (!isSysex(bytes)) out(port, bytes);
      return true;
    },
    changed: () => onPorts?.(),
  };
  return wrapped;
}
