// A WebSocket for the server (RFC 6455), written here so the server needs no package for it: the handshake, text frames both ways (a message may come in pieces),
// ping and close. Enough for the link between the page and the engine: plain JSON text, one message a frame.

import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

/** One connection: send a text, hear the texts that come, and its end. */
export interface Socket {
  send(text: string): void;
  close(): void;
  onText: ((text: string) => void) | null;
  onClose: (() => void) | null;
}

/** A frame of the server to the client: never masked. */
function frame(opcode: number, payload: Buffer): Buffer {
  const n = payload.length;
  const head = n < 126 ? Buffer.from([0x80 | opcode, n]) : n < 65536 ? Buffer.from([0x80 | opcode, 126, n >> 8, n & 255]) : Buffer.concat([Buffer.from([0x80 | opcode, 127]), (() => {
    const b = Buffer.alloc(8);
    b.writeBigUInt64BE(BigInt(n));
    return b;
  })()]);
  return Buffer.concat([head, payload]);
}

/** Take an HTTP upgrade to a WebSocket; null when the request is not one. */
export function acceptSocket(req: IncomingMessage, wire: Duplex): Socket | null {
  const key = req.headers["sec-websocket-key"];
  if (typeof key !== "string" || (req.headers.upgrade ?? "").toLowerCase() !== "websocket") return null;
  const accept = createHash("sha1").update(key + GUID).digest("base64");
  wire.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  let open = true;
  let buf = Buffer.alloc(0);
  let pieces: Buffer[] = [];
  const socket: Socket = {
    onText: null,
    onClose: null,
    send(text: string): void {
      if (open) wire.write(frame(1, Buffer.from(text, "utf8")));
    },
    close(): void {
      if (!open) return;
      open = false;
      try {
        wire.end(frame(8, Buffer.alloc(0)));
      } catch {
        /* gone already */
      }
      socket.onClose?.();
    },
  };
  wire.on("data", (chunk: Buffer) => {
    buf = Buffer.concat([buf, chunk]);
    // every whole frame in what has come
    for (;;) {
      if (buf.length < 2) return;
      const fin = (buf[0] & 0x80) !== 0;
      const opcode = buf[0] & 0x0f;
      const masked = (buf[1] & 0x80) !== 0;
      let len = buf[1] & 0x7f;
      let at = 2;
      if (len === 126) {
        if (buf.length < 4) return;
        len = buf.readUInt16BE(2);
        at = 4;
      } else if (len === 127) {
        if (buf.length < 10) return;
        len = Number(buf.readBigUInt64BE(2));
        at = 10;
      }
      const maskAt = at;
      if (masked) at += 4;
      if (buf.length < at + len) return;
      const payload = Buffer.from(buf.subarray(at, at + len));
      if (masked) for (let i = 0; i < payload.length; i++) payload[i] ^= buf[maskAt + (i % 4)];
      buf = buf.subarray(at + len);
      if (opcode === 8) {
        socket.close();
        return;
      }
      if (opcode === 9) {
        if (open) wire.write(frame(10, payload));
        continue;
      }
      if (opcode === 10) continue;
      // a text (1), or a piece of one (0) that goes on
      if (opcode === 1 || opcode === 0) {
        pieces.push(payload);
        if (fin) {
          const text = Buffer.concat(pieces).toString("utf8");
          pieces = [];
          socket.onText?.(text);
        }
      }
    }
  });
  const ended = (): void => {
    if (!open) return;
    open = false;
    socket.onClose?.();
  };
  wire.on("close", ended);
  wire.on("error", ended);
  return socket;
}
