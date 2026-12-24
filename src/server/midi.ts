// MIDI in the server: the ports of the machine through `@julusian/midi` (RtMidi; on Linux the ALSA sequencer: hardware, virtual ports, other programs), as the
// host of the engine wants them (`HostIO`, the same as Web MIDI in the frame). Every input is listened to; an output is opened when something is first sent to it. The ports are looked
// at again every second and a half (`recheck`): a device that comes or goes is noticed. Names as Chrome writes them (`chromeName`).

import midi from "@julusian/midi";
import type { HostIO, HostPort } from "../engine/hostcore.ts";
import { chromeName, isOwnPort } from "./midinames.ts";

export class NodeMidiIO implements HostIO {
  connected = false;
  error = "";
  onPorts: (() => void) | null = null;
  onMessage: ((bytes: Uint8Array, timeStamp: number, portName: string) => void) | null = null;
  private now: () => number;
  /** the inputs that are listened to, by name (Chrome's) */
  private ins = new Map<string, InstanceType<typeof midi.Input>>();
  /** the outputs that were opened, by name (Chrome's) */
  private outs = new Map<string, InstanceType<typeof midi.Output>>();
  /** the names of the ports now (Chrome's), and ALSA's for each */
  private inNames: { name: string; raw: string; index: number }[] = [];
  private outNames: { name: string; raw: string; index: number }[] = [];
  private signature = "";

  constructor(now: () => number) {
    this.now = now;
  }

  async connect(): Promise<string | null> {
    try {
      this.scan(true);
      this.connected = true;
      this.error = "";
      return null;
    } catch (e) {
      this.connected = false;
      this.error = `MIDI on the server: ${e instanceof Error ? e.message : String(e)}`;
      this.onPorts?.();
      return this.error;
    }
  }

  recheck(): void {
    try {
      this.scan(false);
    } catch {
      // (a scan that fails is tried again at the next check)
    }
  }

  inputs(): HostPort[] {
    return this.inNames.map((p) => ({ id: p.name, name: p.name }));
  }

  outputs(): HostPort[] {
    return this.outNames.map((p) => ({ id: p.name, name: p.name }));
  }

  sendTo(port: string, bytes: number[]): boolean {
    let out = this.outs.get(port);
    if (!out) {
      const p = this.outNames.find((x) => x.name === port);
      if (!p) return false;
      try {
        out = new midi.Output();
        out.openPort(p.index);
        this.outs.set(port, out);
      } catch {
        return false;
      }
    }
    try {
      out.sendMessage(bytes);
      return true;
    } catch {
      return false;
    }
  }

  /** Look at the ports; when they changed, listen to the inputs there are now, let go of the outputs that are gone, and tell it. */
  private scan(force: boolean): void {
    const list = (names: string[]) => names.map((raw, index) => ({ raw, index, name: chromeName(raw) })).filter((p) => !isOwnPort(p.raw));
    const ins = list(midi.Input.getPortNames());
    const outs = list(midi.Output.getPortNames());
    const sig = JSON.stringify([ins.map((p) => p.raw), outs.map((p) => p.raw)]);
    if (!force && sig === this.signature) return;
    this.signature = sig;
    this.inNames = ins;
    this.outNames = outs;
    // the inputs: every port, listened to again (the indexes may have moved)
    for (const i of this.ins.values()) {
      try {
        i.closePort();
        i.destroy();
      } catch {
        /* gone already */
      }
    }
    this.ins.clear();
    for (const p of ins) {
      try {
        const i = new midi.Input();
        // Pass device replies and clock. Active sensing is ignored.
        i.ignoreTypes(false, false, true);
        i.on("message", (_delta, message) => this.onMessage?.(Uint8Array.from(message), this.now(), p.name));
        i.openPort(p.index);
        this.ins.set(p.name, i);
      } catch {
        // (a port that cannot be opened is listed, but not heard)
      }
    }
    // the outputs that are gone (or moved) are let go of; they are opened again when something is sent to them
    for (const [name, o] of this.outs) {
      try {
        o.closePort();
        o.destroy();
      } catch {
        /* gone already */
      }
      this.outs.delete(name);
    }
    this.onPorts?.();
  }
}
