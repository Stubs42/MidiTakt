// The socket to the engine in the server comes back by itself after it closed and tells who listens: a fake socket, no server.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SocketLink } from "../../src/web/enginelink.ts";

class FakeSocket {
  static made: FakeSocket[] = [];
  readyState = 0;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  readonly url: string;
  constructor(url: string) {
    this.url = url;
    FakeSocket.made.push(this);
  }
  send(text: string): void {
    this.sent.push(text);
  }
  close(): void {
    this.readyState = 3;
  }
  open(): void {
    this.readyState = 1;
    this.onopen?.();
  }
  drop(): void {
    this.readyState = 3;
    this.onclose?.();
  }
}

test("a closed socket is opened again after a second and says so", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  FakeSocket.made = [];
  const link = new SocketLink("ws://x/engine", (url) => new FakeSocket(url) as unknown as WebSocket);
  const ups: boolean[] = [];
  link.onConnection = (up) => ups.push(up);
  FakeSocket.made[0].open();
  FakeSocket.made[0].drop();
  assert.deepEqual(ups, [true, false]);
  link.send({ t: "whole" });
  assert.equal(FakeSocket.made[0].sent.length, 0, "nothing is sent or kept while it is closed");
  t.mock.timers.tick(1000);
  assert.equal(FakeSocket.made.length, 2, "opened again");
  FakeSocket.made[1].drop();
  t.mock.timers.tick(1000);
  assert.equal(FakeSocket.made.length, 3, "and again while the server is away");
  FakeSocket.made[2].open();
  assert.deepEqual(ups, [true, false, true]);
  assert.equal(FakeSocket.made[2].sent.length, 0, "what was sent while closed is not sent now");
  link.close();
  FakeSocket.made[2].drop();
  t.mock.timers.tick(5000);
  assert.equal(FakeSocket.made.length, 3, "a link that was closed is not opened again");
});
