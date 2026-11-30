// Stream frames to the screen for live/dynamic content. Keeps the 0xFF1C handle
// open across frames and serializes uploads with "latest wins": while a frame is
// uploading, only the most recent queued frame is kept, so a fast data source
// never backs up a queue of stale frames.
//
// A full 240x135 frame is ~1177 HID reports; USB HID caps near 1 report/ms, so
// expect ~1-1.5 s per frame. Fine for clocks and game stats (slow-changing),
// not for video. `delayMs` is the inter-report delay (keep it small for streaming).
import { Worker } from "node:worker_threads";
import { getTarget } from "./device.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Each stream runs its HID writes on a worker thread (screen-stream-worker.js), so
// the slow synchronous writes never block the Electron main process.
export class ScreenStream {
  constructor({ delayMs = 1 } = {}) {
    this.delayMs = delayMs;
    this.worker = null;
    this.inFlight = false; // a frame was posted and the worker hasn't gone idle yet
    this.closed = false;
  }

  open() {
    if (!this.worker) {
      this.worker = new Worker(new URL("./screen-stream-worker.js", import.meta.url), {
        workerData: { delayMs: this.delayMs, target: getTarget() },
      });
      this.worker.on("message", (m) => {
        if (m.type === "idle") this.inFlight = false;
        if (m.type === "error") console.error("screen stream:", m.message);
      });
      this.worker.on("error", (e) => console.error("screen stream worker:", e.message));
    }
    return this;
  }

  // Queue a 240x135 RGB888 frame. Returns immediately; the newest frame wins.
  push(rgb) {
    if (this.closed) throw new Error("ScreenStream is closed");
    this.open();
    const copy = new Uint8Array(rgb);
    this.inFlight = true;
    this.worker.postMessage({ type: "frame", rgb: copy.buffer }, [copy.buffer]);
  }

  // Wait until no frame is in flight or queued.
  async idle() {
    while (this.inFlight) await sleep(5);
  }

  close() {
    this.closed = true;
    this.inFlight = false;
    if (this.worker) {
      this.worker.postMessage({ type: "close" });
      this.worker = null;
    }
  }
}
