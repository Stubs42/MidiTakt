import assert from "node:assert/strict";
import { test } from "node:test";
import { addressPlus, dataRequest, dataSet, parseDataSet, previewMessage } from "../src/modules/integra/sysex.ts";
import { mfxAddress, partAddress, partEqAddress, PARAMETER_BLOCKS, readParameter, writeParameter } from "../src/modules/integra/parameters.ts";
import { openTracks } from "./engine/hostkit.ts";

test("Integra Preview matches the confirmed-format example and uses the configured device ID", () => {
  assert.deepEqual(previewMessage(17, 1), [0xf0, 0x41, 0x10, 0, 0, 0x64, 0x12, 0x0f, 0, 0x20, 0, 1, 0x50, 0xf7]);
  assert.deepEqual(previewMessage(17, 0).slice(-3), [0, 0x51, 0xf7]);
  assert.equal(previewMessage(20, 16)[2], 0x13);
});

test("part and MFX block addresses use 7-bit carry", () => {
  assert.deepEqual(addressPlus([0x18, 0, 0x20, 0x7f], 1), [0x18, 0, 0x21, 0]);
  assert.deepEqual(partAddress(16), [0x18, 0, 0x2f, 0]);
  assert.deepEqual(partEqAddress(16), [0x18, 0, 0x5f, 0]);
  assert.deepEqual(mfxAddress(16, 89), [0x1c, 0x62, 2, 0]);
  assert.deepEqual(mfxAddress(1, 92), [0x19, 0x10, 2, 0]);
  assert.equal(mfxAddress(1, 85), null);
});

test("Roland RQ1 and DT1 packets round-trip and reject mismatched device IDs and checksums", () => {
  const address = [0x18, 0, 0x20, 0] as const;
  assert.deepEqual(dataRequest(17, address, 77), [0xf0, 0x41, 0x10, 0, 0, 0x64, 0x11, 0x18, 0, 0x20, 0, 0, 0, 0, 77, 0x7b, 0xf7]);
  const bytes = dataSet(17, address, [12, 1]);
  assert.deepEqual(parseDataSet(bytes, 17), { address, data: [12, 1] });
  assert.equal(parseDataSet(bytes, 18), null);
  assert.equal(parseDataSet(bytes.map((v, i) => i === 11 ? v + 1 : v), 17), null);
});

test("Part EQ offsets and four-nibble MFX values are encoded independently", () => {
  const gain = PARAMETER_BLOCKS.eq.fields.find((p) => p.label === "Low gain")!;
  const effect = PARAMETER_BLOCKS.mfx.fields.find((p) => p.label === "Parameter 1")!;
  assert.deepEqual(writeParameter(gain, -15), [0]);
  assert.deepEqual(writeParameter(gain, 15), [30]);
  assert.deepEqual(writeParameter(effect, 0), [8, 0, 0, 0]);
  assert.equal(readParameter(effect, Object.assign(Array(160).fill(0), { [effect.offset]: 8 })), 0);
});

test("SysEx requests only accept a matching reply delivered to the requesting module", async () => {
  const { DeviceSysEx } = await import("../src/web/device-sysex.ts");
  const transport = new DeviceSysEx();
  const address = [0x18, 0, 0x20, 0] as const;
  const expected = dataSet(17, address, [12, 1]);
  const result = await transport.run("INTEGRA", async () => {
    transport.receive(expected, "OTHER");
    transport.receive(dataSet(18, address, [12, 1]), "INTEGRA");
    transport.receive(expected, "INTEGRA");
    return null;
  }, { match: (bytes) => !!parseDataSet(bytes, 17) });
  assert.deepEqual(result, { bytes: expected });
});

test("MIDI SysEx follows explicit cables one packet per timer tick", async () => {
  const { Engine } = await import("../src/engine/engine.ts");
  const { addModule, emptyChain, setConn } = await import("../src/ui/strip.ts");
  const sent: { port: string; data: number[] }[] = [];
  const replies: number[][] = [];
  const engine = new Engine({ sendTo: (port, data) => { sent.push({ port, data: [...data] }); return true; } }, {
    sent() {}, received() {}, learned() {}, error(_track, error) { assert.fail(error); }, clock() {},
    sysexInput(_track, _module, data) { replies.push(data); },
  });
  let c = addModule(addModule(addModule(emptyChain(), "midi-in", 0), "integra", 1), "midi-out", 2);
  c = { ...c, modules: c.modules.map((m) => m.type === "midi-in" ? { ...m, device: "SOURCE" }
    : m.type === "midi-out" ? { ...m, device: "SINK" } : m) };
  const [input, integra, output] = c.modules;
  engine.addTrack({ id: "Track", chain: c }, 0);
  const bytes = [0xf0, 0x7d, ...Array(200).fill(42), 0xf7];
  engine.midi(bytes, 0, "SOURCE");
  engine.tick(1);
  assert.deepEqual(sent, []);
  c = setConn(c, output.id, { slot: "sysex" }, { module: input.id, out: "sysex" });
  engine.setChain("Track", c);
  engine.midi(bytes, 2, "WRONG");
  engine.midi([0xf0, 0xf8, 0xf7], 2, "SOURCE");
  engine.midi(bytes, 2, "SOURCE");
  engine.midi(bytes, 2, "SOURCE");
  assert.deepEqual(sent, []);
  // (one packet a timed pass, 10 ms apart at the soonest, PASSES step 5, stage 3: the one at 1 went nowhere)
  engine.tick(11);
  assert.deepEqual(sent, [{ port: "SINK", data: bytes }]);
  engine.tick(12);
  assert.deepEqual(sent, [{ port: "SINK", data: bytes }]);
  engine.tick(21);
  assert.deepEqual(sent, [{ port: "SINK", data: bytes }, { port: "SINK", data: bytes }]);

  c = setConn(c, integra.id, { slot: "sysex" }, { module: input.id, out: "sysex" });
  c = setConn(c, output.id, { slot: "sysex" }, { module: integra.id, out: "sysex" });
  engine.setChain("Track", c);
  engine.midi(bytes, 26, "SOURCE");
  const reassigned = { ...c, modules: c.modules.map((m) => m.id === input.id ? { ...m, device: "OTHER" } : m) };
  engine.setChain("Track", reassigned);
  engine.tick(26);
  assert.deepEqual(replies, []);
  engine.setChain("Track", c);
  const preview = previewMessage(17, 1);
  const request = engine.queueModuleSysEx("Track", integra.id, [preview]);
  assert.equal(sent.length, 2);
  engine.tick(36);
  assert.equal(await request, null);
  assert.deepEqual(sent.at(-1), { port: "SINK", data: preview });
  engine.midi(bytes, 47, "SOURCE");
  engine.tick(47);
  assert.deepEqual(replies, [bytes]);
  assert.equal(sent.length, 3);
  assert.equal(await engine.queueModuleSysEx("Track", integra.id, [[0x90, 64, 100]]), "Invalid SysEx message");
  const disconnected = setConn(c, output.id, { slot: "sysex" }, "none");
  engine.setChain("Track", disconnected);
  const unsent = engine.queueModuleSysEx("Track", integra.id, [preview]);
  engine.tick(58);
  assert.match(await unsent ?? "", /Connect.*SysEx output/);
  assert.equal(sent.length, 3);
});


