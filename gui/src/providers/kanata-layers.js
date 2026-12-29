// Kanata TCP layer stream (Phase 4): listens to kanata's optional TCP server
// (started with `--port 1337` / `--port <IP:PORT>`) and exposes the active
// layer for the screen widget. The protocol is newline-delimited JSON:
//   server -> {"LayerChange":{"new":"nav"}} / {"LayerNames":{"names":[...]}}
//   client -> {"RequestLayerNames":{}} / {"RequestCurrentLayerName":{}}
// parseKanataMessage() and kanataSvg() are pure/testable; the TCP client is
// defensive (kanata absent just leaves a friendly "not connected" scene).
import net from "node:net";
import { text } from "../render.js";
import { SCREEN_WIDTH as W } from "../screen.js";
import { DEFAULT_KANATA_PORT } from "../kanata.js";

export { DEFAULT_KANATA_PORT };

// Parse one newline-delimited message from kanata's TCP server.
export function parseKanataMessage(line) {
  let msg;
  try {
    msg = JSON.parse(String(line ?? "").trim());
  } catch {
    return null;
  }
  if (!msg || typeof msg !== "object" || Array.isArray(msg)) return null;
  if (msg.LayerChange && typeof msg.LayerChange.new === "string") {
    return { type: "layer", layer: msg.LayerChange.new };
  }
  if (msg.LayerNames && Array.isArray(msg.LayerNames.names)) {
    return { type: "layerNames", names: msg.LayerNames.names.map(String) };
  }
  if (msg.CurrentLayerName && typeof msg.CurrentLayerName.name === "string") {
    return { type: "layer", layer: msg.CurrentLayerName.name };
  }
  if (msg.CurrentLayerInfo && typeof msg.CurrentLayerInfo.name === "string") {
    return {
      type: "layerInfo",
      layer: msg.CurrentLayerInfo.name,
      cfgText: String(msg.CurrentLayerInfo.cfg_text ?? ""),
    };
  }
  if (msg.HelloOk && typeof msg.HelloOk === "object") {
    return {
      type: "helloOk",
      version: msg.HelloOk.version ?? null,
      protocol: msg.HelloOk.protocol ?? null,
      capabilities: Array.isArray(msg.HelloOk.capabilities) ? msg.HelloOk.capabilities : [],
    };
  }
  if (msg.status === "Ok") return { type: "ok" };
  if (msg.status === "Error") return { type: "error", message: String(msg.msg ?? "error") };
  if (msg.Error && typeof msg.Error.msg === "string") {
    return { type: "error", message: msg.Error.msg };
  }
  return { type: "other" };
}

// Inner SVG for the Kanata layer widget frame. Pure: state in, SVG out.
export function kanataSvg(state = {}) {
  const { connected = false, currentLayer = null, layerNames = [], error = null, port } = state;
  if (!connected) {
    return (
      text(W / 2, 16, "KANATA LAYER", { size: 11, fill: "#8aa0bd", weight: 700 }) +
      text(W / 2, 62, "Not connected", { size: 22, weight: 700, fill: "#8aa0bd" }) +
      text(W / 2, 88, `kanata --port ${port ?? DEFAULT_KANATA_PORT}`, {
        size: 12,
        fill: "#8aa0bd",
      }) +
      (error ? text(W / 2, 112, String(error).slice(0, 34), { size: 11, fill: "#f0a63c" }) : "")
    );
  }
  const name = String(currentLayer || "—");
  const layers = layerNames.length ? layerNames.join(" · ") : "";
  return (
    `<rect x="0" y="0" width="${W}" height="26" fill="#5b9dff"/>` +
    text(W / 2, 18, "KANATA LAYER", { size: 12, weight: 700, fill: "#0b0f17" }) +
    text(W / 2, 76, name.slice(0, 18), { size: 38, weight: 700 }) +
    (layers
      ? text(W / 2, 106, layers.slice(0, 42), { size: 12, fill: "#8aa0bd" })
      : text(W / 2, 106, "active layer", { size: 12, fill: "#8aa0bd" }))
  );
}

// TCP client that tracks kanata's active layer + layer names. Reconnects on
// drop so it recovers when kanata starts/stops/restarts.
export class KanataLayerClient {
  constructor({ host = "127.0.0.1", port = DEFAULT_KANATA_PORT, reconnectMs = 2000 } = {}) {
    this.host = host;
    this.port = port;
    this.reconnectMs = reconnectMs;
    this.socket = null;
    this.timer = null;
    this.stopped = true;
    this.connected = false;
    this.currentLayer = null;
    this.layerNames = [];
    this.error = null;
    this.onChange = null;
  }

  get state() {
    return {
      connected: this.connected,
      currentLayer: this.currentLayer,
      layerNames: [...this.layerNames],
      error: this.error,
      port: this.port,
    };
  }

  start() {
    if (!this.stopped) return this;
    this.stopped = false;
    this.#connect();
    return this;
  }

  stop() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const sock = this.socket;
    this.socket = null;
    this.connected = false;
    try {
      sock?.destroy();
    } catch {
      /* already gone */
    }
  }

  #notify() {
    this.onChange?.(this.state);
  }

  #send(msg) {
    try {
      this.socket?.write(JSON.stringify(msg) + "\n");
    } catch {
      /* socket died; close handler reconnects */
    }
  }

  #handleLine(line) {
    const msg = parseKanataMessage(line);
    if (!msg) return;
    if (msg.type === "layer") {
      if (this.currentLayer !== msg.layer) {
        this.currentLayer = msg.layer;
        this.#notify();
      }
    } else if (msg.type === "layerNames") {
      this.layerNames = msg.names;
      this.#notify();
    } else if (msg.type === "error") {
      this.error = msg.message;
      this.#notify();
    }
  }

  #connect() {
    if (this.stopped) return;
    const socket = net.createConnection({ host: this.host, port: this.port });
    socket.setEncoding("utf8");
    let buf = "";
    this.socket = socket;
    socket.on("connect", () => {
      this.connected = true;
      this.error = null;
      this.#send({ RequestLayerNames: {} });
      this.#send({ RequestCurrentLayerName: {} });
      this.#notify();
    });
    socket.on("data", (chunk) => {
      buf += chunk;
      const nl = buf.lastIndexOf("\n");
      if (nl === -1) return;
      const complete = buf.slice(0, nl);
      buf = buf.slice(nl + 1);
      for (const line of complete.split("\n")) this.#handleLine(line);
    });
    socket.on("error", (err) => {
      this.error = err?.code ?? err?.message ?? "connection error";
    });
    socket.on("close", () => {
      if (this.socket !== socket) return;
      this.socket = null;
      this.connected = false;
      this.#notify();
      if (!this.stopped) {
        this.timer = setTimeout(() => {
          this.timer = null;
          this.#connect();
        }, this.reconnectMs);
        this.timer.unref?.();
      }
    });
  }
}

// --- module-level client used by the screen widget (lifecycle start/stop) ---
let shared = null;
const envPort = () => Number(process.env.KANATA_PORT) || DEFAULT_KANATA_PORT;

export function ensureKanataClient(opts = {}) {
  if (!shared) shared = new KanataLayerClient({ port: envPort(), ...opts });
  return shared.start();
}

export function stopKanataClient() {
  shared?.stop();
  shared = null;
}

export function kanataState() {
  return shared
    ? shared.state
    : { connected: false, currentLayer: null, layerNames: [], error: null, port: envPort() };
}

// Scene for the widget registry (sync, side-effect free).
export function kanataScene() {
  return kanataSvg(kanataState());
}
