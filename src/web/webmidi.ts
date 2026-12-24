// Browser side of the platform layer: Web MIDI ports. The app connects at start and listens to every
// input; each message is handed on with the name of its port. Output goes to a port by name.

export interface PortInfo {
  id: string;
  name: string;
}

export class WebMidiIO {
  private access: MIDIAccess | null = null;
  /** why there is no MIDI (not available, refused), or empty */
  error = "";
  /** called with the raw bytes of every incoming message and the name of the input it came from */
  onMessage: ((bytes: Uint8Array, timeStamp: number, portName: string) => void) | null = null;
  onPorts: (() => void) | null = null;

  /** Ask for MIDI access and open every input; resolves to an error text, or null on success. */
  async connect(): Promise<string | null> {
    if (!("requestMIDIAccess" in navigator)) return this.fail("Web MIDI is not available in this browser (use Chrome, Edge or another Chromium browser).");
    let access: MIDIAccess;
    try {
      access = await navigator.requestMIDIAccess({ sysex: this.access?.sysexEnabled ?? false });
    } catch (e) {
      if (e instanceof DOMException && (e.name === "SecurityError" || e.name === "NotAllowedError")) this.denied = true;
      return this.fail(`MIDI access refused: ${e instanceof Error ? e.message : String(e)}`);
    }
    this.attach(access);
    return null;
  }

  private attach(access: MIDIAccess): void {
    if (this.access && this.access !== access) this.access.onstatechange = null;
    this.access = access;
    this.error = "";
    access.onstatechange = () => {
      this.hookInputs();
      this.onPorts?.();
    };
    this.failures = 0;
    this.hookInputs();
    this.signature = "";
    this.onPorts?.();
  }

  private enabling?: Promise<string | null>;

  enableSysEx(): Promise<string | null> {
    if (this.access?.sysexEnabled) return Promise.resolve(null);
    if (!("requestMIDIAccess" in navigator)) return Promise.resolve("Web MIDI is unavailable");
    return (this.enabling ??= navigator.requestMIDIAccess({ sysex: true }).then((access) => {
      this.attach(access);
      return null;
    }).catch(() => "MIDI SysEx access was denied").finally(() => { this.enabling = undefined; }));
  }

  private fail(text: string): string {
    const changed = text !== this.error;
    this.error = text;
    if (changed) this.onPorts?.();
    return text;
  }

  private denied = false;
  private trying = false;
  private signature = "";
  /** asking for MIDI access failed this many times in a row, and when to ask again (ms): a MIDI service that hangs is not asked every second and a half */
  private failures = 0;
  private retryAt = 0;
  /** the ports that were let go of after their device went away (a device that is switched off while the page is connected) */
  private released = new WeakSet<MIDIPort>();

  /**
   * Look at the ports again (called every second or two): without MIDI access it asks again, so the app connects
   * by itself when the MIDI service comes up; with it, it notices ports that came or went even when the browser
   * did not say so.
   */
  recheck(): void {
    if (!this.access) {
      if (this.trying || this.denied || !("requestMIDIAccess" in navigator)) return;
      if (performance.now() < this.retryAt) return;
      this.trying = true;
      void this.connect()
        .then((err) => {
          if (err === null) return;
          this.failures++;
          this.retryAt = performance.now() + Math.min(30000, 1500 * 2 ** Math.min(this.failures, 5));
        })
        .finally(() => {
          this.trying = false;
        });
      return;
    }
    const sig = [...this.access.inputs.values(), ...this.access.outputs.values()].map((p) => `${p.type}:${p.id}:${p.name}:${p.state}:${p.connection}`).sort().join("|");
    if (sig === this.signature) return;
    this.signature = sig;
    this.hookInputs();
    this.onPorts?.();
  }

  get connected(): boolean {
    return this.access !== null;
  }

  private hookInputs(): void {
    if (!this.access) return;
    for (const input of this.access.inputs.values()) {
      if (input.state === "disconnected") {
        this.letGo(input);
        continue;
      }
      // a port that came back is hooked again (it was let go of when its device went away)
      this.released.delete(input);
      const name = input.name ?? input.id;
      input.onmidimessage = (ev) => {
        if (ev.data) this.onMessage?.(ev.data, ev.timeStamp, name);
      };
    }
    for (const output of this.access.outputs.values()) {
      if (output.state === "disconnected") this.letGo(output);
      else this.released.delete(output);
    }
  }

  /**
   * A port whose device went away (switched off, unplugged) is let go of at once: no handler, and closed, so that the page does not hold it (and does not
   * write to it) while the driver is taking the device away. Done once for each port until it is back.
   */
  private letGo(port: MIDIPort): void {
    if (this.released.has(port)) return;
    this.released.add(port);
    try {
      if (port.type === "input") (port as MIDIInput).onmidimessage = null;
      void port.close().catch(() => undefined);
    } catch {
      // a port that cannot be closed is left alone
    }
  }

  outputs(): PortInfo[] {
    return this.access ? [...this.access.outputs.values()].filter((o) => o.state !== "disconnected").map((o) => ({ id: o.id, name: o.name ?? o.id })) : [];
  }

  inputs(): PortInfo[] {
    return this.access ? [...this.access.inputs.values()].filter((o) => o.state !== "disconnected").map((o) => ({ id: o.id, name: o.name ?? o.id })) : [];
  }

  /**
   * Send to the output port with this name; false if it is not there. Without a time the message goes
   * out at once (no timestamp is passed at all: that is the one path every browser and driver handles the
   * same way); with a time in ms (performance.now() based) it goes out then.
   */
  sendTo(portName: string, bytes: number[], atMs?: number): boolean {
    if (!this.access || portName === "") return false;
    for (const o of this.access.outputs.values()) {
      // never to a port whose device is away: a driver that is taking its device away may block on a write
      if ((o.name ?? o.id) === portName && o.state === "connected") {
        try {
          if (atMs === undefined) o.send(bytes);
          else o.send(bytes, atMs);
        } catch {
          return false;
        }
        return true;
      }
    }
    return false;
  }
}
