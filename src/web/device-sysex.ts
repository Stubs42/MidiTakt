// Serialize editor operations to avoid overlapping requests to the same device.
// Only a reply delivered to the requesting module that matches the requested block is accepted.
export interface SysExReply {
  match(bytes: readonly number[]): boolean;
}
export type SysExResult = { error: string } | { bytes?: number[] };

export class DeviceSysEx {
  private tail: Promise<unknown> = Promise.resolve();
  private pending?: (bytes: number[], source: string) => void;

  receive(bytes: number[], source: string): void {
    if (bytes[0] === 0xf0) this.pending?.(bytes, source);
  }

  run(moduleKey: string, send: () => Promise<string | null>, reply?: SysExReply): Promise<SysExResult> {
    const run = async (): Promise<SysExResult> => {
      let complete: ((bytes: number[] | null) => void) | undefined;
      const response = reply ? new Promise<number[] | null>((resolve) => {
        complete = resolve;
        this.pending = (bytes, source) => {
          if (moduleKey === source && reply.match(bytes)) resolve(bytes);
        };
      }) : undefined;
      try {
        const error = await send();
        if (error) return { error };
        if (!response) return {};
        const timer = setTimeout(() => complete?.(null), 1500);
        const bytes = await response;
        clearTimeout(timer);
        return bytes ? { bytes } : { error: "No matching SysEx reply from the INTEGRA-7" };
      } catch (error) {
        return { error: error instanceof Error ? error.message : String(error) };
      } finally {
        this.pending = undefined;
      }
    };
    const next = this.tail.then(run);
    this.tail = next;
    return next;
  }
}