test("SysEx can be published to a MIDI Out on a lower track", async () => {
  const { Engine } = await import("../src/engine/engine.ts");
  const { addModule, emptyChain, setConn, publishedNames, publishedTypes, addPublishRow } = await import("../src/ui/strip.ts");
  const sent: number[][] = [];
  const engine = new Engine({ sendTo: (_port, data) => { sent.push([...data]); return true; } }, {
    sent() {}, received() {}, learned() {}, error(_track, error) { assert.fail(error); }, clock() {},
  });
  let source = addModule(addModule(emptyChain(), "integra", 0), "publish", 1);
  const [integra, publisher] = source.modules;
  source = addPublishRow(source, publisher.id, { module: integra.id, out: "sysex" });
  const [bus] = publishedNames(source);
  let sink = addModule({ ...emptyChain(), published: [bus], publishedTypes: publishedTypes(source) }, "midi-out", 0);
  const [output] = sink.modules;
  sink = setConn({ ...sink, modules: [{ ...output, device: "SINK" }] }, output.id, { slot: "sysex" }, { bus });
  engine.setTracks([{ id: "Source", chain: source }, { id: "Sink", chain: sink }]);
  const bytes = previewMessage(17, 0);
  const request = engine.queueModuleSysEx("Source", integra.id, [bytes]);
  engine.tick(1);
  engine.tick(2);
  assert.equal(await request, null);
  assert.deepEqual(sent, [bytes]);
});

test("the engine host acknowledges a cabled command and reports the cabled reply", async (t) => {
  const { startEngineHost } = await import("../src/engine/hostcore.ts");
  const { addModule, emptyChain, setConn } = await import("../src/ui/strip.ts");
  const replies: number[][] = [];
  const commands: number[][] = [];
  const acknowledgements: (string | null)[] = [];
  let now = 0;
  let tick = (): void => {};
  let receiveState: (() => void) | undefined;
  const io: import("../src/engine/hostcore.ts").HostIO = {
    connected: true, error: "", inputs: () => [], outputs: () => [],
    connect: async () => null, enableSysEx: async () => null, recheck() {},
    onPorts: null, onMessage: null, sendTo(_port, bytes) { commands.push([...bytes]); return true; },
  };
  const host = startEngineHost({
    io, now: () => now, timeOrigin: 0, every: (fn) => { tick = fn; return () => {}; },
    post: (msg) => {
      if (msg.t === "sysex-result" && msg.id === "read") acknowledgements.push(msg.error);
      if (msg.t === "state" || msg.t === "patch") {
        for (const event of msg.events) if (event.e === "sysex-input" && event.module === "integra") replies.push(event.bytes);
        if (replies.length) receiveState?.();
      }
    },
  });
  t.after(() => host.stop());
  let c = addModule(addModule(addModule(emptyChain(), "midi-in", 0), "integra", 1), "midi-out", 2);
  c = { ...c, modules: c.modules.map((m) => m.type === "midi-in" ? { ...m, device: "SOURCE" }
    : m.type === "midi-out" ? { ...m, device: "SINK" } : m) };
  c = setConn(c, "integra", { slot: "sysex" }, { module: "midi-in", out: "sysex" });
  c = setConn(c, "midi-out", { slot: "sysex" }, { module: "integra", out: "sysex" });
  openTracks(host, [{ id: "Track", chain: c }]);
  const address = partAddress(1);
  const request = dataRequest(17, address, 1);
  host.receive({ t: "sysex", id: "read", track: "Track", module: "integra", messages: [request] });
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.deepEqual(commands, []);
  now += 10;
  tick();
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.deepEqual(commands, [request]);
  assert.deepEqual(acknowledgements, [null]);

  const detail = dataSet(17, address, [42]);
  io.onMessage?.(Uint8Array.from(detail), now, "SOURCE");
  now += 10;
  tick();
  await new Promise<void>((resolve, reject) => {
    const deadline = setTimeout(() => reject(new Error("The engine host did not report the cabled reply")), 1000);
    receiveState = () => { clearTimeout(deadline); resolve(); };
  });
  assert.deepEqual(replies, [detail]);
});
