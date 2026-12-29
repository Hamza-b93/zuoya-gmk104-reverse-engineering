// Tests for the Kanata TCP layer stream (Phase 4) + Kanata run args.
// Pure parser/SVG tests plus a real loopback TCP server for the client.
// Run: node --test test-kanata-layers.js
import { test } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import {
  parseKanataMessage,
  kanataSvg,
  KanataLayerClient,
  DEFAULT_KANATA_PORT,
} from "./src/providers/kanata-layers.js";
import { kanataRunArgs } from "./src/kanata.js";

const waitFor = async (cond, ms = 3000) => {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 10));
  }
};

test("parseKanataMessage handles the server message shapes", () => {
  assert.deepEqual(parseKanataMessage('{"LayerChange":{"new":"nav"}}'), {
    type: "layer",
    layer: "nav",
  });
  assert.deepEqual(parseKanataMessage('{"LayerNames":{"names":["base","nav"]}}'), {
    type: "layerNames",
    names: ["base", "nav"],
  });
  assert.deepEqual(parseKanataMessage('{"CurrentLayerName":{"name":"base"}}'), {
    type: "layer",
    layer: "base",
  });
  assert.equal(
    parseKanataMessage('{"CurrentLayerInfo":{"name":"base","cfg_text":"x"}}').type,
    "layerInfo"
  );
  assert.equal(parseKanataMessage('{"HelloOk":{"version":"1.11.0","protocol":1}}').type, "helloOk");
  assert.deepEqual(parseKanataMessage('{"status":"Ok"}'), { type: "ok" });
  assert.deepEqual(parseKanataMessage('{"status":"Error","msg":"bad"}'), {
    type: "error",
    message: "bad",
  });
  assert.deepEqual(parseKanataMessage('{"Error":{"msg":"nope"}}'), {
    type: "error",
    message: "nope",
  });
  assert.equal(parseKanataMessage("not json"), null);
  assert.equal(parseKanataMessage(""), null);
  assert.equal(parseKanataMessage("[]"), null);
});

test("kanataSvg shows a waiting frame when disconnected and the layer when connected", () => {
  const off = kanataSvg({ connected: false, port: 1337 });
  assert.match(off, /Not connected/);
  assert.match(off, /kanata --port 1337/);
  const on = kanataSvg({
    connected: true,
    currentLayer: "nav",
    layerNames: ["base", "nav"],
  });
  assert.match(on, />nav</);
  assert.match(on, /base · nav/);
  assert.match(on, /KANATA LAYER/);
});

test("kanataRunArgs passes the config and TCP port", () => {
  assert.deepEqual(kanataRunArgs("x.kbd"), [
    "--cfg",
    "x.kbd",
    "--port",
    String(DEFAULT_KANATA_PORT),
  ]);
  assert.deepEqual(kanataRunArgs("x.kbd", { port: 1338 }), ["--cfg", "x.kbd", "--port", "1338"]);
});

test("KanataLayerClient connects, requests names, and tracks layer changes", async () => {
  const received = [];
  const sockets = [];
  const server = net.createServer((sock) => {
    sockets.push(sock);
    sock.on("error", () => {});
    sock.setEncoding("utf8");
    let buf = "";
    sock.write('{"LayerChange":{"new":"base"}}\n');
    sock.on("data", (chunk) => {
      buf += chunk;
      if (!buf.includes("\n")) return;
      const lines = buf.split("\n");
      buf = lines.pop();
      for (const line of lines.filter(Boolean)) {
        received.push(JSON.parse(line));
        if (received.length === 2) sock.write('{"LayerNames":{"names":["base","nav"]}}\n');
      }
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  const client = new KanataLayerClient({ port, reconnectMs: 50 });
  try {
    client.start();
    await waitFor(() => client.state.currentLayer === "base");
    assert.equal(client.state.connected, true);
    assert.ok(received.some((m) => "RequestLayerNames" in m));
    assert.ok(received.some((m) => "RequestCurrentLayerName" in m));
    await waitFor(() => client.state.layerNames.length === 2);
    assert.deepEqual(client.state.layerNames, ["base", "nav"]);
    // A server-pushed layer change updates state.
    sockets[0].write('{"LayerChange":{"new":"nav"}}\n');
    await waitFor(() => client.state.currentLayer === "nav");
  } finally {
    client.stop();
    await new Promise((r) => server.close(r));
  }
});

test("KanataLayerClient reconnects after the server drops", async () => {
  let connections = 0;
  const sockets = [];
  const server = net.createServer((sock) => {
    sockets.push(sock);
    sock.on("error", () => {});
    connections += 1;
    sock.write(JSON.stringify({ LayerChange: { new: `layer-${connections}` } }) + "\n");
    sock.end();
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  const client = new KanataLayerClient({ port, reconnectMs: 20 });
  try {
    client.start();
    await waitFor(() => client.state.currentLayer === "layer-2");
    assert.equal(connections >= 2, true);
  } finally {
    client.stop();
    for (const s of sockets) s.destroy();
    await new Promise((r) => server.close(r));
  }
});
